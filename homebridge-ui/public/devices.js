/* global homebridge */
(async () => {
    const list = document.getElementById('device-list');
    const gateway = document.getElementById('gateway');
    const search = document.getElementById('search');
    const filter = document.getElementById('filter');
    const results = document.getElementById('results');
    const count = document.getElementById('device-count');
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    const [config, formSchema] = await Promise.all([
        homebridge.getPluginConfig(),
        homebridge.getPluginConfigSchema(),
    ]);
    const defaults = { platform: formSchema.pluginAlias, port: 20000, devices: [] };
    const blocks = config.length ? config : [defaults];
    const gatewaySchema = {
        type: 'object',
        properties: Object.fromEntries(Object.entries(formSchema.schema.properties).filter(([key]) => key !== 'devices')),
        required: ['ipaddress', 'port'],
    };
    const gatewayLayout = formSchema.layout.filter(field => field.key !== 'devices');
    const devicesSchema = formSchema.schema.properties.devices;
    const deviceTypes = new Map(devicesSchema.items.properties.accessory.oneOf.map(item => [item.enum[0], item.title]));
    const editorType = type => type === 'MHBlindAdvanced' ? 'MHBlind' : type;
    const editorTypeChoices = devicesSchema.items.properties.accessory.oneOf
        .filter(item => item.enum[0] !== 'MHBlindAdvanced')
        .map(item => item.enum[0] === 'MHBlind' ? { ...item, title: 'Blind' } : item);
    const editableDeviceProperties = {
        ...devicesSchema.items.properties,
        accessory: { ...devicesSchema.items.properties.accessory, oneOf: editorTypeChoices },
        blindPositionFeedback: {
            title: 'Position feedback',
            type: 'boolean',
            description: 'Enable for actuators that report their position. Changing this setting on an existing blind can change its identity in HomeKit.',
        },
    };
    const splitAddressTypes = ['MHRelay', 'MHOutlet', 'MHRelayOutlet', 'MHSwitch', 'MHFan', 'MHDimmer', 'MHBlind', 'MHBlindAdvanced'];
    const splitAddressCondition = `${JSON.stringify(splitAddressTypes)}.includes(model.accessory)`;
    const deviceEditorSchema = {
        ...devicesSchema.items,
        required: ['accessory', 'name'],
        properties: {
            ...editableDeviceProperties,
            addressA: { title: 'A', type: 'string', pattern: '^[0-9]+$', description: 'Area (Ambiente).' },
            addressPL: { title: 'PL', type: 'string', pattern: '^[0-9]+$', description: 'Light point (Punto Luce).' },
            addressBus: { title: 'Bus', type: 'string', pattern: '^[0-9]+$' },
        },
    };
    const fullDevicesLayout = formSchema.layout.find(section => section.key === 'devices');
    const blindFeedbackField = {
        key: 'devices[].blindPositionFeedback',
        condition: { functionBody: "return model.devices[arrayIndices[0]]?.accessory === 'MHBlind';" },
    };
    const fullDeviceFields = fullDevicesLayout.items.map(field => {
        if (field.key !== 'devices[].time') return field;
        return { ...field, condition: { functionBody: "return model.devices[arrayIndices[0]]?.accessory === 'MHBlind' && !model.devices[arrayIndices[0]]?.blindPositionFeedback;" } };
    });
    fullDeviceFields.splice(fullDeviceFields.indexOf('devices[].address') + 1, 0, blindFeedbackField);
    const fullEditorSchema = {
        ...formSchema.schema,
        properties: {
            ...formSchema.schema.properties,
            devices: { ...devicesSchema, items: { ...devicesSchema.items, properties: editableDeviceProperties } },
        },
    };
    const fullEditorLayout = formSchema.layout.map(field =>
        field === fullDevicesLayout ? { ...field, items: fullDeviceFields } : field);
    const deviceLayout = fullDeviceFields.filter(field => field.key !== 'devices[].timeAdjust')
        .map(field => {
            if (typeof field === 'string') return field.replace(/^devices\[\]\./, '');
            const converted = { ...field, key: field.key.replace(/^devices\[\]\./, '') };
            if (field.condition) {
                converted.condition = {
                    functionBody: field.condition.functionBody.replaceAll('model.devices[arrayIndices[0]]?', 'model'),
                };
            }
            return converted;
        });
    deviceLayout.splice(deviceLayout.indexOf('address'), 1,
        { key: 'address', condition: { functionBody: `return !${splitAddressCondition};` } },
        ...['addressA', 'addressPL', 'addressBus'].map(key => ({
            key,
            condition: { functionBody: `return ${splitAddressCondition};` },
        })));
    let selected = 0;
    let activeForm;

    const typeLabel = type => type === 'MHBlind' ? 'Blind' : deviceTypes.get(type) || type || 'Unknown type';
    const currentBlock = () => blocks[selected];
    const currentDevices = () => currentBlock().devices ?? [];
    const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

    function render() {
        const devices = currentDevices();
        const configured = blocks.some(block => block.ipaddress);
        document.getElementById('add-device').disabled = !configured;
        document.getElementById('add-gateway').hidden = !configured;
        const previousFilter = filter.value;
        const types = [...new Set(devices.map(device => editorType(device.accessory)))];
        types.sort((a, b) => collator.compare(typeLabel(a), typeLabel(b)));
        filter.replaceChildren(new Option('All types', ''), ...types.map(type => new Option(typeLabel(type), type)));
        if (types.includes(previousFilter)) filter.value = previousFilter;
        const query = normalize(search.value.trim());
        const visible = devices.map((device, index) => ({ device, index })).filter(({ device }) =>
            (!filter.value || filter.value === editorType(device.accessory)) &&
            [device.name, device.address].some(value => normalize(value).includes(query)));
        visible.sort((a, b) => collator.compare(a.device.name, b.device.name));
        count.textContent = visible.length + ' of ' + devices.length + ' devices';
        const rows = visible.map(({ device, index }) => {
            const row = document.createElement('button');
            row.className = 'list-group-item list-group-item-action d-flex flex-wrap justify-content-between gap-2';
            row.type = 'button';
            const name = document.createElement('span');
            name.className = 'fw-semibold text-start';
            name.textContent = device.name || 'Unnamed device';
            const details = document.createElement('small');
            details.className = 'text-body-secondary text-start';
            details.textContent = [typeLabel(device.accessory), device.address].filter(Boolean).join(' · ');
            row.append(name, details);
            row.addEventListener('click', () => editDevice(index));
            return row;
        });
        if (!rows.length) {
            const message = document.createElement('p');
            message.className = 'text-body-secondary';
            message.textContent = devices.length ? 'No devices match the search.' : 'No devices configured.';
            rows.push(message);
        }
        results.replaceChildren(...rows);
        homebridge.fixScrollHeight();
    }

    function refreshGateways() {
        gateway.replaceChildren(...blocks.map((block, index) =>
            new Option(block.name || block.ipaddress || 'New gateway', index)));
        gateway.value = selected;
        document.getElementById('gateway-field').hidden = blocks.length < 2;
    }

    function closeForm() {
        activeForm.end();
        activeForm = undefined;
        list.hidden = false;
        if (blocks.some(block => block.ipaddress)) homebridge.enableSaveButton();
        refreshGateways();
        render();
    }

    function edit(schema, fields, data, apply, index = selected) {
        homebridge.disableSaveButton();
        list.hidden = true;
        activeForm = homebridge.createForm({ schema, layout: fields }, structuredClone(data), 'Apply', 'Back');
        activeForm.onCancel(closeForm);
        activeForm.onSubmit(async updated => {
            try {
                const next = blocks.slice();
                next[index] = apply(updated);
                await homebridge.updatePluginConfig(next);
                blocks[index] = next[index];
                selected = index;
                closeForm();
            } catch (error) {
                homebridge.toast.error(error.message || 'Could not update the configuration.');
            }
        });
        homebridge.fixScrollHeight();
    }

    function editDevice(index) {
        const original = currentDevices()[index] ?? {};
        const editorData = { ...toEditorDevice(original), addressBus: '0' };
        if (splitAddressTypes.includes(original.accessory)) {
            const parts = /^(\d+)\/(\d+)\/(\d+)$/.exec(original.address);
            if (parts) [, editorData.addressBus, editorData.addressA, editorData.addressPL] = parts;
            delete editorData.address;
        }
        edit(deviceEditorSchema, deviceLayout, editorData, formData => {
            const { addressA, addressPL, addressBus, ...fields } = formData;
            const changes = fromEditorDevice(fields);
            if (splitAddressTypes.includes(changes.accessory)) {
                const parts = [addressBus, addressA, addressPL];
                if (!parts.every(part => typeof part === 'string' && /^\d+$/.test(part))) {
                    throw new Error('Enter numeric A, PL and Bus values for the MyHome address.');
                }
                changes.address = parts.join('/');
            }
            const devices = currentDevices().slice();
            const updated = { ...original, ...changes };
            // Form data omits cleared optional fields.
            for (const key of Object.keys(devicesSchema.items.properties)) {
                if (key === 'timeAdjust' || (key === 'time' && changes.accessory === 'MHBlindAdvanced')) continue;
                if (!Object.hasOwn(changes, key)) delete updated[key];
            }
            if (!updated.accessory || !updated.name?.trim() || !String(updated.address ?? '').trim()) {
                throw new Error('Enter the device type, name and MyHome address.');
            }
            devices[index] = updated;
            return { ...currentBlock(), devices };
        });
    }

    function toEditorDevice(device) {
        if (editorType(device.accessory) !== 'MHBlind') return device;
        return { ...device, accessory: 'MHBlind', blindPositionFeedback: device.accessory === 'MHBlindAdvanced' };
    }

    function fromEditorDevice(device) {
        const { blindPositionFeedback, ...stored } = device;
        if (stored.accessory === 'MHBlind' && blindPositionFeedback) stored.accessory = 'MHBlindAdvanced';
        return stored;
    }

    function editGateway(index) {
        const original = blocks[index] ?? defaults;
        edit(gatewaySchema, gatewayLayout, original, changes => {
            if (!changes.ipaddress?.trim() || !Number.isInteger(changes.port) || changes.port < 1 || changes.port > 65535) {
                throw new Error('Enter the gateway address and a valid OpenWebNet port.');
            }
            return { ...original, ...changes, ownpassword: changes.ownpassword ?? '' };
        }, index);
    }

    search.addEventListener('input', render);
    filter.addEventListener('change', render);
    gateway.addEventListener('change', () => {
        selected = Number(gateway.value);
        filter.value = '';
        render();
    });
    document.getElementById('add-device').addEventListener('click', () => editDevice(currentDevices().length));
    document.getElementById('gateway-settings').addEventListener('click', () => editGateway(selected));
    document.getElementById('add-gateway').addEventListener('click', () => editGateway(blocks.length));
    document.getElementById('full-settings').addEventListener('click', () => {
        const editorData = { ...currentBlock(), devices: currentDevices().map(toEditorDevice) };
        edit(fullEditorSchema, fullEditorLayout, editorData, changes => ({
            ...currentBlock(),
            ...changes,
            devices: (changes.devices ?? []).map(fromEditorDevice),
        }));
    });
    refreshGateways();
    render();
    if (!config.length) homebridge.disableSaveButton();
})().catch(error => {
    const message = document.getElementById('setup-error');
    message.textContent = error.message || 'Could not open the configuration.';
    message.hidden = false;
    document.getElementById('device-list').hidden = true;
});
