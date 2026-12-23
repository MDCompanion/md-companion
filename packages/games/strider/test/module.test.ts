// Strider: the Tweaks fit a ROM in the library and keep the ROM's power-on word sum, and (with a
// ROM in the library, found by library.ts; skipped without it) buttons reach play, where the wide
// view grows, every margin cell drawn is what the game shows when it scrolls in, and work RAM stays
// equal to a plain machine's; plane B falls back to the plane as the chip holds it only while the
// game leaves it as it is.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid, patchesOverlap, writePatch } from "../../../machine/src/patch.ts";
import { strider } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { HOUSE_RULES, LONG_LIFE_BAR, MORE_TIME, startAt } from "../houserules.ts";
import { PLANE_B, inPlay, mapEntry, nextFarSource, origins, planeBEntry, type wideView } from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "strider");

/** The game's own check (ROM $320): the 16-bit sum of the words from $200 to the end. */
function powerOnSum(rom: Uint8Array): number {
  let sum = 0;
  for (let p = 0x200; p + 1 < rom.length; p += 2) sum = (sum + ((rom[p] << 8) | rom[p + 1])) & 0xffff;
  return sum;
}

const allPatches = HOUSE_RULES.flatMap((r) => [r.patch, ...(r.more ?? []).map((m) => m.patch)]);

test("the module is the catalogue line with a wide view and three Tweaks", () => {
  assert.equal(game.id, strider.id);
  assert.equal(game.title, strider.title);
  assert.ok(game.wideView);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["life", "time", "stage"],
  );
  for (const p of allPatches) assert.ok(patchValid(p, 0x100000), p.id);
  for (const a of HOUSE_RULES) for (const b of HOUSE_RULES) if (a !== b) assert.equal(patchesOverlap(a.patch, b.patch), false);
});

test("each Tweak fits a ROM in the library and keeps its power-on sum, alone and together", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const sum = powerOnSum(rom);
  assert.equal(sum, (rom[0x18e] << 8) | rom[0x18f], "the header holds the sum");
  for (const p of allPatches) {
    assert.ok(patchFits(rom, p), p.id);
    const one = rom.slice();
    writePatch(one, p, true);
    assert.equal(powerOnSum(one), sum, p.id);
  }
  const all = rom.slice();
  for (const r of HOUSE_RULES) writePatch(all, r.patch, true);
  assert.equal(powerOnSum(all), sum, "all on");
});

const mask = (button: string) => (button ? button.split("+").reduce((m, b) => m | buttonMask(b), 0) : 0);
/** Four Starts reach the first stage; play begins at about frame 1,400 after the opening flight. */
const START: [number, string][] = [
  [500, ""],
  [5, "Start"],
  [153, ""],
  [5, "Start"],
  [153, ""],
  [5, "Start"],
  [153, ""],
  [5, "Start"],
  [450, ""],
];

test("the longer life bar and the doubled time are there when play begins", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  writePatch(rom, LONG_LIFE_BAR, true);
  writePatch(rom, MORE_TIME, true);
  const m = new Genesis(rom);
  for (const [frames, button] of START) {
    m.setButtons(0, mask(button));
    for (let i = 0; i < frames; i++) m.runFrame();
  }
  assert.equal(m.ram[0xfc27], 5, "five bars long");
  assert.deepEqual([...m.ram.subarray(0xfc3e, 0xfc43)], [0x81, 0x81, 0x81, 0x81, 0x81], "all five full");
  const timer = (m.ram[0xe110] << 8) | m.ram[0xe111];
  assert.ok(timer > 5400 && timer <= 10800, `timer ${timer}`);
});

