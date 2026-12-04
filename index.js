var path = require("path");	
var mh = require(path.join(__dirname,'/lib/mhclient'));
const { thermostatProfile, modeFromReport, modeCommand, manualSetpointCommand, directSetpointCommand } = require('./lib/thermostat-profile');
var sprintf = require("sprintf-js").sprintf, Promise = require('promise');
var events = require('events'), util = require('util'), fs = require('fs');
var Accessory, Characteristic, Service, UUIDGen;

module.exports = function (homebridge) {
	Service = homebridge.hap.Service;
	Characteristic = homebridge.hap.Characteristic;
	Accessory = homebridge.platformAccessory;
	UUIDGen = homebridge.hap.uuid;



	/* Keep the existing custom UUIDs while using the current HAP class API. */
	LegrandMyHome.CurrentPowerConsumption = class extends Characteristic {
		constructor() {
			super('Consumption', 'E863F10D-079E-48FF-8F27-9C2605A29F52');
			this.setProps({
				format: homebridge.hap.Formats.UINT16,
				unit: "Watts",
				maxValue: 100000,
				minValue: 0,
				minStep: 1,
				perms: [homebridge.hap.Perms.PAIRED_READ, homebridge.hap.Perms.NOTIFY]
			});
			this.value = this.getDefaultValue();
		}
	};
	LegrandMyHome.CurrentPowerConsumption.UUID = 'E863F10D-079E-48FF-8F27-9C2605A29F52';
	LegrandMyHome.PowerMeterService = class extends Service {
		constructor(displayName, subtype) {
			super(displayName, '00000001-0000-1777-8000-775D67EC4377', subtype);
			this.addCharacteristic(LegrandMyHome.CurrentPowerConsumption);
		}
	};

	process.setMaxListeners(0);
	homebridge.registerPlatform("homebridge-myhome", "LegrandMyHome", LegrandMyHome);

};



class LegrandMyHome {
	constructor(log, config, api) {
		this.log = log;
		this.config = config || {};
		this.api = api;
		this.ready = false;
		this.devices = [];
		this.lightBuses = [];
		this.controller = new mh.MyHomeClient(config.ipaddress, config.port, config.ownpassword, this);
		this.config.devices.forEach(function (accessory) {
			this.log.info("LegrandMyHome: adds accessory");
			accessory.parent = this;
			if (accessory.accessory == 'MHScene') this.devices.push(new MHScene(this.log,accessory))
			if (['MHRelay', 'MHOutlet', 'MHRelayOutlet', 'MHSwitch', 'MHFan'].includes(accessory.accessory)) {
				this.devices.push(new MHRelay(this.log, accessory));
			}
			if (accessory.accessory == 'MHBlind') this.devices.push(new MHBlind(this.log,accessory))
			if (accessory.accessory == 'MHBlindAdvanced') this.devices.push(new MHBlindAdvanced(this.log,accessory))
			if (accessory.accessory == 'MHDimmer') this.devices.push(new MHDimmer(this.log,accessory))
			if (accessory.accessory == 'MHThermostat') this.devices.push(new MHThermostat(this.log,accessory))
			if (accessory.accessory == 'MHExternalThermometer') this.devices.push(new MHThermometer(this.log,accessory))
			if (accessory.accessory == 'MHContactSensor') this.devices.push(new MHContactSensor(this.log,accessory))
			/* if (accessory.accessory == 'MHButton') this.devices.push(new MHButton(this.log,accessory)) */
			/* if (accessory.accessory == 'MHPowerMeter') this.devices.push(new MHPowerMeter(this.log,accessory)) */
		}.bind(this));
		this.log.info("LegrandMyHome for MyHome Gateway at " + config.ipaddress + ":" + config.port);
		this.controller.start();
	}

	onMonitor(_frame) {

	}

	onConnect() {
		this.devices.forEach(function (accessory) {
			if (accessory.thermostatService !== undefined) {
				if (accessory.pendingThermostatWrite) {
					accessory.finishThermostatWrite(new Error('Gateway reconnected during a thermostat change'));
				}
				accessory.confirmedSetpoint = undefined;
				if (accessory.thermostatProfile?.setpointControl) {
					accessory.reportedMode = undefined;
					accessory.antifreezeDisplayedAsOff = false;
					accessory.hasEffectiveSetpoint = false;
					accessory.localOffset = undefined;
				}
				this.controller.getThermostatStatus(accessory.address, accessory.thermostatProfile);
			}
			if (accessory.contactSensorService !== undefined) this.controller.getContactState(accessory.address);
			if (accessory.windowCoveringPlusService !== undefined) this.controller.getAdvancedBlindSate(accessory.address);
		}.bind(this));
	}

	onRelay(_address,_onoff) {
		this.updateLoadState(_address, _onoff, _onoff * 100);
	}

	onContactSensor(_address,_state) {
		this.devices.forEach(function(accessory) {
			if (accessory.address == _address && accessory.contactSensorService !== undefined) {
				accessory.state = _state;
				accessory.contactSensorService.getCharacteristic(Characteristic.ContactSensorState).updateValue(accessory.state);
			}
		}.bind(this));
	}	

