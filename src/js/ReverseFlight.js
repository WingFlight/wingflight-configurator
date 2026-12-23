// Bidirectional (4D) throttle and reverse flight: wingflight-firmware
// pg/reverse_flight.h and flight/reverse_flight.c. With throttle_mode
// BIDIRECTIONAL the throttle is neutral at mid stick, forward above and reverse
// below, and the firmware flips the stabilisation when the aircraft reverses.

export const THROTTLE_MODE_NORMAL = 0;
export const THROTTLE_MODE_BIDIRECTIONAL = 1;

// reverseFlightState_e, for the live status
export const REVERSE_FLIGHT_STATES = [
  "off",
  "disarmed",
  "ground",
  "motorStopped",
  "forward",
  "handover",
  "reverse",
];

// Per-axis gyro reversal (reverse_roll_gyro, reverse_pitch_gyro, reverse_yaw_gyro):
// when the effect of that axis' actuator reverses.
//   MOTION: when the aircraft moves backwards (a surface in the free airflow)
//   THRUST: with the estimated thrust, handing over to MOTION as the thrust fades
//           (a surface in the prop wash, or one servo moving a surface and the gimbal)
//   NONE:   never, fading in with the thrust (differential thrust yaw)
export const REVERSE_GYRO_MOTION = 0;
export const REVERSE_GYRO_THRUST = 1;
export const REVERSE_GYRO_NONE = 2;
export const REVERSE_GYRO_MODES = ["motion", "thrust", "none"];

// Axis indices of reverse_gyro / reverse_stick, the same as the firmware's FD_ROLL..FD_YAW
export const REVERSE_AXIS_ROLL = 0;
export const REVERSE_AXIS_PITCH = 1;
export const REVERSE_AXIS_YAW = 2;
export const REVERSE_AXES = ["roll", "pitch", "yaw"];

// esc_neutral: the pulse (us) a bidirectional PWM/OneShot ESC gets for zero thrust,
// also while disarmed, which is when a 3D ESC initialises. 0 is the middle of
// min_throttle..max_throttle. The firmware takes 0..2000 and falls back to the middle
// for a value outside the motor range; the Configurator offers the range ESCs use.
export const ESC_NEUTRAL_AUTO = 0;
export const ESC_NEUTRAL_MIN = 1400;
export const ESC_NEUTRAL_MAX = 1600;

// Throttle protocols (names as in the Motors tab) that send zero thrust as a pulse
// width, so esc_neutral applies. DShot sends it as a command; SRXL2 has its own path.
export const ESC_NEUTRAL_PROTOCOLS = [
  "PWM",
  "ONESHOT125",
  "ONESHOT42",
  "MULTISHOT",
  "CASTLE",
];

// pg/reverse_flight.c defaults
export const REVERSE_FLIGHT_DEFAULTS = {
  throttle_mode: THROTTLE_MODE_NORMAL,
  throttle_deadband: 40,
  throttle_reverse_hysteresis: 50,
  throttle_reverse_limit: 100,
  reverse_motor_time: 80,
  reverse_time_constant: 400,
  reverse_fade: 15,
  reverse_motor_dwell: 0,
  reverse_vario_crossover: 30,
  reverse_vario_fade: 15,
  // [roll, pitch, yaw]: REVERSE_GYRO_* and stick reversal on/off
  reverse_gyro: [REVERSE_GYRO_MOTION, REVERSE_GYRO_MOTION, REVERSE_GYRO_MOTION],
  reverse_stick: [false, false, false],
  esc_neutral: ESC_NEUTRAL_AUTO,
};

// Permanent ID of the RATE mode (wingflight-firmware msp/msp_box.c)
export const RATE_MODE_ID = 66;

// True when a 4D model has no RATE mode set up. In the DAMPED base mode the gyro only
// damps, so nothing holds the attitude while the thrust is reversed. A mode counts as
// set up with a range of its own or a link to another mode (Modes tab). `boxIds` are
// the modes the firmware offers.
export function isRateMissing(config, boxIds, ranges, rangesExtra) {
  if (
    config?.throttle_mode !== THROTTLE_MODE_BIDIRECTIONAL ||
    !boxIds?.includes(RATE_MODE_ID)
  ) {
    return false;
  }
  return !(ranges ?? []).some(
    (r, i) =>
      r.id === RATE_MODE_ID &&
      (r.range.start < r.range.end || !!rangesExtra?.[i]?.linkedTo),
  );
}

// True while the gyro of this axis follows the thrust (the surface is linked to
// the gimbal, or sits in the prop wash)
export function isThrustAxis(config, axis) {
  return config?.reverse_gyro?.[axis] === REVERSE_GYRO_THRUST;
}

// Switches an axis between THRUST and MOTION. Turning THRUST off leaves NONE alone.
export function setThrustAxis(config, axis, on) {
  const gyro = [...config.reverse_gyro];
  if (on) {
    gyro[axis] = REVERSE_GYRO_THRUST;
  } else if (gyro[axis] === REVERSE_GYRO_THRUST) {
    gyro[axis] = REVERSE_GYRO_MOTION;
  }
  config.reverse_gyro = gyro;
}

