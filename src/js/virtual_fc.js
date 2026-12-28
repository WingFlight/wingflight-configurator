import { FC } from "@/js/fc.svelte.js";
import { GainCurve } from "@/js/GainCurve.js";
import { MixerCurve } from "@/js/MixerCurve.js";
import { ServoBalanceCurve } from "@/js/ServoBalanceCurve.js";
import {
  REVERSE_FLIGHT_DEFAULTS,
  THROTTLE_MODE_BIDIRECTIONAL,
  readReverseFlightConfig,
  writeReverseFlightConfig,
} from "@/js/ReverseFlight.js";
import { MSPCodes } from "@/js/msp/MSPCodes.js";
import { clampServoConfig } from "@/js/servoLimits.js";
import { getManufacturer } from "@/tabs/esc_programming/manufacturers/index.js";
import {
  BASE_MODE_DEFAULTS,
  DAMPED_LOCK_LEAK_TIME_MIN,
  DAMPED_LOCK_MAX,
  DAMPED_LOCK_RELAX_TIME_MIN,
  DAMPED_STICK_RATE_MAX,
} from "@/js/BaseMode.js";
import { RX_INPUT_BACKUP_MODE_PRIORITY } from "@/js/RxInputBackup.js";

// DAMPED lock defaults (pg/pid.c resetDampedLockConfig), one copy per PID profile slot.
const DAMPED_LOCK_DEFAULTS = {
  damped_lock: BASE_MODE_DEFAULTS.damped_lock,
  damped_lock_leak_time: BASE_MODE_DEFAULTS.damped_lock_leak_time,
  damped_lock_deadband: BASE_MODE_DEFAULTS.damped_lock_deadband,
  damped_lock_relax_time: BASE_MODE_DEFAULTS.damped_lock_relax_time,
};

// MSP_SELECT_SETTING's index offset for "select rate profile N" (see Rates.svelte)
const RATE_PROFILE_MASK = 128;

let virtualEscManufacturerId = null;

// Per-manufacturer "EEPROM" for the simulated ESC: seeded from simResponse, then updated by
// MSP_SET_ESC_PARAMETERS writes so a save is actually reflected on the next read. Without this,
// every read always echoed the pristine simResponse, making saves look like they silently
// reverted to the values the form first loaded.
const virtualEscBuffers = new Map();

// Resting voltage of the virtual pack's cells, between the profiles' warning and full voltage
const VIRTUAL_CELL_VOLTAGE = 3.9;

export function setVirtualEscManufacturer(id) {
  virtualEscManufacturerId = id;
}

// Battery profile switch, as the firmware does it: the legacy battery fields report the
// active profile, and the pack the FC sees follows its cell count and capacity.
export function selectVirtualBatteryProfile(index) {
  const config = FC.BATTERY_CONFIG;
  const state = FC.BATTERY_STATE;
  state.batteryProfile = index;

  config.capacity = config.capacities[index];
  if (config.hasProfileCells) {
    config.cellCount = config.cellCounts[index];
    config.vbatmincellvoltage = config.vbatmincellvoltages[index];
    config.vbatmaxcellvoltage = config.vbatmaxcellvoltages[index];
    config.vbatfullcellvoltage = config.vbatfullcellvoltages[index];
    config.vbatwarningcellvoltage = config.vbatwarningcellvoltages[index];
  }

  const cells = config.hasProfileCells ? config.cellCounts[index] : 0;
  const capacity = config.capacities[index];
  state.cellCount = cells;
  state.capacity = capacity;
  state.voltage = Math.round(cells * VIRTUAL_CELL_VOLTAGE * 100) / 100;
  state.chargeLevel = capacity
    ? Math.max(0, Math.round((100 * (capacity - state.mAhDrawn)) / capacity))
    : 0;
}

function currentVirtualEscBuffer() {
  if (!virtualEscManufacturerId) return undefined;
  if (!virtualEscBuffers.has(virtualEscManufacturerId)) {
    const manufacturer = getManufacturer(virtualEscManufacturerId);
    if (!manufacturer?.simResponse) return undefined;
    virtualEscBuffers.set(
      virtualEscManufacturerId,
      Uint8Array.from(manufacturer.simResponse),
    );
  }
  return virtualEscBuffers.get(virtualEscManufacturerId);
}

// FC's $state proxies can't go through structuredClone, and the slot copies below must not
// alias the live FC objects a tab is editing.
const clone = (value) => JSON.parse(JSON.stringify(value));

// Mirrors the firmware's reset templates (pg/pid.c resetPidProfile(), pg/rates.c,
// pg/tv_pid.c) so a fresh virtual FC looks like a freshly flashed one.
const DEFAULT_PIDS = [
  [150, 75, 0, 75, 35], // roll  P I D F B
  [150, 75, 0, 75, 35], // pitch
  [310, 75, 0, 75, 35], // yaw
];

// pg/tv_pid.c resetTvPidProfile(): nozzle defaults, the same on every axis.
const DEFAULT_TV_PIDS = [
  [150, 15, 0, 30, 35], // roll  P I D F B
  [150, 15, 0, 30, 35], // pitch
  [150, 15, 0, 30, 35], // yaw
];

function defaultPidSlot() {
  return {
    pids: clone(DEFAULT_PIDS),
    profile: {
      pid_mode: 1,
      itermDecayTimeRoll: 60,
      itermDecayTimePitch: 60,
      itermDecayTimeYaw: 60,
      iterm_decay_limit: 35,
      itermRelaxLevelRoll: 22,
      itermRelaxLevelPitch: 22,
      itermRelaxLevelYaw: 22,
      bouncebackRoll: 5,
      bouncebackPitch: 5,
      bouncebackYaw: 5,
      errorLimitRoll: 45,
      errorLimitPitch: 45,
      errorLimitYaw: 60,
      gyroCutoffRoll: 50,
      gyroCutoffPitch: 50,
      gyroCutoffYaw: 100,
      dtermCutoffRoll: 15,
      dtermCutoffPitch: 15,
      dtermCutoffYaw: 20,
      btermCutoffRoll: 15,
      btermCutoffPitch: 15,
      btermCutoffYaw: 20,
      levelAngleStrength: 40,
      levelAngleLimit: 55,
      acroTrainerGain: 75,
      acroTrainerLimit: 20,
      attHoldGain: 40,
      attHoldDeadband: 5,
      attHoldMaxRate: 300,
      fwTpaGain: 100,
      fwTpaCurve: 0,
      // API 22.10 GPS speed attenuation (curve 0 = off)
      hasFwSpa: true,
      fwSpaGain: 100,
      fwSpaCurve: 0,
      fwSpaSpeedMax: 150,
      // API 22.13 ANGLE mode rate damping
      hasLevelDamping: true,
      levelDamping: 25,
      // Snap relax (pop tops, pinwheels, snaps)
      hasSnapRelax: true,
      snapRelaxStrength: 100,
      snapRelaxThreshold: 60,
      snapRelaxWindow: 400,
      snapRelaxHold: 350,
      // Prop-hang relax (roll I held back in a prop hang)
      hasPropHang: true,
      propHangStrength: 100,
      propHangAngle: 20,
      propHangFade: 500,
      masterGainRoll: 100,
      masterGainPitch: 100,
      masterGainYaw: 100,
      crossAxisRelaxStrength: 0,
      crossAxisRelaxLevel: 100,
      crossAxisRelaxCutoff: 10,
      crossAxisRelaxPitchStrength: 0,
      gainCurveRoll: 0,
      gainCurvePitch: 0,
      gainCurveYaw: 0,
      // API 22.4 per-axis attitude limits: raw 0 = inherit the shared limit above
      hasAxisLimits: true,
      angleRollLimit: 55,
      anglePitchLimit: 55,
      trainerRollLimit: 20,
      trainerPitchLimit: 20,
      axisLimitsRaw: [0, 0, 0, 0],
      axisLimitsInitial: [55, 55, 20, 20],
    },
    // MSP2_WING_BASE_MODE_CONFIG's part of the PID profile (pidAxisConfig_t)
    axis: {
      gyro_authority: [40, 40, 40],
      iterm_stick_limit: [0, 0, 0],
      rate_mode: [true, true, true],
      damped_stick_rate: [0, 0, 0],
    },
    // ... and its DAMPED lock (dampedLockConfig_t), payload version 5
    lock: { ...DAMPED_LOCK_DEFAULTS },
  };
}

