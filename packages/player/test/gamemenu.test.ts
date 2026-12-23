// The picture's touch-action (gamemenu.ts): "none" only while the game's menu session takes drags,
// so a finger drag reaches the game instead of panning the page; every other game keeps "".

import { test } from "node:test";
import assert from "node:assert/strict";
import type { MenuInputSession } from "../../machine/src/game.ts";
import { pictureTouchAction } from "../gamemenu.ts";

const taps = { pad: () => 0, key: () => false, cancel: () => {}, takeNotes: () => [], tap: () => true } as unknown as MenuInputSession;

test("the picture blocks the browser's touch panning only for a session with a gesture hook", () => {
  assert.equal(pictureTouchAction(null), "");
  assert.equal(pictureTouchAction(taps), "");
  assert.equal(pictureTouchAction({ ...taps, gesture: () => true } as MenuInputSession), "none");
});