	onDimmer(_address,_level) {
		this.updateLoadState(_address, _level > 0 ? 1 : 0, _level);
	}

	updateLoadState(address, power, brightness) {
		this.devices.forEach(accessory => {
			const service = accessory.relayService ?? accessory.lightBulbService;
			if (accessory.address != address || !service) return;
			accessory.power = power;
			accessory.bri = brightness;
			if (accessory.relayService) {
				accessory.powerCharacteristic.updateValue(accessory.homeKitPower());
			} else {
				service.getCharacteristic(Characteristic.On).updateValue(Boolean(power));
			}
			if (service.testCharacteristic(Characteristic.Brightness)) {
				service.getCharacteristic(Characteristic.Brightness).updateValue(brightness);
			}
		});
	}

	onSimpleBlind(_address,_value) {
		this.devices.forEach(function(accessory) {
			if (accessory.address == _address && accessory.windowCoveringService !== undefined) {
				switch (_value) {
					case 0:
						accessory.state = Characteristic.PositionState.STOPPED;
						accessory.evaluatePosition();
						break;
					case 1:
						accessory.state = Characteristic.PositionState.INCREASING;
						accessory.evaluatePosition();
						break;
					case 2:
						accessory.state = Characteristic.PositionState.DECREASING;
						accessory.evaluatePosition();
						break;
				}
				accessory.windowCoveringService.getCharacteristic(Characteristic.PositionState).updateValue(accessory.state);
				accessory.windowCoveringService.getCharacteristic(Characteristic.CurrentPosition).updateValue(accessory.currentPosition);
				accessory.windowCoveringService.getCharacteristic(Characteristic.TargetPosition).updateValue(accessory.targetPosition);
			}
		}.bind(this));
	}

	onAdvancedBlind(_address,_action,_position) {
		this.devices.forEach(function(accessory) { 
			if (accessory.address == _address && accessory.windowCoveringPlusService !== undefined) {
				if (_action == "STOP") {
					accessory.currentPosition = accessory.targetPosition = _position;
					accessory.windowCoveringPlusService.getCharacteristic(Characteristic.CurrentPosition).updateValue(accessory.currentPosition);
					accessory.windowCoveringPlusService.getCharacteristic(Characteristic.TargetPosition).updateValue(accessory.targetPosition);
					accessory.state = Characteristic.PositionState.STOPPED;
					accessory.windowCoveringPlusService.getCharacteristic(Characteristic.PositionState).updateValue(accessory.state);
				} else if (_action == "UP") {
					accessory.currentPosition = _position;
					accessory.windowCoveringPlusService.getCharacteristic(Characteristic.CurrentPosition).updateValue(accessory.currentPosition);
					accessory.windowCoveringPlusService.getCharacteristic(Characteristic.TargetPosition).updateValue(accessory.targetPosition);

					accessory.state = Characteristic.PositionState.INCREASING;
					accessory.windowCoveringPlusService.getCharacteristic(Characteristic.PositionState).updateValue(accessory.state);
				} else if (_action == "DOWN") {
					accessory.currentPosition = _position;
					accessory.windowCoveringPlusService.getCharacteristic(Characteristic.CurrentPosition).updateValue(accessory.currentPosition);
					accessory.windowCoveringPlusService.getCharacteristic(Characteristic.TargetPosition).updateValue(accessory.targetPosition);

					accessory.state = Characteristic.PositionState.DECREASING;
					accessory.windowCoveringPlusService.getCharacteristic(Characteristic.PositionState).updateValue(accessory.state);
				}
			}
		}.bind(this));
	}

	onThermostat(_address,_measure,_level, throughCentral) {
		this.devices.forEach(function(accessory) {
			if (accessory.address == _address && accessory.thermostatService !== undefined) {
				if (_measure === 'MODE' && accessory.thermostatProfile) {
					accessory.updateOperatingMode(_level, throughCentral);
				}
				if (_measure == "AMBIENT") {
					accessory.ambient = _level;
					accessory.thermostatService.getCharacteristic(Characteristic.CurrentTemperature).updateValue(accessory.ambient);
				}
				if (_measure === 'BASE_SETPOINT') {
					accessory.updateBaseSetpoint(_level);
				}
				if (_measure === 'SETPOINT') {
					accessory.updateEffectiveSetpoint(_level);
				}
				if (_measure === 'LOCAL_OFFSET') {
					accessory.localOffset = _level;
				}
				if (_measure == "HEATING" && (!accessory.thermostatProfile || accessory.thermostatProfile.modes.includes('heat'))) {
					if (_level == true) {
						accessory.state = Characteristic.CurrentHeatingCoolingState.HEAT;
					} else {
						if (accessory.state != Characteristic.CurrentHeatingCoolingState.COOL)
							accessory.state = Characteristic.CurrentHeatingCoolingState.OFF;
					}
					accessory.thermostatService.getCharacteristic(Characteristic.CurrentHeatingCoolingState).updateValue(accessory.state);
					if (!accessory.thermostatProfile) {
						accessory.thermostatService.getCharacteristic(Characteristic.TargetHeatingCoolingState).updateValue(accessory.getTargetHeatingCoolingState());
					}
				}
				if (_measure == "COOLING" && (!accessory.thermostatProfile || accessory.thermostatProfile.modes.includes('cool'))) {
					if (_level == true) {
						accessory.state = Characteristic.CurrentHeatingCoolingState.COOL;
					} else {
						if (accessory.state != Characteristic.CurrentHeatingCoolingState.HEAT)
							accessory.state = Characteristic.CurrentHeatingCoolingState.OFF;
					}
					accessory.thermostatService.getCharacteristic(Characteristic.CurrentHeatingCoolingState).updateValue(accessory.state);
					if (!accessory.thermostatProfile) {
						accessory.thermostatService.getCharacteristic(Characteristic.TargetHeatingCoolingState).updateValue(accessory.getTargetHeatingCoolingState());
					}
				}
			}
		}.bind(this));		
	}