function defaultRateSlot() {
  return {
    tuning: {
      roll_rc_rate: 0.5,
      pitch_rc_rate: 0.4,
      yaw_rc_rate: 0.3,
      roll_rc_expo: 0.3,
      pitch_rc_expo: 0.3,
      yaw_rc_expo: 0.3,
      roll_response_time: 0,
      pitch_response_time: 0,
      yaw_response_time: 0,
      roll_accel_limit: 0,
      pitch_accel_limit: 0,
      yaw_accel_limit: 0,
      roll_setpoint_boost_gain: 0,
      pitch_setpoint_boost_gain: 0,
      yaw_setpoint_boost_gain: 0,
      roll_setpoint_boost_cutoff: 15,
      pitch_setpoint_boost_cutoff: 15,
      yaw_setpoint_boost_cutoff: 90,
      yaw_dynamic_ceiling_gain: 0,
      yaw_dynamic_deadband_gain: 10,
      yaw_dynamic_deadband_filter: 60,
    },
    // MSP2_WING_BASE_MODE_CONFIG's part of the rate profile (throwConfig_t)
    throws: {
      stick_throw: [41, 33, 30],
    },
  };
}

function defaultTvSlot() {
  return {
    pids: clone(DEFAULT_TV_PIDS),
    profile: {
      masterGainRoll: 100,
      masterGainPitch: 100,
      masterGainYaw: 100,
      gainCurveRoll: 0,
      gainCurvePitch: 0,
      gainCurveYaw: 0,
      itermDecayTimeRoll: 30,
      itermDecayTimePitch: 30,
      itermDecayTimeYaw: 30,
      iterm_decay_limit: 0,
      itermRelaxLevelRoll: 22,
      itermRelaxLevelPitch: 22,
      itermRelaxLevelYaw: 22,
      bouncebackRoll: 5,
      bouncebackPitch: 5,
      bouncebackYaw: 5,
      errorLimitRoll: 25,
      errorLimitPitch: 25,
      errorLimitYaw: 25,
      dtermCutoffRoll: 15,
      dtermCutoffPitch: 15,
      dtermCutoffYaw: 20,
      btermCutoffRoll: 15,
      btermCutoffPitch: 15,
      btermCutoffYaw: 20,
      gyroCutoffRoll: 50,
      gyroCutoffPitch: 50,
      gyroCutoffYaw: 100,
      tvHoldGain: 45,
      tvHoldDeadband: 5,
      tvHoldMaxRate: 300,
    },
  };
}

// The FC's per-profile "EEPROM": FC.PIDS/PID_PROFILE, FC.RC_TUNING and FC.TV_PIDS/
// TV_PID_PROFILE only ever hold the active profile (as on real hardware), so every
// profile's saved copy lives here. A save writes the active slot, a select loads one -
// saving on the SET rather than on the switch means edits discarded on the way out of
// a tab are never persisted.
let pidSlots = [];
let rateSlots = [];
let tvSlots = [];

function copyPids(target, pids) {
  pids.forEach((axis, i) => axis.forEach((value, j) => (target[i][j] = value)));
}

function loadPidSlot(index) {
  const slot = clone(pidSlots[index]);
  copyPids(FC.PIDS, slot.pids);
  copyPids(FC.PIDS_ACTIVE, slot.pids);
  Object.assign(FC.PID_PROFILE, slot.profile);
  FC.BASE_MODE_CONFIG.gyro_authority = slot.axis.gyro_authority.slice();
  FC.BASE_MODE_CONFIG.iterm_stick_limit = slot.axis.iterm_stick_limit.slice();
  Object.assign(FC.BASE_MODE_CONFIG, slot.lock);
  FC.BASE_MODE_CONFIG.rate_mode = slot.axis.rate_mode.slice();
  FC.BASE_MODE_CONFIG.damped_stick_rate = slot.axis.damped_stick_rate.slice();
  FC.CONFIG.profile = index;
}

function storePidSlot() {
  pidSlots[FC.CONFIG.profile] = {
    pids: FC.PIDS.map((axis) => axis.slice(0, 5)),
    profile: clone(FC.PID_PROFILE),
    axis: {
      gyro_authority: FC.BASE_MODE_CONFIG.gyro_authority.slice(),
      iterm_stick_limit: FC.BASE_MODE_CONFIG.iterm_stick_limit.slice(),
      rate_mode: FC.BASE_MODE_CONFIG.rate_mode.slice(),
      damped_stick_rate: FC.BASE_MODE_CONFIG.damped_stick_rate.slice(),
    },
    lock: dampedLockOf(FC.BASE_MODE_CONFIG),
  };
}

function loadRateSlot(index) {
  const slot = clone(rateSlots[index]);
  Object.assign(FC.RC_TUNING, slot.tuning);
  FC.BASE_MODE_CONFIG.stick_throw = slot.throws.stick_throw.slice();
  FC.CONFIG.rateProfile = index;
}

function storeRateSlot() {
  rateSlots[FC.CONFIG.rateProfile] = {
    tuning: clone(FC.RC_TUNING),
    throws: {
      stick_throw: FC.BASE_MODE_CONFIG.stick_throw.slice(),
    },
  };
}

function loadTvSlot(index) {
  const slot = clone(tvSlots[index]);
  copyPids(FC.TV_PIDS, slot.pids);
  Object.assign(FC.TV_PID_PROFILE, slot.profile);
  FC.CONFIG.tvProfile = index;
}

function storeTvSlot() {
  tvSlots[FC.CONFIG.tvProfile] = {
    pids: clone(FC.TV_PIDS),
    profile: clone(FC.TV_PID_PROFILE),
  };
}

function resetProfileSlots() {
  const count = FC.CONFIG.numProfiles;
  pidSlots = Array.from({ length: count }, defaultPidSlot);
  rateSlots = Array.from({ length: count }, defaultRateSlot);
  tvSlots = Array.from({ length: count }, defaultTvSlot);
  loadPidSlot(0);
  loadRateSlot(0);
  loadTvSlot(0);
}

// Mirrors pidGetRuntimeGains() (flight/pid.c) for the active profile's *saved* values -
// like the real FC, effective gains don't move until a save. Sticks and throttle sit at
// rest in virtual mode, so curves are evaluated at zero deflection/throttle. There is
// no GPS fix, so GPS speed attenuation stays at 100%.
function encodeEffectivePidGains() {
  const { pids, profile } = pidSlots[FC.CONFIG.profile];
  const curveScale = (index, x) => {
    const curve = FC.GAIN_CURVES[index - 1];
    return index > 0 && curve ? GainCurve.evaluate(curve, x) / 100 : 1;
  };
  const centi = (value) => Math.round(Math.max(0, value) * 100);
  const fwTpa = (profile.fwTpaGain / 100) * curveScale(profile.fwTpaCurve, 0);
  // P, D, F and B scale, floored at 25% like PID_ATTENUATION_MIN (SPA is 100% here)
  const atten = Math.max(0.25, fwTpa);

  const buffer = [];
  buffer.push8(4); // payload version
  buffer.push8(profile.pid_mode);
  buffer.push32(centi(fwTpa * 100));

  ["Roll", "Pitch", "Yaw"].forEach((axis, i) => {
    const [P, I, D, F, B] = pids[i];
    const masterGainRaw = profile[`masterGain${axis}`];
    const gainCurve = curveScale(profile[`gainCurve${axis}`], 0);
    const masterGain = (masterGainRaw / 100) * gainCurve;

    [P, I, D, F, B].forEach((value) => buffer.push16(value));
    buffer.push16(masterGainRaw);
    buffer.push32(centi(gainCurve * 100));
    buffer.push32(0); // gain curve position: stick centred
    buffer.push32(centi(P * masterGain * atten));
    buffer.push32(centi(I * masterGain));
    buffer.push32(centi(D * masterGain * atten));
    buffer.push32(centi(F * atten));
    buffer.push32(centi(B * atten));
  });

  buffer.push32(centi(100)); // SPA scale: no GPS fix
  buffer.push16(0); // SPA speed
  buffer.push8(profile.fwSpaCurve > 0 ? 1 : 0);
  buffer.push8(pidSlots[FC.CONFIG.profile].lock.damped_lock);

  return Uint8Array.from(buffer);
}

