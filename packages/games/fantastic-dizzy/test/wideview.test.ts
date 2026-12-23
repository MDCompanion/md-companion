// Fantastic Dizzy's wide view (wideview.ts). Without the ROM: the area reader follows the layout
// and cell tables on invented work RAM, and the guard wants the play byte, a known area with its
// width loaded, and the chip as in play. With a ROM in the library: from power-on by buttons the picture
// keeps the console's size on the title and the story card and grows in the opening house. With
// the saved positions as well (skipped without them; looked for in $DIZZY_STATES,
// local/states/fantastic-dizzy and local/runtime/dev): walking by buttons, the wide picture's
// middle equals a plain machine's picture (sprite limit off on both), work RAM stays equal, the
// margins' plane A is the area decoded from the ROM (layout.ts) at the camera, cell for cell, and
// its pixels equal the area's picture drawn from the ROM (art.ts) wherever plane A draws and no
// sprite covers it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { areaArt, drawArt } from "../art.ts";
import type { AreaArt } from "../art.ts";
import { AREA, CAMERA_X, IN_PLAY, LOADED_WIDTH } from "../companion.ts";
import { areaLayout, areaRecord, tileWord } from "../layout.ts";
import type { AreaLayout } from "../layout.ts";
import { game } from "../module.ts";
import { AREA_TILES_HIGH, CELLS, LAYOUT, UNCHECKED_AREA, areaEntry, areaLoaded } from "../wideview.ts";
import type { DizzyWideView } from "../wideview.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 as r16 } from "../../shared/bytes.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "fantastic-dizzy");
const STATE_DIRS = [process.env.DIZZY_STATES, localPath("states/fantastic-dizzy"), localPath("runtime/dev")].filter(
  (d): d is string => !!d,
);
const stateFile = (name: string) => STATE_DIRS.map((d) => join(d, name)).find((p) => existsSync(p));
const POSITIONS = ["dizzy_village.state", "dizzy_house_key.state", "dizzy_area1_f2152.state", "dizzy_area21_f935.state"];
const havePositions = POSITIONS.every((n) => stateFile(n));

const put = (b: Uint8Array, at: number, v: number) => ((b[at] = (v >> 8) & 0xff), (b[at + 1] = v & 0xff));

test("the module offers a wide view", () => {
  assert.equal(typeof game.wideView, "function");
});

test("the area reader: a column of 6 cell numbers per 32 pixels, cells of 4 by 4 words column by column, nothing outside", () => {
  const ram = new Uint8Array(0x10000);
  ram[LAYOUT + 2 * 6 + 5] = 7; // cell 7 at column 2, row 5
  put(ram, CELLS + 7 * 32 + (3 * 4 + 1) * 2, 0x8123); // its word at tile column 3, tile row 1
  assert.equal(areaEntry(ram, 3, 2 * 4 + 3, 5 * 4 + 1), 0x8123);
  assert.equal(areaEntry(ram, 3, 2 * 4 + 3, 5 * 4 + 2), 0);
  assert.equal(areaEntry(ram, 2, 2 * 4 + 3, 5 * 4 + 1), 0, "past the area's right end");
  assert.equal(areaEntry(ram, 3, -1, 0), 0);
  assert.equal(areaEntry(ram, 3, 0, AREA_TILES_HIGH), 0, "below the area: the status bar's rows");
});

test("the guard: the play byte, a known area with its width loaded, the chip as in play", () => {
  const rom = new Uint8Array(0x20000);
  // Area 3's record: width 10 cells.
  put(rom, 0x1877c + 3 * 0x34 + 0x2c, 10);
  const m = new Genesis(rom, { render: drawWide });
  const reg = m.vdp.reg;
  reg[11] = 0;
  reg[12] = 0x81;
  reg[16] = 0x01;
  m.ram[IN_PLAY] = 1;
  put(m.ram, AREA, 3);
  put(m.ram, LOADED_WIDTH, 10);
  assert.equal(areaLoaded(m), true);
  m.ram[IN_PLAY] = 0;
  assert.equal(areaLoaded(m), false, "the title, the story card, the subgame menu");
  m.ram[IN_PLAY] = 1;
  put(m.ram, LOADED_WIDTH, 9);
  assert.equal(areaLoaded(m), false, "an area still loading");
  put(m.ram, LOADED_WIDTH, 10);
  reg[11] = 3;
  assert.equal(areaLoaded(m), false, "scroll per line");
  reg[11] = 0;
  put(m.ram, AREA, UNCHECKED_AREA);
  assert.equal(areaLoaded(m), false, "area 44");
  put(m.ram, AREA, 50);
  assert.equal(areaLoaded(m), false, "no such area");
});

