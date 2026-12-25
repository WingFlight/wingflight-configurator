// Translates CLI backups made before MSP API 22.17 (DAMPED base mode) into
// the current settings model. The old firmware was always in rate mode, had
// a separate Shape (`srate`) exponent, an absolute F gain (0-1000), no
// throws, and saved servo trims that were removed. The translation below
// keeps as much of the old model as the new settings can represent:
//
//  - base mode is forced to the new default DAMPED (RATE is only the RATE
//    switch now); the retired TRADITIONAL switch (box 65) is dropped, and
//    `rate_default` lines are removed from any backup;
//  - old Shape + Expo curves are folded into the shared cubic Expo (matching
//    at half stick, leaving the default 30 / Shape 5 alone);
//  - throws are set to the old full-stick MANUAL travel at the default F;
//  - old F gains are converted to the new 0-200% feedforward match so the
//    full-stick feedforward matches the old RATE gain;
//  - old saved servo trims (`servo trim`) are folded into the servo center
//    and end stops, since saved trims no longer exist;
//  - removed Shape/servo-trim adjustments and removed settings are dropped.
//
// A bidirectional (4D) setup was flown in rate mode with the MANUAL travel its own F
// gain gave, so on top of that:
//
//  - RATE is put on a mode slot that is always on: in DAMPED nothing would hold the
//    attitude while the thrust is reversed;
//  - throws come from the F gain of the PID profile flown with each rate profile instead
//    of the default one: the active pair, and the pairs one switch clearly selects together;
//  - an always-on THRUST VECTOR range is widened so 125 % endpoints stay inside it;
//  - the servos' own update rates become the one `servo_pwm_rate`: a 4D model's servos
//    at 50 Hz instead of 333 Hz would follow the gimbal and the reversal later;
//  - `reverse_coupled_axes` becomes the per-axis `reverse_*_gyro = THRUST`.
//
// 4D test builds could also fly an axis damped with `p_setpoint_weight` 0. That becomes
// `*_rate_mode = OFF`, the RATE switch leaving the axis DAMPED. A weight between 0 and 100
// has no equivalent: the axis flies RATE and the setting is reported as dropped.
//
// The shape of the stick curve and the fact that old profiles combine
// freely mean the result is a best fit: the user still has to double-check
// the model before flying.

const DAMPED_BASE_MODE_API = { major: 22, minor: 17 };
const BACKUP_API_VERSION = /^#.*\bMSP API:\s*(\d+)\.(\d+)/m;

const PROFILE_COUNT = 6;
const AXES = ["roll", "pitch", "yaw"];
const SERVO_COUNT = 24;

const OLD_DEFAULT_RC_RATES = [50, 40, 30];
const OLD_DEFAULT_RC_EXPO = [30, 30, 30];
const OLD_DEFAULT_S_RATE = [5, 5, 5];
const OLD_DEFAULT_F_GAIN = [65, 65, 65];
const OLD_DEFAULT_EXPO = 30;
const OLD_DEFAULT_SRATE = 5;

const OLD_F_GAIN_MIN = 50;
const OLD_F_TERM_SCALE = 0.000025;
const OLD_MANUAL_MIN_THROW = 0.3;
const NEW_DEFAULT_GYRO_AUTHORITY = 40;

const PWM_SERVO_COUNT = 8;
const DEFAULT_MIX_SERVOS = [1, 2, 3, 4];
const DEFAULT_SERVO_RATE = 50;
const MAX_SERVO_RATE = 333;

const RATE_BOX_ID = 66;
const THRUST_VECTOR_BOX_ID = 63;
const MODE_SLOT_COUNT = 20; // MAX_MODE_ACTIVATION_CONDITION_COUNT
// The widest range the firmware stores. A range's end is exclusive.
const ALWAYS_ON_RANGE = ["875", "2125"];

// Settings of 4D test builds that no longer exist, with the value that did nothing.
const REMOVED_4D_SETTINGS = new Map([
  ["reverse_surface_gain", /^100$/],
  // 0 becomes *_rate_mode = OFF, see emitProfile()
  ["p_setpoint_weight", /^(0|100)(\s*,\s*(0|100))*$/],
]);

const DEFAULT_SERVO = {
  mid: 1500,
  min: -600,
  max: 600,
  rneg: 500,
  rpos: 500,
  speed: 0,
  flags: 0,
};