// Mirrors tvPidGetRuntimeGains() (flight/tv_pid.c) for the active TV profile's saved
// values, at rest like encodeEffectivePidGains(). Master gain (with its curve) scales
// P, I, D and F, B is unscaled, and the TV loop has no throttle or speed attenuation.
function encodeTvEffectivePidGains() {
  const { pids, profile } = tvSlots[FC.CONFIG.tvProfile];
  const curveScale = (index, x) => {
    const curve = FC.GAIN_CURVES[index - 1];
    return index > 0 && curve ? GainCurve.evaluate(curve, x) / 100 : 1;
  };
  const centi = (value) => Math.round(Math.max(0, value) * 100);

  const buffer = [];
  buffer.push8(1); // payload version
  buffer.push8(FC.CONFIG.tvProfile);

  ["Roll", "Pitch", "Yaw"].forEach((axis, i) => {
    const [P, I, D, F, B] = pids[i];
    const masterGainRaw = profile[`masterGain${axis}`];
    const gainCurve = curveScale(profile[`gainCurve${axis}`], 0);
    const masterGain = (masterGainRaw / 100) * gainCurve;

    [P, I, D, F, B].forEach((value) => buffer.push16(value));
    buffer.push16(masterGainRaw);
    buffer.push32(centi(gainCurve * 100));
    buffer.push32(0); // gain curve position: stick centred
    buffer.push32(centi(P * masterGain));
    buffer.push32(centi(I * masterGain));
    buffer.push32(centi(D * masterGain));
    buffer.push32(centi(F * masterGain));
    buffer.push32(centi(B));
  });

  return Uint8Array.from(buffer);
}

// Servo names (pg/servo_name.h), kept here rather than in FC: the Servos tab
// clears FC.SERVO_NAMES before asking for them. Named like the default mixer's
// four surfaces; a real FC starts with none.
const VIRTUAL_SERVO_COUNT = 24;
const SERVO_NAME_BYTES = 8;
const virtualServoNames = ["L AIL", "R AIL", "ELEV", "RUDDER"].concat(
  Array(VIRTUAL_SERVO_COUNT - 4).fill(""),
);

// MSP2_WING_SERVO_NAMES: count, name length, then each name zero-padded
function encodeServoNames() {
  const buffer = [];
  buffer.push8(VIRTUAL_SERVO_COUNT);
  buffer.push8(SERVO_NAME_BYTES);
  for (const name of virtualServoNames) {
    for (let i = 0; i < SERVO_NAME_BYTES; i++) {
      buffer.push8(i < name.length ? name.charCodeAt(i) : 0);
    }
  }
  return Uint8Array.from(buffer);
}

// Hardware timer of each virtual PWM servo: S1-S3 share one, as on many
// boards, and S4 has its own.
const VIRTUAL_SERVO_TIMERS = [0, 0, 0, 1];

// MSP2_WING_SERVO_TIMING: count, then per PWM servo the rate it runs at and
// the first servo on its timer. Every PWM output runs at the one rate
// (servo_pwm_rate). The FC sets it at boot; here it follows the config at
// once.
function encodeServoTiming() {
  const count = Math.min(FC.CONFIG.servoCount, VIRTUAL_SERVO_TIMERS.length);
  const rate = Math.min(Math.max(FC.MIXER_CONFIG.servo_pwm_rate, 25), 333);
  const buffer = [];
  buffer.push8(count);
  for (let i = 0; i < count; i++) {
    buffer.push16(rate);
    buffer.push8(VIRTUAL_SERVO_TIMERS.indexOf(VIRTUAL_SERVO_TIMERS[i]));
  }
  return Uint8Array.from(buffer);
}

// Sensors on the virtual FBUS bus, as fbusSensorGetName() names them. A
// real sensor answers its poll a few times a second; packet counts grow with
// time from connect (or the last clear) so the page looks live.
const VIRTUAL_FBUS_SENSORS = [
  { physicalId: 0x01, name: "FLVSS", appIds: [0x0300], rate: 4 },
  {
    physicalId: 0x03,
    name: "GPS",
    appIds: [0x0800, 0x0820, 0x0830, 0x0840, 0x0850, 0x0860],
    rate: 6,
  },
  {
    physicalId: 0x07,
    name: "FAS_150S",
    appIds: [0x0200, 0x0210, 0x0220],
    rate: 5,
  },
  { physicalId: 0x0a, name: "ESC", appIds: [0x0b50, 0x0b60, 0x0b70], rate: 5 },
];

let virtualFbusClearedAt = Date.now();

// MSP2_WING_FBUS_MASTER_TRIAL (firmware drivers/fbus_master.c): state, combo
// index, combo count, pin swap, inverted, u16 valid frames, port open. The
// virtual bus answers on the wiring already set, once it has been tried for
// a second. States: 0 idle, 1 running, 2 success, 4 rejected.
const VIRTUAL_TRIAL_MS = 1000;
let virtualTrialStartedAt = null;
let virtualTrialState = 0;

function encodeFbusMasterTrial(requestData) {
  const action = requestData?.[0] ?? 0;
  const hasPort = FC.SERIAL_CONFIG.ports.some(
    (port) => (port?.functionMask ?? 0) & (1 << 19),
  );
  if (action === 1) {
    virtualTrialStartedAt = hasPort ? Date.now() : null;
    virtualTrialState = hasPort ? 1 : 4;
  } else if (action === 2) {
    virtualTrialStartedAt = null;
    virtualTrialState = 0;
  }
  const elapsed =
    virtualTrialStartedAt === null ? 0 : Date.now() - virtualTrialStartedAt;
  if (virtualTrialState === 1 && elapsed >= VIRTUAL_TRIAL_MS) {
    virtualTrialState = 2;
  }
  const frames = virtualTrialState === 2 ? 3 : 0;
  return Uint8Array.from([
    virtualTrialState,
    0,
    4,
    FC.FBUS_MASTER_CONFIG.pinSwap ? 1 : 0,
    FC.FBUS_MASTER_CONFIG.inverted ? 1 : 0,
    frames & 0xff,
    frames >> 8,
    hasPort ? 1 : 0,
  ]);
}

// MSP2_WING_FBUS_SENSORS: count, then per sensor physical ID, source,
// forwarded, packet count, name and app IDs.
function encodeFbusSensors() {
  const seconds = (Date.now() - virtualFbusClearedAt) / 1000;
  const forwarded = FC.FBUS_MASTER_CONFIG?.forwardedSensors ?? [];
  const buffer = [];
  buffer.push8(VIRTUAL_FBUS_SENSORS.length);
  for (const sensor of VIRTUAL_FBUS_SENSORS) {
    buffer.push8(sensor.physicalId);
    buffer.push8(0); // source: FBUS
    buffer.push8(forwarded.includes(sensor.physicalId) ? 1 : 0);
    buffer.push32(Math.floor(seconds * sensor.rate * sensor.appIds.length));
    buffer.push8(sensor.name.length);
    for (const char of sensor.name) buffer.push8(char.charCodeAt(0));
    buffer.push8(sensor.appIds.length);
    for (const appId of sensor.appIds) buffer.push16(appId);
  }
  return Uint8Array.from(buffer);
}

