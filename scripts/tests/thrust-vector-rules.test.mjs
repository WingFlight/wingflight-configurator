import assert from 'node:assert/strict';
import test from 'node:test';
import {
    canVectorRoll,
    thrustVectorRules,
    TV_PITCH,
    TV_ROLL,
    TV_YAW,
} from '../../src/js/thrust_vector_rules.js';
import { gimbalsFromRules, vectorRollServos } from '../../src/tabs/setup_wizard/surfaces.js';

const SET = 1, ADD = 2;
const brief = (rules) => rules.map((r) => [r.oper, r.src, r.dst, r.weight]);

test('roll needs two motors', () => {
    assert.equal(canVectorRoll(0), false);
    assert.equal(canVectorRoll(1), false);
    assert.equal(canVectorRoll(2), true);
});

test('one motor never gets a roll rule, even if asked', () => {
    const { rules } = thrustVectorRules(
        { motors: 1, thrustVectorRoll: true, thrustVectorPitch: true, thrustVectorYaw: true }, 5);
    assert.deepEqual(brief(rules), [[SET, TV_PITCH, 5, 1000], [SET, TV_YAW, 6, 1000]]);
});

test('two motors, roll only: one tilt servo per motor, against each other', () => {
    const { rules, nextServo } = thrustVectorRules({ motors: 2, thrustVectorRoll: true }, 3);
    assert.deepEqual(brief(rules), [[SET, TV_ROLL, 3, 1000], [SET, TV_ROLL, 4, -1000]]);
    assert.equal(nextServo, 5);
});

test('two motors, roll and pitch: the same two servos mix both like elevons', () => {
    const { rules } = thrustVectorRules(
        { motors: 2, thrustVectorRoll: true, thrustVectorPitch: true, thrustVectorYaw: true }, 3);
    assert.deepEqual(brief(rules), [
        [SET, TV_PITCH, 3, 1000], [ADD, TV_ROLL, 3, 1000],
        [SET, TV_PITCH, 4, 1000], [ADD, TV_ROLL, 4, -1000],
        [SET, TV_YAW, 5, 1000],
    ]);
    // the wizard sees two pitch gimbals that also carry roll
    assert.deepEqual(gimbalsFromRules(rules, 6).map((g) => [g.servo, g.axis]), [[2, 'pitch'], [3, 'pitch'], [4, 'yaw']]);
    assert.deepEqual(vectorRollServos(rules, 6), [2, 3]);
});

test('without roll the layout is unchanged', () => {
    const { rules } = thrustVectorRules({ motors: 1, thrustVectorPitch: true, thrustVectorYaw: true }, 5);
    assert.deepEqual(brief(rules), [[SET, TV_PITCH, 5, 1000], [SET, TV_YAW, 6, 1000]]);
});

test('roll servos ignore zero weights and servos past the board', () => {
    const rules = [
        { oper: SET, src: TV_ROLL, dst: 1, weight: 0, weightNeg: 0 },
        { oper: SET, src: TV_ROLL, dst: 2, weight: 1000, weightNeg: 1000 },
        { oper: SET, src: TV_ROLL, dst: 9, weight: 1000, weightNeg: 1000 },
    ];
    assert.deepEqual(vectorRollServos(rules, 4), [1]);
});
