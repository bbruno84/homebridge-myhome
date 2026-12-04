import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import dgram from 'node:dgram';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const framework = path.resolve(process.argv[2]);
const version = JSON.parse(fs.readFileSync(path.join(framework, 'package.json'))).version;
const dist = version.startsWith('1.') ? 'lib' : 'dist';
let networkAttempts = 0;
net.Socket.prototype.connect = function () { networkAttempts++; throw new Error('Test blocked TCP connection'); };
dgram.createSocket = function () { networkAttempts++; throw new Error('Test blocked UDP socket'); };
const { HomebridgeAPI } = await import(pathToFileURL(path.join(framework, dist, 'api.js')));
const { BridgeService } = await import(pathToFileURL(path.join(framework, dist, 'bridgeService.js')));
const { Plugin } = await import(pathToFileURL(path.join(framework, dist, 'plugin.js')));
const { Logger } = await import(pathToFileURL(path.join(framework, dist, 'logger.js')));
for (const level of ['info', 'debug', 'warn', 'error']) Logger.internal[level] = () => {};
const api = new HomebridgeAPI();
const { Characteristic: C, Service: S } = api.hap;
api.hap.Bridge.prototype.publish = () => { throw new Error('Test blocked HomeKit publication'); };
const { MyHomeClient } = require(path.join(root, 'lib', 'mhclient.js'));
const { thermostatProfile } = require(path.join(root, 'lib', 'thermostat-profile.js'));
MyHomeClient.prototype.start = function () {
  this.testFrames = [];
  this.command = { send: frame => this.testFrames.push(frame) };
};
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json')));
const plugin = new Plugin(pkg.name, root, pkg);
api.on('registerPlatform', (name, constructor) => plugin.registerPlatform(name, constructor));
await plugin.load();
plugin.initialize(api);
const Platform = plugin.getPlatformConstructor('LegrandMyHome');
const log = Object.assign(() => {}, { info() {}, debug() {}, warn() {}, error() {} });

function fixture(thermostat) {
  // Synthetic addresses and names only; no production configuration is required.
  const types = ['MHRelay', 'MHRelayOutlet', 'MHDimmer', 'MHBlind', 'MHBlindAdvanced',
    'MHThermostat', 'MHExternalThermometer', 'MHContactSensor', 'MHScene', 'MHSwitch', 'MHFan'];
  const devices = types.map((accessory, i) => ({ accessory, name: `Test device ${i + 1}`,
    address: accessory === 'MHThermostat' ? '1' : accessory === 'MHExternalThermometer' ? '2'
      : accessory === 'MHContactSensor' ? '3' : `0/1/${i + 1}`, scene: 4, time: 20 }));
  if (thermostat) devices.find(d => d.accessory === 'MHThermostat').thermostat = thermostat;
  const platform = new Platform(log, { ipaddress: '127.0.0.1', port: 20000, devices }, api);
  const bridgeService = Object.create(BridgeService.prototype);
  const accessories = platform.devices.map(d => bridgeService.createHAPAccessory(plugin, d, d.name, 'LegrandMyHome'));
  return { platform, accessories, frames: platform.controller.testFrames,
    device: type => platform.devices.find(d => d.config.accessory === type) };
}

test(`Homebridge ${version}: all fixture accessory types load`, () => {
  const f = fixture();
  assert.equal(f.accessories.length, 11);
  assert(f.accessories.every(a => a instanceof api.hap.Accessory));
  assert.equal(f.device('MHRelayOutlet').relayService.UUID, S.Outlet.UUID);
  assert.equal(f.device('MHRelay').relayService.UUID, S.Lightbulb.UUID);
  assert.equal(f.device('MHSwitch').relayService.UUID, S.Switch.UUID);
  assert.equal(f.device('MHFan').relayService.UUID, S.Fanv2.UUID);
});