	onThermometer(_address,_measure,_level) {
		this.devices.forEach(function(accessory) {
			if (accessory.address == _address && accessory.thermometerService !== undefined) {
				if (_measure == "AMBIENT") {
					accessory.ambient = _level;
					accessory.thermometerService.getCharacteristic(Characteristic.CurrentTemperature).updateValue(accessory.ambient);
				}
			}
		}.bind(this));		
	}	

	accessories(callback) {
		this.log.debug("LegrandMyHome (accessories readed)");
		callback(this.devices);
	}	
}

class MHRelay {
	constructor(log, config) {
		this.config = config || {};
		this.mh = config.parent.controller;
		this.name = config.name;
		this.address = config.address;
		this.groups = config.groups || []; 		/* TODO */
		this.pul = false; 						/* TODO */
		this.displayName = config.name;
		this.UUID = UUIDGen.generate(sprintf("relay-%s",config.address));
		this.log = log;
		this.power = false;
		this.bri = 100;
		this.sat = 0;
		this.hue = 0;
		this.log.info(sprintf("LegrandMyHome::MHRelay create object: %s", this.address));
		this.mh.addLightBusDevice(this.address);
	}

	homeKitPower() {
		if (this.config.accessory === 'MHFan') {
			return this.power ? Characteristic.Active.ACTIVE : Characteristic.Active.INACTIVE;
		}
		return Boolean(this.power);
	}

	getServices() {
		var service = new Service.AccessoryInformation();
		service.setCharacteristic(Characteristic.Name, this.name)
			.setCharacteristic(Characteristic.Manufacturer, "Legrand MyHome")
			.setCharacteristic(Characteristic.Model, "Relay")
			.setCharacteristic(Characteristic.SerialNumber, "Address " + this.address);

		switch (this.config.accessory) {
			case 'MHRelayOutlet':
				this.relayService = new Service.Outlet(this.name);
				break;
			case 'MHSwitch':
				this.relayService = new Service.Switch(this.name);
				break;
			case 'MHFan':
				this.relayService = new Service.Fanv2(this.name);
				break;
			default:
				this.relayService = new Service.Lightbulb(this.name);
				break;
		}

		this.powerCharacteristic = this.relayService.getCharacteristic(
			this.config.accessory === 'MHFan' ? Characteristic.Active : Characteristic.On);
		this.powerCharacteristic
			.on('set', (level, callback) => {
				this.log.debug(sprintf("setPower %s = %s",this.address, level));
				this.power = (level > 0);
				if (this.power && this.bri == 0) {
					this.bri = 100;
				}

				/* Custom frame support */
				if (this.power && this.config.frame_on != null) {
					this.mh.send(this.config.frame_on);
				} else if (!this.power && this.config.frame_off != null) {
					this.mh.send(this.config.frame_off);
				} else {
					this.mh.relayCommand(this.address,this.power)
				}
				callback(null);
			})
			.on('get', (callback) => {
				this.log.debug(sprintf("getPower %s = %s",this.address, this.power));
				callback(null, this.homeKitPower());
			});
		return [service, this.relayService];
	}
}

class MHBlind {
	constructor(log, config) {
		this.config = config || {};
		this.mh = config.parent.controller;
		this.name = config.name;
		this.address = config.address;
		this.groups = config.groups || []; 		/* TODO */
		this.pul = false; 						/* TODO */
		this.displayName = config.name;
		this.time = config.time || 0;
		this.UUID = UUIDGen.generate(sprintf("blind-%s",config.address));
		this.log = log;
		
		this.runningStartTime = -1;
		this.runningDirection = Characteristic.PositionState.STOPPED;
		this.state = Characteristic.PositionState.STOPPED;
		this.currentPosition = 0;
		this.targetPosition = 0;
		this.startDelayMs = config.startDelayMs || 0; /* Start delay of the automation and MH relay */
		this.timeAdjust = config.timeAdjust || 5; /* Percent error, F411 is a bit buggy */
		this.log.info(sprintf("LegrandMyHome::MHBlind create object: %s", this.address));
	}

