import assert from 'node:assert/strict';
import test from 'node:test';
import {
    baseModeWriteRefused,
    createBaseModeConfig,
    readBaseModeConfig,
    writeBaseModeConfig,
} from '../../src/js/BaseMode.js';

function decode(bytes, config = createBaseModeConfig()) {
    let offset = 0;
    const next = () => bytes[offset++];
    readBaseModeConfig({
        remaining: () => bytes.length - offset,
        readU8: next,
    }, config);
    return config;
}

function encode(config) {
    const bytes = [];
    const buffer = {
        push8(value) { bytes.push(value & 0xff); return buffer; },
    };
    writeBaseModeConfig(buffer, config);
    return bytes;
}

test('old and truncated replies do not enable base mode config', () => {
    for (const bytes of [[], [2], Array(14).fill(0), [1, ...Array(14).fill(0)], [3, ...Array(14).fill(0)]]) {
        const config = decode(bytes);
        assert.equal(config.hasBaseMode, false);
        assert.deepEqual(encode(config), [0, 41, 33, 30, 30, 30, 30, 40, 40, 40, 0, 0, 0]);
    }
});

test('new reply round-trips in firmware order', () => {
    const reply = [
        2,      // payload version
        1,      // rate_default
        60, 50, 40,
        25, 35, 45,
        50, 55, 60,
        10, 20, 30,
        (1 << 0) | (1 << 1),
    ];
    const config = decode(reply);
    assert.equal(config.hasBaseMode, true);
    assert.equal(config.rate_default, 1);
    assert.deepEqual(config.stick_throw, [60, 50, 40]);
    assert.deepEqual(config.throw_expo, [25, 35, 45]);
    assert.deepEqual(config.gyro_authority, [50, 55, 60]);
    assert.deepEqual(config.iterm_stick_limit, [10, 20, 30]);
    assert.equal(config.rate_flown, true);
    assert.equal(config.rate_selected, true);
    assert.deepEqual(encode(config), reply.slice(1, 14));
});

test('write sends the 13 settings without the version or status', () => {
    const config = createBaseModeConfig();
    assert.equal(encode(config).length, 13);
    assert.deepEqual(encode(config), [
        0,
        41, 33, 30,
        30, 30, 30,
        40, 40, 40,
        0, 0, 0,
    ]);
});

test('only an error reply counts as a refused write', () => {
    assert.equal(baseModeWriteRefused(undefined), false);
    assert.equal(baseModeWriteRefused({ unsupported: false, crcError: false }), false);
    assert.equal(baseModeWriteRefused({ unsupported: true }), true);
    assert.equal(baseModeWriteRefused({ crcError: true }), true);
});
