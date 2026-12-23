// Invented video memory: interlace mode 2 reads 8 by 16 cells (64 bytes, the index times 64),
// places sprites with ten bits of Y in 448-line units, and averages the two fields' lines into
// each picture row. With the mode off, the same memory is drawn as ordinary 8 by 8 cells.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Vdp } from "../src/vdp.ts";
import type { VdpHost } from "../src/vdp.ts";
import { Renderer } from "../src/render.ts";

const host: VdpHost = {
  dmaRead16: () => 0,
  cpuMclk: () => 0,
  setCpuMclk: () => {},
  setIrq: () => {},
  openBus: () => 0,
  count: () => {},
};

function setup(): { vdp: Vdp; r: Renderer } {
  const vdp = new Vdp(host);
  const reg = vdp.reg;
  reg[1] = 0x44; // display on
  reg[2] = 0x30; // plane A at $C000
  reg[4] = 0x07; // plane B at $E000
  reg[5] = 0x7c; // sprites at $F800
  reg[12] = 0x87; // 320 wide, interlace mode 2
  reg[13] = 0x3f; // horizontal scroll at $FC00
  reg[16] = 0x01; // 64 by 32 cells
  vdp.cram[1] = 0x000e; // red
  vdp.cram[2] = 0x00e0; // green
  vdp.cram[3] = 0x0e00; // blue
  // Pattern 2 as an 8 by 8 tile ($40-$5F): blue. As an 8 by 16 cell ($80-$BF): red even lines, green odd.
  vdp.vram.fill(0x33, 0x40, 0x60);
  for (let row = 0; row < 16; row++) vdp.vram.fill(row & 1 ? 0x22 : 0x11, 0x80 + row * 4, 0x84 + row * 4);
  return { vdp, r: new Renderer(vdp) };
}

function frame(r: Renderer): void {
  for (let y = 0; y < r.pictureHeight; y++) r.renderLine(y);
}

function rgb(r: Renderer, x: number, y: number): number[] {
  const p = r.pixels[y * r.outWidth + x];
  return [p & 0xff, (p >> 8) & 0xff, (p >> 16) & 0xff, p >>> 24];
}

const MIXED = [119, 119, 0, 255]; // red and green averaged
const BLACK = [0, 0, 0, 255];

test("interlace mode 2: a plane cell is 64 bytes and covers eight picture rows, both fields mixed", () => {
  const { vdp, r } = setup();
  vdp.vram[0xc000 + 1] = 2; // plane A cell (0, 0): pattern 2
  frame(r);
  assert.deepEqual(rgb(r, 0, 0), MIXED);
  assert.deepEqual(rgb(r, 7, 7), MIXED);
  assert.deepEqual(rgb(r, 0, 8), BLACK, "the next cell row");
  assert.deepEqual(rgb(r, 8, 0), BLACK, "the next cell");
  // Vertical scroll counts field lines, and the 32-cell plane is 512 of them: 496 moves it down one cell.
  vdp.vsram[0] = 496;
  frame(r);
  assert.deepEqual(rgb(r, 0, 0), BLACK);
  assert.deepEqual(rgb(r, 0, 8), MIXED);
});

test("interlace mode 2: sprite Y has ten bits less 256, and its cells are 16 lines tall", () => {
  const { vdp, r } = setup();
  const sat = vdp.sat;
  const y = 256 + 32; // field line 32 = picture row 16
  sat[0] = y >> 8;
  sat[1] = y & 0xff;
  sat[2] = 0x00; // one cell by one cell
  sat[3] = 0x00;
  vdp.vram.set([0x00, 0x02, 0x00, 0x80], 0xf800 + 4); // pattern 2, x 128
  frame(r);
  assert.deepEqual(rgb(r, 0, 15), BLACK);
  assert.deepEqual(rgb(r, 0, 16), MIXED);
  assert.deepEqual(rgb(r, 7, 23), MIXED);
  assert.deepEqual(rgb(r, 0, 24), BLACK);
  // Bit 9 counts: Y 576 is field line 320, picture row 160 (nine bits would put it off the top).
  sat[0] = 576 >> 8;
  sat[1] = 576 & 0xff;
  frame(r);
  assert.deepEqual(rgb(r, 0, 16), BLACK);
  assert.deepEqual(rgb(r, 0, 159), BLACK);
  assert.deepEqual(rgb(r, 0, 160), MIXED);
  assert.deepEqual(rgb(r, 7, 167), MIXED);
  assert.deepEqual(rgb(r, 0, 168), BLACK);
});

test("leaving interlace mode 2 draws the same memory as ordinary cells again", () => {
  const { vdp, r } = setup();
  vdp.vram[0xc000 + 1] = 2;
  frame(r);
  assert.deepEqual(rgb(r, 0, 0), MIXED);
  vdp.reg[12] = 0x81;
  frame(r);
  assert.deepEqual(rgb(r, 0, 0), [0, 0, 238, 255]);
  assert.deepEqual(rgb(r, 0, 8), BLACK);
});
