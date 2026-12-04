# MyHomePlugin
Legrand (BTicino) MyHome plugin for homebridge: https://github.com/nfarina/homebridge

Legrand MyHome (http://www.homesystems-legrandgroup.com/BtHomeSystems/home.action) is an Home Automation solution that can manage:
- lighting (standard on/off/dimmed lights)
- thermoregulation
- curtains, doors
- security systems

With this plugin, the support of a IP gateway installed in your plant and a configuration of all installed
systems (MyHome does not support the autodiscovery of the system) you can control it. You need to disable the OpenWebNet password-based
authentication from the IP of the device that runs homebridge (ie. Raspberry) or set the auhentication to HMAC;
HMAC authentication is supported by all recent IP gateways or older one with updated firmware (eg. F454 with v2 firmware).

# Installation (TBD)
Install plugin with npm install -g homebridge-myhome
Add platform within config.json of you homebridge instance:

    {
        "platforms": [{
            "platform": "MyHome Gateway",
            "ipaddress": "192.168.1.1",
            "password": "12345",
            "discovery": false,
            "devices": [
                    /*Static list of devices*/
                ]
            }],
        "bridge": {
            "username": "CC:22:3D:E3:CE:31",
            "name": "MyHome HomeBridge Adapter",
            "pin": "342-52-220",
            "port": 51826
        },
        "description": "My Fantastic Legrand MyHome System",
        "accessories": []
    }

Restart homebridge
Enjoy!

# Installation

Run as root:

    npm -g install homebridge-myhome-tng

Create your config.json file starting from the template (sample-config.json) and then:

    homebridge -U .

Sample log is:

    [1/14/2017, 12:11:29 AM] Plugin /usr/lib/nodejs does not have a package name that begins with 'homebridge-'.
    [1/14/2017, 12:11:29 AM] Loaded plugin: homebridge-myhome-tng
    [1/14/2017, 12:11:29 AM] Registering platform 'homebridge-myhome.LegrandMyHome'
    [1/14/2017, 12:11:29 AM] ---
    [1/14/2017, 12:11:29 AM] Loaded config.json with 0 accessories and 1 platforms.
    [1/14/2017, 12:11:29 AM] ---
    [1/14/2017, 12:11:29 AM] Loading 1 platforms...
    [1/14/2017, 12:11:29 AM] Initializing LegrandMyHome platform...
    [1/14/2017, 12:11:29 AM] LegrandMyHome: adds accessory
    [1/14/2017, 12:11:29 AM] LegrandMyHome::MHRelay create object: 0/1/5
    [1/14/2017, 12:11:29 AM] LegrandMyHome: adds accessory
    [1/14/2017, 12:11:29 AM] LegrandMyHome::MHRelay create object: 0/1/1
    [1/14/2017, 12:11:29 AM] LegrandMyHome: adds accessory
    [1/14/2017, 12:11:29 AM] LegrandMyHome::MHRelay create object: 0/1/4
    [1/14/2017, 12:11:29 AM] LegrandMyHome: adds accessory
    [1/14/2017, 12:11:29 AM] LegrandMyHome::MHRelay create object: 0/1/2
    [1/14/2017, 12:11:29 AM] LegrandMyHome: adds accessory
    [1/14/2017, 12:11:29 AM] LegrandMyHome::MHThermostat create object: 21
    [1/14/2017, 12:11:29 AM] LegrandMyHome: adds accessory
    [1/14/2017, 12:11:29 AM] LegrandMyHome for MyHome Gateway at 192.168.157.213:20000
    [1/14/2017, 12:11:29 AM] Initializing platform accessory 'Bathroom Light'...
    [1/14/2017, 12:11:29 AM] Initializing platform accessory 'Night hallway Light'...
    [1/14/2017, 12:11:29 AM] Initializing platform accessory 'Office'...
    [1/14/2017, 12:11:29 AM] Initializing platform accessory 'Master bedroom Central'...
    [1/14/2017, 12:11:29 AM] Initializing platform accessory 'Living Room Thermostat'...
    [1/14/2017, 12:11:29 AM] Loading 0 accessories...
    Scan this code with your HomeKit App on your iOS device to pair with Homebridge:

        ┌────────────┐
        │ 342-52-220 │
        └────────────┘

    [1/14/2017, 12:11:29 AM] Homebridge is running on port 51827.


## Configuration

In Homebridge UI, open **Plugins**, then **Plugin Config** for the MyHome fork.
Use **Gateway settings** for the gateway address, port and OpenWebNet password.
Search the device list by name or address and filter it by type. Select a row to
edit one device, or open **Full configuration** to manage the complete list.
**Apply** stages changes from an editor. **Save** writes them to the Homebridge
configuration. In the device editor, lights, outlets, switches, fans and blinds have separate
**A**, **PL** and **Bus** fields. New devices start with Bus set to 0 and A and PL
blank. The configuration stores these addresses as `Bus/A/PL`. Keep existing
accessory names and addresses to preserve their HomeKit identity.
The device editor groups both blind variants under **Blind**. Enable
**Position feedback** for an actuator that reports its actual position. The
editor saves the existing `MHBlind` or `MHBlindAdvanced` type. Changing the
type of an existing device can change its HomeKit identity.

For a thermostat, select its installation type and available modes. Leave the
installation type blank to keep the original behavior. The form also exposes
setpoint control, antifreeze display and legacy settings where applicable. A
thermostat with invalid settings remains visible in read-only mode and logs the
validation error. The JSON editor is still available for manual configuration.

Only the platforms section of the config.json file should be edited, the pair code and the port in bridge section can be ignored in most of the cases. A little sample:

    {
        "platforms": [{
            "platform": "LegrandMyHome",
            "ipaddress": "192.168.157.207",
            "port": 20000,
            "ownpassword": "12345",
            "discovery": false,
            "devices": [{
                "accessory": "MHRelay",
                "name": "Bathroom Light",
                "address": "0/1/5"
                },{
                "accessory": "MHRelay",
                "name": "Night hallway Light",
                "address": "0/1/1"
                },{
                "accessory": "MHRelay",
                "name": "Office",
                "address": "0/1/4"
                },{
                "accessory": "MHDimmer",
                "name": "Master bedroom Central",
                "address": "0/1/2"
                },{
                "accessory": "MHThermostat",
                "name": "Living Room Thermostat",
                "address": "21"
                },{
                "accessory": "MHThermostatExternal",
                "name": "External Thermo Sensor",
                "address": "1"
                }]
            }],
        "bridge": {
            "username": "CC:22:3D:E3:CE:31",
            "name": "MyHome HomeBridge Adapter",
            "pin": "342-52-220",
            "port": 51827
        },
        "description": "My MyHome Home System",
        "accessories": [
        ]
    }

The first part of the config file contains details about the MyHome Gateway used to interface the IP network with the plant:

        "platforms": [{
            "platform": "LegrandMyHome",
            "ipaddress": "192.168.157.207",
            "port": 20000,
            "ownpassword": "12345",
            "discovery": false,
            "devices": [{

You need to change:
- ipaddress: put the IP address or name of the MyHome Gateway (eg. F454 or MH201, I'm not so updated about all gateways that BTicino-Legrand releases after 2015); the IP should be static but in the future I can implement a UPNP dicovery because all gateways supports that method
- port: should be 20000 and keep this value
- ownpassword: the OpenWebNet password, default is 12345 but everyone will suggest to you to change it with another password (4 to 9 digits), but you will keep the default one, I know...
- discovery: boolean value, not supported but in the future allows the gateway to discover the plant and detect most of devices
- devices: list of installed devices

The devices section contains the list of devices that will be managed. All devices contains three standard properties:

- accessory: the technical name of the device, should be one of the names listed in this document
- name: mnemonic name, will be displayed by iOS HomeKit application
- address: the MyHome address, usually in B/A/PL format for lights and curtaints or single/double digits for other devices. B stands for BUS (usually 0), A and PL is the name of the addressing object used by BTicino and stands for Ambient and Light Point (Punto Luce in the original italian version)

## Supported devices

* MHRelay: Standard (Lighting) Relay (eg. F411), address is B/A/PL (eg. 0/1/10)
  * this device supports the definition of a custom frame for on and off command, so you can specify frame\_on and/or frame\_off:

            {
            "accessory": "MHRelay",
            "name": "Bathroom Light",
            "address": "0/1/5",
            "frame_on": "*1*1*14##",
            "frame_off": "*1*0*14##"
            }

    to use a Group, CEN, CEN+ or other command to turn on and off that load, using the _address_ load for the status monitor. Remember that HomeKit will think that the load has changed the status after the command even if is not true.


* MHScene: Scene (F420) or IRBlaster, address is N, Scene is scenario number (thanks to dendeps) - NOT TESTED
* MHDimmer: Lighting Dimmer (eg. F427, F413N), address is B/A/PL (eg. 0/1/10)
* MHThermostat: Standard Thermostat controlled by a 99-Zones Central Station (code 3550), address is the Zone Identifier (1-99)
* MHExternalThermometer: External Probe controlled by a 99-Zones Central Station (code 3550), address is the Zone Identifier (1-9)
* MHRelayOutlet (Outlet): On/off relay exposed as a HomeKit outlet. Uses a B/A/PL address and supports the same custom frames as MHRelay.
* MHSwitch (Switch): One on/off relay exposed as a HomeKit switch. Uses a B/A/PL address and supports the same custom frames as MHRelay.
* MHFan (Fan): One on/off relay exposed as a HomeKit Fanv2. Uses `Active` for power and a B/A/PL address. Supports the same custom frames as MHRelay.
* MHOutlet (Light relay, legacy): Existing configuration identifier for a relay exposed as a HomeKit light.
* MHBlind: Standard automation relay with fully open and fully closed commands, using a B/A/PL address. The optional `time` is the duration of a full movement in seconds. Without position feedback, the plugin infers the last endpoint from motion reports and that duration, when configured.
* MHBlindAdvanced: Advanced version of standard Blind (eg. F401 that manages internally the current position), address is B/A/PL (eg. 0/1/10)
* MHContactSensor: Dry Contact sensor (eg. 3477 or some burgalarm sensors), address range is 1-201
* MHPowerMeter: (WILL BE SUPPORTED)
* MHAlarm: (WILL BE SUPPORTED)

## Tested devices
- F454v1 and MH201 as IP Gateway
- F411/2 as MHRelay, MHOutlet and MHCurtain
- F401 as MHBlindAdvanced
- F416U1 as MHDimmer
- 3455 as MHExternalThermometer
- 3477 as MHContactSensor

## Known Bug List

- Groups are not managed

# TODOS

- Reconnection and infinite retry
- Semi-auto discovery and/or read a plant configuration from MyHomeSuite configuration file
- Re-order the code
- IP Gateway discovery
- Group and General Command support

# Disclaimer

I'm furnishing this software "as is". I do not provide any warranty of the item whatsoever, whether express, implied, or statutory, including, but not limited to, any warranty of merchantability or fitness for a particular purpose or any warranty that the contents of the item will be error-free.
The development of this module is not supported by Legrand, BTicino or Apple. These vendors and me are not responsible for direct, indirect, incidental or consequential damages resulting from any defect, error or failure to perform.

## Maintained fork

This fork uses the distinct package name `homebridge-myhome-bbruno84`. It retains
the `LegrandMyHome` platform, legacy platform registration alias, accessory UUID
generation, and the Raspberry Pi correction that recognizes `MHRelayOutlet`.

The package is marked `private: true`. Homebridge UI 4.41.0 consequently skips
npm update checks and marks the plugin as a non-public package. Updates to this
fork are installed from GitHub using an explicitly reviewed full commit SHA.

```sh
sudo npm install -g 'git+https://github.com/bbruno84/homebridge-myhome.git#<full-commit-sha>'
```

The initial rename migration uses a verified GitHub archive and retains the
installed runtime dependencies. With Homebridge stopped, the previous package is
moved outside the plugin discovery directory and the renamed fork is installed.
Only one MyHome plugin must be installed at a time.

Before deployment, back up Homebridge storage and the complete installed plugin.
Preserve `config.json`, bridge identity, `persist`, and `accessories`. Verify the
configured accessories, HomeKit paired clients and identifier cache after restart.
Restore the old plugin with Homebridge stopped if rollback is needed.

### Homebridge 2 compatibility (0.0.22)

Gateway status events now update characteristic values directly with the HAP
`updateValue` API. These updates notify HomeKit without invoking command setters.
The legacy `getValue` calls are removed, including the advanced-blind write path.
Dimmer brightness and moving blind positions are also published explicitly.
Custom consumption types use HAP classes and current enums with their existing
UUIDs. The enabled accessory types and the legacy thermostat mode calculation
are unchanged.

The supported runtime ranges are Node.js 22.12+ (22.x) or 24.x, with Homebridge
1.11.4+ (1.x) or 2.x. The compatibility matrix was tested on Node.js 22.23.5 and
24.23.0 with Homebridge 1.11.4 and 2.5.1. Upgrade older runtime installations
before installing this release.

Run the regression suite locally using a supported Node version:

```sh
npm install --ignore-scripts --package-lock=false
npm test
```

The tests load both pinned Homebridge versions, simulate gateway traffic, and
check status notifications, command completion, protocol frames, optional sensors
and custom HAP types. TCP/UDP connections and HomeKit publication are blocked.
All fixtures in this repository are synthetic. A separate private migration lab
checks the existing 38 accessories, accessory/service/characteristic identifiers,
and paired-client data from an offline backup. This does not replace a final
end-to-end test on Raspberry Pi OS with Apple Home and the physical gateway.

### WHO 4 thermostat configuration

Configure the topology and HomeKit modes in each existing `MHThermostat`
device. Keep the original name and address to preserve its HomeKit identity.

```json
{
  "accessory": "MHThermostat",
  "name": "Example thermostat",
  "address": "7",
  "thermostat": { "profile": "standalone", "modes": ["heat", "off"] }
}
```

| Profile | Status reads | Optional mode writes |
| --- | --- | --- |
| `standalone` | Direct zone dimensions 0, 12 and 19. Mode reports from the direct zone. | Read-only. |
| `central-99` | Direct zone dimensions 0, 12 and 19, plus the mode read at `#Z`. Mode reports use `#Z`. With writes enabled, also reads the base setpoint (dimension 14). | With `"modeControl": true`, OFF uses WHAT 303. Heat or cool use dimension 14 with the last confirmed base setpoint and M 1 or 2. |
| `central-4` | Direct dimensions 0, 12 and 19 and direct mode reports for an individual zone. | Read-only. The central panel itself is not a zone control. |

Select any nonempty subset of `off`, `heat` and `cool` in `modes`.
A mode request with writes enabled requires both gateway sessions to be ready and
a matching mode report for the zone. If the gateway is busy or disconnected
the write is rejected rather than queued.

Set `"setpointControl": true` on a `central-99` zone to allow changing the
base setpoint from HomeKit (5–40 °C in 0.5 °C steps). This setting is independent
of `modeControl`. WHO 4 applies the setpoint in manual operation, using the
reported heating or cooling mode. The plugin requires a matching manual-mode
report and reads back the base setpoint before confirming the change. Setpoint
writes are disabled by default and unavailable on `central-4`.

For `standalone`, `"setpointControl": true` enables the direct zone setpoint
command. With a confirmed heating or cooling mode and a known local offset,
the plugin writes the setpoint adjusted for that offset and waits for the
effective setpoint from the zone before confirming. The two setpoint control
options are mutually exclusive.

For an existing installation migrating to `standalone`, set
`"legacySetpointControl": true` only if you want to retain the older plugin's
setpoint command. This keeps the previous write behavior and status request.
It uses the legacy command path without gateway confirmation. Using
`"mode": "heat"` or `"mode": "cool"` displays that configured season until a
zone mode report arrives.

WHO 4 reports manual and programmed operation within a season as that season
in HomeKit. Codes 102, 202 and 302 are protection states, distinct from OFF.
To show heating antifreeze (WHO 4 code 102) as Off in HomeKit, set
`"antifreezeAsOff": true` on a zone whose modes include `off`. The setting is
off by default. It affects the displayed target mode only. Actual heating
activity and setpoint are still reported, and a HomeKit Off command still
requires a WHO 4 Off confirmation if mode writes are enabled.
The program command 311 does not enable automatic heating/cooling changeover.
HomeKit Auto is not offered by these profiles.

Devices without a `thermostat` object keep the legacy behavior. Earlier
`thermostat.mode` values (`heat`, `cool`, `heat-cool`) are still accepted for
compatibility. New entries should use `modes`; these wait for an actual mode
report before presenting a status. Configure these fields from **Plugin Config**
or the Homebridge JSON editor.

[Official Legrand WHO 4 specification](https://developer.legrand.com/uploads/2019/12/WHO_4.pdf)
