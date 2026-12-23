// The box beside the highlighted row of a list (packages/games/shared/rowhelper.ts): only the games
// that supply one get it or its menu row; the page puts it nowhere for the others.

import assert from "node:assert/strict";
import test from "node:test";
import { consolePicture } from "../../standalone/margin.ts";
import { GAMES } from "../index.ts";

test("only Phantasy Star IV has a box beside a list's row", () => {
  assert.deepEqual(
    GAMES.filter((k) => k.pagePanels?.beside).map((k) => k.game.id),
    ["phantasy-star-4"],
  );
});

test("the console's picture is found inside a wide canvas by the renderer's margins", () => {
  // The console's own picture alone, stretched to 1543 x 1080.
  const plain = { left: 0, top: 0, width: 320, pictureHeight: 224, outWidth: 320, outHeight: 224 };
  assert.deepEqual(consolePicture({ left: 188.5, top: 0, width: 1543, height: 1080 }, plain), {
    left: 188.5,
    top: 0,
    width: 1543,
    height: 1080,
    gamePx: 1543 / 320,
  });
  // A wide view of 480 x 224 game pixels at 4x with 80 pixels of margin each side.
  const wide = { left: 80, top: 0, width: 320, pictureHeight: 224, outWidth: 480, outHeight: 224 };
  assert.deepEqual(consolePicture({ left: 0, top: 92, width: 1920, height: 896 }, wide), {
    left: 320,
    top: 92,
    width: 1280,
    height: 896,
    gamePx: 4,
  });
  assert.equal(consolePicture({ left: 0, top: 0, width: 0, height: 0 }, plain), null);
});
