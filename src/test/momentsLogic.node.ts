import test from "node:test";
import assert from "node:assert/strict";
import {
  MOMENT_CAPTION_MAX,
  avatarRingState,
  clampMomentCaption,
  nextMomentPosition,
  nextPersonPosition,
  prevMomentPosition,
  prevPersonPosition,
  toggleSelectedPerson,
} from "../lib/momentsPreview";

const GROUPS = [
  { personId: "leyla", items: [{ id: "a1" }, { id: "a2" }] },
  { personId: "rashad", items: [{ id: "b1" }, { id: "b2" }] },
  { personId: "ali", items: [{ id: "c1" }] },
];

test("nextMomentPosition advances within person, across people, and returns null at end", () => {
  assert.deepEqual(nextMomentPosition(GROUPS, 0, 0), { personIndex: 0, itemIndex: 1 });
  assert.deepEqual(nextMomentPosition(GROUPS, 0, 1), { personIndex: 1, itemIndex: 0 });
  assert.deepEqual(nextMomentPosition(GROUPS, 1, 1), { personIndex: 2, itemIndex: 0 });
  assert.equal(nextMomentPosition(GROUPS, 2, 0), null);
});

test("prevMomentPosition steps back across items and people and clamps at 0,0", () => {
  assert.deepEqual(prevMomentPosition(GROUPS, 0, 0), { personIndex: 0, itemIndex: 0 });
  assert.deepEqual(prevMomentPosition(GROUPS, 0, 1), { personIndex: 0, itemIndex: 0 });
  assert.deepEqual(prevMomentPosition(GROUPS, 1, 0), { personIndex: 0, itemIndex: 1 });
  assert.deepEqual(prevMomentPosition(GROUPS, 2, 0), { personIndex: 1, itemIndex: 1 });
});

test("nextPersonPosition and prevPersonPosition jump between people cleanly", () => {
  assert.deepEqual(nextPersonPosition(GROUPS, 0), { personIndex: 1, itemIndex: 0 });
  assert.equal(nextPersonPosition(GROUPS, 2), null);
  assert.deepEqual(prevPersonPosition(GROUPS, 2), { personIndex: 1, itemIndex: 0 });
  assert.deepEqual(prevPersonPosition(GROUPS, 0), { personIndex: 0, itemIndex: 0 });
});

test("avatarRingState distinguishes new, seen, and none", () => {
  assert.equal(avatarRingState(undefined, new Set()), "none");
  assert.equal(avatarRingState({ personId: "x", items: [] }, new Set()), "none");
  assert.equal(avatarRingState(GROUPS[0], new Set(["a1"])), "new");
  assert.equal(avatarRingState(GROUPS[0], new Set(["a1", "a2"])), "seen");
});

test("clampMomentCaption enforces 120 character ceiling and toggleSelectedPerson toggles IDs", () => {
  const over = "a".repeat(150);
  assert.equal(clampMomentCaption(over).length, MOMENT_CAPTION_MAX);
  assert.deepEqual(toggleSelectedPerson(["rashad"], "ali"), ["rashad", "ali"]);
  assert.deepEqual(toggleSelectedPerson(["rashad", "ali"], "rashad"), ["ali"]);
});