// MSP2_WING_SERIAL_STATUS: VCP, a serial receiver on UART3 and an NMEA GPS on
// UART7 that is receiving data. The byte count grows so the live view moves.
function encodeSerialStatus(requestData) {
  const t = Date.now();
  const ports = [
    { id: 20, mask: 1, rx: 0, tx: 0, flags: 0x01, baud: 0, options: 0x0c },
    {
      id: 2,
      mask: 64,
      rx: 0x59,
      tx: 0x58,
      flags: 0x03,
      baud: 115200,
      options: 0x0c,
    }, // D09 / D08
    {
      id: 6,
      mask: 2,
      rx: 0x67,
      tx: 0x68,
      flags: 0x01,
      baud: 57600,
      options: 0x0c,
    }, // E07 / E08
    { id: 9, mask: 0, rx: 0x62, tx: 0x63, flags: 0x00, baud: 0, options: 0 }, // E02 / E03
  ];
  const buffer = [];
  buffer.push8(1); // payload version
  buffer.push8(ports.length);
  for (const port of ports) {
    buffer.push8(port.id);
    buffer.push32(port.mask);
    buffer.push8(port.rx);
    buffer.push8(port.tx);
    buffer.push8(port.flags);
    buffer.push32(port.baud);
    buffer.push8(port.options);
  }
  const detailId = requestData?.[0] ?? 0xff;
  const detail = ports.find((p) => p.id === detailId);
  if (!detail) {
    buffer.push8(0xff);
    return Uint8Array.from(buffer);
  }
  buffer.push8(detailId);
  buffer.push32(115200);
  buffer.push32(57600);
  buffer.push32(0);
  buffer.push32(115200);
  if (!(detail.mask & 2)) {
    buffer.push8(0);
    return Uint8Array.from(buffer);
  }
  const sentence = `$GNGGA,${new Date(t).toISOString().slice(11, 19).replaceAll(":", "")}.00,4807.038,N,01131.000,E,1,11,0.9,545.4,M,46.9,M,,*47
`;
  const recent = Array.from(sentence.slice(-64), (c) => c.charCodeAt(0));
  const gps = [];
  gps.push8(0x1f); // active, configured, fix, is the GPS port, open
  gps.push8(0); // NMEA
  gps.push32(57600);
  gps.push8(5); // RECEIVING_DATA
  gps.push32(t % 100);
  gps.push32((Math.floor(t / 1000) % 1000000) * 600);
  gps.push32((Math.floor(t / 1000) % 1000000) * 10);
  gps.push32(0);
  gps.push32(0);
  gps.push8(11);
  gps.push8(recent.length);
  for (const b of recent) gps.push8(b);
  buffer.push8(1); // one block
  buffer.push32(2); // FUNCTION_GPS
  buffer.push8(gps.length);
  buffer.push(...gps);
  return Uint8Array.from(buffer);
}

// MSP2_WING_FBUS_SENSORS_STATUS, for the sensors above: a 6S pack on a
// FAS-150S and FLVSS, a GPS with a fix and an idling ESC. Values drift a
// little so the page shows them updating. The XACT servo block reports no data.
function encodeFbusSensorsStatus() {
  const now = new Date();
  const t = now.getTime() / 1000;
  const wobble = (amplitude, period) =>
    Math.round(amplitude * Math.sin((2 * Math.PI * t) / period));
  const cells = [415, 414, 416, 415, 413, 415].map(
    (cell, i) => cell + wobble(1, 7 + i),
  );
  const pack = cells.reduce((sum, cell) => sum + cell, 0);

  const buffer = [];
  buffer.push8(1); // payload version

  buffer.push8(0x7f); // GPS: position, altitude, speed, course, sats, time, date
  buffer.push32(-337_867_000 + wobble(20, 11)); // latitude, deg * 1e7
  buffer.push32(1_511_234_000 + wobble(20, 13)); // longitude, deg * 1e7
  buffer.push32(4_520 + wobble(30, 9)); // altitude, cm
  buffer.push32(1_200 + wobble(300, 5)); // speed, knots * 1000
  buffer.push16(1_850 + wobble(20, 8)); // course, deg * 10
  buffer.push8(12);
  buffer.push8(now.getUTCHours());
  buffer.push8(now.getUTCMinutes());
  buffer.push8(now.getUTCSeconds());
  buffer.push8(now.getUTCDate());
  buffer.push8(now.getUTCMonth() + 1);
  buffer.push16(now.getUTCFullYear());

  buffer.push8(0x07); // current: current, voltage, high-precision current
  buffer.push32(35 + wobble(3, 4)); // 0.1 A
  buffer.push32(pack - 4); // 0.01 V, a little under the cells' sum
  buffer.push16(3_480 + wobble(250, 4)); // 0.001 A

  buffer.push8(0x01); // FLVSS
  buffer.push8(cells.length);
  for (const cell of cells) buffer.push16(cell);
  buffer.push32(pack);

  buffer.push8(0x0f); // ESC: power, RPM, consumption, temperature
  buffer.push16(pack - 10); // 0.01 V
  buffer.push16(340 + wobble(25, 4)); // 0.01 A
  buffer.push32(4_200 + wobble(50, 6)); // RPM
  buffer.push16(127); // mAh
  buffer.push8(38);
  buffer.push8(0);

  buffer.push8(0); // XACT servo: no data
  buffer.push16(0);
  buffer.push16(0);
  buffer.push16(0);

  return Uint8Array.from(buffer);
}

// MSP2_WING_SRXL2_ESC_CONFIG / _SET_, firmware pg/srxl2_esc.c defaults. A save is
// kept so the Motors tab reads it back after its reboot.
const virtualSrxl2EscConfig = {
  throttle_rate_hz: 250,
  telem_interval_frames: 7,
  motor2_channel: 0,
};

function encodeSrxl2EscConfig() {
  const buffer = [];
  buffer.push8(1); // payload version
  buffer.push16(virtualSrxl2EscConfig.throttle_rate_hz);
  buffer.push8(virtualSrxl2EscConfig.telem_interval_frames);
  buffer.push8(virtualSrxl2EscConfig.motor2_channel);
  return Uint8Array.from(buffer);
}

// MSP2_WING_BASE_MODE_CONFIG: payload version 5, throws of the active rate
// profile, damping of the active PID profile, status flags, then the active PID
// profile's DAMPED lock, rate mode and stick rate per axis. There is no base mode logic in
// virtual mode, so RATE is never flown or selected.
function encodeBaseModeConfig() {
  const config = FC.BASE_MODE_CONFIG;
  const buffer = [];
  buffer.push8(5); // payload version
  for (let i = 0; i < 3; i++) buffer.push8(config.stick_throw[i]);
  for (let i = 0; i < 3; i++) buffer.push8(config.gyro_authority[i]);
  for (let i = 0; i < 3; i++) buffer.push8(config.iterm_stick_limit[i]);
  buffer.push8(0);
  buffer.push8(config.damped_lock);
  buffer.push8(config.damped_lock_leak_time);
  buffer.push8(config.damped_lock_deadband);
  buffer.push8(config.damped_lock_relax_time);
  buffer.push8(
    config.rate_mode.reduce((mask, on, i) => mask | (on ? 1 << i : 0), 0),
  );
  for (let i = 0; i < 3; i++) buffer.push16(config.damped_stick_rate[i]);
  return Uint8Array.from(buffer);
}

// MSP2_WING_REVERSE_FLIGHT_CONFIG / _SET_ / _STATUS, firmware pg/reverse_flight.c
// defaults. A save is kept so the Receiver tab reads it back after its reboot. The
// status is a disarmed aircraft with the stick at the neutral point.
const virtualReverseFlightConfig = {
  ...REVERSE_FLIGHT_DEFAULTS,
  reverse_gyro: [...REVERSE_FLIGHT_DEFAULTS.reverse_gyro],
  reverse_stick: [...REVERSE_FLIGHT_DEFAULTS.reverse_stick],
  motor_bidir_mask: 0,
};

