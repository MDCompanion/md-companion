// Taz-Mania: the Tweaks fit a ROM in the library, and (with a ROM in the library, found by
// library.ts; skipped without it) buttons reach play, where the wide view grows only inside the
// camera's limits and work RAM stays equal to a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid, patchesOverlap } from "../../../machine/src/patch.ts";
import { tazMania } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { MAX_LEFT, MAX_RIGHT, cameraRange, inPlay, margins, playCamera } from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "taz-mania");

test("the module is the catalogue line with a wide view and three Tweaks", () => {
  assert.equal(game.id, tazMania.id);
  assert.equal(game.title, tazMania.title);
  assert.ok(game.wideView);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["lives", "invincible", "debug"],
  );
  for (const r of HOUSE_RULES) assert.ok(patchValid(r.patch, 0x80000), r.id);
  for (const a of HOUSE_RULES) for (const b of HOUSE_RULES) if (a !== b) assert.equal(patchesOverlap(a.patch, b.patch), false);
});

test("the margins never pass what the game keeps true, and add up to the wish while they can", () => {
  for (let total = 0; total <= 1000; total++) {
    const [left, right] = margins(total);
    assert.ok(left >= 0 && left <= MAX_LEFT && right >= 0 && right <= MAX_RIGHT);
    assert.equal(left + right, Math.min(total, MAX_LEFT + MAX_RIGHT));
  }
});

test("each Tweak fits a ROM in the library", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  for (const r of HOUSE_RULES) assert.ok(patchFits(rom, r.patch), r.id);
});

test("buttons reach play; the wide view grows there, inside the camera's limits, and work RAM equals a plain machine's", {
  skip: !found && "no ROM",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom);
  const wide = new Genesis(rom, { render: drawWide });
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  // Four Starts reach the first level by frame 1,560; then run right, jumping now and then.
  const press: [number, string][] = [
    [600, ""],
    [5, "Start"],
    [205, ""],
    [5, "Start"],
    [205, ""],
    [5, "Start"],
    [405, ""],
    [5, "Start"],
    [130, ""],
    [1500, "Right"],
  ];
  let grown = 0;
  let frame = 0;
  for (const [frames, button] of press) {
    for (let i = 0; i < frames; i++) {
      rules.beforeFrame();
      if (wide.renderer!.outWidth > 320) {
        // The size set for this frame was chosen from the machine as it is now.
        grown++;
        assert.equal(wide.renderer!.outWidth, 320 + MAX_LEFT + MAX_RIGHT);
        assert.equal(wide.renderer!.outHeight, 224);
        const [first, last] = cameraRange(wide);
        const camera = playCamera(wide);
        assert.ok(camera >= 0 && camera - MAX_LEFT >= first && camera + MAX_RIGHT <= last, `margins outside the level at frame ${frame}`);
      }
      let mask = button ? button.split("+").reduce((m, b) => m | buttonMask(b), 0) : 0;
      if (button === "Right" && i % 50 < 6) mask |= buttonMask("B");
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      plain.runFrame();
      wide.runFrame();
      frame++;
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${plain.frame}`,
      );
      if (frame < 1300) assert.equal(inPlay(plain), false, `in play at frame ${frame}, before the first level`);
    }
  }
  assert.ok(inPlay(plain));
  assert.ok(grown > 300, `the wide view was on for ${grown} frames`);
});
