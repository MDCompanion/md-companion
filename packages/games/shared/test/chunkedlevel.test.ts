// The shared wide view's far rows on an invented level: a row whose plane equals the layout is
// drawn from the layout; with `steadyRows`, a row that stops matching keeps its camera for fewer
// than HOLD_ROW_FOR frames, and one that has matched none for KEEP_REPEATED_AFTER frames stays
// repeated until the act ends. Without `steadyRows` a row follows each frame's own match.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../../../machine/src/genesis.ts";
import { ChunkedLevelMap, HOLD_ROW_FOR, KEEP_REPEATED_AFTER } from "../chunkedlevel.ts";
import type { ChunkedLevel } from "../chunkedlevel.ts";
import { drawWide } from "../../../wideview/render.ts";

const PLANE_B = 0xe000;
const ROW = 5;
/** The invented far layout: a different entry in every cell, never tile 0. */
const far = (cellX: number, cellY: number) => 1 + ((cellX * 7 + cellY * 131) & 0x3ff);

function invented(steadyRows: boolean): { map: ChunkedLevelMap; machine: Genesis; act: { on: boolean } } {
  const machine = new Genesis(new Uint8Array(0x400), { render: drawWide });
  const act = { on: true };
  const level: ChunkedLevel = {
    cell: (_ram, layer, cellX, cellY) => (layer ? far(cellX, cellY) : 0),
    inAct: () => act.on,
    cameraX: 0xee00,
    cameraY: 0xee04,
    backgroundX: [0xee08],
    backgroundY: 0xee0c,
    steadyRows,
  };
  machine.vdp.reg[13] = 0x3f; // the scroll table at $FC00, all zero: both planes at world 0
  for (let cy = 0; cy < 32; cy++) for (let cx = 0; cx < 64; cx++) put(machine, cx, cy, far(cx, cy));
  return { map: new ChunkedLevelMap(machine, level), machine, act };
}

function put(machine: Genesis, cx: number, cy: number, entry: number): void {
  const at = PLANE_B + ((cy * 64 + cx) << 1);
  machine.vdp.vram[at] = entry >> 8;
  machine.vdp.vram[at + 1] = entry & 0xff;
}

function setRow(machine: Genesis, matches: boolean): void {
  for (let cx = 0; cx < 64; cx++) put(machine, cx, ROW, matches ? far(cx, ROW) : far(cx, ROW) ^ 0x400);
}

const fromLayout = (map: ChunkedLevelMap) => map.rowShift[ROW - map.rowsFrom] === 0;

test("every row whose plane equals the layout is drawn from the layout", () => {
  const { map } = invented(true);
  assert.equal(map.update(), true);
  assert.equal(map.rowsCount, 28);
  assert.equal(map.matched, 28);
  assert.equal(map.repeated, 0);
});

test("steady rows: a row unmatched for fewer than HOLD_ROW_FOR frames keeps its camera", () => {
  const { map, machine } = invented(true);
  map.update();
  setRow(machine, false);
  for (let n = 1; n < HOLD_ROW_FOR; n++) {
    map.update();
    assert.equal(fromLayout(map), true, `unmatched frame ${n}`);
    assert.equal(map.repeated, 0);
  }
  setRow(machine, true);
  map.update();
  assert.equal(fromLayout(map), true);
  // The count starts again: another short gap is held too.
  setRow(machine, false);
  map.update();
  assert.equal(fromLayout(map), true);
});

test("steady rows: a row unmatched for KEEP_REPEATED_AFTER frames stays repeated until the act ends", () => {
  const { map, machine, act } = invented(true);
  map.update();
  setRow(machine, false);
  for (let n = 1; n <= KEEP_REPEATED_AFTER; n++) {
    map.update();
    assert.equal(fromLayout(map), n < HOLD_ROW_FOR, `unmatched frame ${n}`);
  }
  setRow(machine, true);
  for (let n = 0; n < 3; n++) {
    map.update();
    assert.equal(fromLayout(map), false, "matches again, stays repeated");
    assert.equal(map.repeated, 1);
    assert.equal(map.matched, 27);
  }
  act.on = false;
  assert.equal(map.update(), false);
  act.on = true;
  map.update();
  assert.equal(fromLayout(map), true, "a new act starts afresh");
});