// Same as the firmware's getThrottleNeutral(): the middle of the throttle range, which
// is rc_center unless rc_min_throttle/rc_max_throttle move it.
function virtualThrottleNeutral() {
  const rc = FC.RC_CONFIG ?? {};
  const center = rc.rc_center ?? 1500;
  const deflection = rc.rc_deflection ?? 400;
  const clamp = (v) => Math.min(Math.max(v, 885), 2115);
  const min = rc.rc_min_throttle
    ? clamp(rc.rc_min_throttle)
    : center - deflection * 0.9;
  const max = rc.rc_max_throttle
    ? clamp(rc.rc_max_throttle)
    : center + deflection * 0.9;
  return Math.round((min + Math.max(max, min + 10)) / 2);
}

function encodeReverseFlightConfig() {
  const buffer = [];
  writeReverseFlightConfig(buffer, virtualReverseFlightConfig);
  buffer.push16(virtualThrottleNeutral()).push8(FC.CONFIG?.motorCount ?? 1);
  return Uint8Array.from(buffer);
}

function encodeReverseFlightStatus() {
  const enabled =
    virtualReverseFlightConfig.throttle_mode === THROTTLE_MODE_BIDIRECTIONAL;
  const buffer = [];
  buffer.push8(1); // payload version
  buffer
    .push8(enabled ? 1 : 0)
    .push8(enabled ? 1 : 0) // REVERSE_STATE_DISARMED / _OFF
    .push8(1) // direction forward
    .push8(enabled ? 1 : 0) // stick in deadband
    .push16(virtualThrottleNeutral());
  // stick thrust, motor command, thrust, speed: 0; gimbal and surface factors: 1
  [0, 0, 0, 0, 1000, 1000].forEach((v) => buffer.push16(v));
  return Uint8Array.from(buffer);
}

function dampedLockOf(config) {
  return {
    damped_lock: config.damped_lock,
    damped_lock_leak_time: config.damped_lock_leak_time,
    damped_lock_deadband: config.damped_lock_deadband,
    damped_lock_relax_time: config.damped_lock_relax_time,
  };
}

// Runs a virtual reply through the real decoder, so FC is updated exactly as it would
// be by hardware (and a payload that drifts from the wire format shows up here).
function decodeVirtualReply(code, payload) {
  globalThis.mspHelper.process_data({
    code,
    dataView: new DataView(payload.buffer),
    crcError: false,
    callbacks: [],
  });
  return payload;
}

// MSP.send_message's virtualMode branch calls this before falling back to its normal
// no-op ack. Most reads need nothing here - FC is seeded once by applyVirtualConfig() and
// a read in virtual mode simply leaves it alone - so this only covers requests whose
// effect on real hardware is more than "return what FC already holds". `requestData` is
// the outgoing write payload (a plain array of byte values) for write codes.
export function getVirtualResponse(code, requestData) {
  switch (code) {
    case MSPCodes.MSP2_WING_SRXL2_ESC_CONFIG:
      return decodeVirtualReply(code, encodeSrxl2EscConfig());
    // Exactly four bytes, as msp.c requires: u16 rate, u8 interval, u8 channel.
    // Motor 2 channel: 0 = off, 2..32 (channel 1 is motor 1), as the firmware.
    case MSPCodes.MSP2_WING_SET_SRXL2_ESC_CONFIG:
      if (requestData?.length === 4) {
        virtualSrxl2EscConfig.throttle_rate_hz =
          requestData[0] | (requestData[1] << 8);
        virtualSrxl2EscConfig.telem_interval_frames = requestData[2];
        virtualSrxl2EscConfig.motor2_channel =
          requestData[3] >= 2 && requestData[3] <= 32 ? requestData[3] : 0;
      }
      return undefined;
    case MSPCodes.MSP2_WING_BASE_MODE_CONFIG:
      return decodeVirtualReply(code, encodeBaseModeConfig());
    // 9 bytes, 13 with the DAMPED lock, 14 with the rate mode or 20 with the stick
    // rate too, as msp.c
    // requires. Values are clamped like the FC's setter, then stored in the
    // globals and the active profiles' slots.
    case MSPCodes.MSP2_WING_SET_BASE_MODE_CONFIG: {
      if (![9, 13, 14, 20].includes(requestData?.length)) {
        return undefined;
      }
      const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
      const config = FC.BASE_MODE_CONFIG;
      config.stick_throw = Array.from(requestData.slice(0, 3), (v) =>
        clamp(v, 10, 100),
      );
      config.gyro_authority = Array.from(requestData.slice(3, 6), (v) =>
        clamp(v, 5, 100),
      );
      config.iterm_stick_limit = Array.from(requestData.slice(6, 9), (v) =>
        Math.min(v, 100),
      );
      if (requestData.length >= 14) {
        config.rate_mode = [0, 1, 2].map((i) =>
          Boolean(requestData[13] & (1 << i)),
        );
      }
      if (requestData.length >= 20) {
        config.damped_stick_rate = [14, 16, 18].map((i) =>
          Math.min(
            requestData[i] | (requestData[i + 1] << 8),
            DAMPED_STICK_RATE_MAX,
          ),
        );
      }
      rateSlots[FC.CONFIG.rateProfile].throws = {
        stick_throw: config.stick_throw.slice(),
      };
      pidSlots[FC.CONFIG.profile].axis = {
        gyro_authority: config.gyro_authority.slice(),
        iterm_stick_limit: config.iterm_stick_limit.slice(),
        rate_mode: config.rate_mode.slice(),
        damped_stick_rate: config.damped_stick_rate.slice(),
      };
      if (requestData.length >= 13) {
        config.damped_lock = Math.min(requestData[9], DAMPED_LOCK_MAX);
        config.damped_lock_leak_time = Math.max(
          requestData[10],
          DAMPED_LOCK_LEAK_TIME_MIN,
        );
        config.damped_lock_deadband = Math.min(requestData[11], 100);
        config.damped_lock_relax_time = Math.max(
          requestData[12],
          DAMPED_LOCK_RELAX_TIME_MIN,
        );
        pidSlots[FC.CONFIG.profile].lock = dampedLockOf(config);
      }
      return undefined;
    }
    case MSPCodes.MSP2_WING_REVERSE_FLIGHT_CONFIG:
      return decodeVirtualReply(code, encodeReverseFlightConfig());
    case MSPCodes.MSP2_WING_REVERSE_FLIGHT_STATUS:
      return decodeVirtualReply(code, encodeReverseFlightStatus());
    // Exactly 21 bytes of payload version 1, as msp.c requires: the start of the read,
    // so the read's decoder takes it with the read-only bytes filled in. The limits are
    // the firmware's.
    case MSPCodes.MSP2_WING_SET_REVERSE_FLIGHT_CONFIG: {
      if (requestData?.length !== 21) return undefined;
      const bytes = Uint8Array.from([...requestData, 0, 0, 0]);
      const c = readReverseFlightConfig(new DataView(bytes.buffer));
      if (!c) return undefined;
      const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
      Object.assign(virtualReverseFlightConfig, {
        ...c,
        throttle_mode: Math.min(c.throttle_mode, THROTTLE_MODE_BIDIRECTIONAL),
        throttle_deadband: Math.min(c.throttle_deadband, 200),
        throttle_reverse_hysteresis: Math.min(
          c.throttle_reverse_hysteresis,
          200,
        ),
        throttle_reverse_limit: clamp(c.throttle_reverse_limit, 10, 100),
        reverse_motor_time: clamp(c.reverse_motor_time, 10, 1000),
        reverse_time_constant: clamp(c.reverse_time_constant, 50, 5000),
        reverse_fade: clamp(c.reverse_fade, 1, 50),
        reverse_motor_dwell: Math.min(c.reverse_motor_dwell, 250),
        reverse_vario_crossover: Math.min(c.reverse_vario_crossover, 200),
        reverse_vario_fade: clamp(c.reverse_vario_fade, 1, 100),
        esc_neutral: Math.min(c.esc_neutral, 2000),
      });
      return undefined;
    }
    case MSPCodes.MSP_SELECT_SETTING: {
      const index = requestData[0];
      if (index & RATE_PROFILE_MASK) {
        loadRateSlot(index & ~RATE_PROFILE_MASK);
      } else {
        loadPidSlot(index);
      }
      return undefined;
    }
    case MSPCodes.MSP_SET_PID_TUNING:
    case MSPCodes.MSP_SET_PID_PROFILE:
      storePidSlot();
      return undefined;
    case MSPCodes.MSP_SET_RC_TUNING:
      storeRateSlot();
      return undefined;
    // Like the FC, copying onto the active profile reloads it
    case MSPCodes.MSP_COPY_PROFILE: {
      const [type, dst, src] = requestData;
      if (type === 0) {
        pidSlots[dst] = clone(pidSlots[src]);
        if (dst === FC.CONFIG.profile) {
          loadPidSlot(dst);
        }
      } else if (type === 1) {
        rateSlots[dst] = clone(rateSlots[src]);
        if (dst === FC.CONFIG.rateProfile) {
          loadRateSlot(dst);
        }
      }
      return undefined;
    }
    case MSPCodes.MSP_SET_RESET_CURR_PID:
      pidSlots[FC.CONFIG.profile] = defaultPidSlot();
      loadPidSlot(FC.CONFIG.profile);
      return undefined;
    case MSPCodes.MSP2_WING_SET_TV_PID_CONFIG:
      storeTvSlot();
      return undefined;
    case MSPCodes.MSP2_WING_SELECT_TV_PROFILE:
      loadTvSlot(requestData[0]);
      return undefined;
    case MSPCodes.MSP2_WING_COPY_TV_PID_PROFILE: {
      const [dst, src] = requestData;
      tvSlots[dst] = clone(tvSlots[src]);
      if (dst === FC.CONFIG.tvProfile) {
        loadTvSlot(dst);
      }
      return undefined;
    }
    // Like the FC's validateAndFixServoConfig(): keep the center in the
    // signal range and min/max in their travel range. min/max aren't cut
    // against the center; the FC only limits them when working out the output.
    case MSPCodes.MSP_SET_SERVO_CONFIGURATION: {
      const index = requestData[0];
      const config = FC.SERVO_CONFIG[index];
      if (config) {
        clampServoConfig(config);
      }
      return undefined;
    }
    case MSPCodes.MSP2_WING_EFFECTIVE_PID_GAINS:
      return decodeVirtualReply(code, encodeEffectivePidGains());
    case MSPCodes.MSP2_WING_TV_EFFECTIVE_PID_GAINS:
      return decodeVirtualReply(code, encodeTvEffectivePidGains());
    case MSPCodes.MSP2_WING_SERVO_TIMING:
      return decodeVirtualReply(code, encodeServoTiming());
    case MSPCodes.MSP2_WING_SERVO_NAMES:
      return decodeVirtualReply(code, encodeServoNames());
    // Checked like the FC's setServoName(); the next MSP2_WING_SERVO_NAMES reads it back
    case MSPCodes.MSP2_WING_SET_SERVO_NAME: {
      const index = requestData[0];
      const name = String.fromCharCode(...requestData.slice(1)).trim();
      if (
        index < VIRTUAL_SERVO_COUNT &&
        name.length <= SERVO_NAME_BYTES &&
        /^[\x20-\x7E]*$/.test(name)
      ) {
        virtualServoNames[index] = name;
      }
      return new Uint8Array(0);
    }
    case MSPCodes.MSP2_WING_FBUS_SENSORS:
      return decodeVirtualReply(code, encodeFbusSensors());
    case MSPCodes.MSP2_WING_FBUS_SENSORS_STATUS:
      return decodeVirtualReply(code, encodeFbusSensorsStatus());
    case MSPCodes.MSP2_WING_SERIAL_STATUS:
      return decodeVirtualReply(code, encodeSerialStatus(requestData));
    case MSPCodes.MSP2_WING_FBUS_MASTER_TRIAL:
      return encodeFbusMasterTrial(requestData);
    // The sensors keep answering, so they show again at once with fresh counts
    case MSPCodes.MSP2_WING_CLEAR_FBUS_SENSORS:
      virtualFbusClearedAt = Date.now();
      return new Uint8Array(0);
    case MSPCodes.MSP2_WING_SET_MODE_OVERRIDE:
      applyVirtualModeOverride(requestData.slice(3));
      return new Uint8Array(0);
    // Acknowledged so the wizard sees it accepted; the servo readout stays
    // as seeded, as it does for servo overrides.
    case MSPCodes.MSP2_WING_SET_SERVO_PROBE:
      return new Uint8Array(0);
    default:
      return getVirtualEscResponse(code, requestData);
  }
}

