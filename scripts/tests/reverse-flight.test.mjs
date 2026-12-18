import assert from 'node:assert/strict';
import test from 'node:test';
import {
    readReverseFlightConfig,
    readReverseFlightStatus,
    writeReverseFlightConfig,
    motorMaskForThrottleMode,
    escNeutralPulse,
    escNeutralAuto,
    coupledMaskFromGyro,
    isThrustAxis,
    setThrustAxis,
    THROTTLE_MODE_BIDIRECTIONAL,
    THROTTLE_MODE_NORMAL,
    REVERSE_GYRO_MOTION,
    REVERSE_GYRO_THRUST,
    REVERSE_GYRO_NONE,
    REVERSE_AXIS_ROLL,
    REVERSE_AXIS_YAW,
} from '../../src/js/ReverseFlight.js';

function reader(bytes) {
    let offset = 0;
    const next = () => bytes[offset++];
    return {
        byteLength: bytes.length,
        readU8: next,
        read8: () => (next() << 24) >> 24,
        readU16: () => next() | (next() << 8),
        read16: () => ((next() | (next() << 8)) << 16) >> 16,
    };
}
function encode(config) {
    const bytes = [];
    const buffer = {
        push8(value) { bytes.push(value & 0xff); return buffer; },
        push16(value) { bytes.push(value & 0xff, (value >> 8) & 0xff); return buffer; },
    };
    writeReverseFlightConfig(buffer, config);
    return bytes;
}

// MSP2_WING_REVERSE_FLIGHT_CONFIG as older firmware writes it (defaults, bidirectional,
// yaw coupled, neutral 1500, one motor bidirectional, one motor), without the
// vario settings and the per-axis gyro modes
const CONFIG_REPLY = [
    1,                  // payload version
    1, 40, 50, 100,     // mode, deadband, hysteresis, reverse limit
    80, 0, 144, 1,      // motor time 80, time constant 400
    100, 0,             // surface gain 100
    15, 0, 4,           // fade, dwell, coupled axes (yaw)
    220, 5,             // neutral 1500
    1, 1,               // motor mask, motor count
];

test('empty reply from older firmware hides the feature', () => {
    assert.equal(readReverseFlightConfig(reader([])), null);
    assert.equal(readReverseFlightStatus(reader([])), null);
});

test('config reply decodes in firmware order', () => {
    const config = readReverseFlightConfig(reader(CONFIG_REPLY));
    assert.deepEqual(config, {
        throttle_mode: THROTTLE_MODE_BIDIRECTIONAL,
        throttle_deadband: 40,
        throttle_reverse_hysteresis: 50,
        throttle_reverse_limit: 100,
        reverse_motor_time: 80,
        reverse_time_constant: 400,
        reverse_surface_gain: 100,
        reverse_fade: 15,
        reverse_motor_dwell: 0,
        throttle_neutral: 1500,
        motor_bidir_mask: 1,
        motor_count: 1,
        has_vario: false,
        reverse_vario_crossover: 30,
        reverse_vario_fade: 15,
        has_axis_modes: false,
        // the coupled axis (yaw) follows the thrust, the others the motion
        reverse_gyro: [REVERSE_GYRO_MOTION, REVERSE_GYRO_MOTION, REVERSE_GYRO_THRUST],
        reverse_stick: [false, false, false],
        has_esc_neutral: false,
        esc_neutral: 0,
    });
});

test('set payload is the 14 bytes msp.c expects', () => {
    const config = readReverseFlightConfig(reader(CONFIG_REPLY));
    const bytes = encode(config);
    assert.equal(bytes.length, 14);
    // the read without version, neutral and motor count
    assert.deepEqual(bytes, [...CONFIG_REPLY.slice(1, 14), 1]);
});

// The same with the vario settings (crossover 30, fade 15) and the per-axis gyro modes
// appended: roll and pitch THRUST, yaw NONE, stick reversed on roll and pitch. The
// coupled-axes byte is the derived THRUST mask (roll and pitch).
const DELTA_REPLY = [
    ...CONFIG_REPLY.slice(0, 13), 3, ...CONFIG_REPLY.slice(14),
    30, 0, 15,          // vario crossover, vario fade
    1, 1, 2,            // gyro modes roll, pitch, yaw
    3,                  // stick mask
];

test('older firmware with the vario settings writes the 14 bytes as before', () => {
    const config = readReverseFlightConfig(reader(DELTA_REPLY.slice(0, 21)));
    assert.equal(config.has_vario, true);
    assert.equal(config.has_axis_modes, false);
    assert.equal(config.reverse_vario_crossover, 30);
    assert.deepEqual(config.reverse_gyro, [REVERSE_GYRO_THRUST, REVERSE_GYRO_THRUST, REVERSE_GYRO_MOTION]);
    assert.equal(encode(config).length, 14);
});

test('per-axis gyro modes and stick mask decode', () => {
    const config = readReverseFlightConfig(reader(DELTA_REPLY));
    assert.equal(config.has_axis_modes, true);
    assert.deepEqual(config.reverse_gyro, [REVERSE_GYRO_THRUST, REVERSE_GYRO_THRUST, REVERSE_GYRO_NONE]);
    assert.deepEqual(config.reverse_stick, [true, true, false]);
});

