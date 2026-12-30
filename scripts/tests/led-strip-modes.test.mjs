import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LED_AUX_CHANNEL, LED_SPECIAL, MODE_OPTIONS } from '../../src/tabs/led_strip/constants.js';

// The firmware's ledModeIndex_e (io/ledstrip.h)
const FIRMWARE_MODES = ['ORIENTATION', 'HORIZON', 'ANGLE', 'RESCUE', 'SPECIAL', 'AUX_CHANNEL'];

test('LED modes are numbered like the firmware', () => {
    assert.deepEqual(MODE_OPTIONS.map(({ value }) => FIRMWARE_MODES[value]), ['ORIENTATION', 'ANGLE']);
    assert.equal(FIRMWARE_MODES[LED_SPECIAL], 'SPECIAL');
    assert.equal(FIRMWARE_MODES[LED_AUX_CHANNEL], 'AUX_CHANNEL');
});

test('the LED Strip tab reads and writes the mode colors with these numbers', () => {
    const source = (name) => readFileSync(new URL(`../../src/tabs/led_strip/${name}`, import.meta.url), 'utf8');

    const slots = [...source('ModeColors.svelte').matchAll(/\((\w+), slot\.direction\)/g)].map((m) => m[1]);
    assert.deepEqual(slots, ['LED_SPECIAL', 'LED_SPECIAL', 'LED_SPECIAL']);

    const aux = [...source('Controls.svelte').matchAll(/m\.mode === (\w+)/g)].map((m) => m[1]);
    assert.deepEqual(aux, ['LED_AUX_CHANNEL', 'LED_AUX_CHANNEL']);
});
