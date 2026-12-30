// Flying-style starting points, applied to roll, pitch and yaw:
//  - expo percent, which shapes the stick in DAMPED and MANUAL;
//  - I-term relax score (1-10, pidItermRelaxCutoff() in the firmware's
//    flight/pid.c: higher holds I back longer after a stick movement) and
//    relax level (deg/s of stick movement at which I is held fully).
// Sport is the firmware default for relax. Trainer lets I hold trim against
// wind sooner; 3D keeps I from winding up through big, fast inputs, which
// shows as bounce-back at the end of a snap or roll.
// 4D is for a light indoor model with a reversible motor on a gimbal, and is offered
// with bidirectional throttle only. It also sets the throws (percent per axis, in the
// base mode config): the large surfaces of a 4D model need more of their travel in
// MANUAL and DAMPED than the default throws give. It also sets the full-stick rates (deg/s,
// RC_TUNING holds deg/s / 500), which scale the stick for the gimbal. The other styles
// leave the rates alone: DAMPED and MANUAL do not use them, and they are not shown.
export const STYLES = [
  {
    key: "trainer",
    expo: 20,
    relax: 3,
    relaxLevel: 30,
  },
  {
    key: "sport",
    expo: 30,
    relax: 5,
    relaxLevel: 22,
  },
  {
    key: "3d",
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
          (!style.rate || rateOf(rcTuning, a) === style.rate[a]) &&
          expoOf(rcTuning, a) === style.expo &&
          relaxOf(pidProfile, a) === style.relax &&
          relaxLevelOf(pidProfile, a) === style.relaxLevel,
      ),
    ) ?? null
  );
}

export function applyStyle(style, rcTuning, pidProfile) {
  for (const axis of STYLE_AXES) {
    if (style.rate) rcTuning[`${axis}_rc_rate`] = style.rate[axis] / 500;
    rcTuning[`${axis}_rc_expo`] = style.expo / 100;
    pidProfile[`bounceback${AXIS_SUFFIX[axis]}`] = style.relax;
    pidProfile[`itermRelaxLevel${AXIS_SUFFIX[axis]}`] = style.relaxLevel;
  }
}
