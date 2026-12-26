import { test } from "node:test";
import assert from "node:assert/strict";

import {
  gainMode,
  gainRange,
  lockBlocker,
  lockCentreFor,
  lockRange,
  lockValue,
  mappedValue,
  slotFor,
} from "../../src/tabs/setup_wizard/trimGain.js";

function off() {
  return {
    adjFunction: 0,
    adjChannel: 0,
    adjRange1: { start: 1500, end: 1500 },
  };
}

test("a gain knob spans 0-180% and is 90% centered", () => {
  const range = gainRange("pitch", 2);
  assert.equal(range.adjFunction, 84);
  assert.equal(mappedValue(range, 1500), 90);
  assert.equal(mappedValue(range, 975), 0);
  assert.equal(mappedValue(range, 2025), 180);
  assert.equal(mappedValue(range, 2100), 180);
});

test("slotFor reuses the function's own slot, else the first free one", () => {
  const ranges = [gainRange("roll", 1), off(), gainRange("yaw", 3), off()];
  assert.equal(slotFor(ranges, 85), 0);
  assert.equal(slotFor(ranges, 86), 2);
  assert.equal(slotFor(ranges, 84), 1);
  assert.equal(slotFor([gainRange("roll", 1)], 89), -1);
});

test("gainMode tells one knob from three", () => {
  assert.equal(gainMode([off(), off()]), "none");
  assert.equal(
    gainMode([gainRange("roll", 2), gainRange("pitch", 2), gainRange("yaw", 2)]),
    "single",
  );
  assert.equal(
    gainMode([gainRange("roll", 2), gainRange("pitch", 3), gainRange("yaw", 4)]),
    "separate",
  );
});

test("a lock knob is off fully down, the saved strength centered, 100% fully up", () => {
  assert.equal(lockRange(3).adjFunction, 126);
  assert.equal(lockRange(3).adjStep, 0);
  assert.equal(lockValue(50, 988), 0);
  assert.equal(lockValue(50, 1249), 26);
  assert.equal(lockValue(50, 1500), 50);
  assert.equal(lockValue(50, 1505), 50);
  assert.equal(lockValue(50, 2012), 100);
  assert.equal(lockValue(0, 1200), 0);
});

test("a new lock knob centers on 50%, a moved one keeps its center", () => {
  assert.equal(lockCentreFor([off()], 0), 50);
  assert.equal(lockCentreFor([off()], 30), 50);
  assert.equal(lockCentreFor([lockRange(2)], 30), 30);
  assert.equal(lockCentreFor([lockRange(2)], 0), 50);
});

test("lockBlocker finds a mode or profile switch on the channel", () => {
  const arm = { id: 0, auxChannelIndex: 1, range: { start: 1500, end: 2100 } };
  const empty = { id: 0, auxChannelIndex: 2, range: { start: 900, end: 900 } };
  const pidProfile = { adjFunction: 2, adjChannel: 3 };
  const ranges = [gainRange("roll", 2), pidProfile];
  assert.equal(lockBlocker(ranges, [arm, empty], 1), arm);
  assert.equal(lockBlocker(ranges, [arm, empty], 2), null); // shared with gain
  assert.equal(lockBlocker(ranges, [arm, empty], 3), "profile");
});