	evaluatePosition() {
		if (this.runningDirection == Characteristic.PositionState.STOPPED && this.currentPosition != Characteristic.PositionState.STOPPED) {
			this.runningStartTime = new Date();
			this.runningDirection = this.state;
			this.log.debug(sprintf("Starting position is %d", this.currentPosition))
		} else {
			if (this.runningDirection != Characteristic.PositionState.STOPPED && this.state == Characteristic.PositionState.STOPPED) {
				if (this.runningDirection == Characteristic.PositionState.INCREASING) {
					this.currentPosition = Math.min(100,this.currentPosition + (100 / (this.time*1000) * (((new Date())-this.runningStartTime+this.startDelayMs)*(1+this.timeAdjust/100))))
				} else {
					this.currentPosition = Math.max(0,this.currentPosition - (100 / (this.time*1000) * (((new Date())-this.runningStartTime+this.startDelayMs)*(1+this.timeAdjust/100))))
				}
				this.runningDirection = this.state;
				this.targetPosition = this.currentPosition;
				this.runningStartTime = -1;

				this.log.debug(sprintf("Ending position is %d", this.currentPosition))
			} else {
				/* Uhm... */
			}
		}
	}

	/* Calc the needed time to go from Max to Min */
	evaluateTravelTimeMs(from,to) {
		if (this.time == 0) return -1;
		return ((this.time*1000) / 100 * Math.abs(from-to));
	}

	getServices() {
		var service = new Service.AccessoryInformation();
		service.setCharacteristic(Characteristic.Name, this.name)
			.setCharacteristic(Characteristic.Manufacturer, "Legrand MyHome")
			.setCharacteristic(Characteristic.Model, "Blind")
			.setCharacteristic(Characteristic.SerialNumber, "Address " + this.address);

		this.windowCoveringService = new Service.WindowCovering(this.name);

		this.windowCoveringService.getCharacteristic(Characteristic.PositionState)
			.on('get', (callback) => {
				this.log.debug(sprintf("getPositionState %s = %s",this.address, this.state));
				callback(null, this.state);
			});

		this.windowCoveringService.getCharacteristic(Characteristic.CurrentPosition)
			.on('get', (callback) => {
				this.log.debug(sprintf("getCurrentPosition %s = %s",this.address, this.state));
				callback(null, this.currentPosition);
			});			

		this.windowCoveringService.getCharacteristic(Characteristic.TargetPosition)
			.on('set', (value, callback) => {
				this.targetPosition = value;
				var travelTimeMs = this.evaluateTravelTimeMs(this.currentPosition,this.targetPosition);
				if (value > this.currentPosition) {
					this.mh.simpleBlindCommand(this.address,1);
				} else {
					this.mh.simpleBlindCommand(this.address,2);
				}

				/* Use the calculated travel time only if the target isn't the complete Up or Complete Down */
				if (this.targetPosition > 0 && this.targetPosition < 100) {
					if (travelTimeMs > 0) {
						setTimeout(function() {
							this.mh.simpleBlindCommand(this.address,0);
						}.bind(this), travelTimeMs);
					}
				}
				callback(null);
			})
			.on('get', (callback) => {
				this.log.debug(sprintf("getTargetPosition %s = %s",this.address, this.state));
				callback(null, this.targetPosition);
			});

		return [service, this.windowCoveringService];
	}
}

class MHBlindAdvanced {
	constructor(log, config) {
		this.config = config || {};
		this.mh = config.parent.controller;
		this.name = config.name;
		this.address = config.address;
		this.groups = config.groups || []; 		/* TODO */
		this.pul = false; 						/* TODO */
		this.displayName = config.name;
		//this.time = config.time || 0;
		this.UUID = UUIDGen.generate(sprintf("blindplus-%s",config.address));
		this.log = log;
		
		this.state = Characteristic.PositionState.STOPPED;
		this.currentPosition = 0;
		this.targetPosition = 0;
		this.log.info(sprintf("LegrandMyHome::MHBlindAdvanced create object: %s", this.address));
	}

	getServices() {
		var service = new Service.AccessoryInformation();
		service.setCharacteristic(Characteristic.Name, this.name)
			.setCharacteristic(Characteristic.Manufacturer, "Legrand MyHome")
			.setCharacteristic(Characteristic.Model, "Advanced Blind")
			.setCharacteristic(Characteristic.SerialNumber, "Address " + this.address);

		this.windowCoveringPlusService = new Service.WindowCovering(this.name);

		this.windowCoveringPlusService.getCharacteristic(Characteristic.PositionState)
			.on('get', (callback) => {
				this.log.info(sprintf("getPositionState %s = %s",this.address, this.state));
				callback(null, this.state);
			});

		this.windowCoveringPlusService.getCharacteristic(Characteristic.CurrentPosition)
			.on('get', (callback) => {
				this.log.debug(sprintf("getCurrentPosition %s = %s",this.address, this.state));
				callback(null, this.currentPosition);
			});

		this.windowCoveringPlusService.getCharacteristic(Characteristic.TargetPosition)
			.on('set', (value, callback) => {
				this.targetPosition = value;
				if (this.targetPosition == this.currentPosition) {
					this.state = Characteristic.PositionState.STOPPED;
				} else if (this.targetPosition > this.currentPosition) {
					this.state = Characteristic.PositionState.INCREASING;
				} else {
					this.state = Characteristic.PositionState.DECREASING;
				}
				this.mh.advancedBlindCommand(this.address,this.targetPosition);
				this.windowCoveringPlusService.getCharacteristic(Characteristic.PositionState).updateValue(this.state);
				callback(null);
			})
			.on('get', (callback) => {
				this.log.debug(sprintf("getTargetPosition %s = %s",this.address, this.targetPosition));
				callback(null, this.targetPosition);
			});

		return [service, this.windowCoveringPlusService];
	}
}