test('set payload with per-axis modes is the 21 bytes msp.c expects', () => {
    const config = readReverseFlightConfig(reader(DELTA_REPLY));
    const bytes = encode(config);
    assert.equal(bytes.length, 21);
    // the 14-byte form (coupled byte derived from the modes), then vario, modes, stick mask
    assert.deepEqual(bytes, [...DELTA_REPLY.slice(1, 14), 1, ...DELTA_REPLY.slice(18)]);

    config.reverse_gyro = [REVERSE_GYRO_MOTION, REVERSE_GYRO_NONE, REVERSE_GYRO_THRUST];
    config.reverse_stick = [false, false, true];
    const changed = encode(config);
    assert.equal(changed[12], 4);       // derived coupled mask: yaw
    assert.deepEqual(changed.slice(17), [0, 2, 1, 4]);
});

test('linking an axis to the thrust leaves NONE alone when unlinked', () => {
    const config = { reverse_gyro: [REVERSE_GYRO_MOTION, REVERSE_GYRO_MOTION, REVERSE_GYRO_NONE] };
    setThrustAxis(config, REVERSE_AXIS_ROLL, true);
    assert.equal(isThrustAxis(config, REVERSE_AXIS_ROLL), true);
    setThrustAxis(config, REVERSE_AXIS_ROLL, false);
    assert.equal(config.reverse_gyro[REVERSE_AXIS_ROLL], REVERSE_GYRO_MOTION);
    setThrustAxis(config, REVERSE_AXIS_YAW, false);
    assert.equal(config.reverse_gyro[REVERSE_AXIS_YAW], REVERSE_GYRO_NONE);
    assert.equal(coupledMaskFromGyro([1, 0, 1]), 5);
});

test('status reply decodes signed values', () => {
    const s16 = (v) => [v & 0xff, (v >> 8) & 0xff];
    const status = readReverseFlightStatus(reader([
        1, 1, 5, 0xff, 0,     // version, enabled, state handover, direction -1, not in deadband
        ...s16(1138),         // throttle channel
        ...s16(-700), ...s16(-700), ...s16(250), ...s16(400),
        ...s16(1000), ...s16(0),
    ]));
    assert.equal(status.enabled, true);
    assert.equal(status.state, 5);
    assert.equal(status.direction, -1);
    assert.equal(status.stickInDeadband, false);
    assert.equal(status.throttleChannel, 1138);
    assert.equal(status.motorCommand, -0.7);
    assert.equal(status.thrustEstimate, 0.25);
    assert.equal(status.vectorFactor, 1);
    assert.equal(status.surfaceFactor, 0);
});

test('bidirectional throttle sets every motor bidirectional', () => {
    assert.equal(motorMaskForThrottleMode(THROTTLE_MODE_BIDIRECTIONAL, 1), 0b1);
    assert.equal(motorMaskForThrottleMode(THROTTLE_MODE_BIDIRECTIONAL, 2), 0b11);
    assert.equal(motorMaskForThrottleMode(THROTTLE_MODE_NORMAL, 2), 0);
});

test('ESC neutral is the middle of the motor range', () => {
    assert.equal(escNeutralPulse({ minthrottle: 1070, maxthrottle: 2000 }), 1535);
    assert.equal(escNeutralPulse({ minthrottle: 1000, maxthrottle: 2000 }), 1500);
});

// The per-axis reply with esc_neutral appended (1467 us)
const NEUTRAL_REPLY = [...DELTA_REPLY, 0xbb, 0x05];

test('esc_neutral decodes after the stick mask', () => {
    const config = readReverseFlightConfig(reader(NEUTRAL_REPLY));
    assert.equal(config.has_esc_neutral, true);
    assert.equal(config.esc_neutral, 1467);
    // firmware without it: auto
    const older = readReverseFlightConfig(reader(DELTA_REPLY));
    assert.equal(older.has_esc_neutral, false);
    assert.equal(older.esc_neutral, 0);
});

test('set payload with esc_neutral is the 23 bytes msp.c expects', () => {
    const config = readReverseFlightConfig(reader(NEUTRAL_REPLY));
    const bytes = encode(config);
    assert.equal(bytes.length, 23);
    assert.deepEqual(bytes.slice(21), [0xbb, 0x05]);
    config.esc_neutral = 0;
    assert.deepEqual(encode(config).slice(21), [0, 0]);
    // firmware without it still gets 21
    assert.equal(encode(readReverseFlightConfig(reader(DELTA_REPLY))).length, 21);
});

test('zero thrust pulse follows esc_neutral inside the motor range', () => {
    const motor = { minthrottle: 1000, maxthrottle: 2000 };
    assert.equal(escNeutralAuto(motor), 1500);
    assert.equal(escNeutralPulse(motor, { esc_neutral: 0 }), 1500);
    assert.equal(escNeutralPulse(motor, { esc_neutral: 1467 }), 1467);
    assert.equal(escNeutralPulse(motor, null), 1500);
    // outside the range the firmware falls back to the middle
    assert.equal(escNeutralPulse({ minthrottle: 1470, maxthrottle: 2000 }, { esc_neutral: 1467 }), 1735);
});