const OLD_EXPO_NAMES = new Set([
  "roll_expo",
  "pitch_expo",
  "yaw_expo",
  "roll_srate",
  "pitch_srate",
  "yaw_srate",
]);
const OLD_F_GAIN_NAMES = new Set(["roll_f_gain", "pitch_f_gain", "yaw_f_gain"]);
const REMOVED_ADJUSTMENT_FUNCTIONS = new Set([5, 6, 7, 89, 90, 91]);
const F_GAIN_ADJUSTMENT_AXIS = new Map([
  [17, 1], // PITCH_F_GAIN
  [21, 0], // ROLL_F_GAIN
  [25, 2], // YAW_F_GAIN
]);

const RATE_PROFILE_ADJUSTMENT = 1;
const PID_PROFILE_ADJUSTMENT = 2;
const ADJUSTMENT_ALWAYS_ENABLED = 255;
const ADJUSTMENT_RANGE_MARGIN = 25; // CONTINUOUS_RANGE_MARGIN
// Channel values of switches with 2, 3 and 6 positions.
const SWITCH_POSITIONS = [1000, 1200, 1400, 1500, 1600, 1800, 2000];

function parseBackupApiVersion(text) {
  const match = text ? BACKUP_API_VERSION.exec(text) : null;
  if (!match) {
    return null;
  }
  return { major: Number(match[1]), minor: Number(match[2]) };
}