test('relay and outlet events notify HomeKit without sending commands back', () => {
  const f = fixture();
  for (const [type, where] of [['MHRelay', '11'], ['MHRelayOutlet', '12']]) {
    const characteristic = f.device(type).relayService.getCharacteristic(C.On);
    const changes = [];
    characteristic.on('change', change => changes.push(change.newValue));
    f.platform.controller.onMonitor(`*1*1*${where}##`);
    assert.equal(characteristic.value, true);
    f.platform.controller.onMonitor(`*1*0*${where}##`);
    assert.equal(characteristic.value, false);
    assert.deepEqual(changes, [true, false]);
  }
  assert.deepEqual(f.frames, []);
});

test('switches and on/off fans follow relay state and send one command per change', async () => {
  const f = fixture();
  const fanService = f.device('MHFan').relayService;
  assert(!fanService.testCharacteristic(C.RotationSpeed));
  assert(!fanService.testCharacteristic(C.On));
  const outputs = [
    ['0110', f.device('MHSwitch').relayService.getCharacteristic(C.On), true, false],
    ['0111', fanService.getCharacteristic(C.Active), C.Active.ACTIVE, C.Active.INACTIVE],
  ];
  for (const [where, power, on, off] of outputs) {
    f.platform.controller.onMonitor(`*1*1*${where}##`);
    assert.equal(await power.handleGetRequest(), on);
    f.platform.controller.onMonitor(`*1*0*${where}##`);
    assert.equal(await power.handleGetRequest(), off);
  }
  assert.deepEqual(f.frames, []);
  for (const [, power, on, off] of outputs) {
    await power.handleSetRequest(on);
    await power.handleSetRequest(off);
  }
  assert.deepEqual(f.frames, ['*1*1*0110##', '*1*0*0110##', '*1*1*0111##', '*1*0*0111##']);
});

test('dimmer events publish brightness and power, including off', () => {
  const f = fixture(), service = f.device('MHDimmer').lightBulbService;
  const brightness = service.getCharacteristic(C.Brightness), changes = [];
  brightness.on('change', change => changes.push(change.newValue));
  f.platform.controller.onMonitor('*#1*13*1*175*1##');
  assert.equal(service.getCharacteristic(C.On).value, true);
  assert.equal(brightness.value, 75);
  f.platform.controller.onMonitor('*1*0*13##');
  assert.equal(service.getCharacteristic(C.On).value, false);
  assert.equal(brightness.value, 0);
  assert.deepEqual(changes, [75, 0]);
  assert.deepEqual(f.frames, []);
});

test('advanced blinds publish current position and UP/DOWN/STOP state', () => {
  const f = fixture(), service = f.device('MHBlindAdvanced').windowCoveringPlusService;
  for (const [action, position, state] of [[11, 20, C.PositionState.INCREASING],
    [12, 35, C.PositionState.DECREASING], [10, 42, C.PositionState.STOPPED]]) {
    f.platform.controller.onMonitor(`*#2*15*10*${action}*${position}*0*0##`);
    assert.equal(service.getCharacteristic(C.CurrentPosition).value, position);
    assert.equal(service.getCharacteristic(C.PositionState).value, state);
  }
  assert.equal(service.getCharacteristic(C.TargetPosition).value, 42);
  assert.deepEqual(f.frames, []);
});

test('simple blinds report only endpoints and leave the last endpoint after an early stop', async () => {
  const f = fixture(), d = f.device('MHBlind');
  const service = d.windowCoveringService;
  const state = service.getCharacteristic(C.PositionState);
  const current = service.getCharacteristic(C.CurrentPosition);
  const target = service.getCharacteristic(C.TargetPosition);
  assert.deepEqual(target.props.validValues, [0, 100]);
  await assert.rejects(target.handleSetRequest(50));
  f.platform.controller.onMonitor('*2*1*14##');
  assert.equal(state.value, C.PositionState.INCREASING);
  assert.equal(await target.handleGetRequest(), 100);
  f.platform.controller.onMonitor('*2*0*14##');
  assert.equal(state.value, C.PositionState.STOPPED);
  assert.equal(await current.handleGetRequest(), 0);
  assert.equal(await target.handleGetRequest(), 0);

  d.time = 0.02;
  f.platform.controller.onMonitor('*2*1*14##');
  await delay(50);
  assert.equal(state.value, C.PositionState.STOPPED);
  assert.equal(await current.handleGetRequest(), 100);
  assert.deepEqual(f.frames, []);
  await target.handleSetRequest(0);
  assert.deepEqual(f.frames, ['*2*0*14##', '*2*2*14##']);
});