// Like the FC, forced modes show in the MSP_STATUS mode flags (which the
// virtual FC never rewrites) until the next override replaces them. There is
// no clock here, so they don't lapse; the wizard clears them when done.
let virtualForcedModes = [];

function applyVirtualModeOverride(permanentIds) {
  for (const index of virtualForcedModes) {
    FC.CONFIG.mode &= ~(1 << index);
  }
  virtualForcedModes = permanentIds
    .map((id) => FC.AUX_CONFIG_IDS.indexOf(id))
    .filter((index) => index >= 0);
  for (const index of virtualForcedModes) {
    FC.CONFIG.mode |= 1 << index;
  }
}

function getVirtualEscResponse(code, requestData) {
  if (code === MSPCodes.MSP_ESC_PARAMETERS) {
    const buffer = currentVirtualEscBuffer();
    return buffer ? Uint8Array.from(buffer) : undefined;
  }
  if (code === MSPCodes.MSP_SET_ESC_PARAMETERS) {
    if (virtualEscManufacturerId && requestData) {
      virtualEscBuffers.set(
        virtualEscManufacturerId,
        Uint8Array.from(requestData),
      );
    }
    return new Uint8Array(0);
  }
  if (code === MSPCodes.MSP_SET_4WIF_ESC_FWD_PROG) {
    return new Uint8Array(0);
  }
  return undefined;
}

