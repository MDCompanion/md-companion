// "Status panel: At the right edge": the panel's 104 columns at the right edge of the wide picture,
// the maze where they were, the rest of the middle exact, and the game untouched. On by default. The
// way into play is the module test's button list.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ChipMap } from "../../../wideview/chipmap.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { CAMERA_ACTUAL_X, POOL_SEEN, SPRITE_ANCHOR_X, SPRITE_ANCHOR_Y, STRIDE, drawnByGame, hasSatMatch, readSat } from "../objects.ts";
import { CAMERA_Y, PANEL_WIDTH, inMaze } from "../wideview.ts";
import type { MapWideView } from "../wideview.ts";
import { u16 as w16 } from "../../shared/bytes.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "gauntlet-4");

const OPENING: [number, string][] = [[1500, ""]];
for (let k = 0; k < 6; k++) OPENING.push([5, "Start"], [195, ""]);
OPENING.push([5, "C"], [100, ""], [5, "Start"], [300, ""], [5, "Start"], [100, ""]);
const WALK: [number, string][] = [
  [120, "Right"],
  [60, "Down"],
  [120, "Left"],
  [60, "Up"],
];

test("the status panel is at the right edge by default, and the maze fills where it was", {
  skip: found ? false : "no Gauntlet IV ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  const rules = game.wideView!(wide);
  assert.equal(rules.panelAtRight, true, "at the right edge by default");
  assert.equal(rules.panelAtRightByDefault, true);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const step = (mask: number) => {
    rules.beforeFrame();
    plain.setButtons(0, mask);
    wide.setButtons(0, mask);
    plain.runFrame();
    wide.runFrame();
  };
  for (const [frames, button] of OPENING) for (let i = 0; i < frames; i++) step(button ? buttonMask(button) : 0);
  assert.ok(inMaze(plain), "the opening reaches play");
  const pr = wideRenderer(plain)!;
  const wr = wideRenderer(wide)!;
  let framesOff = 0;
  let framesOn = 0;
  let middleDiff = 0;
  let panelDiff = 0;
  let stripSame = 0;
  let stripPixels = 0;
  for (const on of [false, true]) {
    rules.panelAtRight = on;
    for (const [frames, button] of WALK) {
      for (let i = 0; i < frames; i++) {
        step(buttonMask(button));
        assert.ok(
          plain.ram.every((v, a) => v === wide.ram[a]),
          "work RAM is the same with and without",
        );
        if (!wr.mapDrawn || wr.right === 0) continue;
        // The middle up to the panel is the console's either way; the panel's columns either stay or move.
        const kept = on ? 320 - PANEL_WIDTH : 320;
        for (let y = 0; y < 224; y++) {
          const a = (y + wr.top) * wr.outWidth;
          const b = y * pr.outWidth;
          for (let x = 0; x < kept; x++) if (wr.pixels[a + wr.left + x] !== pr.pixels[b + x]) middleDiff++;
          if (!on) continue;
          for (let x = 0; x < PANEL_WIDTH; x++) {
            if (wr.pixels[a + wr.outWidth - PANEL_WIDTH + x] !== pr.pixels[b + kept + x]) panelDiff++;
            if (wr.pixels[a + wr.left + kept + x] === pr.pixels[b + kept + x]) stripSame++;
            stripPixels++;
          }
        }
        if (on) framesOn++;
        else framesOff++;
      }
    }
  }
  console.log(
    "frames off",
    framesOff,
    "on",
    framesOn,
    "middle",
    middleDiff,
    "panel",
    panelDiff,
    "strip same",
    stripSame,
    "of",
    stripPixels,
  );
  assert.ok(framesOff > 200 && framesOn > 200, "the wide view was on for most of the walk");
  assert.equal(middleDiff, 0, "the middle is the console's picture");
  assert.equal(panelDiff, 0, "the panel at the right edge is the console's panel");
  // Where the panel was, the maze: almost nothing there matches the panel the console drew.
  assert.ok(stripSame < stripPixels / 20, "the maze shows where the panel was");
});

