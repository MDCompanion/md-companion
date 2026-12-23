// Castlevania: Bloodlines: the Tweaks fit the player's ROM and keep the ROM's power-on word sum,
// and (with the player's ROM, found by library.ts; skipped without it) buttons reach play, where
// the wide view grows and work RAM stays equal to a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid, patchesOverlap, writePatch } from "../../../machine/src/patch.ts";
import { castlevaniaBloodlines } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { MAX_LEFT, MAX_RIGHT, inPlay, margins } from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "castlevania-bloodlines");

/** The game's own check (ROM $320): the 16-bit sum of the words from $200 to the end. */
function powerOnSum(rom: Uint8Array): number {
  let sum = 0;
  for (let p = 0x200; p + 1 < rom.length; p += 2) sum = (sum + ((rom[p] << 8) | rom[p + 1])) & 0xffff;
  return sum;
}

test("the module is the catalogue line with a wide view and three Tweaks", () => {
  assert.equal(game.id, castlevaniaBloodlines.id);
  assert.equal(game.title, castlevaniaBloodlines.title);
  assert.ok(game.wideView);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["health", "lives", "jewels"],
  );
  for (const r of HOUSE_RULES) assert.ok(patchValid(r.patch, 0x100000), r.id);
  for (const a of HOUSE_RULES) for (const b of HOUSE_RULES) if (a !== b) assert.equal(patchesOverlap(a.patch, b.patch), false);
});

test("the margins never pass what the game keeps true, and add up to the wish while they can", () => {
  for (let total = 0; total <= 1000; total++) {
    const [left, right] = margins(total);
    assert.ok(left >= 0 && left <= MAX_LEFT && right >= 0 && right <= MAX_RIGHT);
    assert.equal(left + right, Math.min(total, MAX_LEFT + MAX_RIGHT));
  }
});

test("each Tweak fits a ROM in the library and keeps its power-on sum, alone and together", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const sum = powerOnSum(rom);
  assert.equal(sum, (rom[0x18e] << 8) | rom[0x18f], "the header holds the sum");
  const all = rom.slice();
  for (const r of HOUSE_RULES) {
    assert.ok(patchFits(rom, r.patch), r.id);
    const one = rom.slice();
    writePatch(one, r.patch, true);
    assert.equal(powerOnSum(one), sum, r.id);
    writePatch(all, r.patch, true);
  }
  assert.equal(powerOnSum(all), sum, "all on");
});

test("buttons reach play; the wide view grows there and work RAM equals a plain machine's", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom);
  const wide = new Genesis(rom, { render: drawWide });
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  // Four Starts reach stage 1 by frame 3,150; then walk right through the first area into the second.
  const press: [number, string][] = [
    [600, ""],
    [5, "Start"],
    [150, ""],
    [5, "Start"],
    [150, ""],
    [5, "Start"],
    [150, ""],
    [5, "Start"],
    [2080, ""],
    [600, "Right"],
    [60, "Right+A"],
    [300, "Right"],
  ];
  let grown = 0;
  for (const [frames, button] of press) {
    for (let i = 0; i < frames; i++) {
      rules.beforeFrame();
      const mask = button ? button.split("+").reduce((m, b) => m | buttonMask(b), 0) : 0;
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      plain.runFrame();
      wide.runFrame();
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${plain.frame}`,
      );
      if (wide.renderer!.outWidth > 320) {
        grown++;
        assert.equal(wide.renderer!.outWidth, 320 + MAX_LEFT + MAX_RIGHT);
        assert.equal(wide.renderer!.outHeight, 224);
      }
    }
  }
  assert.ok(inPlay(plain));
  assert.ok(grown > 300, `the wide view was on for ${grown} frames`);
});
