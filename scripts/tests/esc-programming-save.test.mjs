import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {
    buildManufacturerPayload,
    parseManufacturerBuffer,
} from '../../src/tabs/esc_programming/engine.js';
import scorpion from '../../src/tabs/esc_programming/manufacturers/scorpion.js';

const read = (path) => readFileSync(new URL(`../../src/${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

test('a Scorpion save sends the whole block and changes only the edited setting', () => {
    // signature, command and the lengths in the firmware's tribParamAddrLen[]; it refuses less
    const FIRMWARE_LENGTH = 2 + 0x20 + 0x08 + 0x0e + 0x04 + 0x02 + 0x06 + 0x08 + 0x08;
    const raw = Uint8Array.from(scorpion.simResponse);
    assert.equal(raw.length, FIRMWARE_LENGTH);

    const { display } = parseManufacturerBuffer(scorpion, raw);
    const payload = buildManufacturerPayload(scorpion, { ...display, rotation: 'CCW' }, raw);

    const expected = Uint8Array.from(raw);
    expected[1] = 0; // esc_command
    expected[38] = 0; // rotation
    assert.deepEqual(payload, expected);
});

// The real onSave() and onRevert() with the MSP layer stubbed (state.svelte.js itself needs
// the Svelte compiler and browser-only modules)
const methods = ['async onSave', 'onRevert'].map((name) => {
    const match = read('tabs/esc_programming/state.svelte.js').match(new RegExp(`^ {4}${name}\\(\\) \\{[^]*?\\n {4}\\}`, 'm'));
    assert.ok(match, name);
    return match[0];
});

function setup(reply) {
    const log = [];
    const $state = { snapshot: (value) => ({ ...value }) };
    const context = {
        $state, buildManufacturerPayload,
        MSPCodes: { MSP_SET_ESC_PARAMETERS: 218 },
        MSP: { promise: async () => reply },
        GUI: { log: (message) => log.push(message) },
        i18n: { getMessage: (key) => key },
        runPostSaveCycle: async () => log.push('post-save cycle'),
    };
    const state = vm.runInNewContext(`({ ${methods.join(',\n')} })`, context);
    const rawBuffer = Uint8Array.from(scorpion.simResponse);
    const { display } = parseManufacturerBuffer(scorpion, rawBuffer);
    Object.assign(state, {
        manufacturer: scorpion, rawBuffer, saveFailed: false,
        initialValues: { ...display }, values: { ...display, rotation: 'CCW' },
    });
    return { state, log, rawBuffer };
}

test('an accepted ESC save becomes the new baseline', async () => {
    const { state, log } = setup({ unsupported: 0, crcError: false });
    state.saveFailed = true; // from an earlier try
    assert.equal(await state.onSave(), true);
    assert.equal(state.saveFailed, false);
    assert.equal(state.initialValues.rotation, 'CCW');
    assert.deepEqual(log, []);
});

for (const [name, reply] of [
    ['refused', { unsupported: 1, crcError: false }],
    ['corrupted', { unsupported: 0, crcError: true }],
    ['missing', undefined],
]) {
    test(`an ESC save with a ${name} reply keeps the edits and reports it`, async () => {
        const { state, log, rawBuffer } = setup(reply);
        state.manufacturer = { ...scorpion, group: 'bridged' };
        assert.equal(await state.onSave(), false);
        assert.equal(state.saveFailed, true);
        assert.equal(state.initialValues.rotation, 'CW');
        assert.equal(state.rawBuffer, rawBuffer);
        assert.deepEqual(log, ['escProgrammingSaveFailed']); // and no post-save cycle
    });
}

test('reverting after a refused ESC save clears the error with the edits', async () => {
    const { state } = setup({ unsupported: 1, crcError: false });
    await state.onSave();
    state.onRevert();
    assert.equal(state.values.rotation, 'CW');
    assert.equal(state.saveFailed, false);
});

test('saving on the way out only leaves the tab when the save was accepted', async () => {
    const save = read('js/tabs/esc_programming.js').match(/^ {2}save\(callback\) \{[^]*?\n {2}\}/m);
    assert.ok(save, 'save');
    for (const saved of [true, false]) {
        const tab = vm.runInNewContext(`({ ${save[0]} })`);
        tab.svelteComponent = { onSave: async () => saved };
        let left = false;
        tab.save(() => { left = true; });
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(left, saved);
    }
});
