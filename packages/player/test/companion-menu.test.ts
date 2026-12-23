// Companion menu choices: "In its own window" is offered only where a separate
// window can open (PC browsers, including touch laptops with a mouse/trackpad), and hidden inside
// the Android app, standalone web apps, and touch-only phones/handhelds.

import { test } from "node:test";
import assert from "node:assert/strict";
import { canOpenCompanionWindow, companionChoices } from "../menu.ts";

test("Own window is not offered inside the Android app, even if a fine pointer is attached", () => {
  assert.equal(canOpenCompanionWindow({ app: true, coarse: true, fine: false }), false);
  assert.equal(canOpenCompanionWindow({ app: true, coarse: true, fine: true }), false);
  assert.equal(canOpenCompanionWindow({ app: true, coarse: false, fine: true }), false);
  assert.deepEqual(
    companionChoices(false).map((c) => c.value),
    ["hidden", "beside"],
  );
});

test("Own window is not offered on touch-only phones/handhelds or standalone web apps", () => {
  assert.equal(canOpenCompanionWindow({ app: false, coarse: true, fine: false }), false);
  assert.equal(canOpenCompanionWindow({ app: false, coarse: false, fine: true, standalone: true }), false);
});

test("Own window is not offered on a page marked as a handheld, even with a mouse", () => {
  assert.equal(canOpenCompanionWindow({ app: false, coarse: false, fine: true, handheld: true }), false);
  assert.equal(canOpenCompanionWindow({ app: false, coarse: false, fine: true, handheld: false }), true);
});

test("PC browsers (including touch laptops with a fine pointer) keep Own window unchanged", () => {
  assert.equal(canOpenCompanionWindow({ app: false, coarse: false, fine: true }), true);
  assert.equal(canOpenCompanionWindow({ app: false, coarse: true, fine: true }), true);
  assert.equal(canOpenCompanionWindow({ app: false, coarse: false, fine: false }), true);
  assert.deepEqual(
    companionChoices(true).map((c) => c.value),
    ["hidden", "beside", "window"],
  );
});