// Payload version of the three messages below.
export const REVERSE_FLIGHT_PAYLOAD_VERSION = 1;

// MSP2_WING_REVERSE_FLIGHT_CONFIG: the settings as the SET takes them (21 bytes), then
// read only the neutral point and the motor count. Returns null for an empty reply
// (firmware without the message) or a payload version this Configurator doesn't know.
export function readReverseFlightConfig(data) {
  if (data.byteLength < 24 || data.readU8() !== REVERSE_FLIGHT_PAYLOAD_VERSION) {
    return null;
  }
  const config = {
    throttle_mode: data.readU8(),
    throttle_deadband: data.readU8(),
    throttle_reverse_hysteresis: data.readU8(),
    throttle_reverse_limit: data.readU8(),
    reverse_motor_time: data.readU16(),
    reverse_time_constant: data.readU16(),
    reverse_fade: data.readU8(),
    reverse_motor_dwell: data.readU8(),
    reverse_vario_crossover: data.readU16(),
    reverse_vario_fade: data.readU8(),
    reverse_gyro: REVERSE_AXES.map(() => Math.min(data.readU8(), REVERSE_GYRO_NONE)),
  };
  const stickMask = data.readU8();
  config.reverse_stick = REVERSE_AXES.map((_, axis) => (stickMask & (1 << axis)) !== 0);
  config.esc_neutral = data.readU16();
  // bit n = motor n+1 runs bidirectional (motor_control_mode BIDIR)
  config.motor_bidir_mask = data.readU8();
  // read only: throttle channel value for zero thrust, follows the RC settings
  config.throttle_neutral = data.readU16();
  config.motor_count = data.readU8();
  return config;
}

// The settings part of the payload (21 bytes), version byte included: all of
// MSP2_WING_SET_REVERSE_FLIGHT_CONFIG and the start of the read.
export function writeReverseFlightConfig(buffer, config) {
  buffer
    .push8(REVERSE_FLIGHT_PAYLOAD_VERSION)
    .push8(config.throttle_mode)
    .push8(config.throttle_deadband)
    .push8(config.throttle_reverse_hysteresis)
    .push8(config.throttle_reverse_limit)
    .push16(config.reverse_motor_time)
    .push16(config.reverse_time_constant)
    .push8(config.reverse_fade)
    .push8(config.reverse_motor_dwell)
    .push16(config.reverse_vario_crossover)
    .push8(config.reverse_vario_fade)
    .push8(config.reverse_gyro[REVERSE_AXIS_ROLL])
    .push8(config.reverse_gyro[REVERSE_AXIS_PITCH])
    .push8(config.reverse_gyro[REVERSE_AXIS_YAW])
    .push8(
      config.reverse_stick.reduce(
        (mask, on, axis) => (on ? mask | (1 << axis) : mask),
        0,
      ),
    )
    .push16(config.esc_neutral)
    .push8(config.motor_bidir_mask);
}

// MSP2_WING_REVERSE_FLIGHT_STATUS. Factors and estimates are
// x1000 on the wire.
export function readReverseFlightStatus(data) {
  if (data.byteLength < 19 || data.readU8() !== REVERSE_FLIGHT_PAYLOAD_VERSION) {
    return null;
  }
  return {
    enabled: data.readU8() !== 0,
    state: data.readU8(),
    direction: data.read8(),
    stickInDeadband: data.readU8() !== 0,
    throttleChannel: data.readU16(),
    stickThrust: data.read16() / 1000,
    motorCommand: data.read16() / 1000,
    thrustEstimate: data.read16() / 1000,
    speedEstimate: data.read16() / 1000,
    vectorFactor: data.read16() / 1000,
    surfaceFactor: data.read16() / 1000,
  };
}

// Bidirectional throttle needs every motor in bidirectional mode, so the
// Configurator sets the motor modes together with the throttle mode.
export function motorMaskForThrottleMode(throttleMode, motorCount) {
  if (throttleMode !== THROTTLE_MODE_BIDIRECTIONAL) {
    return 0;
  }
  return (1 << Math.max(motorCount, 1)) - 1;
}

// The middle of min_throttle..max_throttle: zero thrust with esc_neutral 0.
export function escNeutralAuto(motorConfig) {
  return Math.round((motorConfig.minthrottle + motorConfig.maxthrottle) / 2);
}

// Pulse the firmware sends a bidirectional PWM/OneShot motor for zero thrust
// (reverseFlightBidirPulse() in pg/reverse_flight.h): esc_neutral when it lies
// inside min_throttle..max_throttle, else the middle of that range.
export function escNeutralPulse(motorConfig, reverseConfig = null) {
  const neutral = reverseConfig?.esc_neutral ?? ESC_NEUTRAL_AUTO;
  if (neutral > motorConfig.minthrottle && neutral < motorConfig.maxthrottle) {
    return neutral;
  }
  return escNeutralAuto(motorConfig);
}