test('thermostat monitor updates temperature, setpoint, target mode and actuator state', () => {
  const f = fixture(), service = f.device('MHThermostat').thermostatService;
  f.platform.controller.onMonitor('*#4*1*0*0215##');
  assert.equal(service.getCharacteristic(C.CurrentTemperature).value, 21.5);
  for (const [value, mode] of [['0225', C.TargetHeatingCoolingState.HEAT],
    ['0200', C.TargetHeatingCoolingState.COOL], ['0215', C.TargetHeatingCoolingState.OFF]]) {
    f.platform.controller.onMonitor(`*#4*1*12*${value}*3##`);
    assert.equal(service.getCharacteristic(C.TargetTemperature).value, Number(value) / 10);
    assert.equal(service.getCharacteristic(C.TargetHeatingCoolingState).value, mode);
  }
  for (const [cool, heat, state] of [[0, 1, C.CurrentHeatingCoolingState.HEAT],
    [1, 0, C.CurrentHeatingCoolingState.COOL], [0, 0, C.CurrentHeatingCoolingState.OFF]]) {
    f.platform.controller.onMonitor(`*#4*1*19*${cool}*${heat}##`);
    assert.equal(service.getCharacteristic(C.CurrentHeatingCoolingState).value, state);
  }
  assert.deepEqual(f.frames, []);
});

test('standalone settings are per device and preserve the HomeKit service identity', async () => {
  const legacy = fixture();
  for (const [mode, expected] of [['heat', C.TargetHeatingCoolingState.HEAT], ['cool', C.TargetHeatingCoolingState.COOL]]) {
    const f = fixture({ profile: 'standalone', mode });
    const device = f.device('MHThermostat');
    const old = legacy.device('MHThermostat');
    assert.equal(device.UUID, old.UUID);
    assert.equal(device.thermostatService.UUID, old.thermostatService.UUID);
    const targetMode = device.thermostatService.getCharacteristic(C.TargetHeatingCoolingState);
    const targetTemperature = device.thermostatService.getCharacteristic(C.TargetTemperature);
    assert.deepEqual(targetMode.props.validValues, [C.TargetHeatingCoolingState.OFF, expected]);
    assert.equal(await targetMode.handleGetRequest(), expected);
    assert(!targetMode.props.perms.includes(api.hap.Perms.PAIRED_WRITE));
    assert(!targetTemperature.props.perms.includes(api.hap.Perms.PAIRED_WRITE));
    assert(legacy.device('MHThermostat').thermostatService
      .getCharacteristic(C.TargetTemperature).props.perms.includes(api.hap.Perms.PAIRED_WRITE));
    assert.deepEqual(f.frames, []);
  }
});

