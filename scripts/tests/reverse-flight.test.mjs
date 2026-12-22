import assert from 'node:assert/strict';
import test from 'node:test';
import {
    readReverseFlightConfig,
    readReverseFlightStatus,
    writeReverseFlightConfig,
    motorMaskForThrottleMode,
    escNeutralPulse,
    escNeutralAuto,
    isRateMissing,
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

// MSP2_WING_REVERSE_FLIGHT_CONFIG as msp.c writes it: 21 bytes of settings, then the
// read-only neutral and motor count
const SETTINGS = [
    1,                  // payload version
    1, 40, 50, 90,      // mode bidirectional, deadband, hysteresis, reverse limit
    80, 0, 144, 1,      // motor time 80, time constant 400
    15, 20,             // fade, dwell
    30, 0, 16,          // vario crossover, vario fade
    1, 0, 2,            // gyro modes roll THRUST, pitch MOTION, yaw NONE
    5,                  // stick mask: roll, yaw
    0xbb, 0x05,         // esc_neutral 1467
    3,                  // motors 1 and 2 bidirectional
];
const CONFIG_REPLY = [...SETTINGS, 220, 5, 2];  // neutral 1500, two motors

test('no reply, a short one or another payload version hides the feature', () => {
    assert.equal(readReverseFlightConfig(reader([])), null);
    assert.equal(readReverseFlightConfig(reader(SETTINGS)), null);
    assert.equal(readReverseFlightConfig(reader([2, ...CONFIG_REPLY.slice(1)])), null);
    assert.equal(readReverseFlightStatus(reader([])), null);
});

test('config reply decodes in firmware order', () => {
    assert.deepEqual(readReverseFlightConfig(reader(CONFIG_REPLY)), {
        throttle_mode: THROTTLE_MODE_BIDIRECTIONAL,
        throttle_deadband: 40,
        throttle_reverse_hysteresis: 50,
        throttle_reverse_limit: 90,
        reverse_motor_time: 80,
        reverse_time_constant: 400,
        reverse_fade: 15,
        reverse_motor_dwell: 20,
        reverse_vario_crossover: 30,
        reverse_vario_fade: 16,
        reverse_gyro: [REVERSE_GYRO_THRUST, REVERSE_GYRO_MOTION, REVERSE_GYRO_NONE],
        reverse_stick: [true, false, true],
        esc_neutral: 1467,
        motor_bidir_mask: 3,
        throttle_neutral: 1500,
        motor_count: 2,
    });
});

test('set payload is the 21 bytes msp.c expects, version included', () => {
    assert.deepEqual(encode(readReverseFlightConfig(reader(CONFIG_REPLY))), SETTINGS);
});

test('a 4D model without a RATE mode is reported', () => {
    const config = { throttle_mode: THROTTLE_MODE_BIDIRECTIONAL };
    const boxes = [0, 59, 66];
    const mode = (id, start, end) => ({ id, auxChannelIndex: 0, range: { start, end } });
    const arm = mode(0, 1700, 2100);
    assert.equal(isRateMissing(config, boxes, [arm], []), true);
    assert.equal(isRateMissing(config, boxes, [arm, mode(66, 875, 2125)], []), false);
    // an empty range, unless the mode is linked to another one
    assert.equal(isRateMissing(config, boxes, [mode(66, 900, 900)], [{ linkedTo: 0 }]), true);
    assert.equal(isRateMissing(config, boxes, [mode(66, 900, 900)], [{ linkedTo: 6 }]), false);
    // not with normal throttle, without the config, or on firmware without the mode
    assert.equal(isRateMissing({ throttle_mode: THROTTLE_MODE_NORMAL }, boxes, [arm], []), false);
    assert.equal(isRateMissing(null, boxes, [arm], []), false);
    assert.equal(isRateMissing(config, [0, 59], [arm], []), false);
});

test('linking an axis to the thrust leaves NONE alone when unlinked', () => {
    const config = { reverse_gyro: [REVERSE_GYRO_MOTION, REVERSE_GYRO_MOTION, REVERSE_GYRO_NONE] };
    setThrustAxis(config, REVERSE_AXIS_ROLL, true);
    assert.equal(isThrustAxis(config, REVERSE_AXIS_ROLL), true);
    setThrustAxis(config, REVERSE_AXIS_ROLL, false);
    assert.equal(config.reverse_gyro[REVERSE_AXIS_ROLL], REVERSE_GYRO_MOTION);
    setThrustAxis(config, REVERSE_AXIS_YAW, false);
    assert.equal(config.reverse_gyro[REVERSE_AXIS_YAW], REVERSE_GYRO_NONE);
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

test('zero thrust pulse follows esc_neutral inside the motor range', () => {
    const motor = { minthrottle: 1000, maxthrottle: 2000 };
    assert.equal(escNeutralAuto(motor), 1500);
    assert.equal(escNeutralPulse(motor, { esc_neutral: 0 }), 1500);
    assert.equal(escNeutralPulse(motor, { esc_neutral: 1467 }), 1467);
    assert.equal(escNeutralPulse(motor, null), 1500);
    // outside the range the firmware falls back to the middle
    assert.equal(escNeutralPulse({ minthrottle: 1470, maxthrottle: 2000 }, { esc_neutral: 1467 }), 1735);
});