/** Four Starts from power-on into the opening house (as the module test's way to a death), then a walk right. */
function intoTheHouse(frame: number): number {
  const starts = [300, 504, 708, 912];
  if (frame < 1000) return starts.some((s) => frame >= s && frame < s + 5) ? buttonMask("Start") : 0;
  return buttonMask("Right");
}

test("from power-on: the console's picture on the title and the story card, wider in the opening house", {
  skip: !found && "no ROM",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom, { sound: false, render: drawWide });
  const wide = new Genesis(rom, { sound: false, render: drawWide });
  plain.renderer!.spriteLimit = false;
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  let grown = 0;
  for (let f = 0; f < 1400; f++) {
    rules.beforeFrame();
    const mask = intoTheHouse(f);
    plain.setButtons(0, mask);
    wide.setButtons(0, mask);
    plain.runFrame();
    wide.runFrame();
    const r = wideRenderer(wide)!;
    if (wide.ram[IN_PLAY] !== 1) assert.equal(r.left + r.right + r.top + r.bottom, 0, `grew outside play at frame ${f}`);
    if (r.outWidth > 320) {
      grown++;
      assert.deepEqual([r.outWidth, r.outHeight], [640, 360]);
      if (r.mapDrawn && f % 4 === 0) {
        for (let y = 0; y < 224; y += 3)
          for (let x = 0; x < 320; x++)
            assert.equal(
              r.pixels[(r.top + y) * r.outWidth + r.left + x],
              plain.renderer!.pixels[y * 320 + x],
              `middle differs at frame ${f}, ${x},${y}`,
            );
      }
    }
  }
  assert.ok(grown > 200, `wider for ${grown} frames`);
  assert.ok(
    plain.ram.every((v, a) => v === wide.ram[a]),
    "work RAM equal",
  );
});

/** True when one of the sprites the chip shows covers picture pixel (x, y) of the console's picture (any part, margins included). */
function underSprite(m: Genesis, x: number, y: number): boolean {
  const vram = m.vdp.vram;
  const table = (m.vdp.reg[5] & 0x7f) << 9;
  for (let i = 0, n = 0; n < 80; n++) {
    const e = table + i * 8;
    const sy = (r16(vram, e) & 0x3ff) - 128;
    const size = vram[e + 2];
    const sx = (r16(vram, e + 6) & 0x1ff) - 128;
    if (x >= sx && x < sx + ((size >> 2) & 3) * 8 + 8 && y >= sy && y < sy + (size & 3) * 8 + 8) return true;
    i = vram[e + 3] & 0x7f;
    if (i === 0) break;
  }
  return false;
}

