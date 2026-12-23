// Aladdin's wide view: the layout reader follows the measured layout on invented work RAM and an
// invented ROM block table (a word per 16 x 16 block, a byte offset into the table; four entries a
// block; nothing outside the level); the header check refuses what does not read as a level; and
// (with a local game file, skipped without it) buttons from power-on keep the console's picture
// through the logos and the title, then in the Market and, two level skips on, in the Desert the
// picture grows, its middle is the console's pixel for pixel, work RAM stays equal to a plain
// machine's, and it is the console's size again while the next level loads; eight level skips on,
// Level 4 (its level on plane B, a still foreground on plane A) grows the same way.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { LEVEL_SKIP, TO_PLAY, frames, walkRight } from "../buttons.ts";
import {
  BLOCK_TABLE,
  FREE_CAMERA,
  GAME_STATE,
  HEIGHT_PIXELS,
  ROWS,
  ROW_BLOCKS,
  ROW_BYTES,
  WIDTH_PIXELS,
  cellEntry,
  hudPlaces,
  layoutOf,
  wideView,
} from "../wideview.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";

function put16(mem: Uint8Array, at: number, value: number): void {
  mem[at & 0xffff] = (value >> 8) & 0xff;
  mem[(at + 1) & 0xffff] = value & 0xff;
}

/** Work RAM with a level header: 10 blocks a row, 4 rows, the block table at $1000. */
function level(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  put16(ram, ROW_BYTES, 20);
  put16(ram, ROW_BLOCKS, 10);
  put16(ram, WIDTH_PIXELS, 160);
  put16(ram, ROWS, 4);
  put16(ram, HEIGHT_PIXELS, 64);
  put16(ram, BLOCK_TABLE, 0);
  put16(ram, BLOCK_TABLE + 2, 0x1000);
  return ram;
}

test("the status display: each corner's block at the same fraction of the bigger picture from its nearest edges; the rest of the list untouched", () => {
  const vram = new Uint8Array(0x10000);
  const TABLE = 0xf000;
  // y, size (cells across - 1) << 2 | (cells down - 1), attribute, x: as the game lays them out.
  const list = [
    [18, 0x0e, 0xe680, 12], // the lamp, 4 by 3 cells, top-left
    [16, 0x0a, 0xe6ea, 184], // Aladdin's face, 3 by 3, bottom-left
    [270, 0x05, 0xe6f3, 192], // the apple, 2 by 2, bottom-right
    [288, 0x00, 0xe6e2, 200], // a digit
    [100, 0x0f, 0x6430, 100], // an enemy: not the display
  ];
  list.forEach(([x, size, attr, y], i) => {
    const at = TABLE + i * 8;
    put16(vram, at, y + 128);
    vram[at + 2] = size;
    vram[at + 3] = i + 1 < list.length ? i + 1 : 0;
    put16(vram, at + 4, attr);
    put16(vram, at + 6, x + 128);
  });
  const set = new Uint8Array(80);
  const out = new Int16Array(320);
  assert.equal(hudPlaces(vram, TABLE, 398, 224, set, out), 4);
  // 398 wide: the console's picture starts 39 in. The lamp 18 of 320 from the left: 22 of 398.
  assert.deepEqual([out[0], out[1]], [22 - 39, 12]);
  // The apples' block ends 24 of 320 from the right (the digit's right side at 296): 30 of 398.
  assert.deepEqual([out[8], out[12]], [270 + 33, 288 + 33]);
  assert.deepEqual([...set.subarray(0, 5)], [2, 2, 2, 2, 0]);
  // 424 by 256: the lives' block 16 of 224 from the bottom is 18 of 256, the picture 16 lines lower.
  hudPlaces(vram, TABLE, 424, 256, set, out);
  assert.equal(out[5], 256 - 18 - 16 - 24);
});

test("the layout reader: a word per block, a byte offset into the ROM's table, four entries a block", () => {
  const ram = level();
  const rom = new Uint8Array(0x2000);
  const layout = layoutOf(ram, rom.length)!;
  assert.deepEqual(layout, { stride: 20, columns: 20, rows: 8, table: 0x1000 });
  // Block (3, 2) is the table's block at byte 24 (the fourth).
  put16(ram, 2 * 20 + 3 * 2, 24);
  for (let q = 0; q < 4; q++) put16(rom, 0x1000 + 24 + q * 2, 0x2100 + q);
  assert.equal(cellEntry(ram, rom, layout, 6, 4), 0x2100, "top-left");
  assert.equal(cellEntry(ram, rom, layout, 7, 4), 0x2101, "top-right");
  assert.equal(cellEntry(ram, rom, layout, 6, 5), 0x2102, "bottom-left");
  assert.equal(cellEntry(ram, rom, layout, 7, 5), 0x2103, "bottom-right");
  assert.equal(cellEntry(ram, rom, layout, -1, 0), 0, "left of the level");
  assert.equal(cellEntry(ram, rom, layout, 20, 0), 0, "right of the level");
  assert.equal(cellEntry(ram, rom, layout, 0, 8), 0, "below the level");
});