test("steady rows: one frame short of KEEP_REPEATED_AFTER, a row that matches again is drawn from the layout", () => {
  const { map, machine } = invented(true);
  map.update();
  setRow(machine, false);
  for (let n = 1; n < KEEP_REPEATED_AFTER; n++) map.update();
  assert.equal(fromLayout(map), false);
  setRow(machine, true);
  map.update();
  assert.equal(fromLayout(map), true);
});

test("without steady rows a row follows each frame's own match", () => {
  const { map, machine } = invented(false);
  map.update();
  setRow(machine, false);
  map.update();
  assert.equal(fromLayout(map), false);
  for (let n = 0; n < KEEP_REPEATED_AFTER + 2; n++) map.update();
  setRow(machine, true);
  map.update();
  assert.equal(fromLayout(map), true);
});

test("camera stickiness: a row keeps its previous camera when an earlier camera also matches on screen", () => {
  const machine = new Genesis(new Uint8Array(0x400), { render: drawWide });
  const act = { on: true };
  // Two cameras: bg0 at 0, bg1 at 512 (64 cells apart). On frame 1, row ROW matches only bg1 (x=64..127);
  // on frame 2, both bg0 (x=0..63) and bg1 (x=64..127) agree on screen (cells 1..38) while differing in the margins.
  let ambiguous = false;
  const level: ChunkedLevel = {
    cell: (_ram, layer, cellX, cellY) => {
      if (!layer) return 0;
      if (cellY !== ROW) return far(cellX, cellY);
      if (cellX >= 64 && cellX < 128) return far(cellX - 64, ROW); // matches plane B at shift = 512
      if (ambiguous && cellX >= 1 && cellX <= 38) return far(cellX, ROW); // also matches bg0 on screen only
      return far(cellX, ROW) ^ 0x400;
    },
    inAct: () => act.on,
    cameraX: 0xee00,
    cameraY: 0xee04,
    backgroundX: [0xee08, 0xee10],
    backgroundY: 0xee0c,
  };
  machine.vdp.reg[13] = 0x3f;
  // bg0 = 0, bg1 = 512
  machine.ram[0xee10] = 0x02;
  machine.ram[0xee11] = 0x00;
  for (let cy = 0; cy < 32; cy++) for (let cx = 0; cx < 64; cx++) put(machine, cx, cy, far(cx, cy));
  const map = new ChunkedLevelMap(machine, level);
  assert.equal(map.update(), true);
  assert.equal(map.rowShift[ROW - map.rowsFrom], 512, "first frame matches bg1");
  ambiguous = true;
  assert.equal(map.update(), true);
  assert.equal(map.rowShift[ROW - map.rowsFrom], 512, "keeps bg1 when bg0 also matches on screen");
  // Leaving and re-entering the act clears remembered cameras so bg0 wins first again.
  act.on = false;
  assert.equal(map.update(), false);
  act.on = true;
  assert.equal(map.update(), true);
  assert.equal(map.rowShift[ROW - map.rowsFrom], 0, "new act tries bg0 first");
});

test("matchForegroundCamera: false excludes cameraX from background row matching", () => {
  const run = (matchForegroundCamera?: boolean) => {
    const machine = new Genesis(new Uint8Array(0x400), { render: drawWide });
    const level: ChunkedLevel = {
      cell: (_ram, layer, cellX, cellY) => {
        if (!layer) return 0;
        if (cellY !== ROW) return far(cellX, cellY);
        return cellX >= 64 && cellX < 128 ? far(cellX - 64, ROW) : far(cellX, ROW) ^ 0x400;
      },
      inAct: () => true,
      cameraX: 0xee00,
      cameraY: 0xee04,
      backgroundX: [0xee08],
      backgroundY: 0xee0c,
      matchForegroundCamera,
    };
    machine.vdp.reg[13] = 0x3f;
    // camX = 512, bgX = 0
    machine.ram[0xee00] = 0x02;
    machine.ram[0xee01] = 0x00;
    for (let cy = 0; cy < 32; cy++) for (let cx = 0; cx < 64; cx++) put(machine, cx, cy, far(cx, cy));
    const map = new ChunkedLevelMap(machine, level);
    assert.equal(map.update(), true);
    return map.rowShift[ROW - map.rowsFrom];
  };
  assert.equal(run(undefined), 512, "default matches cameraX");
  assert.equal(run(false), 0x7fffffff, "matchForegroundCamera: false ignores cameraX");
});