// new object for scenario (or IR blaster) activation (credits to dendeps)
class MHScene {
	constructor(log, config) {
		this.config = config || {};
		this.mh = config.parent.controller;
		this.name = config.name;
		this.address = config.address;
		this.scene = config.scene;
		this.displayName = config.name;
		this.UUID = UUIDGen.generate(sprintf("scene-%s",config.address));
		this.log = log;
		
		this.value = 0;
		this.log.info(sprintf("LegrandMyHome::MHScene create object: %s", this.address));
	}

	getServices() {
		var services = [];
		var service = new Service.AccessoryInformation();
		service.setCharacteristic(Characteristic.Name, this.name)
			.setCharacteristic(Characteristic.Manufacturer, "Legrand MyHome")
			.setCharacteristic(Characteristic.Model, "Scene")
			.setCharacteristic(Characteristic.SerialNumber, "Address " + this.address + " scene " + this.scene);

			
		this.statelessSwitch = new Service.Switch(this.name);
		this.statelessSwitch.getCharacteristic(Characteristic.On)
			.on('set', (value,callback) => {
				if (value == true) {
					this.log.info(sprintf("sceneOn %s = scenario %s",this.address, this.scene));
					this.mh.sceneCommand(this.address,this.scene)

					/* Back to Off */
					var Timer = setTimeout(function() {
						this.statelessSwitch.getCharacteristic(Characteristic.On).setValue(false, undefined)
					}.bind(this), 500);
				}
				callback(null);
			})
			.on('get', (callback) => {
				this.log.info(sprintf("getStatus %s",this.address));
				callback(null,false);
			});
		return [service, this.statelessSwitch];				

	}	
}

class MHDimmer {
	constructor(log, config) {
		this.config = config || {};
		this.mh = config.parent.controller;
		this.name = config.name;
		this.address = config.address;
		this.groups = config.groups || []; 		/* TODO */
		this.pul = false; 						/* TODO */
		this.displayName = config.name;
		this.UUID = UUIDGen.generate(sprintf("dimmer-%s",config.address));
		this.log = log;
		
		this.power = false;
		this.bri = 100;
		this.sat = 0;
		this.hue = 0;
		this.log.info(sprintf("LegrandMyHome::MHRelay create object: %s", this.address));
	}

	getServices() {
		var service = new Service.AccessoryInformation();
		service.setCharacteristic(Characteristic.Name, this.name)
			.setCharacteristic(Characteristic.Manufacturer, "Legrand MyHome")
			.setCharacteristic(Characteristic.Model, "Dimmer")
			.setCharacteristic(Characteristic.SerialNumber, "Address " + this.address);

		this.lightBulbService = new Service.Lightbulb(this.name);

		this.lightBulbService.getCharacteristic(Characteristic.On)
			.on('set', (level, callback) => {
				this.log.debug(sprintf("setPower %s = %s",this.address, level));
				this.power = (level > 0);
				if (this.power && this.bri == 0) {
					this.bri = 100;
				}
				this.mh.relayCommand(this.address,this.power)
				callback(null);
			})
			.on('get', (callback) => {
				this.log.debug(sprintf("getPower %s = %s",this.address, this.power));
				callback(null, this.power);
			});

		this.lightBulbService.getCharacteristic(Characteristic.Brightness)
			.on('set', (level, callback) => {
				this.log.debug(sprintf("setBrightness %s = %d",this.address, level));
				this.bri = parseInt(level);
				this.power = (this.bri > 0);
				this.mh.dimmerCommand(this.address,this.bri)
				callback(null);
			})
			.on('get', (callback) => {
				this.log(sprintf("getBrightness %s = %d",this.address, this.bri));
				callback(null, this.bri);
			});			
		return [service, this.lightBulbService];
	}
}


class MHThermostat {
	constructor(log, config) {
		this.config = config || {};
		this.mh = config.parent.controller;
		this.name = config.name;
		this.address = config.address;
		this.displayName = config.name;
		this.UUID = UUIDGen.generate(sprintf("thermostat-%s",config.address));
		this.log = log;
		
		this.ambient = 0;
		this.setpoint = 20;
		this.apiPerms = config.parent.api.hap.Perms;
		if (config.thermostat !== undefined) {
			try {
				this.thermostatProfile = thermostatProfile(config.thermostat, this.address);
			} catch (error) {
				this.invalidThermostatProfile = true;
				this.log.warn(`Thermostat "${this.name}" has invalid settings and is read-only. ${error.message}`);
			}
		}
		if (this.thermostatProfile) {
			const { HEAT, COOL, OFF } = Characteristic.TargetHeatingCoolingState;
			this.homeKitModes = { heat: HEAT, cool: COOL, off: OFF };
			this.targetModes = this.thermostatProfile.modes.map(mode => this.homeKitModes[mode]);
			this.configuredMode = this.homeKitModes[this.thermostatProfile.initialMode];
		}
		this.state = Characteristic.TargetHeatingCoolingState.OFF;
		this.log.info(sprintf("LegrandMyHome::MHThermostat create object: %s", this.address));
	}

