const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const net = require('node:net');
const test = require('node:test');
const { MyHomeClient } = require('../lib/mhclient');

const ACK = '*#*1##';

class FakeSocket extends EventEmitter {
  writable = true;
  destroyed = false;
  sent = [];

  receive(frame) {
    this.emit('data', Buffer.from(frame));
  }

  write(frame) {
    assert(!this.destroyed, 'write attempted on a closed socket');
    this.sent.push(frame);
    return true;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.writable = false;
    this.emit('close');
  }
}

function fixture(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1000 });
  const sockets = [];
  t.mock.method(net, 'connect', () => {
    const socket = new FakeSocket();
    sockets.push(socket);
    return socket;
  });
  const statusReads = [];
  const client = new MyHomeClient('127.0.0.1', 20000, '12345', {
    onConnect() { statusReads.push(Date.now()); },
  });
  client.start();
  return { client, sockets, statusReads, monitor: sockets[0], command: sockets[1] };
}

function open(socket) {
  socket.receive(ACK);
  socket.receive(ACK);
}

function drain(t, frames) {
  for (let i = 0; i < frames; i++) t.mock.timers.tick(50);
}

test('queued commands wait for authentication, then drain in order across reconnect', t => {
  const { client, command, sockets } = fixture(t);
  client.send('one##two##three##');
  t.mock.timers.tick(100);
  assert.deepEqual(command.sent, []);

  command.receive(ACK);
  command.receive('*#12345678##');
  t.mock.timers.tick(100);
  assert.equal(command.sent.length, 2, 'only session selection and auth response');
  command.receive(ACK);
  drain(t, 1);
  assert.equal(command.sent.at(-1), 'one##');

  command.emit('error', new Error('test disconnect'));
  client.send('four##');
  t.mock.timers.tick(4999);
  assert.equal(sockets.length, 2);
  assert.equal(command.sent.at(-1), 'one##');

  t.mock.timers.tick(1);
  assert.equal(sockets.length, 3);
  const retry = sockets[2];
  retry.receive(ACK);
  drain(t, 3);
  assert.deepEqual(retry.sent, ['*99*0##']);
  retry.receive(ACK);
  client.send('five##');
  drain(t, 4);
  assert.deepEqual(retry.sent, ['*99*0##', 'two##', 'three##', 'four##', 'five##']);
});

test('status refresh waits for both sessions and runs when only the monitor returns', t => {
  const { client, command, monitor, sockets, statusReads } = fixture(t);
  client.addLightBusDevice('0/1/1');
  open(command);
  t.mock.timers.tick(3000);
  assert.deepEqual(command.sent, ['*99*0##']);
  assert.deepEqual(statusReads, []);

  open(monitor);
  drain(t, 1);
  assert.equal(command.sent.at(-1), '*#1*0##');
  monitor.destroy();
  t.mock.timers.tick(2500);
  assert.equal(statusReads.length, 0, 'skip delayed refresh after a disconnect');

  t.mock.timers.tick(2500);
  assert.equal(sockets.length, 3);
  open(sockets[2]);
  drain(t, 1);
  t.mock.timers.tick(2450);
  assert.equal(statusReads.length, 1);
  assert.deepEqual(command.sent, ['*99*0##', '*#1*0##', '*#1*0##']);

  command.destroy();
  t.mock.timers.tick(5000);
  open(sockets[3]);
  drain(t, 1);
  t.mock.timers.tick(2450);
  assert.equal(statusReads.length, 2);
  assert.deepEqual(sockets[3].sent, ['*99*0##', '*#1*0##']);
});

test('silent sessions close and retry even if the gateway never finishes the handshake', t => {
  const { sockets, monitor, command } = fixture(t);
  t.mock.timers.tick(54999);
  assert(!monitor.destroyed && !command.destroyed);
  t.mock.timers.tick(1);
  assert(monitor.destroyed && command.destroyed);
  assert.deepEqual(command.sent, []);
  t.mock.timers.tick(5000);
  assert.equal(sockets.length, 4);
});

test('command-session WHO 4 status survives split TCP reads', t => {
  const { client, command } = fixture(t);
  const readings = [];
  client.parent.onMonitor = () => {};
  client.parent.onThermostat = (...reading) => readings.push(reading);
  open(command);
  command.receive('*#4*7*0*02');
  assert.deepEqual(readings, []);
  command.receive('15##*#4*7*14*0225*3#');
  assert.deepEqual(readings, [[7, 'AMBIENT', 21.5]]);
  command.receive('#');
  assert.deepEqual(readings, [[7, 'AMBIENT', 21.5], [7, 'BASE_SETPOINT', 22.5]]);
});

test('thermostat mode commands are sent only on a ready, idle gateway', t => {
  const { client, command, monitor, sockets } = fixture(t);
  const off = '*4*303*#7##';
  open(command);
  assert.equal(client.sendThermostatMode(off), false);

  open(monitor);
  client.getThermostatStatus(7);
  assert.equal(client.sendThermostatMode(off), false);
  drain(t, 3);
  assert.equal(client.sendThermostatMode(off), true);
  assert.equal(command.sent.filter(frame => frame === off).length, 1);

  command.destroy();
  assert.equal(client.sendThermostatMode(off), false);
  t.mock.timers.tick(5000);
  const retry = sockets[2];
  open(retry);
  drain(t, 3);
  assert(!retry.sent.includes(off));
});
