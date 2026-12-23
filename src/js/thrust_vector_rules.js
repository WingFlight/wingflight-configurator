// Thrust vector part of the mixer setup (Mixer.buildWizardRules()). Kept free of
// Vite aliases so scripts/tests/thrust-vector-rules.test.mjs can load it in Node.

// MIXER_IN_STABILIZED_TV_ROLL/PITCH/YAW, at the tail of the firmware's MIXER_IN_*
// enum (pg/mixer.h), after RC_CHANNEL_18.
export const TV_ROLL = 27;
export const TV_PITCH = 28;
export const TV_YAW = 29;

const OP_SET = 1;
const OP_ADD = 2;

// Roll from the thrust needs two motors side by side: tilting them in opposite
// directions gives a rolling moment, as elevons do. A single motor sits on the
// centre line, so tilting it has no lever arm about the roll axis.
export function canVectorRoll(motors) {
  return motors >= 2;
}

// Mixer rules for the thrust vector servos, numbered from `firstServo`:
//   - roll (two motors only): one tilt servo per motor, left then right, with
//     opposite roll weights. With pitch as well, each servo also carries pitch
//     (SET pitch, ADD roll), so the two tilt together for pitch and against each
//     other for roll.
//   - pitch without roll: one servo tilting the motor(s).
//   - yaw: one servo.
// Returns { rules, nextServo }.
export function thrustVectorRules(options, firstServo) {
  const rules = [];
  let servo = firstServo;

  function rule(oper, src, dst, weight) {
    return {
      oper,
      src,
      dst,
      offset: 0,
      weight,
      weightNeg: weight,
      speed: 0,
      curve: 0,
      condition: 0,
      role: 0,
    };
  }

  const roll = options.thrustVectorRoll && canVectorRoll(options.motors);

  if (roll) {
    const left = servo++;
    const right = servo++;
    if (options.thrustVectorPitch) {
      rules.push(rule(OP_SET, TV_PITCH, left, 1000));
      rules.push(rule(OP_ADD, TV_ROLL, left, 1000));
      rules.push(rule(OP_SET, TV_PITCH, right, 1000));
      rules.push(rule(OP_ADD, TV_ROLL, right, -1000));
    } else {
      rules.push(rule(OP_SET, TV_ROLL, left, 1000));
      rules.push(rule(OP_SET, TV_ROLL, right, -1000));
    }
  } else if (options.thrustVectorPitch) {
    rules.push(rule(OP_SET, TV_PITCH, servo++, 1000));
  }

  if (options.thrustVectorYaw) {
    rules.push(rule(OP_SET, TV_YAW, servo++, 1000));
  }

  return { rules, nextServo: servo };
}
