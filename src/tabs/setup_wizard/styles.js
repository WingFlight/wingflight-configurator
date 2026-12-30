// Flying-style starting points, applied to roll, pitch and yaw:
//  - expo percent, which shapes the stick in DAMPED and MANUAL;
//  - rates: deg/s at full stick per axis (RC_TUNING holds deg/s / 500). They are
//    not shown to the user: they cap how fast ANGLE turns the model and scale
//    the stick for a thrust vector gimbal. Pitch and yaw are
//    slower than roll, about 0.8 and 0.6 of it: logs of a 3D model asked for
//    500 deg/s on every axis reached about 400 on pitch and 115-230 on yaw
//    with the surface pinned. Sport matches the firmware's default rates.
//    XA is for extreme aerobatics: every axis is at or above 615 deg/s, the
//    rate at which the default F (65) asks for full surface throw, so full
//    stick reaches full throw in MANUAL and with the gyro gain turned down.
//    Roll 800 is above the 600-730 deg/s a 3D model rolls at, so the gyro
//    does not hold fast rolls back;
//  - I-term relax score (1-10, pidItermRelaxCutoff() in the firmware's
//    flight/pid.c: higher holds I back longer after a stick movement) and
//    relax level (deg/s of stick movement at which I is held fully).
// Sport is the firmware default for relax. Trainer lets I hold trim against
// wind sooner; 3D keeps I from winding up through big, fast inputs, which
// shows as bounce-back at the end of a snap or roll.
// 4D is for a light indoor model with a reversible motor on a gimbal, and is offered
// with bidirectional throttle only. It also sets the throws (percent per axis, in the
// base mode config): the large surfaces of a 4D model need more of their travel in
// MANUAL and DAMPED than the default throws give.
export const STYLES = [
  {
    key: "trainer",
    rate: { roll: 150, pitch: 120, yaw: 90 },
    expo: 20,
    relax: 3,
    relaxLevel: 30,
  },
  {
    key: "sport",
    rate: { roll: 250, pitch: 200, yaw: 150 },
    expo: 30,
    relax: 5,
    relaxLevel: 22,
  },
  {
    key: "3d",
    rate: { roll: 500, pitch: 400, yaw: 300 },
    expo: 60,
    relax: 7,
    relaxLevel: 15,
  },
  {
    key: "xa",
    rate: { roll: 800, pitch: 650, yaw: 625 },
    expo: 60,
    relax: 7,
    relaxLevel: 15,
  },
  {
    key: "4d",
    bidirectional: true,
    rate: { roll: 500, pitch: 400, yaw: 300 },
    expo: 48,
    relax: 7,
    relaxLevel: 15,
    throws: [80, 65, 50],
  },
];

// The styles to offer: 4D first with bidirectional throttle, not at all without.
export function stylesFor(bidirectional) {
  const common = STYLES.filter((style) => !style.bidirectional);
  return bidirectional
    ? [...STYLES.filter((style) => style.bidirectional), ...common]
    : common;
}

export const STYLE_AXES = ["roll", "pitch", "yaw"];
const AXIS_SUFFIX = { roll: "Roll", pitch: "Pitch", yaw: "Yaw" };

export function rateOf(rcTuning, axis) {
  return Math.round(rcTuning[`${axis}_rc_rate`] * 500);
}

export function expoOf(rcTuning, axis) {
  return Math.round(rcTuning[`${axis}_rc_expo`] * 100);
}

export function relaxOf(pidProfile, axis) {
  return pidProfile[`bounceback${AXIS_SUFFIX[axis]}`];
}

export function relaxLevelOf(pidProfile, axis) {
  return pidProfile[`itermRelaxLevel${AXIS_SUFFIX[axis]}`];
}

export function matchingStyle(rcTuning, pidProfile) {
  return (
    STYLES.find((style) =>
      STYLE_AXES.every(
        (a) =>
          rateOf(rcTuning, a) === style.rate[a] &&
          expoOf(rcTuning, a) === style.expo &&
          relaxOf(pidProfile, a) === style.relax &&
          relaxLevelOf(pidProfile, a) === style.relaxLevel,
      ),
    ) ?? null
  );
}

export function applyStyle(style, rcTuning, pidProfile) {
  for (const axis of STYLE_AXES) {
    rcTuning[`${axis}_rc_rate`] = style.rate[axis] / 500;
    rcTuning[`${axis}_rc_expo`] = style.expo / 100;
    pidProfile[`bounceback${AXIS_SUFFIX[axis]}`] = style.relax;
    pidProfile[`itermRelaxLevel${AXIS_SUFFIX[axis]}`] = style.relaxLevel;
  }
}