test("the header check: sizes that agree, a table inside the ROM, a layout below the game's variables", () => {
  const rom = new Uint8Array(0x2000);
  assert.ok(layoutOf(level(), rom.length));
  const odd = level();
  put16(odd, WIDTH_PIXELS, 170);
  assert.equal(layoutOf(odd, rom.length), null, "width not 16 a block");
  const far = level();
  put16(far, BLOCK_TABLE + 2, 0x3000);
  assert.equal(layoutOf(far, rom.length), null, "table past the ROM");
  const big = level();
  put16(big, ROW_BYTES, 1000);
  put16(big, ROW_BLOCKS, 500);
  put16(big, WIDTH_PIXELS, 8000);
  put16(big, ROWS, 40);
  put16(big, HEIGHT_PIXELS, 640);
  assert.equal(layoutOf(big, rom.length), null, "a layout that would reach the game's variables");
  assert.equal(FREE_CAMERA[0x93b2], undefined, "the carpet ride's camera runs by itself");
  assert.equal(Object.keys(FREE_CAMERA).length, 10, "every level on foot");
});

const found = findGames().find((g) => g.known.game.id === "aladdin");

test("buttons from power-on: the console's picture until the Market, then wider with the console's middle and the same work RAM, in the Market and the Desert", {
  skip: found ? false : "no Aladdin ROM found",
}, (t) => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  const rules = wideView(wide);
  rules.viewWidth = 424;
  rules.viewHeight = 256;
  rules.panelsAtEdges = false; // "Status bars: In the middle": the middle is the console's picture
  const script = [...frames(TO_PLAY), ...walkRight(500), ...frames([...LEVEL_SKIP, ...LEVEL_SKIP]), ...walkRight(500)];
  const grown: Record<string, number> = {};
  let checked = 0;
  let loading = 0;
  for (let f = 0; f < script.length; f++) {
    const state = (wide.ram[GAME_STATE] << 8) | wide.ram[GAME_STATE + 1];
    rules.beforeFrame();
    plain.setButtons(0, script[f]);
    wide.setButtons(0, script[f]);
    plain.runFrame();
    wide.runFrame();
    const r = wideRenderer(wide)!;
    const p = wideRenderer(plain)!;
    if (f % 100 === 0)
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${f}`,
      );
    if (f < 900) assert.equal(r.left + r.right + r.top + r.bottom, 0, `grew at frame ${f}`);
    if (!FREE_CAMERA[state]) {
      assert.equal(r.left + r.right + r.top + r.bottom, 0, `wide outside the Market and the Desert at frame ${f}`);
      loading++;
    }
    if (r.left + r.right > 0) {
      grown[rules.scene] = (grown[rules.scene] ?? 0) + 1;
      assert.equal(r.outWidth, 424);
      if (f % 10 === 0 && r.mapDrawn) {
        checked++;
        for (let y = 0; y < 224; y += 4) {
          for (let x = 0; x < 320; x++) {
            assert.equal(r.pixels[(y + r.top) * r.outWidth + r.left + x], p.pixels[y * 320 + x], `middle differs at frame ${f}, ${x},${y}`);
          }
        }
      }
    }
  }
  t.diagnostic(`wide: Market ${grown.market}, Desert ${grown.desert} frames; console size ${loading}; middles compared ${checked}`);
  assert.ok((grown.market ?? 0) > 400, `the Market was wide for ${grown.market} frames`);
  assert.ok((grown.desert ?? 0) > 300, `the Desert was wide for ${grown.desert} frames`);
  assert.ok(loading > 300, `${loading} frames between levels kept the console's size`);
  assert.ok(checked > 70, `${checked} frames compared`);
  assert.ok(wideRenderer(wide)!.mapDrawn, "the margins come from the map at the end");
});

test("Level 4, eight level skips on: wider with the console's middle and the same work RAM, the level read from plane B", {
  skip: found ? false : "no Aladdin ROM found",
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  const rules = wideView(wide);
  rules.viewWidth = 424;
  rules.viewHeight = 256;
  rules.panelsAtEdges = false; // "Status bars: In the middle": the middle is the console's picture
  const skips = Array.from({ length: 8 }, () => [...new Array(60).fill(0), ...frames(LEVEL_SKIP)]).flat();
  const script = [...frames(TO_PLAY), ...skips, ...new Array(60).fill(0), ...walkRight(600)];
  let grown = 0;
  let checked = 0;
  for (let f = 0; f < script.length; f++) {
    rules.beforeFrame();
    plain.setButtons(0, script[f]);
    wide.setButtons(0, script[f]);
    plain.runFrame();
    wide.runFrame();
    const r = wideRenderer(wide)!;
    const p = wideRenderer(plain)!;
    if (r.left + r.right === 0 || rules.scene !== "level 4") continue;
    grown++;
    if (f % 10 === 0 && r.mapDrawn) {
      checked++;
      for (let y = 0; y < 224; y += 4)
        for (let x = 0; x < 320; x++)
          assert.equal(r.pixels[(y + r.top) * r.outWidth + r.left + x], p.pixels[y * 320 + x], `middle differs at frame ${f}, ${x},${y}`);
    }
  }
  assert.equal(word16(wide.ram, GAME_STATE), 0x91f2, "in Level 4 at the end");
  assert.ok(grown > 500, `Level 4 was wide for ${grown} frames`);
  assert.ok(checked > 40, `${checked} frames compared`);
  assert.ok(
    plain.ram.every((v, a) => v === wide.ram[a]),
    "work RAM equal",
  );
});

function word16(ram: Uint8Array, at: number): number {
  return (ram[at] << 8) | ram[at + 1];
}