test('standalone HomeKit mode follows addressed gateway reports, not the setpoint or program', async () => {
  const f = fixture({ profile: 'standalone', mode: 'heat-cool' });
  const service = f.device('MHThermostat').thermostatService;
  const target = service.getCharacteristic(C.TargetHeatingCoolingState);
  const state = C.TargetHeatingCoolingState;
  assert.deepEqual(target.props.validValues, [state.OFF, state.HEAT, state.COOL]);
  await assert.rejects(target.handleGetRequest());
  f.platform.controller.onCommand('*4*1*1##');
  assert.equal(await target.handleGetRequest(), state.HEAT);
  f.platform.controller.onMonitor('*#4*1*0*0230##*#4*1*12*0220*3##*#4*1*19*0*0##');
  assert.equal(await target.handleGetRequest(), state.HEAT);
  f.platform.controller.onMonitor('*4*111*#1##*4*210*#0##*4*210*#2##');
  assert.equal(await target.handleGetRequest(), state.HEAT);
  f.platform.controller.onMonitor('*4*0*1##');
  assert.equal(await target.handleGetRequest(), state.COOL);
  f.platform.controller.onMonitor('*4*303*1##');
  assert.equal(await target.handleGetRequest(), state.OFF);
  f.platform.controller.onMonitor('*4*311*1##');
  await assert.rejects(target.handleGetRequest());
  assert.deepEqual(f.frames, []);
});

test('central-99 mode writes use the confirmed base setpoint and wait for central status', async () => {
  const f = fixture({ profile: 'central-99', modes: ['off', 'heat', 'cool'], modeControl: true });
  const target = f.device('MHThermostat').thermostatService.getCharacteristic(C.TargetHeatingCoolingState);
  const state = C.TargetHeatingCoolingState;
  f.platform.controller.sendThermostatMode = frame => { f.frames.push(frame); return true; };
  f.platform.onConnect();
  assert(f.frames.includes('*#4*1*0##*#4*1*12##*#4*1*19##*#4*#1##*#4*1*14##'));
  await assert.rejects(target.handleSetRequest(state.HEAT));
  f.platform.controller.onCommand('*#4*1*14*0220*3##*#4*1*12*0230*3##');
  let confirmed = false;
  const heat = target.handleSetRequest(state.HEAT).then(() => { confirmed = true; });
  assert.equal(f.frames.at(-1), '*#4*#1*#14*0220*1##');
  f.platform.controller.onCommand('*#*1##');
  f.platform.controller.onMonitor('*4*1*1##');
  await Promise.resolve();
  assert.equal(confirmed, false);
  f.platform.controller.onMonitor('*4*110#0220*#1##');
  await heat;
  assert.equal(await target.handleGetRequest(), state.HEAT);

  const off = target.handleSetRequest(state.OFF);
  assert.equal(f.frames.at(-1), '*4*303*#1##');
  f.platform.controller.onMonitor('*4*103*#1##');
  await off;
  assert.equal(await target.handleGetRequest(), state.OFF);
});

test('antifreeze can display as off without changing heating activity or confirming an off write', async () => {
  const standalone = fixture({ profile: 'standalone', modes: ['off', 'heat'], legacySetpointControl: true, antifreezeAsOff: true });
  const service = standalone.device('MHThermostat').thermostatService;
  const state = C.TargetHeatingCoolingState;
  const target = service.getCharacteristic(state);
  standalone.platform.controller.onMonitor('*4*202*1##');
  await assert.rejects(target.handleGetRequest());
  standalone.platform.controller.onMonitor('*4*102*1##*#4*1*12*0070*3##*#4*1*19*0*1##');
  assert.equal(await target.handleGetRequest(), state.OFF);
  assert.equal(await service.getCharacteristic(C.CurrentHeatingCoolingState).handleGetRequest(), state.HEAT);
  assert.equal(await service.getCharacteristic(C.TargetTemperature).handleGetRequest(), 7);
  assert.deepEqual(standalone.frames, []);
  standalone.platform.controller.onMonitor('*4*1*1##');
  assert.equal(await target.handleGetRequest(), state.HEAT);
  assert.throws(() => thermostatProfile({ profile: 'standalone', modes: ['heat'], antifreezeAsOff: true }, '1'));

  const central = fixture({ profile: 'central-99', modes: ['off', 'heat'], antifreezeAsOff: true, modeControl: true });
  const centralTarget = central.device('MHThermostat').thermostatService.getCharacteristic(state);
  central.platform.controller.sendThermostatMode = frame => { central.frames.push(frame); return true; };
  central.platform.controller.onMonitor('*4*102*#1##');
  assert.equal(await centralTarget.handleGetRequest(), state.OFF);
  let confirmed = false;
  const off = centralTarget.handleSetRequest(state.OFF).then(() => { confirmed = true; });
  assert.deepEqual(central.frames, ['*4*303*#1##']);
  central.platform.controller.onMonitor('*4*102*#1##');
  await Promise.resolve();
  assert.equal(confirmed, false);
  central.platform.controller.onMonitor('*4*103*#1##');
  await off;
});