	updateSetpoint(value) {
		this.setpoint = value;
		this.thermostatService.getCharacteristic(Characteristic.TargetTemperature).updateValue(value);
		if (!this.thermostatProfile) {
			this.thermostatService.getCharacteristic(Characteristic.TargetHeatingCoolingState)
				.updateValue(this.getTargetHeatingCoolingState());
		}
	}

	updateBaseSetpoint(value) {
		this.confirmedSetpoint = value;
		if ((this.thermostatProfile?.setpointControl && this.thermostatProfile.topology === 'central-99') ||
			!this.hasEffectiveSetpoint || !this.thermostatProfile) {
			this.updateSetpoint(value);
		}
		if (this.pendingThermostatWrite?.manualConfirmed && this.pendingThermostatWrite.setpoint === value) {
			this.finishThermostatWrite();
		}
	}

	updateEffectiveSetpoint(value) {
		this.hasEffectiveSetpoint = true;
		if (!(this.thermostatProfile?.topology === 'central-99' && this.thermostatProfile.setpointControl)) {
			this.updateSetpoint(value);
		}
		if (this.pendingThermostatWrite?.direct && this.pendingThermostatWrite.setpoint === value) {
			this.finishThermostatWrite();
		}
	}

	updateOperatingMode(code, throughCentral) {
		const mode = modeFromReport(this.thermostatProfile, code, throughCentral);
		if (mode === undefined) return; // A report from a different addressing context.
		const value = this.homeKitModes[mode];
		const supported = this.targetModes.includes(value);
		const displayAntifreezeAsOff = code === 102 && this.thermostatProfile.antifreezeAsOff;
		// Keep the last compatible mode on the legacy read path for unmapped reports.
		if (!supported && !displayAntifreezeAsOff && this.thermostatProfile.legacySetpointControl) return;
		this.antifreezeDisplayedAsOff = displayAntifreezeAsOff;
		this.reportedMode = supported ? value : null;
		this.thermostatService.getCharacteristic(Characteristic.TargetHeatingCoolingState)
			.updateValue(this.getTargetHeatingCoolingState() ?? new Error('Unsupported or unknown thermostat mode'));

		const pending = this.pendingThermostatWrite;
		if (!pending) return;
		if (pending.setpoint === undefined) {
			if (pending.mode === mode) this.finishThermostatWrite();
	} else if (!pending.direct) {
			const manualConfirmed = code === (pending.mode === 'heat' ? 110 : 210);
			if (manualConfirmed && !pending.manualConfirmed) this.mh.getThermostatBaseSetpoint(this.address);
			pending.manualConfirmed = manualConfirmed;
		}
	}

	requestOperatingMode(value, callback) {
		if (this.pendingThermostatWrite) return callback(new Error('A thermostat change is already pending'));
		const mode = this.thermostatProfile.modes.find(mode => this.homeKitModes[mode] === value);
		if (mode && this.reportedMode === value) return callback(null);
		try {
			this.writeThermostat(modeCommand(this.thermostatProfile, mode, this.confirmedSetpoint), { mode }, callback);
		} catch (error) {
			callback(error);
		}
	}

	requestSetpoint(value, callback) {
		if (this.pendingThermostatWrite) return callback(new Error('A thermostat change is already pending'));
		const mode = ['heat', 'cool'].find(mode => this.homeKitModes[mode] === this.reportedMode);
		if (!mode) return callback(new Error('A confirmed heating or cooling mode is required to change the setpoint'));
		if (this.thermostatProfile.topology === 'standalone') {
			if (!Number.isFinite(this.localOffset)) return callback(new Error('Thermostat local offset unavailable'));
			if (this.hasEffectiveSetpoint && value === this.setpoint) return callback(null);
			try {
				const frame = directSetpointCommand(this.thermostatProfile.zone, value - this.localOffset);
				this.writeThermostat(frame, { direct: true, setpoint: value }, callback);
			} catch (error) {
				callback(error);
			}
			return;
		}
		if (value === this.confirmedSetpoint) return callback(null);
		try {
			const frame = manualSetpointCommand(this.thermostatProfile.zone, mode, value);
			this.writeThermostat(frame, { mode, setpoint: value }, callback);
		} catch (error) {
			callback(error);
		}
	}

	writeThermostat(frame, pending, callback) {
		if (!this.mh.sendThermostatMode(frame)) return callback(new Error('Gateway is disconnected or busy'));
		const timeout = setTimeout(() => this.finishThermostatWrite(new Error('Thermostat change was not confirmed')), 4000);
		this.pendingThermostatWrite = { ...pending, callback, timeout };
	}

