// Pure helpers for the Setup Wizard's Gain and lock step: the adjustment ranges it
// writes (firmware fc/rc_adjustments.c) and reading them back.

// Enable channel meaning "always on" (ALWAYS_ON_CH in
// tabs/adjustments/util.js; not imported so the tests can load this file).
const ALWAYS_ON_CH = 255;

// Adjustment functions, roll/pitch/yaw (fc/rc_adjustments.h).
export const MASTER_GAIN = { roll: 85, pitch: 84, yaw: 86 };

// Values the full channel travel maps to. A gain knob covers 0-180% master
// gain: fully down turns the stabilizer off and center is 90%. Pilots found
// the default gains too hot much above 100%, so the knob's top end stops
// well short of the firmware's 300%, leaving finer control over the useful
// part; 180% (was 150%) leaves headroom for models that need more gain. A
// knob set up before keeps the range it was saved with.
export const GAIN_MIN = 0;
export const GAIN_MAX = 180;

// The channel span mapped onto min-max: 25 us past 1000-2000 at each end
// (ranges are stored in 25 us steps), so a radio's full travel (about
// 988-2012 us) stays inside the range and reaches both ends. Centered on
// 1500, so a centered knob gives the middle value.
const CHANNEL_LOW = 975;
const CHANNEL_HIGH = 2025;

// An always-on, mapped ("absolute") range: the position of AUX channel
// `aux` (0 = AUX1) is the value, from `min` at CHANNEL_LOW to `max` at
// CHANNEL_HIGH.
export function mappedRange(adjFunction, aux, min, max) {
  return {
    adjFunction,
    enaChannel: ALWAYS_ON_CH,
    enaRange: { start: 1500, end: 1500 },
    adjChannel: aux,
    adjRange1: { start: CHANNEL_LOW, end: CHANNEL_HIGH },
    adjRange2: { start: 1500, end: 1500 },
    adjMin: min,
    adjMax: max,
    adjStep: 0,
  };
}

export function gainRange(axis, aux) {
  return mappedRange(MASTER_GAIN[axis], aux, GAIN_MIN, GAIN_MAX);
}

// DAMPED lock strength (flight/damped_lock.c). The firmware reads a mapped lock
// knob over the full receiver span, whatever the range says: fully down is
// off, center is the strength saved in the PID profile, fully up is 100%.
export const DAMPED_LOCK = 126;

// The strength the wizard saves for center, so the knob sweeps evenly 0-100%.
export const LOCK_CENTRE = 50;

export function lockRange(aux) {
  return mappedRange(DAMPED_LOCK, aux, 0, 100);
}

// The strength to save when a lock knob is found. A knob that is only being
// moved to another channel keeps the center its pilot tuned.
export function lockCentreFor(ranges, strength) {
  const hasKnob = channelOf(ranges, DAMPED_LOCK) !== null;
  return hasKnob && strength > 0 ? strength : LOCK_CENTRE;
}

// Lock strength (percent) for a knob position (us), as dampedLockSetKnob()
// computes it.
export function lockValue(strength, position) {
  const centre = Math.max(1490, Math.min(1510, position));
  const knob = Math.max(-1, Math.min(1, (position - centre) / 502));
  return Math.round(strength + knob * (knob < 0 ? strength : 100 - strength));
}

// Adjustments that switch the rate, PID or thrust vector profile.
const PROFILE_SWITCHES = [1, 2, 111];

// What keeps the lock knob off AUX channel `aux`. The firmware ignores a lock
// knob on a channel that also switches a mode or a profile
// (dampedLockChannelAvailable() in fc/rc_adjustments.c). Returns the mode
// range, "profile", or null when the channel is free for it.
export function lockBlocker(ranges, modeRanges, aux) {
  const mode = modeRanges.find(
    (r) => r.auxChannelIndex === aux && r.range.start < r.range.end,
  );
  if (mode) return mode;
  return ranges.some(
    (r) => r?.adjChannel === aux && PROFILE_SWITCHES.includes(r.adjFunction),
  )
    ? "profile"
    : null;
}

// The slot already holding `adjFunction`, else the first free one, else -1.
export function slotFor(ranges, adjFunction) {
  const own = ranges.findIndex((r) => r?.adjFunction === adjFunction);
  if (own >= 0) return own;
  return ranges.findIndex((r) => !r || r.adjFunction === 0);
}

// The AUX channel driving `adjFunction`, or null.
export function channelOf(ranges, adjFunction) {
  const range = ranges.find((r) => r?.adjFunction === adjFunction);
  return range ? range.adjChannel : null;
}

// How the gain is set up now: "single" (all three axes on one channel),
// "separate", or "none".
export function gainMode(ranges) {
  const channels = Object.values(MASTER_GAIN).map((f) =>
    channelOf(ranges, f),
  );
  if (channels.every((c) => c === null)) return "none";
  return channels.every((c) => c === channels[0]) ? "single" : "separate";
}

// The value a mapped range gives for a channel position (us), as the
// firmware computes it.
export function mappedValue(range, position) {
  const width = range.adjRange1.end - range.adjRange1.start;
  const span = range.adjMax - range.adjMin;
  if (!(width > 0) || !(span > 0)) return range.adjMin;
  const value =
    range.adjMin +
    Math.floor(
      ((position - range.adjRange1.start) * span + width / 2) / width,
    );
  return Math.max(range.adjMin, Math.min(range.adjMax, value));
}