test('setpoint-only control uses the reported season and confirms the base setpoint', async () => {
  const f = fixture({ profile: 'central-99', modes: ['off', 'heat', 'cool'], setpointControl: true });
  const service = f.device('MHThermostat').thermostatService;
  const temperature = service.getCharacteristic(C.TargetTemperature);
  const mode = service.getCharacteristic(C.TargetHeatingCoolingState);
  const controller = f.platform.controller;
  controller.sendThermostatMode = frame => { f.frames.push(frame); return true; };
  assert(!mode.props.perms.includes(api.hap.Perms.PAIRED_WRITE));
  assert(temperature.props.perms.includes(api.hap.Perms.PAIRED_WRITE));
  await assert.rejects(temperature.handleGetRequest());
  await assert.rejects(temperature.handleSetRequest(22));
  controller.onMonitor('*4*211*#1##*#4*1*14*0240*3##*#4*1*12*0250*3##');
  assert.equal(await temperature.handleGetRequest(), 24);

  let confirmed = false;
  const write = temperature.handleSetRequest(22.5).then(() => { confirmed = true; });
  assert.equal(f.frames.at(-1), '*#4*#1*#14*0225*2##');
  controller.onCommand('*#*1##');
  controller.onMonitor('*#4*1*12*0225*3##*4*210*#2##');
  assert.equal(f.frames.at(-1), '*#4*#1*#14*0225*2##');
  controller.onMonitor('*4*210*#1##');
  assert.equal(f.frames.at(-1), '*#4*1*14##');
  controller.onCommand('*#4*1*14*0230*3##');
  await Promise.resolve();
  assert.equal(confirmed, false);
  controller.onCommand('*#4*1*14*0225*3##');
  await write;
  assert.equal(await temperature.handleGetRequest(), 22.5);
  assert.equal(await mode.handleGetRequest(), C.TargetHeatingCoolingState.COOL);

  controller.onMonitor('*4*203*#1##');
  await assert.rejects(temperature.handleSetRequest(23));
  assert.throws(() => thermostatProfile({ profile: 'central-4', modes: ['heat'], setpointControl: true }, '1'));
});

test('standalone setpoint uses the direct address and confirms the effective temperature', async () => {
  const f = fixture({ profile: 'standalone', modes: ['off', 'heat'], setpointControl: true, antifreezeAsOff: true });
  const service = f.device('MHThermostat').thermostatService;
  const target = service.getCharacteristic(C.TargetTemperature);
  const controller = f.platform.controller;
  controller.sendThermostatMode = frame => { f.frames.push(frame); return true; };
  f.platform.onConnect();
  assert(f.frames.some(frame => frame.includes('*#4*1*13##')));
  controller.onMonitor('*4*1*1##*#4*1*12*0190*3##*#4*1*14*0200*3##');
  assert.equal(await target.handleGetRequest(), 19);
  await assert.rejects(target.handleSetRequest(19.5));
  controller.onCommand('*#4*1*13*11##');

  let confirmed = false;
  const write = target.handleSetRequest(19.5).then(() => { confirmed = true; });
  assert.equal(f.frames.at(-1), '*#4*1*#14*0205*3##');
  controller.onCommand('*#*1##*#4*1*14*0205*3##');
  controller.onMonitor('*#4*2*12*0195*3##');
  await Promise.resolve();
  assert.equal(confirmed, false);
  assert.equal(await target.handleGetRequest(), 19);
  controller.onMonitor('*#4*1*12*0195*3##');
  await write;
  assert.equal(await target.handleGetRequest(), 19.5);

  controller.onMonitor('*4*102*1##');
  await assert.rejects(target.handleSetRequest(20));
  assert.throws(() => thermostatProfile({ profile: 'standalone', modes: ['heat'], setpointControl: true, legacySetpointControl: true }, '1'));
});