test("walking by buttons from four saved positions: the middle is the console's, the margins are the area from the ROM", {
  skip: (!found && "no ROM") || (!havePositions && "no saved positions"),
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const layouts = new Map<number, AreaLayout>();
  const arts = new Map<number, AreaArt>();
  const pictures = new Map<number, ReturnType<typeof drawArt>>();
  const totals = { frames: 0, cells: 0, pixels: 0 };
  for (const [name, direction] of [
    ["dizzy_village.state", "Right"],
    ["dizzy_village.state", "Left"],
    ["dizzy_house_key.state", "Right"],
    ["dizzy_area1_f2152.state", "Left"],
    ["dizzy_area21_f935.state", "Right"],
  ]) {
    const state = decodeState(new Uint8Array(readFileSync(stateFile(name)!))) as MachineState;
    const plain = new Genesis(rom, { sound: false, render: drawWide });
    const wide = new Genesis(rom, { sound: false, render: drawWide });
    plain.restore(state);
    wide.restore(state);
    plain.renderer!.spriteLimit = false;
    wide.renderer!.spriteLimit = false;
    const rules = game.wideView!(wide) as DizzyWideView;
    rules.viewWidth = 640;
    rules.viewHeight = 224;
    let drawn = 0;
    for (let f = 0; f < 400; f++) {
      rules.beforeFrame();
      const mask = f < 30 ? 0 : buttonMask(direction);
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      plain.runFrame();
      wide.runFrame();
      const r = wideRenderer(wide)!;
      if (!r.mapDrawn) continue;
      drawn++;
      for (let y = 0; y < 224; y += 2)
        for (let x = 0; x < 320; x++)
          assert.equal(
            r.pixels[(r.top + y) * r.outWidth + r.left + x],
            plain.renderer!.pixels[y * 320 + x],
            `${name}: middle differs at frame ${f}, ${x},${y}`,
          );
      if (f % 10 !== 0) continue;
      const area = r16(wide.ram, AREA);
      if (!layouts.has(area)) {
        layouts.set(area, areaLayout(rom, area)!);
        arts.set(area, areaArt(rom, area, wide.ram)!);
        pictures.set(area, drawArt(arts.get(area)!));
      }
      const layout = layouts.get(area)!;
      const picture = pictures.get(area)!;
      // Colours as in the ROM (not part-way through a fade).
      const steady = arts
        .get(area)!
        .palette.subarray(0, 16)
        .every((c, i) => c === (wide.vdp.cram[i] & 0xeee));
      // The area pixel at the picture's left edge, from the scroll the chip drew with.
      const hs = r16(wide.vdp.vram, (wide.vdp.reg[13] & 0x3f) << 10) & 0x1ff;
      const cam = r16(wide.ram, CAMERA_X) + 1;
      let left = (cam & ~511) + (-hs & 511);
      if (left - cam > 256) left -= 512;
      if (cam - left > 256) left += 512;
      // Cell for cell: every cell of the margins is the decoded area's (0 outside it).
      for (let cx = (left - r.left) >> 3; cx < (left + 320 + r.right) >> 3; cx++) {
        if (cx >= left >> 3 && cx < (left + 320) >> 3) continue;
        for (let cy = 0; cy < AREA_TILES_HIGH; cy++) {
          assert.equal(rules.tile(0, cx, cy), tileWord(layout, cx, cy) ?? 0, `${name}: cell ${cx},${cy} at frame ${f}`);
          totals.cells++;
        }
      }
      // Pixel for pixel where plane A draws in the margins and no sprite is there.
      for (let y = 0; steady && y < 192; y++) {
        for (let ox = 0; ox < r.outWidth; ox++) {
          if (ox >= r.left && ox < r.left + 320) continue;
          const ax = left + ox - r.left;
          if (ax < 0 || ax >= picture.width || !picture.opaque[y * picture.width + ax]) continue;
          if (underSprite(wide, ox - r.left, y)) continue;
          const p = (y * picture.width + ax) * 4;
          const want = (255 << 24) | (picture.rgba[p + 2] << 16) | (picture.rgba[p + 1] << 8) | picture.rgba[p];
          assert.equal(r.pixels[y * r.outWidth + ox] | 0, want, `${name}: margin pixel ${ox},${y} at frame ${f}`);
          totals.pixels++;
        }
      }
    }
    assert.ok(drawn > 250, `${name} ${direction}: margins drawn on ${drawn} of 400 frames`);
    assert.ok(
      plain.ram.every((v, a) => v === wide.ram[a]),
      `${name}: work RAM equal`,
    );
    totals.frames += drawn;
  }
  assert.ok(totals.cells > 50_000 && totals.pixels > 500_000, `checked ${totals.cells} cells and ${totals.pixels} pixels`);
  assert.deepEqual(
    [...layouts.keys()].sort((a, b) => a - b),
    [1, 21],
  );
  assert.equal(areaRecord(rom, UNCHECKED_AREA)!.area, UNCHECKED_AREA);
});

for (const [name, area, direction] of [
  ["forest-keys", 0, "Right"],
  ["across-spikes", 0, "Left"],
  ["upper-village", 2, "Left"],
  ["dizzy_village", 1, "Left"],
  ["dizzy_house_key", 21, "Right"],
] as const) {
  const file = stateFile(name + ".state");
  test("margin reaches plane A on foot from " + name, { skip: !found || !file }, () => {
    const m = new Genesis(new Uint8Array(readFileSync(found!.path)), { sound: false, render: drawWide });
    m.restore(decodeState(new Uint8Array(readFileSync(file!))) as MachineState);
    const view = game.wideView!(m) as DizzyWideView;
    view.viewWidth = 640;
    view.viewHeight = 224;
    const expected = new Map<number, number[]>();
    let seen = 0;
    for (let f = 0; f < 260 && r16(m.ram, AREA) === area; f++) {
      view.beforeFrame();
      if (view.scene === "area" && wideRenderer(m)!.left > 0) {
        const left = view.originX[0];
        if (f === 80) {
          for (let x = Math.ceil((left - 160) / 8); x < Math.floor((left + 480) / 8); x++) {
            if (x * 8 < left + 320 && x * 8 + 8 > left) continue;
            if (view.cover(x, 0)) continue;
            expected.set(
              x,
              Array.from({ length: 24 }, (_, y) => view.tile(0, x, y)),
            );
          }
        }
        for (const [x, words] of expected) {
          if (x * 8 < left || x * 8 + 8 > left + 320) continue;
          for (const [y, w] of words.entries())
            assert.equal(r16(m.vdp.vram, 0xc000 + 128 * y + 2 * (x & 63)), w, name + " at " + x + "," + y);
          expected.delete(x);
          seen++;
        }
      }
      m.setButtons(0, f < 80 ? 0 : buttonMask(direction));
      m.runFrame();
    }
    assert.ok(seen > 0, name + " no margin column entered the picture");
  });
}