export function applyVirtualConfig() {
  FC.resetState();

  Object.assign(FC.CONFIG, {
    targetName: "VirtualFC",
    name: "VirtualFC",
    buildVersion: CONFIGURATOR.virtualFwVersion,
    flightControllerVersion: CONFIGURATOR.virtualFwVersion,
    flightControllerIdentifier: "WGFL",
    apiVersion: CONFIGURATOR.virtualApiVersion,
    motorCount: 2, // lets the motor 2 RPM filter group be exercised in virtual mode
    servoCount: 4,
    sampleRateHz: 4000,
    activeSensors: 63, // activate all sensors
  });

  // firmware pg/rx_input_backup.c: no backups, fixed priority
  FC.RX_INPUT_BACKUP_CONFIG.mode = RX_INPUT_BACKUP_MODE_PRIORITY;

  Object.assign(FC.ADVANCED_CONFIG, {
    pid_process_denom: 2,
  });

  // Not an FBUS mux build (STM32F7X2M): MSP2_WING_FBUS_MUX_CONFIG is unsupported there
  FC.FBUS_MUX = null;

  // Status
  Object.assign(FC.FLIGHT_STATS, {
    stats_total_flights: 7,
    stats_total_time_s: 6000,
    stats_min_armed_time_s: 30,
  });

  // Configuration
  FC.SERIAL_CONFIG.ports = new Array(6);
  FC.SERIAL_CONFIG.ports[0] = {
    identifier: 20,
    auxChannelIndex: 0,
    functions: ["MSP"],
    msp_baudrate: 115200,
    gps_baudrate: 57600,
    telemetry_baudrate: "AUTO",
    blackbox_baudrate: 115200,
  };

  for (let i = 1; i < FC.SERIAL_CONFIG.ports.length; i++) {
    FC.SERIAL_CONFIG.ports[i] = {
      identifier: i - 1,
      auxChannelIndex: 0,
      functions: [],
      msp_baudrate: 115200,
      gps_baudrate: 57600,
      telemetry_baudrate: "AUTO",
      blackbox_baudrate: 115200,
    };
  }

  FC.SERIAL_CONFIG.ports[1].functionMask = 64; // RX_SERIAL
  FC.SERIAL_CONFIG.ports[2].functionMask = 1024; // ESC_SENSOR
  FC.SERIAL_CONFIG.ports[3].functionMask = 2; // GPS

  // F.Bus master port wiring (pg/fbus_master.c defaults)
  Object.assign(FC.FBUS_MASTER_CONFIG, { pinSwap: false, inverted: true });

  // GPS source (pg/gps.c defaults). With the GPS port above, GPS is active.
  Object.assign(FC.GPS_CONFIG, {
    provider: 0, // NMEA
    ublox_sbas: 0,
    auto_config: 1,
    auto_baud: 0,
    home_point_once: 0,
    ublox_use_galileo: 0,
  });

  // Receiver
  FC.FEATURE_CONFIG.features.RX_SERIAL = true;
  FC.FEATURE_CONFIG.features.TELEMETRY = true;
  Object.assign(FC.RX_CONFIG, {
    serialrx_provider: 9, // CRSF
  });

  Object.assign(FC.RC_CONFIG, {
    rc_center: 1500,
    rc_deflection: 510,
    rc_min_throttle: 0,
    rc_max_throttle: 0,
    rc_roll_deadband: 5,
    rc_pitch_deadband: 5,
    rc_yaw_deadband: 5,
  });

  Object.assign(FC.ANALOG, {
    rssi: 700,
  });

  FC.RC_MAP = [0, 1, 3, 2, 5, 4, 6, 7];

  Object.assign(FC.TELEMETRY_CONFIG, {
    crsf_telemetry_mode: 1,
    crsf_telemetry_rate: 500,
    crsf_telemetry_ratio: 8,
    telemetry_sensors_list: [4, 5, 6, 7, 8],
  });

  FC.RC = {
    channels: new Array(16).fill(1500),
    active_channels: 16,
  };

  FC.RX_CHANNELS = new Array(16).fill(1500);
  FC.RC_COMMAND = new Array(16).fill(0);

  // Failsafe
  Object.assign(FC.RX_CONFIG, {
    rx_pulse_min: 885,
    rx_pulse_max: 2115,
  });

  for (let i = 0; i < 16; i++) {
    FC.RXFAIL_CONFIG[i] = {
      mode: i < 5 ? 0 : 1,
      value: 1500,
    };
  }

  // Power
  Object.assign(FC.BATTERY_CONFIG, {
    vbatmincellvoltage: 1,
    vbatmaxcellvoltage: 4,
    vbatwarningcellvoltage: 3,
    voltageMeterSource: 2, // ESC, the firmware default
    currentMeterSource: 2, // ESC, the firmware default
    hasProfileCells: true,
    // Two packs set up (a 3S and a 4S), the other profiles left at the firmware default of 0
    capacities: [2200, 3300, 0, 0, 0, 0],
    cellCounts: [3, 4, 0, 0, 0, 0],
    vbatmincellvoltages: [1, 1, 1, 1, 1, 1],
    vbatmaxcellvoltages: [4, 4, 4, 4, 4, 4],
    vbatfullcellvoltages: [3.9, 3.9, 3.9, 3.9, 3.9, 3.9],
    vbatwarningcellvoltages: [3, 3, 3, 3, 3, 3],
    mahWarningPercentage: 35,
  });

  Object.assign(FC.SMARTFUEL_CONFIG, {
    mode: 0,
    voltageDropRate: 10,
    chargeDropRate: 50,
    sagGain: 40,
  });

  Object.assign(FC.BATTERY_STATE, {
    mAhDrawn: 1000,
    amperage: 3,
  });
  // Cells, capacity, voltage and charge level follow the active profile
  selectVirtualBatteryProfile(0);

  // Gyro
  FC.FEATURE_CONFIG.features.DYN_NOTCH = true;
  FC.FEATURE_CONFIG.features.RPM_FILTER = true;

  Object.assign(FC.FILTER_CONFIG, {
    dyn_notch_count: 6,
    dyn_notch_q: 20,
    dyn_notch_min_hz: 50,
    dyn_notch_max_hz: 200,

    rpm_preset: 2,
    rpm_min_hz: 20,
  });

  // Motors
  FC.MOTOR_DATA = new Array(8);
  Object.assign(FC.MOTOR_CONFIG, {
    mincommand: 980,
    minthrottle: 1070,
    maxthrottle: 2000,
    motor_count_blheli: 2, // lets ESC2 (motor 2) be exercised in virtual mode
    motor_pwm_protocol: 0,
    motor_pwm_rate: 50,
    motor_poles: [8, 8, 8, 8],
    motor_rpm_lpf: [0, 0, 0, 0],
    use_dshot_telemetry: false,
    use_unsynced_pwm: false,
    motor1_gear_ratio: [1, 9],
    motor2_gear_ratio: [1, 5],
  });

  FC.FEATURE_CONFIG.features.ESC_SENSOR = true;
  FC.FEATURE_CONFIG.features.FREQ_SENSOR = true;
  Object.assign(FC.ESC_SENSOR_CONFIG, {
    protocol: 1,
  });

  Object.assign(FC.MOTOR_TELEMETRY_DATA, {
    rpm: [10_000],
    voltage: [11_000],
    current: [15_000],
    temperature: [250],
    temperature2: [250],
    invalidPercent: [500],
  });

  // Blackbox
  Object.assign(FC.BLACKBOX, {
    blackboxDevice: 1,
    blackboxMode: 2,
    supported: true,
    blackboxGracePeriod: 5,
    blackboxDenom: 2,
    blackboxRollingErase: 1,
  });

  Object.assign(FC.DATAFLASH, {
    ready: true,
    supported: true,
    sectors: 1024,
    totalSize: 128 * 1024 * 1024,
    usedSize: 64 * 1024 * 1024,
  });

  Object.assign(FC.SDCARD, {
    supported: false,
    state: 1,
    freeSizeKB: 1024,
    totalSizeKB: 2048,
  });

  Object.assign(FC.DEBUG_CONFIG, {
    debugMode: 0,
    debugAxis: 0,
    debugModeCount: 83,
  });

  FC.BEEPER_CONFIG.beepers = new Beepers(FC.CONFIG);
  FC.BEEPER_CONFIG.dshotBeaconConditions = new Beepers(FC.CONFIG, [
    "RX_LOST",
    "RX_SET",
  ]);

  FC.SERVO_CONFIG = new Array(24);
  for (let i = 0; i < FC.SERVO_CONFIG.length; i++) {
    FC.SERVO_CONFIG[i] = {
      mid: 1500,
      min: -600,
      max: 600,
      rneg: 500,
      rpos: 500,
      speed: 0,
      flags: 0,
    };
  }

  FC.ADJUSTMENT_RANGES = new Array(42);
  for (let i = 0; i < FC.ADJUSTMENT_RANGES.length; i++) {
    FC.ADJUSTMENT_RANGES[i] = {
      adjFunction: 0,
      enaChannel: 0,
      enaRange: {
        start: 1500,
        end: 1500,
      },
      adjChannel: 0,
      adjRange1: {
        start: 1500,
        end: 1500,
      },
      adjRange2: {
        start: 1500,
        end: 1500,
      },
      adjMin: 0,
      adjMax: 100,
      adjStep: 1,
    };
  }

  FC.LED_STRIP = new Array(256);
  for (let i = 0; i < FC.LED_STRIP.length; i++) {
    FC.LED_STRIP[i] = {
      x: 0,
      y: 0,
      functions: ["c"],
      color: 0,
      directions: [],
      parameters: 0,
    };
  }

  Object.assign(FC.ANALOG, {
    voltage: 12,
    mAhdrawn: 1200,
    amperage: 3,
  });

  FC.SENSOR_CONFIG = {
    acc_hardware: 1,
    baro_hardware: 1,
    mag_hardware: 1,
  };

  // Mirrors the boxes wingflight-firmware reports (msp/msp_box.c) for a board with an
  // accelerometer and no GPS or LED strip: names and permanent IDs pair by index. The
  // firmware always offers the thrust vector modes; they are last here so the mode bits
  // of the others keep their place.
  FC.AUX_CONFIG = [
    "ARM",
    "ANGLE",
    "TRAINER",
    "ATT HOLD",
    "FAILSAFE",
    "PASSTHROUGH",
    "PREARM",
    "BEEPER",
    "BEEPER MUTE",
    "BLACKBOX",
    "BLACKBOX ERASE",
    "GOVERNOR",
    "MANUAL",
    "TRIM CAPTURE",
    "RATE",
    "THRUST VECTOR",
    "THRUST VECTOR ATTITUDE HOLD",
  ];
  FC.AUX_CONFIG_IDS = [
    0, 1, 47, 6, 27, 12, 36, 13, 52, 26, 31, 55, 59, 60, 66, 63, 64,
  ];

  // Modes: ARM on AUX1 high, ANGLE on AUX2 mid; the rest of the
  // MAX_MODE_ACTIVATION_CONDITION_COUNT slots unused, as the FC reports them.
  FC.MODE_RANGES = Array.from({ length: 20 }, () => ({
    id: 0,
    auxChannelIndex: 0,
    range: { start: 900, end: 900 },
  }));
  FC.MODE_RANGES_EXTRA = Array.from({ length: 20 }, () => ({
    id: 0,
    modeLogic: 0,
    linkedTo: 0,
  }));
  FC.MODE_RANGES[0] = {
    id: 0,
    auxChannelIndex: 0,
    range: { start: 1700, end: 2100 },
  };
  FC.MODE_RANGES[1] = {
    id: 1,
    auxChannelIndex: 1,
    range: { start: 1300, end: 1700 },
  };
  FC.MODE_RANGES_EXTRA[1].id = 1;

  // Profiles/Rates/Thrust Vector (also sets FC.PIDS, PID_PROFILE, RC_TUNING,
  // TV_PIDS and TV_PID_PROFILE from the active slots)
  resetProfileSlots();

  FC.GAIN_CURVES = Array.from({ length: GainCurve.CURVE_COUNT }, () =>
    GainCurve.nullCurve(),
  );

  // Mixer: pg/mixer.c defaults - regular airplane, 2 ailerons + elevator +
  // rudder on S1-S4 and throttle on M1
  FC.MIXER_CONFIG.model_type = 0;

  FC.MIXER_INPUTS = Array.from({ length: 35 }, (_, i) => {
    if (i === 0) return { rate: 0, min: 0, max: 0 }; // MIXER_IN_NONE
    if (i === 4) return { rate: 1000, min: 0, max: 1000 }; // stabilized throttle
    return { rate: 1000, min: -1000, max: 1000 };
  });

  const SERVO_OUTPUT = 1; // MIXER_SERVO_OFFSET
  const MOTOR_OUTPUT = 27; // MIXER_MOTOR_OFFSET
  const mixerRule = (src, dst, weight) => ({
    oper: 1, // MIXER_OP_SET
    src,
    dst,
    offset: 0,
    weight,
    weightNeg: weight,
    speed: 0,
    curve: 0,
    condition: 0,
    role: 0,
  });
  FC.MIXER_RULES = [
    mixerRule(1, SERVO_OUTPUT + 0, 1000), // left aileron
    mixerRule(1, SERVO_OUTPUT + 1, -1000), // right aileron
    mixerRule(2, SERVO_OUTPUT + 2, 1000), // elevator
    mixerRule(3, SERVO_OUTPUT + 3, 1000), // rudder
    mixerRule(4, MOTOR_OUTPUT + 0, 1000), // motor
  ];
  while (FC.MIXER_RULES.length < 32) {
    FC.MIXER_RULES.push({ ...mixerRule(0, 0, 0), oper: 0 });
  }

  FC.MIXER_CURVES = Array.from({ length: MixerCurve.CURVE_COUNT }, () =>
    MixerCurve.nullCurve(),
  );

  // One balance curve per servo, same count as MSP_SERVO_CONFIGURATIONS
  FC.SERVO_CURVES = FC.SERVO_CONFIG.map(() => ServoBalanceCurve.nullCurve());

  // Failsafe/arming: pg/failsafe.c and pg/arming.c defaults
  Object.assign(FC.FAILSAFE_CONFIG, {
    failsafe_delay: 15,
    failsafe_off_delay: 10,
    failsafe_throttle: 1000,
    failsafe_switch_mode: 0,
    failsafe_throttle_low_delay: 100,
    failsafe_procedure: 1, // drop
    failsafe_recovery_delay: 10,
  });
  FC.ARMING_CONFIG.auto_disarm_delay = 5;

  // Power: ADC battery + BEC voltage meters and the battery current meter,
  // with pg/voltage.c / pg/current.c calibration defaults
  FC.VOLTAGE_METERS = [
    { id: 10, voltage: 12 },
    { id: 20, voltage: 5.1 },
  ];
  FC.VOLTAGE_METER_CONFIGS = FC.VOLTAGE_METERS.map(({ id }) => ({
    id,
    sensorType: 1, // ADC
    vbatscale: 110,
    vbatresdivval: 10,
    vbatresdivmultiplier: 1,
  }));
  FC.CURRENT_METERS = [{ id: 10, amperage: 3, mAhDrawn: 1200 }];
  FC.CURRENT_METER_CONFIGS = [
    { id: 10, sensorType: 1, scale: 400, offset: 0 }, // ADC
  ];

  // LED strip: io/ledstrip.c's hsv[] palette (padded to
  // LED_CONFIGURABLE_COLOR_COUNT) and default mode/special colors, in
  // MSP_LED_STRIP_MODECOLOR order
  FC.LED_COLORS = [
    [0, 0, 0],
    [0, 255, 255],
    [0, 0, 255],
    [30, 0, 255],
    [60, 0, 255],
    [90, 0, 255],
    [120, 0, 255],
    [150, 0, 255],
    [180, 0, 255],
    [210, 0, 255],
    [240, 0, 255],
    [270, 0, 255],
    [300, 0, 255],
    [330, 0, 255],
    [0, 0, 0],
    [0, 0, 0],
  ].map(([h, s, v]) => ({ h, s, v }));

  const WHITE = 1,
    RED = 2,
    ORANGE = 3,
    YELLOW = 4,
    GREEN = 6,
    MINT = 7;
  const CYAN = 8,
    BLUE = 10,
    VIOLET = 11,
    PINK = 13;
  const modeColors = [
    [WHITE, VIOLET, RED, PINK, BLUE, ORANGE], // orientation
    [0, 0, 0, 0, 0, 0], // reserved, was horizon
    [CYAN, VIOLET, YELLOW, PINK, BLUE, ORANGE], // angle
    [MINT, VIOLET, ORANGE, PINK, BLUE, ORANGE], // rescue
  ];
  const specialColors = [GREEN, BLUE, WHITE, 0, 0, RED, ORANGE, GREEN, 0, 0, 0];
  FC.LED_MODE_COLORS = [
    ...modeColors.flatMap((colors, mode) =>
      colors.map((color, direction) => ({ mode, direction, color })),
    ),
    ...specialColors.map((color, direction) => ({ mode: 4, direction, color })),
    { mode: 5, direction: 0, color: 3 }, // LED_AUX_CHANNEL: throttle
  ];
}

if (import.meta.hot) {
  import.meta.hot.accept((newModule) => {
    if (CONFIGURATOR.virtualMode) {
      newModule?.applyVirtualConfig();
    }
  });
}
