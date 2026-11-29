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

// Bit n = axis n, in the coupled-axes byte (older firmware: reverse_coupled_axes, the
// axes with gyro mode THRUST) and in the stick mask
export const COUPLED_AXIS_ROLL = 1 << REVERSE_AXIS_ROLL;
export const COUPLED_AXIS_PITCH = 1 << REVERSE_AXIS_PITCH;
export const COUPLED_AXIS_YAW = 1 << REVERSE_AXIS_YAW;

// pg/reverse_flight.c defaults
export const REVERSE_FLIGHT_DEFAULTS = {
  throttle_mode: THROTTLE_MODE_NORMAL,
  throttle_deadband: 40,
  throttle_reverse_hysteresis: 50,
  throttle_reverse_limit: 100,
  reverse_motor_time: 80,
  reverse_time_constant: 400,
  reverse_surface_gain: 100,
  reverse_fade: 15,
  reverse_motor_dwell: 0,
  reverse_vario_crossover: 30,
  reverse_vario_fade: 15,
  // [roll, pitch, yaw]: REVERSE_GYRO_* and stick reversal on/off
  reverse_gyro: [REVERSE_GYRO_MOTION, REVERSE_GYRO_MOTION, REVERSE_GYRO_MOTION],
  reverse_stick: [false, false, false],
};

// The coupled-axes byte older firmware reads: the axes whose gyro follows the thrust
export function coupledMaskFromGyro(gyro) {
  return gyro.reduce(
    (mask, mode, axis) => (mode === REVERSE_GYRO_THRUST ? mask | (1 << axis) : mask),
    0,
  );
}

function gyroFromCoupledMask(mask) {
  return REVERSE_AXES.map((_, axis) =>
    mask & (1 << axis) ? REVERSE_GYRO_THRUST : REVERSE_GYRO_MOTION,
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

// MSP2_WING_REVERSE_FLIGHT_CONFIG payload version 1. Returns null for an empty
// reply (firmware without the message). Later firmware appends the vario settings
// and then the per-axis gyro modes and the stick mask; has_vario / has_axis_modes
// say whether the firmware sent them (and takes them back in the SET).
export function readReverseFlightConfig(data) {
  // 18 bytes: version, 4 x U8, 3 x U16, 3 x U8, U16 neutral, 2 x U8
  if (data.byteLength < 18) {
    return null;
  }
  data.readU8(); // payload version
  const config = {
    throttle_mode: data.readU8(),
    throttle_deadband: data.readU8(),
    throttle_reverse_hysteresis: data.readU8(),
    throttle_reverse_limit: data.readU8(),
    reverse_motor_time: data.readU16(),
    reverse_time_constant: data.readU16(),
    reverse_surface_gain: data.readU16(),
    reverse_fade: data.readU8(),
    reverse_motor_dwell: data.readU8(),
  };
  // the axes with gyro mode THRUST (reverse_coupled_axes on older firmware)
  const coupledMask = data.readU8();
  // read only: throttle channel value for zero thrust, follows the RC settings
  config.throttle_neutral = data.readU16();
  // bit n = motor n+1 runs bidirectional (motor_control_mode BIDIR)
  config.motor_bidir_mask = data.readU8();
  config.motor_count = data.readU8();

  config.has_vario = data.byteLength >= 21;
  if (config.has_vario) {
    config.reverse_vario_crossover = data.readU16();
    config.reverse_vario_fade = data.readU8();
  } else {
    config.reverse_vario_crossover = REVERSE_FLIGHT_DEFAULTS.reverse_vario_crossover;
    config.reverse_vario_fade = REVERSE_FLIGHT_DEFAULTS.reverse_vario_fade;
  }

  config.has_axis_modes = data.byteLength >= 25;
  if (config.has_axis_modes) {
    config.reverse_gyro = REVERSE_AXES.map(() =>
      Math.min(data.readU8(), REVERSE_GYRO_NONE),
    );
    const stickMask = data.readU8();
    config.reverse_stick = REVERSE_AXES.map((_, axis) => (stickMask & (1 << axis)) !== 0);
  } else {
    config.reverse_gyro = gyroFromCoupledMask(coupledMask);
    config.reverse_stick = [false, false, false];
  }
  return config;
}

// MSP2_WING_SET_REVERSE_FLIGHT_CONFIG: the read without its version byte, the
// neutral and the motor count (14 bytes). To firmware with per-axis gyro modes also
// the vario settings, the three gyro modes and the stick mask (21 bytes); it then
// ignores the coupled-axes byte.
export function writeReverseFlightConfig(buffer, config) {
  buffer
    .push8(config.throttle_mode)
    .push8(config.throttle_deadband)
    .push8(config.throttle_reverse_hysteresis)
    .push8(config.throttle_reverse_limit)
    .push16(config.reverse_motor_time)
    .push16(config.reverse_time_constant)
    .push16(config.reverse_surface_gain)
    .push8(config.reverse_fade)
    .push8(config.reverse_motor_dwell)
    .push8(coupledMaskFromGyro(config.reverse_gyro))
    .push8(config.motor_bidir_mask);

  if (config.has_axis_modes) {
    buffer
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
      );
  }
}

// MSP2_WING_REVERSE_FLIGHT_STATUS payload version 1. Factors and estimates are
// x1000 on the wire.
export function readReverseFlightStatus(data) {
  if (data.byteLength < 19) {
    return null;
  }
  data.readU8(); // payload version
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

// ESC PPM centre for a bidirectional PWM/OneShot motor: the firmware maps zero
// thrust to the middle of min_throttle..max_throttle.
export function escNeutralPulse(motorConfig) {
  return Math.round((motorConfig.minthrottle + motorConfig.maxthrottle) / 2);
}
