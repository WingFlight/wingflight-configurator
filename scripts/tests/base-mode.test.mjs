import assert from 'node:assert/strict';
import test from 'node:test';
import {
    baseModeWriteRefused,
    createBaseModeConfig,
    rateModeOffered,
    readBaseModeConfig,
    writeBaseModeConfig,
} from '../../src/js/BaseMode.js';

function decode(bytes, config = createBaseModeConfig()) {
    let offset = 0;
    const next = () => bytes[offset++];
    readBaseModeConfig({
        remaining: () => bytes.length - offset,
        readU8: next,
        readU16: () => next() | (next() << 8),
    }, config);
    return config;
}

function encode(config) {
    const bytes = [];
    const buffer = {
        push8(value) { bytes.push(value & 0xff); return buffer; },
        push16(value) { return buffer.push8(value).push8(value >> 8); },
    };
    writeBaseModeConfig(buffer, config);
    return bytes;
}

test('old and truncated replies do not enable base mode config', () => {
    for (const bytes of [[], [3], [4], [3, ...Array(10).fill(0)], [2, ...Array(11).fill(0)], [4, ...Array(9).fill(0)]]) {
        const config = decode(bytes);
        assert.equal(config.hasBaseMode, false);
        assert.deepEqual(encode(config), [41, 33, 30, 40, 40, 40, 0, 0, 0]);
    }
});

test('new reply (payload version 4) round-trips in firmware order', () => {
    const reply = [
        4,      // payload version
        60, 50, 40,
        50, 55, 60,
        10, 20, 30,
        (1 << 0) | (1 << 1),
    ];
    const config = decode(reply);
    assert.equal(config.hasBaseMode, true);
    assert.equal(config.payloadVersion, 4);
    assert.deepEqual(config.stick_throw, [60, 50, 40]);
    assert.deepEqual(config.gyro_authority, [50, 55, 60]);
    assert.deepEqual(config.iterm_stick_limit, [10, 20, 30]);
    assert.equal(config.rate_flown, true);
    assert.equal(config.rate_selected, true);
    assert.deepEqual(encode(config), reply.slice(1, 10));
});

test('legacy reply (payload version 3) is read and saved as DAMPED', () => {
    const reply = [
        3,      // payload version
        1,      // legacy rate_default, ignored on read and forced off on write
        60, 50, 40,
        50, 55, 60,
        10, 20, 30,
        (1 << 0) | (1 << 1),
    ];
    const config = decode(reply);
    assert.equal(config.hasBaseMode, true);
    assert.equal(config.payloadVersion, 3);
    assert.deepEqual(config.stick_throw, [60, 50, 40]);
    assert.deepEqual(config.gyro_authority, [50, 55, 60]);
    assert.deepEqual(config.iterm_stick_limit, [10, 20, 30]);
    assert.equal(config.rate_flown, true);
    assert.equal(config.rate_selected, true);
    assert.deepEqual(encode(config), [0, ...reply.slice(2, 11)]);
});

test('write sends the 9 settings without the version or status', () => {
    const config = createBaseModeConfig();
    assert.equal(encode(config).length, 9);
    assert.deepEqual(encode(config), [
        41, 33, 30,
        40, 40, 40,
        0, 0, 0,
    ]);
});

test('the DAMPED lock (payload version 5) round-trips as 13 bytes', () => {
    const reply = [5, 60, 50, 40, 50, 55, 60, 10, 20, 30, 0, 40, 25, 8, 15];
    const config = decode(reply);
    assert.equal(config.hasDampedLock, true);
    assert.equal(config.hasRateMode, false);
    assert.deepEqual(config.rate_mode, [true, true, true]);
    assert.deepEqual(encode(config), [...reply.slice(1, 10), 40, 25, 8, 15]);
});

test('a truncated version 5 reply does not enable base mode config', () => {
    assert.equal(decode([5, ...Array(13).fill(0)]).hasBaseMode, false);
});

test('the rate mode per axis round-trips after the DAMPED lock', () => {
    const reply = [5, 60, 50, 40, 50, 55, 60, 10, 20, 30, 0, 40, 25, 8, 15, 0b101];
    const config = decode(reply);
    assert.equal(config.hasBaseMode, true);
    assert.equal(config.hasRateMode, true);
    assert.deepEqual(config.rate_mode, [true, false, true]);
    assert.equal(config.hasDampedLock, true);
    assert.equal(config.damped_lock, 40);
    assert.deepEqual(encode(config), [...reply.slice(1, 10), 40, 25, 8, 15, 0b101]);
    config.rate_mode = [false, true, true];
    assert.equal(encode(config).at(-1), 0b110);
});

test('the stick rate per axis round-trips after the rate mode as 20 bytes', () => {
    const base = [5, 60, 50, 40, 50, 55, 60, 10, 20, 30, 0, 40, 25, 8, 15, 0b101];
    const reply = [...base, 800 & 0xff, 800 >> 8, 260 & 0xff, 260 >> 8, 0, 0];
    const config = decode(reply);
    assert.equal(config.hasStickRate, true);
    assert.deepEqual(config.damped_stick_rate, [800, 260, 0]);
    assert.deepEqual(encode(config), [...reply.slice(1, 10), ...reply.slice(11)]);
    assert.equal(encode(config).length, 20);
    // Firmware without it, also with a cut-off reply, gets the 14 bytes it knows
    for (const older of [base, reply.slice(0, -1)]) {
        decode(older, config);
        assert.equal(config.hasStickRate, false);
        assert.deepEqual(config.damped_stick_rate, [0, 0, 0]);
        assert.equal(encode(config).length, 14);
    }
});

test('firmware without the rate mode reads as RATE on every axis and gets 9 bytes', () => {
    const config = decode([5, 60, 50, 40, 50, 55, 60, 10, 20, 30, 0, 40, 25, 8, 15, 0b101]);
    decode([4, 60, 50, 40, 50, 55, 60, 10, 20, 30, 0], config);
    assert.equal(config.hasRateMode, false);
    assert.deepEqual(config.rate_mode, [true, true, true]);
    assert.equal(encode(config).length, 9);
});

test('only an error reply counts as a refused write', () => {
    assert.equal(baseModeWriteRefused(undefined), false);
    assert.equal(baseModeWriteRefused({ unsupported: false, crcError: false }), false);
    assert.equal(baseModeWriteRefused({ unsupported: true }), true);
    assert.equal(baseModeWriteRefused({ crcError: true }), true);
});

test('RATE is offered by its box name, and always by firmware without base modes', () => {
    const config = createBaseModeConfig();
    assert.equal(rateModeOffered(config, []), true);
    config.hasBaseMode = true;
    assert.equal(rateModeOffered(config, ['ARM', 'RATE']), true);
    assert.equal(rateModeOffered(config, ['ARM', 'MANUAL']), false);
    assert.equal(rateModeOffered(config, undefined), false);
});