test('heat-only standalone migration keeps the legacy setpoint handler', async () => {
  const f = fixture({ profile: 'standalone', mode: 'heat', legacySetpointControl: true });
  const service = f.device('MHThermostat').thermostatService;
  const mode = service.getCharacteristic(C.TargetHeatingCoolingState);
  const currentMode = service.getCharacteristic(C.CurrentHeatingCoolingState);
  const temperature = service.getCharacteristic(C.TargetTemperature);
  assert.deepEqual(mode.props.validValues, [C.TargetHeatingCoolingState.OFF, C.TargetHeatingCoolingState.HEAT]);
  assert.deepEqual(currentMode.props.validValues, [C.CurrentHeatingCoolingState.OFF, C.CurrentHeatingCoolingState.HEAT]);
  f.platform.controller.onMonitor('*#4*1*19*1*0##');
  assert.equal(await currentMode.handleGetRequest(), C.CurrentHeatingCoolingState.OFF);
  f.platform.controller.onMonitor('*#4*1*19*0*1##');
  assert.equal(await currentMode.handleGetRequest(), C.CurrentHeatingCoolingState.HEAT);
  assert(!mode.props.perms.includes(api.hap.Perms.PAIRED_WRITE));
  assert.equal(await mode.handleGetRequest(), C.TargetHeatingCoolingState.HEAT);
  f.platform.controller.onMonitor('*4*102*1##*#4*1*12*0070*3##');
  assert.equal(await mode.handleGetRequest(), C.TargetHeatingCoolingState.HEAT);
  assert.equal(await temperature.handleGetRequest(), 7);
  f.platform.controller.onMonitor('*4*303*1##');
  assert.equal(await mode.handleGetRequest(), C.TargetHeatingCoolingState.OFF);
  f.platform.controller.onMonitor('*4*102*1##');
  assert.equal(await mode.handleGetRequest(), C.TargetHeatingCoolingState.OFF);
  f.platform.onConnect();
  assert(f.frames.includes('*#4*1##*#4*1*0##*#4*1*12##*#4*1*19##'));
  await temperature.handleSetRequest(22.5);
  await delay(550);
  assert(f.frames.includes('*4*40*01##*#4*#01*#14*0225*3##*#4*01*14##'));
});

test('central-4 zones use direct status reads and remain read only', () => {
  const f = fixture({ profile: 'central-4', modes: ['heat', 'off'] });
  const target = f.device('MHThermostat').thermostatService.getCharacteristic(C.TargetHeatingCoolingState);
  assert(!target.props.perms.includes(api.hap.Perms.PAIRED_WRITE));
  f.platform.onConnect();
  assert(f.frames.includes('*#4*1*0##*#4*1*12##*#4*1*19##'));
  assert.throws(() => thermostatProfile({ profile: 'central-4', modes: ['heat'], modeControl: true }, '1'));
});

test('incomplete thermostat settings from the UI leave the accessory available without writes', () => {
  const f = fixture({ profile: 'standalone', setpointControl: true });
  assert.equal(f.accessories.length, 11);
  const service = f.device('MHThermostat').thermostatService;
  for (const characteristic of [C.TargetTemperature, C.TargetHeatingCoolingState]) {
    const target = service.getCharacteristic(characteristic);
    assert(!target.props.perms.includes(api.hap.Perms.PAIRED_WRITE));
    assert.equal(target.listenerCount('set'), 0);
  }
  assert.deepEqual(f.frames, []);
});