function backupPredatesDampedBaseMode(text) {
  const version = parseBackupApiVersion(text);
  return (
    !!version &&
    (version.major < DAMPED_BASE_MODE_API.major ||
      (version.major === DAMPED_BASE_MODE_API.major &&
        version.minor < DAMPED_BASE_MODE_API.minor))
  );
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function parseIntValue(value, fallback) {
  const parsed = Number.parseInt(String(value).trim(), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function axisIndex(name) {
  return AXES.indexOf(name);
}

// Old rate curve: x(1-e) + x^(srate/16 + 2) * e. New curve: x(1-e') + x^3 * e'.
// Match both at half stick so small and full stick stay where they were.
function translateExpo(expo, srate) {
  if (expo === OLD_DEFAULT_EXPO && srate === OLD_DEFAULT_SRATE) {
    return OLD_DEFAULT_EXPO;
  }
  const e = clamp(expo, 0, 100) / 100;
  const shape = clamp(srate, 0, 100) / 16 + 2;
  const x = 0.5;
  const oldCurve = x * (1 - e) + Math.pow(x, shape) * e;
  const cubicExpo = (x - oldCurve) / (x - x * x * x);
  return Math.round(clamp(cubicExpo, 0, 1) * 100);
}

// New throws are the old full-stick MANUAL travel at the default F gain
// (the same formula the new firmware's own throw defaults use).
function oldFullStickThrow(rcRate, fGain) {
  const fullRate = rcRate * 5;
  return Math.max(
    OLD_F_TERM_SCALE * fGain * fullRate,
    OLD_MANUAL_MIN_THROW,
  );
}

function translateThrow(rcRate, fGain = OLD_DEFAULT_F_GAIN[0]) {
  const oldThrow = oldFullStickThrow(rcRate, fGain);
  return Math.round(clamp(oldThrow, 0.1, 1) * 100);
}

function parseServoLine(tokens) {
  if (tokens.length < 9) {
    return null;
  }
  // Nine values: the form that still had the servo's own update rate after rpos.
  const fields = tokens.slice(2, 10);
  if (fields.length === 8) {
    fields.splice(5, 1);
  }
  const values = fields.map((token) => parseIntValue(token, NaN));
  if (values.some((value) => !Number.isFinite(value))) {
    return null;
  }
  return {
    mid: values[0],
    min: values[1],
    max: values[2],
    rneg: values[3],
    rpos: values[4],
    speed: values[5],
    flags: values[6],
  };
}

function applyServoTrim(servo, trim) {
  if (!trim) {
    return servo;
  }
  // Old output was `mid + clamp(scale * signal + trim, min, max)`. A new
  // servo has no trim, so move the center by trim and shift min/max the
  // other way to keep the same absolute end stops.
  return {
    ...servo,
    mid: clamp(servo.mid + trim, 1000, 2000),
    min: clamp(servo.min - trim, -1000, 0),
    max: clamp(servo.max - trim, 0, 1000),
  };
}

function formatServoLine(index, servo) {
  return `servo ${index} ${servo.mid} ${servo.min} ${servo.max} ${servo.rneg} ${servo.rpos} ${servo.speed} ${servo.flags}`;
}

// The one update rate for servos that each had their own: the lowest among the PWM
// servos in the mix, so no servo gets more than it was set to. Null when the backup
// has no per-servo rates or the rate would be the default.
function commonServoRate(records) {
  const rates = new Map();
  const mixed = new Set();
  for (const record of records) {
    if (record.type === "servo") {
      const tokens = record.trimmed.split(/\s+/);
      if (tokens.length === 10) {
        rates.set(record.index, parseIntValue(tokens[7], DEFAULT_SERVO_RATE));
      }
    }
    const rule = /^mixer\s+rule\s+\d+\s+\S+\s+\S+\s+S(\d+)\b/i.exec(record.trimmed);
    if (rule && Number(rule[1]) >= 1 && Number(rule[1]) <= PWM_SERVO_COUNT) {
      mixed.add(Number(rule[1]));
    }
  }
  // A diff leaves out the default mix, and servos with default settings.
  const used = mixed.size > 0 ? [...mixed] : DEFAULT_MIX_SERVOS;
  const rate = Math.min(...used.map((i) => rates.get(i) ?? DEFAULT_SERVO_RATE));
  return rate > DEFAULT_SERVO_RATE ? Math.min(rate, MAX_SERVO_RATE) : null;
}

function isEmptyModeSlot(tokens) {
  return (
    tokens[2] === "0" &&
    parseIntValue(tokens[4], 0) >= parseIntValue(tokens[5], 0) &&
    parseIntValue(tokens[7], 0) === 0
  );
}

// The profile (0-based) a continuous profile adjustment selects at a channel value, or
// null where it leaves the profile alone. Same mapping as processRcAdjustments().
function adjustedProfile(adjustment, channelValue) {
  const { lower, upper, min, max } = adjustment;
  const width = upper - lower;
  const span = max - min;
  let value = min; // the firmware holds a selector with a single value wherever the channel is
  if (span !== 0) {
    if (width <= 0 || span < 0) {
      return null;
    }
    const margin = Math.max(ADJUSTMENT_RANGE_MARGIN, Math.trunc(width / (span * 2)));
    if (channelValue <= lower - margin || channelValue >= upper + margin) {
      return null;
    }
    value += Math.trunc(((channelValue - lower) * span + Math.trunc(width / 2)) / width);
  }
  return clamp(clamp(value, min, max), 1, PROFILE_COUNT) - 1;
}

// The PID profile flown with each rate profile, as far as the backup tells: the active two,
// and those that adjustments on the same channel select together. The backup doesn't say
// which positions the switch has, so a rate profile that meets more than one PID profile
// over all of them is left out, like one that meets none.
function pairProfiles(adjustments, activeProfile, activeRateProfile) {
  const partners = new Map();
  for (const rate of adjustments.filter((a) => a.func === RATE_PROFILE_ADJUSTMENT)) {
    for (const pid of adjustments.filter(
      (a) => a.func === PID_PROFILE_ADJUSTMENT && a.channel === rate.channel,
    )) {
      for (const position of SWITCH_POSITIONS) {
        const rateProfile = adjustedProfile(rate, position);
        const pidProfile = adjustedProfile(pid, position);
        if (rateProfile !== null && pidProfile !== null) {
          partners.set(
            rateProfile,
            (partners.get(rateProfile) ?? new Set()).add(pidProfile),
          );
        }
      }
    }
  }
  const pairs = [...partners]
    .filter(([, pidProfiles]) => pidProfiles.size === 1)
    .map(([rateProfile, [pidProfile]]) => [rateProfile, pidProfile]);
  return new Map([...pairs, [activeRateProfile, activeProfile]]);
}

// adjfunc <index> <func> <enable ch> <start> <end> <ch> <start> <end> <start> <end> <step> <min> <max>
// The always enabled, continuous ones.
function continuousAdjustments(records) {
  return records
    .filter((record) => record.type === "adjfunc" && record.tokens.length >= 14)
    .map((record) => record.tokens.slice(2).map((token) => parseIntValue(token, 0)))
    .filter((t) => t[1] === ADJUSTMENT_ALWAYS_ENABLED && t[9] === 0)
    .map((t) => ({
      func: t[0],
      channel: t[4],
      lower: t[5],
      upper: t[6],
      min: t[10],
      max: t[11],
    }));
}

// Puts RATE on a slot that is on over the whole channel, and widens a THRUST VECTOR
// range meant to be always on. Changes `records`; returns whether RATE was added.
function translate4dModes(records) {
  const aux = records.filter((record) => record.type === "aux");
  for (const record of aux) {
    const tokens = record.tokens;
    if (
      tokens[2] === String(THRUST_VECTOR_BOX_ID) &&
      parseIntValue(tokens[4], 1500) <= 900 &&
      parseIntValue(tokens[5], 1500) >= 2100
    ) {
      [tokens[4], tokens[5]] = ALWAYS_ON_RANGE;
      record.raw = tokens.join(" ");
    }
  }

  if (aux.some((record) => record.tokens[2] === String(RATE_BOX_ID))) {
    return false;
  }
  // A dump lists every slot, a diff only the ones in use.
  const bySlot = new Map(
    aux.map((record) => [parseIntValue(record.tokens[1], -1), record]),
  );
  for (let slot = 0; slot < MODE_SLOT_COUNT; slot++) {
    const existing = bySlot.get(slot);
    if (existing && !isEmptyModeSlot(existing.tokens)) {
      continue;
    }
    const raw = `aux ${slot} ${RATE_BOX_ID} 0 ${ALWAYS_ON_RANGE.join(" ")} 0 0`;
    const record = { raw, trimmed: raw, type: "aux", tokens: raw.split(" ") };
    if (existing) {
      records[records.indexOf(existing)] = record;
      return true;
    }
    // after the last mode line, else before the first profile (or the save)
    let at = aux.length > 0 ? records.indexOf(aux.at(-1)) + 1 : -1;
    if (at < 0) {
      at = records.findIndex(
        (r) =>
          r.type === "profile" ||
          r.type === "rateprofile" ||
          /^(save|batch\s+end)\b/i.test(r.trimmed),
      );
    }
    records.splice(at < 0 ? records.length : at, 0, record);
    return true;
  }
  return false;
}

/**
 * Translates a pre-22.17 CLI backup to the current settings. Returns the
 * (possibly unchanged) text, whether it was an old backup, and any notes
 * about lines/values that were dropped or approximated. For a bidirectional (4D)
 * setup `bidirectional` is true, `rateAdded` tells whether an always-on RATE mode
 * was added and `dropped` lists removed settings that had an effect.
 */
export function migrateBackupForDampedBaseMode(text) {
  const predates = backupPredatesDampedBaseMode(text);
  if (!predates && !/^\s*set\s+rate_default\s*=/im.test(text)) {
    return { text, migrated: false, notes: [] };
  }

  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const notes = [];

  const rateProfiles = Array.from({ length: PROFILE_COUNT }, () => ({
    rcRate: [...OLD_DEFAULT_RC_RATES],
    expo: [...OLD_DEFAULT_RC_EXPO],
    srate: [...OLD_DEFAULT_S_RATE],
  }));
  const pidProfiles = Array.from({ length: PROFILE_COUNT }, () => ({
    fGain: [...OLD_DEFAULT_F_GAIN],
    damped: [false, false, false],
  }));

  const records = [];
  const servoTrims = new Map();
  const servoLines = new Set();

  let currentProfile = 0;
  let currentRateProfile = 0;
  let pendingProfileRestore = false;
  let pendingRateRestore = false;
  let restoredProfile = null;
  let lastProfile = 0;
  let restoredRateProfile = null;
  let lastRateProfile = 0;
  let hasProfileHeader = false;
  let hasRateProfileHeader = false;
  let hadTraditionalSwitch = false;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    const record = { raw, trimmed, type: "other" };
    records.push(record);

    if (!trimmed) {
      continue;
    }
    if (trimmed.startsWith("#")) {
      if (/restore original profile selection/i.test(trimmed)) {
        pendingProfileRestore = true;
      }
      if (/restore original rateprofile selection/i.test(trimmed)) {
        pendingRateRestore = true;
      }
      record.type = "comment";
      continue;
    }

    let match;
    if ((match = /^profile\s+(\d+)\b/i.exec(trimmed))) {
      record.type = "profile";
      record.index = Number(match[1]);
      lastProfile = record.index;
      if (pendingProfileRestore) {
        record.restore = true;
        restoredProfile = record.index;
        pendingProfileRestore = false;
        currentProfile = record.index;
      } else {
        record.header = true;
        hasProfileHeader = true;
        currentProfile = record.index;
      }
      continue;
    }
    if ((match = /^rateprofile\s+(\d+)\b/i.exec(trimmed))) {
      record.type = "rateprofile";
      record.index = Number(match[1]);
      lastRateProfile = record.index;
      if (pendingRateRestore) {
        record.restore = true;
        restoredRateProfile = record.index;
        pendingRateRestore = false;
        currentRateProfile = record.index;
      } else {
        record.header = true;
        hasRateProfileHeader = true;
        currentRateProfile = record.index;
      }
      continue;
    }
    if ((match = /^set\s+([a-z0-9_]+)\s*=\s*(.*)$/i.exec(trimmed))) {
      record.type = "set";
      record.name = match[1].toLowerCase();
      record.value = match[2].trim();

      const axis = axisIndex(record.name.replace(/_(rc_rate|expo|srate|f_gain)$/, ""));
      if (axis >= 0) {
        if (record.name.endsWith("_rc_rate")) {
          rateProfiles[clamp(currentRateProfile, 0, PROFILE_COUNT - 1)].rcRate[axis] =
            parseIntValue(record.value, OLD_DEFAULT_RC_RATES[axis]);
        } else if (record.name.endsWith("_expo")) {
          rateProfiles[clamp(currentRateProfile, 0, PROFILE_COUNT - 1)].expo[axis] =
            parseIntValue(record.value, OLD_DEFAULT_EXPO);
        } else if (record.name.endsWith("_srate")) {
          rateProfiles[clamp(currentRateProfile, 0, PROFILE_COUNT - 1)].srate[axis] =
            parseIntValue(record.value, OLD_DEFAULT_SRATE);
        } else if (record.name.endsWith("_f_gain")) {
          pidProfiles[clamp(currentProfile, 0, PROFILE_COUNT - 1)].fGain[axis] =
            parseIntValue(record.value, OLD_DEFAULT_F_GAIN[axis]);
        }
      } else if (record.name === "p_setpoint_weight") {
        const weights = record.value.split(",");
        pidProfiles[clamp(currentProfile, 0, PROFILE_COUNT - 1)].damped = AXES.map(
          (_, i) => parseIntValue(weights[i], 100) === 0,
        );
      }
      continue;
    }
    if ((match = /^servo\s+trim\s+(\d+)\s+(-?\d+)\s*$/i.exec(trimmed))) {
      record.type = "servo_trim";
      record.index = Number(match[1]);
      record.trim = Number(match[2]);
      servoTrims.set(record.index, record.trim);
      continue;
    }
    if ((match = /^servo\s+(\d+)\s+/i.exec(trimmed))) {
      record.type = "servo";
      record.index = Number(match[1]);
      if (record.index >= 1 && record.index <= SERVO_COUNT) {
        servoLines.add(record.index);
      }
      continue;
    }
    if (/^adjfunc\s+/i.test(trimmed)) {
      record.type = "adjfunc";
      record.tokens = trimmed.split(/\s+/);
      continue;
    }
    if (/^aux\s+/i.test(trimmed)) {
      record.type = "aux";
      record.tokens = trimmed.split(/\s+/);
      if (record.tokens[2] === "65" || record.tokens[7] === "65") {
        hadTraditionalSwitch = true;
      }
      continue;
    }
  }

  const activeRateProfile = clamp(
    restoredRateProfile ?? lastRateProfile ?? 0,
    0,
    PROFILE_COUNT - 1,
  );

  const settings = new Map(
    records.filter((r) => r.type === "set").map((r) => [r.name, r.value]),
  );
  const bidirectional =
    predates && /^BIDIRECTIONAL$/i.test(settings.get("throttle_mode") ?? "");
  const rateAdded = bidirectional && translate4dModes(records);
  const servoRate =
    bidirectional && !settings.has("servo_pwm_rate")
      ? commonServoRate(records)
      : null;
  const dropped = [];

  const activeProfile = clamp(restoredProfile ?? lastProfile, 0, PROFILE_COUNT - 1);
  const pidOfRate = bidirectional
    ? pairProfiles(continuousAdjustments(records), activeProfile, activeRateProfile)
    : new Map();
  // An F gain adjusted in flight has one range for all profiles, so the axis needs one
  // conversion for all of them: no pairs.
  const adjustedAxes = new Set(
    records
      .filter((record) => record.type === "adjfunc")
      .map((record) => F_GAIN_ADJUSTMENT_AXIS.get(parseIntValue(record.tokens[2], -1))),
  );
  const pidProfileFor = (rateProfile, axis) =>
    adjustedAxes.has(axis)
      ? activeProfile
      : (pidOfRate.get(rateProfile) ?? activeProfile);
  // The rate profile whose throw came from this PID profile's own F gain: the active one
  // if it did, else the first.
  const rateProfileFor = (pidProfile, axis) =>
    [activeRateProfile, ...rateProfiles.keys()].find(
      (index) =>
        pidOfRate.has(index) && pidProfileFor(index, axis) === pidProfile,
    ) ?? activeRateProfile;
  const throws = rateProfiles.map((profile, index) =>
    profile.rcRate.map((rcRate, axis) =>
      translateThrow(
        rcRate,
        bidirectional
          ? pidProfiles[pidProfileFor(index, axis)].fGain[axis]
          : undefined,
      ),
    ),
  );
  const expos = rateProfiles.map((profile) =>
    profile.expo.map((expo, axis) =>
      translateExpo(expo, profile.srate[axis]),
    ),
  );

  const convertFGain = (axis, oldGain, rateProfile = activeRateProfile) => {
    const rcRate = rateProfiles[rateProfile].rcRate[axis];
    const throwFraction = (throws[rateProfile][axis] || 30) / 100;
    const oldTerm = OLD_F_TERM_SCALE * oldGain * rcRate * 5;
    return Math.round(clamp((100 * oldTerm) / throwFraction, 0, 200));
  };
  const fGains = pidProfiles.map((profile, index) =>
    profile.fGain.map((oldGain, axis) =>
      convertFGain(axis, oldGain, rateProfileFor(index, axis)),
    ),
  );

  const gyroAuthority = hadTraditionalSwitch
    ? [100, 100, 100]
    : [NEW_DEFAULT_GYRO_AUTHORITY, NEW_DEFAULT_GYRO_AUTHORITY, NEW_DEFAULT_GYRO_AUTHORITY];

  const output = [];
  let emittedProfile = false;
  let emittedRateProfile = false;

  const emitProfile = (index) => {
    if (!predates || index < 0 || index >= PROFILE_COUNT) {
      return;
    }
    const values = fGains[index];
    const damped = pidProfiles[index].damped;
    // The damper of the test builds had no cap by default. A `gyro_authority` of the
    // backup's own comes after these lines and wins.
    const authority = gyroAuthority.map((value, i) => (damped[i] ? 100 : value));
    output.push(
      `set roll_f_gain = ${values[0]}`,
      `set pitch_f_gain = ${values[1]}`,
      `set yaw_f_gain = ${values[2]}`,
      `set gyro_authority = ${authority.join(",")}`,
      "set iterm_stick_limit = 0,0,0",
      ...AXES.filter((_, i) => damped[i]).map((axis) => `set ${axis}_rate_mode = OFF`),
    );
    emittedProfile = true;
  };

  const emitRateProfile = (index) => {
    if (!predates || index < 0 || index >= PROFILE_COUNT) {
      return;
    }
    const expo = expos[index];
    const thr = throws[index];
    output.push(
      `set roll_expo = ${expo[0]}`,
      `set pitch_expo = ${expo[1]}`,
      `set yaw_expo = ${expo[2]}`,
      `set throw = ${thr.join(",")}`,
    );
    emittedRateProfile = true;
  };

  const translated = new Set();
  for (const record of records) {
    switch (record.type) {
      case "profile":
        output.push(record.raw);
        if (record.header) {
          emitProfile(record.index);
        }
        break;
      case "rateprofile":
        output.push(record.raw);
        if (record.header) {
          emitRateProfile(record.index);
        }
        break;
      case "set":
        if (record.name === "rate_default") {
          if (!translated.has("rate_default")) {
            notes.push("removed rate_default setting");
            translated.add("rate_default");
          }
          break;
        }
        if (!predates) {
          output.push(record.raw);
          break;
        }
        if (record.name === "throw_expo") {
          notes.push("removed throw_expo setting");
          translated.add("throw_expo");
          break;
        }
        if (REMOVED_4D_SETTINGS.has(record.name)) {
          if (!REMOVED_4D_SETTINGS.get(record.name).test(record.value)) {
            const line = `${record.name} = ${record.value}`;
            if (!dropped.includes(line)) dropped.push(line);
          }
          break;
        }
        if (record.name === "reverse_coupled_axes") {
          const mask = parseIntValue(record.value, 0);
          AXES.forEach((axis, index) => {
            const name = `reverse_${axis}_gyro`;
            if (mask & (1 << index) && !settings.has(name)) {
              output.push(`set ${name} = THRUST`);
            }
          });
          break;
        }
        if (OLD_EXPO_NAMES.has(record.name)) {
          translated.add("rate");
          break;
        }
        if (OLD_F_GAIN_NAMES.has(record.name)) {
          translated.add("f_gain");
          break;
        }
        output.push(record.raw);
        if (record.name === "throttle_mode" && servoRate) {
          output.push(`set servo_pwm_rate = ${servoRate}`);
        }
        break;
      case "aux": {
        const tokens = record.tokens;
        if (predates && (tokens[2] === "65" || tokens[7] === "65")) {
          translated.add("traditional");
          break;
        }
        output.push(record.raw);
        break;
      }
      case "servo": {
        if (!predates) {
          output.push(record.raw);
          break;
        }
        const trim = servoTrims.get(record.index);
        if (!trim) {
          output.push(record.raw);
          break;
        }
        const tokens = record.trimmed.split(/\s+/);
        const servo = parseServoLine(tokens);
        if (!servo) {
          output.push(record.raw);
          break;
        }
        output.push(formatServoLine(record.index, applyServoTrim(servo, trim)));
        translated.add("servo_trim");
        break;
      }
      case "servo_trim": {
        if (!predates) {
          output.push(record.raw);
          break;
        }
        if (!record.trim || servoLines.has(record.index)) {
          break;
        }
        if (record.index < 1 || record.index > SERVO_COUNT) {
          break;
        }
        const servo = applyServoTrim(DEFAULT_SERVO, record.trim);
        output.push(formatServoLine(record.index, servo));
        translated.add("servo_trim");
        break;
      }
      case "adjfunc": {
        if (!predates) {
          output.push(record.raw);
          break;
        }
        const tokens = [...record.tokens];
        const func = parseIntValue(tokens[2], -1);
        if (REMOVED_ADJUSTMENT_FUNCTIONS.has(func)) {
          notes.push(`removed adjustment function ${func}`);
          translated.add("adjfunc");
          break;
        }
        const axis = F_GAIN_ADJUSTMENT_AXIS.get(func);
        if (axis !== undefined && tokens.length >= 14) {
          tokens[12] = String(
            convertFGain(axis, parseIntValue(tokens[12], OLD_F_GAIN_MIN)),
          );
          tokens[13] = String(
            convertFGain(axis, parseIntValue(tokens[13], OLD_F_GAIN_MIN)),
          );
          output.push(tokens.join(" "));
          translated.add("f_gain");
          break;
        }
        output.push(record.raw);
        break;
      }
      default: {
        const isSave = /^(save|batch\s+end)\b/i.test(record.trimmed);
        if (predates && isSave && !emittedProfile && !hasProfileHeader) {
          emitProfile(0);
        }
        if (predates && isSave && !emittedRateProfile && !hasRateProfileHeader) {
          emitRateProfile(0);
        }
        output.push(record.raw);
        break;
      }
    }
  }

  if (predates && !emittedProfile) {
    emitProfile(0);
  }
  if (predates && !emittedRateProfile) {
    emitRateProfile(0);
  }

  if (translated.has("traditional")) {
    notes.push(
      "removed retired TRADITIONAL switch assignment; base mode forced to DAMPED",
    );
  }
  if (translated.has("rate")) {
    notes.push("converted Shape and Expo to shared cubic Expo");
  }
  if (translated.has("f_gain")) {
    notes.push("converted F gain to feedforward match percent");
  }
  if (translated.has("servo_trim")) {
    notes.push("folded saved servo trims into servo centers");
  }

  if (rateAdded) {
    notes.push("added an always-on RATE mode for the bidirectional (4D) setup");
  }
  if (servoRate) {
    notes.push(`set servo_pwm_rate to ${servoRate} Hz from the servos' own rates`);
  }
  if (predates && pidProfiles.some((profile) => profile.damped.includes(true))) {
    notes.push("kept the axes flown damped (p_setpoint_weight 0) DAMPED in RATE");
  }
  for (const line of dropped) {
    notes.push(`removed ${line}: the setting no longer exists`);
  }

  return {
    text: output.join(eol),
    migrated: true,
    notes,
    bidirectional,
    rateAdded,
    dropped,
  };
}