test("buttons reach play; the wide view grows there, its margins are true, and work RAM equals a plain machine's", {
  skip: !found && "no ROM",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom);
  const wide = new Genesis(rom, { render: drawWide });
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const press: [number, string][] = [...START, [600, "Right"], [60, "Left"], [300, "Right"]];
  // World cells drawn round the picture, per plane: what the map said, checked when they scroll in.
  const said = [new Map<number, number>(), new Map<number, number>()];
  let grown = 0;
  let checked = 0;
  for (const [frames, button] of press) {
    for (let i = 0; i < frames; i++) {
      rules.beforeFrame();
      plain.setButtons(0, mask(button));
      wide.setButtons(0, mask(button));
      plain.runFrame();
      wide.runFrame();
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${plain.frame}`,
      );
      if (wide.renderer!.outWidth > 320) {
        grown++;
        assert.equal(wide.renderer!.outWidth, 640);
        assert.equal(wide.renderer!.outHeight, 360);
      }
      if (!inPlay(wide)) continue;
      const o = origins(wide);
      // Plane A only (plane B is guarded separately in the view).
      const [ox, oy] = o[0];
      const cx0 = (ox >> 3) + 1;
      const cy0 = (oy >> 3) + 3;
      for (let cy = cy0; cy < cy0 + 24; cy++) {
        for (let cx = cx0; cx < cx0 + 38; cx++) {
          const key = cx * 4096 + cy;
          const before = said[0].get(key);
          if (before === undefined) continue;
          const at = 0xc000 + ((cy & 31) * 64 + (cx & 63)) * 2;
          assert.equal((wide.vdp.vram[at] << 8) | wide.vdp.vram[at + 1], before, `cell ${cx},${cy} at frame ${wide.frame}`);
          said[0].delete(key);
          checked++;
        }
      }
      if (wide.frame % 8 === 0) {
        for (let cy = cy0 - 10; cy < cy0 + 34; cy++) {
          for (let cx = cx0 - 22; cx < cx0 + 60; cx++) {
            const key = cx * 4096 + cy;
            if (!said[0].has(key) && !(cx >= cx0 && cx < cx0 + 38 && cy >= cy0 && cy < cy0 + 24))
              said[0].set(key, mapEntry(wide, 0, cx, cy));
          }
        }
      }
    }
  }
  assert.ok(inPlay(plain));
  assert.ok(grown > 600, `the wide view was on for ${grown} frames`);
  assert.ok(checked > 1000, `${checked} margin cells checked`);
});

test("plane B in the margins: the map while it matches, then the plane as held while the game leaves it, then nothing", () => {
  // Stage 3's clouds: the map matches at first, then stops as they drift; the plane was never rewritten.
  assert.equal(nextFarSource("map", 0, false, false), "map");
  assert.equal(nextFarSource("map", 5, false, false), "plane");
  assert.equal(nextFarSource("plane", 5, false, true), "plane");
  assert.equal(nextFarSource("plane", 0, true, true), "none");
  // Stage 1: the game draws plane B from the map as it scrolls; a mismatch there leaves plane B out.
  assert.equal(nextFarSource("map", 0, true, true), "map");
  assert.equal(nextFarSource("map", 3, false, true), "none");
  assert.equal(nextFarSource("none", 0, false, false), "none");
  // The plane as held: 64 by 32 cells at $E000, wrapped both ways.
  const vram = new Uint8Array(0x10000);
  vram[PLANE_B + (31 * 64 + 63) * 2] = 0x12;
  vram[PLANE_B + (31 * 64 + 63) * 2 + 1] = 0x34;
  assert.equal(planeBEntry(vram, -1, -1), 0x1234);
  assert.equal(planeBEntry(vram, 127, 63), 0x1234);
});

test("stage 3: the clouds fill the margins from plane B as held, and work RAM equals a plain machine's", {
  skip: !found && "no ROM",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  writePatch(rom, startAt(2), true);
  const plain = new Genesis(rom);
  const wide = new Genesis(rom, { render: drawWide });
  const rules = game.wideView!(wide) as ReturnType<typeof wideView>;
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  let plane = 0;
  let before = wide.vdp.vram.slice(PLANE_B, PLANE_B + 4096);
  // Stand while the clouds drift: the map stops matching plane B.
  for (const [frames, button] of [...START, [200, ""]] as [number, string][]) {
    for (let i = 0; i < frames; i++) {
      rules.beforeFrame();
      plain.setButtons(0, mask(button));
      wide.setButtons(0, mask(button));
      plain.runFrame();
      wide.runFrame();
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${plain.frame}`,
      );
      const now = wide.vdp.vram.slice(PLANE_B, PLANE_B + 4096);
      if (rules.far === "plane") {
        plane++;
        assert.ok(
          now.every((v, k) => v === before[k]),
          `plane B rewritten while drawn as held, frame ${wide.frame}`,
        );
      }
      before = now;
    }
  }
  assert.equal(wide.ram[0xfc0a], 2, "stage 3");
  assert.ok(plane > 100, `plane B drawn as held for ${plane} frames`);
});