	finishThermostatWrite(error = null) {
		const { callback, timeout } = this.pendingThermostatWrite;
		clearTimeout(timeout);
		this.pendingThermostatWrite = undefined;
		callback(error);
	}

	getTargetHeatingCoolingState() {
		if (this.thermostatProfile) {
			if (this.antifreezeDisplayedAsOff) return this.homeKitModes.off;
			return this.reportedMode === undefined ? this.configuredMode : this.reportedMode;
		}
		if (parseInt(this.setpoint,10) > parseInt(this.ambient,10)) {
			return Characteristic.TargetHeatingCoolingState.HEAT;
		} else if (parseInt(this.setpoint,10) < parseInt(this.ambient,10)) {
			return Characteristic.TargetHeatingCoolingState.COOL;
		}
		return Characteristic.TargetHeatingCoolingState.OFF;
	}

	getServices() {
		var service = new Service.AccessoryInformation();
		service.setCharacteristic(Characteristic.Name, this.name)
			.setCharacteristic(Characteristic.Manufacturer, "Legrand MyHome")
			.setCharacteristic(Characteristic.Model, "Thermostat")
			.setCharacteristic(Characteristic.SerialNumber, "Address " + this.address);

		this.thermostatService = new Service.Thermostat(this.name);
		this.thermostatService.getCharacteristic(Characteristic.CurrentTemperature).setProps({minValue: -50, minStep: 0.1, maxValue: 50})
			.on('get', (callback) => {
				this.log.debug(sprintf("getCurrentTemperature %s = %s",this.address, this.ambient));
				callback(null, this.ambient);
			});

		const currentMode = this.thermostatService.getCharacteristic(Characteristic.CurrentHeatingCoolingState)
			.on('get', (callback) => {
				this.log.debug(sprintf("getCurrentHeatingCoolingState %s = %s",this.address, this.state));
				callback(null, this.state);
			}).on('set', (value,callback) => {
				callback(null);
			});	

		const targetMode = this.thermostatService.getCharacteristic(Characteristic.TargetHeatingCoolingState)
			.on('get', (callback) => {
				const mode = this.getTargetHeatingCoolingState();
				if (mode == null) return callback(new Error('Thermostat mode unavailable'));
				callback(null, mode);
			});
		const targetTemperature = this.thermostatService.getCharacteristic(Characteristic.TargetTemperature)
			.setProps({minValue: this.thermostatProfile?.legacySetpointControl ? 5 : 15, minStep: 0.5, maxValue: 40})
			.on('get', (callback) => {
				if (this.thermostatProfile?.setpointControl && this.confirmedSetpoint === undefined &&
					(this.thermostatProfile.topology === 'central-99' || !this.hasEffectiveSetpoint)) {
					return callback(new Error('Thermostat setpoint unavailable'));
				}
				callback(null, this.setpoint);
			});

		if (this.thermostatProfile) {
			const { PAIRED_READ, PAIRED_WRITE, NOTIFY } = this.apiPerms;
			const perms = [PAIRED_READ, NOTIFY];
			const { OFF, HEAT, COOL } = Characteristic.CurrentHeatingCoolingState;
			const currentValues = [OFF];
			if (this.thermostatProfile.modes.includes('heat')) currentValues.push(HEAT);
			if (this.thermostatProfile.modes.includes('cool')) currentValues.push(COOL);
			currentMode.setProps({ minValue: OFF, maxValue: Math.max(...currentValues), validValues: currentValues });
			targetMode.setProps({
				minValue: Math.min(...this.targetModes),
				maxValue: Math.max(...this.targetModes),
				validValues: this.targetModes,
				perms: this.thermostatProfile.modeControl ? [...perms, PAIRED_WRITE] : perms,
			});
			if (this.thermostatProfile.modeControl) {
				targetMode.on('set', (value, callback) => this.requestOperatingMode(value, callback));
			}
			if (this.configuredMode !== undefined) targetMode.updateValue(this.configuredMode);
			if (this.thermostatProfile.setpointControl) {
				targetTemperature.setProps({minValue: 5, perms: [...perms, PAIRED_WRITE]});
				targetTemperature.on('set', (value, callback) => this.requestSetpoint(value, callback));
			} else if (!this.thermostatProfile.legacySetpointControl) {
				targetTemperature.setProps({perms});
			}
		} else if (this.invalidThermostatProfile) {
			const { PAIRED_READ, NOTIFY } = this.apiPerms;
			const perms = [PAIRED_READ, NOTIFY];
			targetMode.setProps({perms});
			targetTemperature.setProps({perms});
		} else {
			targetMode.on('set', (value, callback) => {
				this.state = value;
				callback(null);
			});
		}
		if (!this.invalidThermostatProfile && (!this.thermostatProfile || this.thermostatProfile.legacySetpointControl)) {
			targetTemperature.on('set', (value, callback) => {
				this.mh.setSetPoint(this.address, value);
				callback(null);
			});
		}

		this.thermostatService.getCharacteristic(Characteristic.TemperatureDisplayUnits)
			.on('set', (value,callback) => {
				callback(null);
			}).on('get', (callback) => {
				this.log.debug(sprintf("getTemperatureDisplayUnits %s = %s",this.address, this.ambient));
				callback(null, Characteristic.TemperatureDisplayUnits.CELSIUS);
			});

		return [service, this.thermostatService];
	}	
}

