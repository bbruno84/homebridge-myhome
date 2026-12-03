const topologies = new Set(['standalone', 'central-99', 'central-4']);
const supportedModes = new Set(['off', 'heat', 'cool']);
const legacyModes = {
    heat: ['off', 'heat'],
    cool: ['off', 'cool'],
    'heat-cool': ['off', 'heat', 'cool'],
};
const directModes = new Map([
    [0, 'cool'], [1, 'heat'],
    [103, 'off'], [203, 'off'], [303, 'off'],
]);
const centralModes = new Map([
    [103, 'off'], [203, 'off'], [303, 'off'],
    [110, 'heat'], [111, 'heat'], [210, 'cool'], [211, 'cool'],
]);

function thermostatProfile(settings, address) {
    if (!settings || !topologies.has(settings.profile)) {
        throw new Error('Thermostat profile must be standalone, central-99 or central-4');
    }
    const zone = Number(address);
    if (!/^\d{1,2}$/.test(String(address)) || zone < 1 || zone > 99) {
        throw new Error('Thermostat zone must be an integer from 1 to 99');
    }
    const modes = settings.modes ?? (Object.hasOwn(legacyModes, settings.mode) ? legacyModes[settings.mode] : undefined);
    if (!Array.isArray(modes) || !modes.length || new Set(modes).size !== modes.length ||
        modes.some(mode => !supportedModes.has(mode))) {
        throw new Error('Thermostat modes must be a non-empty list of distinct off, heat or cool values');
    }
    const modeControl = settings.modeControl ?? false;
    const setpointControl = settings.setpointControl ?? false;
    const legacySetpointControl = settings.legacySetpointControl ?? false;
    const antifreezeAsOff = settings.antifreezeAsOff ?? false;
    if (typeof modeControl !== 'boolean' || (modeControl && settings.profile !== 'central-99')) {
        throw new Error('WHO 4 mode writes can only be enabled for a central-99 zone');
    }
    if (typeof setpointControl !== 'boolean' || (setpointControl && settings.profile === 'central-4')) {
        throw new Error('WHO 4 setpoint writes require a standalone or central-99 zone');
    }
    if (typeof legacySetpointControl !== 'boolean' || (legacySetpointControl && settings.profile !== 'standalone')) {
        throw new Error('Legacy setpoint control can only be enabled for a standalone profile');
    }
    if (legacySetpointControl && setpointControl) throw new Error('Select one setpoint command path');
    if (typeof antifreezeAsOff !== 'boolean' || (antifreezeAsOff && !modes.includes('off'))) {
        throw new Error('antifreezeAsOff requires the off thermostat mode');
    }
    const initialMode = settings.modes === undefined && ['heat', 'cool'].includes(settings.mode)
        ? settings.mode : undefined;
    return { topology: settings.profile, zone, modes, initialMode, modeControl, setpointControl, legacySetpointControl, antifreezeAsOff };
}

function modeFromReport(profile, code, throughCentral) {
    if (throughCentral !== (profile.topology === 'central-99')) return undefined;
    return (throughCentral ? centralModes : directModes).get(code) ?? null;
}

function statusRequests(profile) {
    const { zone, topology } = profile;
    const requests = [`*#4*${zone}*0##`, `*#4*${zone}*12##`, `*#4*${zone}*19##`];
    if (profile.legacySetpointControl || (topology === 'standalone' && profile.setpointControl)) {
        requests.unshift(`*#4*${zone}##`);
    }
    if (topology === 'central-99') requests.push(`*#4*#${zone}##`);
    if (profile.modeControl || profile.setpointControl) requests.push(`*#4*${zone}*14##`);
    if (topology === 'standalone' && profile.setpointControl) requests.push(`*#4*${zone}*13##`);
    return requests.join('');
}

function modeCommand(profile, mode, setpoint) {
    if (!profile.modeControl || !profile.modes.includes(mode)) {
        throw new Error('Thermostat mode write unavailable for this zone');
    }
    if (mode === 'off') return `*4*303*#${profile.zone}##`;
    return manualSetpointCommand(profile.zone, mode, setpoint);
}

function manualSetpointCommand(zone, mode, setpoint) {
    return `*#4*#${zone}*#14*${encodeSetpoint(setpoint)}*${mode === 'heat' ? 1 : 2}##`;
}

function directSetpointCommand(zone, setpoint) {
    return `*#4*${zone}*#14*${encodeSetpoint(setpoint)}*3##`;
}

function encodeSetpoint(setpoint) {
    const tenths = setpoint * 10;
    if (!Number.isFinite(setpoint) || !Number.isInteger(tenths) || tenths % 5 || tenths < 50 || tenths > 400) {
        throw new Error('A setpoint from 5 to 40 °C in 0.5 °C steps is required');
    }
    return String(tenths).padStart(4, '0');
}

module.exports = { thermostatProfile, modeFromReport, statusRequests, modeCommand, manualSetpointCommand, directSetpointCommand };