test("chip path matches software, no extra sprite duplicates the SAT, and far-sprite anchors match the SAT", {
  skip: found ? false : "no Gauntlet IV ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const soft = new Genesis(rom, { render: drawWide });
  const chipM = new Genesis(rom, { render: drawWide });
  const rSoft = game.wideView!(soft) as MapWideView;
  const rChip = game.wideView!(chipM) as MapWideView;
  rSoft.viewWidth = rChip.viewWidth = 640;
  rSoft.viewHeight = rChip.viewHeight = 360;
  const chip = new ChipMap();
  chip.keepReference = true;
  wideRenderer(chipM)!.chip = chip;

  const step = (mask: number) => {
    rSoft.beforeFrame();
    rChip.beforeFrame();
    soft.setButtons(0, mask);
    chipM.setButtons(0, mask);
    soft.runFrame();
    chipM.runFrame();
  };
  for (const [frames, button] of OPENING) for (let i = 0; i < frames; i++) step(button ? buttonMask(button) : 0);

  const s16 = (v: number) => (v << 16) >> 16;
  let prevRam = soft.ram.slice();
  let chipFrames = 0;
  let chipDiff = 0;
  let dupes = 0;
  let extraSeen = 0;
  let anchorExact = 0;
  let anchorChecked = 0;

  const FAR_WALK: [number, string][] = [
    [90, "Right"],
    [60, "Down"],
    [120, "Right"],
    [80, "Down"],
    [120, "Left"],
    [60, "Up"],
    [200, "Right"],
    [100, "Down"],
  ];
  for (const [frames, button] of FAR_WALK) {
    for (let i = 0; i < frames; i++) {
      // At beforeFrame: check anchor alignment of prevRam's drawn records against current VDP SAT.
      if (inMaze(soft)) {
        const sat = readSat(soft);
        const pcx = w16(prevRam, CAMERA_ACTUAL_X);
        const pcy = w16(prevRam, CAMERA_Y);
        const prevDrawn = drawnByGame(prevRam);
        for (let k = 0; k < 200; k++) {
          const at = POOL_SEEN + k * STRIDE;
          if (!prevDrawn.has(at) || !w16(prevRam, at)) continue;
          const sw = w16(prevRam, at + 8);
          if (sw !== 0xa00 && sw !== 0x500) continue;
          const look = w16(prevRam, at + 10);
          const ox = s16(w16(prevRam, at + 0x0e));
          const oy = s16(w16(prevRam, at + 0x10));
          const sx = ((w16(prevRam, at + 2) + ox - (pcx - (128 - SPRITE_ANCHOR_X))) & 0x1ff) - 128;
          const sy = ((w16(prevRam, at + 4) + oy - (pcy - (128 - SPRITE_ANCHOR_Y))) & 0x1ff) - 128;
          anchorChecked++;
          if (sat.some((s) => s.attr === look && s.x === sx && s.y === sy)) anchorExact++;
        }
      }
      prevRam = soft.ram.slice();
      rSoft.beforeFrame();
      rChip.beforeFrame();
      const mask = buttonMask(button);
      soft.setButtons(0, mask);
      chipM.setButtons(0, mask);
      soft.runFrame();
      chipM.runFrame();
      // No extra sprite handed to the renderer duplicates the sprite table it was drawn alongside: the
      // frame starts at the vertical interrupt, where the game sends the table, so that is the table now.
      if (inMaze(soft) && rSoft.scene === "maze") {
        const sat = readSat(soft);
        extraSeen += rSoft.extraCount;
        for (let e = 0; e < rSoft.extraCount; e++) {
          const at = e << 2;
          const sx = rSoft.extraEntry[at];
          const sy = rSoft.extraEntry[at + 1];
          const tile = rSoft.extraEntry[at + 3] & 0x7ff;
          if (hasSatMatch(sat, tile, sx, sy, 2)) dupes++;
        }
      }
      if (wideRenderer(chipM)!.mapDrawn && chip.active) {
        chipFrames++;
        const cp = chipM.renderer!.pixels;
        const ref = chip.reference!;
        const sp = soft.renderer!.pixels;
        for (let p = 0; p < sp.length; p++) {
          const got = cp[p] >>> 24 === 0 ? ref[p] : cp[p] >>> 24 > 191 ? cp[p] : ref[p];
          if (got !== sp[p]) chipDiff++;
        }
        // Also verify no old-panel opaque pixels leaked into alpha > 191 where software drew map.
        const r = wideRenderer(chipM)!;
        for (let y = 0; y < 224; y++) {
          const row = (r.top + y) * r.outWidth;
          for (let x = r.left + 320 - PANEL_WIDTH; x < r.left + 320; x++) {
            if (cp[row + x] >>> 24 > 191 && cp[row + x] !== sp[row + x]) chipDiff++;
          }
        }
      }
    }
  }
  console.log(
    "chipFrames",
    chipFrames,
    "chipDiff",
    chipDiff,
    "extraSeen",
    extraSeen,
    "dupes",
    dupes,
    "anchor",
    anchorExact,
    "of",
    anchorChecked,
  );
  assert.ok(chipFrames > 200, "chip path ran for most of the walk");
  assert.equal(chipDiff, 0, "chip path matches software pixel for pixel");
  assert.ok(extraSeen > 0, "far sprites were drawn");
  assert.equal(dupes, 0, "no extra sprite duplicates the game's SAT");
  assert.ok(anchorChecked > 100 && anchorExact >= anchorChecked - 2, `anchor ${anchorExact}/${anchorChecked}`);
});