test('WHO 4 startup requests and command-session replies update HomeKit', () => {
  const f = fixture({ profile: 'standalone', mode: 'heat' });
  const service = f.device('MHThermostat').thermostatService;
  f.platform.onConnect();
  assert(f.frames.includes('*#4*1*0##*#4*1*12##*#4*1*19##'));
  f.platform.controller.onCommand('*#4*1*0*0215##*#4*1*14*0225*3##*#4*1*19*0*1##');
  assert.equal(service.getCharacteristic(C.CurrentTemperature).value, 21.5);
  assert.equal(service.getCharacteristic(C.TargetTemperature).value, 22.5);
  assert.equal(service.getCharacteristic(C.CurrentHeatingCoolingState).value, C.CurrentHeatingCoolingState.HEAT);
  f.platform.controller.onMonitor('*#4*1#1*20*0##');
  assert.equal(f.frames.at(-1), '*#4*1*19##');
});

test('contact and external thermometer events work without removed getters', () => {
  const f = fixture(), contact = f.device('MHContactSensor').contactSensorService.getCharacteristic(C.ContactSensorState);
  f.platform.controller.onMonitor('*25*31#1*33##');
  assert.equal(contact.value, 1);
  f.platform.controller.onMonitor('*25*32#1*33##');
  assert.equal(contact.value, 0);
  f.platform.controller.onMonitor('*#4*200*15*1*1025*0001##');
  assert.equal(f.device('MHExternalThermometer').thermometerService.getCharacteristic(C.CurrentTemperature).value, -2.5);
  assert.deepEqual(f.frames, []);
});

test('HomeKit commands complete and generate the expected simulated protocol frames', async () => {
  const f = fixture();
  await f.device('MHRelay').relayService.getCharacteristic(C.On).handleSetRequest(true);
  await f.device('MHRelayOutlet').relayService.getCharacteristic(C.On).handleSetRequest(true);
  await f.device('MHDimmer').lightBulbService.getCharacteristic(C.Brightness).handleSetRequest(75);
  await f.device('MHBlindAdvanced').windowCoveringPlusService.getCharacteristic(C.TargetPosition).handleSetRequest(50);
  await f.device('MHBlind').windowCoveringService.getCharacteristic(C.TargetPosition).handleSetRequest(100);
  await f.device('MHThermostat').thermostatService.getCharacteristic(C.TargetTemperature).handleSetRequest(22.5);
  await f.device('MHScene').statelessSwitch.getCharacteristic(C.On).handleSetRequest(true);
  await delay(650);
  for (const expected of ['*1*1*11##', '*1*1*12##', '*#1*13*#1*175*1##',
    '*#2*15*#11#001*50##', '*2*0*14##', '*2*1*14##', '*0*4*19##',
    '*4*40*01##*#4*#01*#14*0225*3##*#4*01*14##']) {
    assert(f.frames.includes(expected), `Missing command: ${expected}`);
  }
  assert.equal(f.device('MHScene').statelessSwitch.getCharacteristic(C.On).value, false);
});

test('custom consumption characteristic uses current HAP classes and unchanged UUIDs', () => {
  const service = new Platform.PowerMeterService('Test consumption');
  const value = service.getCharacteristic(Platform.CurrentPowerConsumption);
  assert.equal(service.UUID, '00000001-0000-1777-8000-775D67EC4377');
  assert.equal(value.UUID, 'E863F10D-079E-48FF-8F27-9C2605A29F52');
  assert.equal(value.props.format, api.hap.Formats.UINT16);
  assert.deepEqual(value.props.perms, [api.hap.Perms.PAIRED_READ, api.hap.Perms.NOTIFY]);
  value.updateValue(123);
  assert.equal(value.value, 123);
});

test('no network connection was attempted during any test', () => assert.equal(networkAttempts, 0));