class MHThermometer {
	constructor(log, config) {
		this.config = config || {};
		this.mh = config.parent.controller;
		this.name = config.name;
		this.address = config.address;
		this.displayName = config.name;
		this.UUID = UUIDGen.generate(sprintf("thermometer-%s",config.address));
		this.log = log;
		
		this.ambient = -1;
		this.log.info(sprintf("LegrandMyHome::MHThermometer create object: %s", this.address));
	}

	getServices() {
		var service = new Service.AccessoryInformation();
		service.setCharacteristic(Characteristic.Name, this.name)
			.setCharacteristic(Characteristic.Manufacturer, "Legrand MyHome")
			.setCharacteristic(Characteristic.Model, "Thermometer")
			.setCharacteristic(Characteristic.SerialNumber, "Address " + this.address);

		this.thermometerService = new Service.TemperatureSensor(this.name);
		this.thermometerService.getCharacteristic(Characteristic.CurrentTemperature).setProps({minValue: -50, minStep: 0.1, maxValue: 50})
			.on('get', (callback) => {
				this.log.debug(sprintf("getCurrentTemperature %s = %s",this.address, this.ambient));
				callback(null, this.ambient);
			});

		return [service, this.thermometerService];
	}	
}

class MHContactSensor {
	constructor(log, config) {
		this.config = config || {};
		this.mh = config.parent.controller;
		this.name = config.name;
		this.address = config.address;
		this.displayName = config.name;
		this.UUID = UUIDGen.generate(sprintf("contactsensor-%s",config.address));
		this.log = log;
		
		this.state = false;
		this.log.info(sprintf("LegrandMyHome::MHContactSensor create object: %s", this.address));
	}

	getServices() {
		var service = new Service.AccessoryInformation();
		service.setCharacteristic(Characteristic.Name, this.name)
			.setCharacteristic(Characteristic.Manufacturer, "Legrand MyHome")
			.setCharacteristic(Characteristic.Model, "Contact Sensor")
			.setCharacteristic(Characteristic.SerialNumber, "Address " + this.address);

		this.contactSensorService = new Service.ContactSensor(this.name);
		this.contactSensorService.getCharacteristic(Characteristic.ContactSensorState)
			.on('get', (callback) => {
				this.log.debug(sprintf("getContactSensorState %s = %s",this.address, this.state));
				callback(null, this.state);
			});

		return [service, this.contactSensorService];
	}	
}

class MHPowerMeter {
	constructor(log, config) {
		this.config = config || {};
		this.mh = config.parent.controller;
		this.name = config.name;
		this.address = config.address;
		this.displayName = config.name;
		this.UUID = UUIDGen.generate(sprintf("powermeter-%s",config.address));
		this.log = log;
		
		this.value = 0;
		this.log.info(sprintf("LegrandMyHome::MHPowerMeter create object: %s", this.address));
	}

	getServices() {
		var service = new Service.AccessoryInformation();
		service.setCharacteristic(Characteristic.Name, this.name)
			.setCharacteristic(Characteristic.Manufacturer, "Legrand MyHome")
			.setCharacteristic(Characteristic.Model, "Power Meter")
			.setCharacteristic(Characteristic.SerialNumber, "Address " + this.address);

		this.powerMeterService = new LegrandMyHome.PowerMeterService(this.name);
		this.powerMeterService.getCharacteristic(LegrandMyHome.CurrentPowerConsumption)
			.on('get', (callback) => {
				this.log.info(sprintf("getConsumption %s = %s",this.address, this.state));
				callback(null, this.value);
			});
		return [service, this.powerMeterService];
	}	
}

class MHButton {
	constructor(log, config) {
		this.config = config || {};
		this.mh = config.parent.controller;
		this.name = config.name;
		this.address = config.address;
		this.displayName = config.name;
		this.UUID = UUIDGen.generate(sprintf("button-%s",config.address));
		this.log = log;
		
		this.value = 0;
		this.log.info(sprintf("LegrandMyHome::MHButton (CEN/CEN+) create object: %s", this.address));
	}

	getServices() {
		var service = new Service.AccessoryInformation();
		service.setCharacteristic(Characteristic.Name, this.name)
			.setCharacteristic(Characteristic.Manufacturer, "Legrand MyHome")
			.setCharacteristic(Characteristic.Model, "CEN/CEN+")
			.setCharacteristic(Characteristic.SerialNumber, "Address " + this.address);

		this.statelessSwitch = new Service.Switch(this.name);
		this.statelessSwitch.getCharacteristic(Characteristic.On)
			.on('set', (value,callback) => {
				this.log.info(sprintf("setOn %s = %s",this.address, value));
				callback(null);
			})
			.on('get', (callback) => {
				this.log.info(sprintf("getOn %s",this.address));
				callback(null,0);
			});
		return [service, this.statelessSwitch];
	}	
}
