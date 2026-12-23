// The renderer's extra sprites round a map (render.ts, MapSource.extraCount / extraEntry), on a
// video chip filled in by hand: empty planes, a few solid tiles and invented colours.

import { test } from "node:test";
import assert from "node:assert/strict";
import { WideRenderer } from "../render.ts";
import type { MapSource } from "../render.ts";
import { Vdp } from "../../machine/src/vdp.ts";
import type { VdpHost } from "../../machine/src/vdp.ts";

const LINES = 224;
const SPRITES = 0xb800; // reg 5 = 0x5c
const BACKDROP = 0x20;
const SOLID_12 = 0x40; // tiles whose every pixel is colour 12
const SOLID_6 = 0x50; // colour 6

const host: VdpHost = {
  dmaRead16: () => 0,
  cpuMclk: () => 0,
  setCpuMclk: () => {},
  setIrq: () => {},
  openBus: () => 0,
  count: () => {},
};

function makeChip(): Vdp {
  const vdp = new Vdp(host);
  const reg = vdp.reg;
  reg[1] = 0x40;
  reg[2] = 0x30;
  reg[4] = 0x07;
  reg[5] = 0x5c;
  reg[7] = BACKDROP;
  reg[11] = 0;
  reg[12] = 0x81;
  reg[13] = 0x2b;
  reg[16] = 0x01;
  for (let t = 0; t < 16; t++) {
    vdp.vram.fill(0xcc, (SOLID_12 + t) * 32, (SOLID_12 + t + 1) * 32);
    vdp.vram.fill(0x66, (SOLID_6 + t) * 32, (SOLID_6 + t + 1) * 32);
  }
  for (let i = 0; i < 64; i++) vdp.cram[i] = ((i & 7) << 1) | (((i >> 3) & 7) << 5) | (((i * 5 + 3) & 7) << 9);
  return vdp;
}

function mirrorSat(vdp: Vdp, at: number): void {
  const h40 = (vdp.reg[12] & 1) !== 0;
  const baseMask = h40 ? 0xfc00 : 0xfe00;
  const base = (vdp.reg[5] << 9) & baseMask;
  const index = at & 0xffff;
  if ((index & baseMask) !== base) return;
  vdp.sat[index & (h40 ? 0x3ff : 0x1ff)] = vdp.vram[index];
}

function put16(vdp: Vdp, at: number, v: number): void {
  const a = at & 0xffff;
  vdp.vram[a] = (v >> 8) & 0xff;
  vdp.vram[(a + 1) & 0xffff] = v & 0xff;
  mirrorSat(vdp, a);
  mirrorSat(vdp, a + 1);
}

/** A map source whose world is empty everywhere, so the backdrop shows wherever nothing is drawn. */
function source(): MapSource {
  return {
    tile: () => 0,
    originX: new Int32Array(2),
    originY: new Int32Array(2),
    scrollX: new Int32Array(2),
    scrollY: new Int32Array(2),
    primary: 0,
    cover: () => 0,
    coverRgb: new Uint8Array(6),
    maskLeft: 0,
    parkedY: -1,
    spriteSet: new Uint8Array(80),
    spriteEntry: new Int16Array(320),
    ready: () => true,
  };
}

function withExtra(entries: number[][]): MapSource {
  const src = source();
  src.extraCount = entries.length;
  src.extraEntry = Int16Array.from(entries.flat());
  return src;
}

const VIEW = [40, 40, 16, 16];

function draw(vdp: Vdp, map: MapSource): WideRenderer {
  const r = new WideRenderer(vdp);
  r.setView(VIEW[0], VIEW[1], VIEW[2], VIEW[3]);
  r.around = "map";
  r.map = map;
  for (let y = 0; y < LINES; y++) r.renderLine(y);
  assert.equal(r.mapDrawn, true);
  return r;
}

const rgba = (r: number, g: number, b: number) => ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;

function picture(r: WideRenderer): Uint32Array {
  const bytes = new Uint8Array(r.pixels.buffer, r.pixels.byteOffset, r.pixels.length * 4);
  const out = new Uint32Array(r.pixels.length);
  for (let i = 0; i < out.length; i++)
    out[i] = ((bytes[i * 4] << 24) | (bytes[i * 4 + 1] << 16) | (bytes[i * 4 + 2] << 8) | bytes[i * 4 + 3]) >>> 0;
  return out;
}

/** Colour of a pixel counted from the console picture's top-left. */
const at = (r: WideRenderer, sx: number, sy: number) => picture(r)[(r.top + sy) * r.outWidth + r.left + sx];

function colour(vdp: Vdp, entry: number): number {
  const v = vdp.cram[entry];
  return rgba(((v >> 1) & 7) * 34, ((v >> 5) & 7) * 34, ((v >> 9) & 7) * 34);
}

/** Every pixel of an 8 x 8 square at (x, y), counted from the console picture's top-left. */
function square(r: WideRenderer, x: number, y: number): Set<number> {
  const seen = new Set<number>();
  for (let dy = 0; dy < 8; dy++) for (let dx = 0; dx < 8; dx++) seen.add(at(r, x + dx, y + dy));
  return seen;
}

test("an extra sprite in the right margin is drawn there", () => {
  const vdp = makeChip();
  const r = draw(vdp, withExtra([[328, 100, 0, SOLID_12 | (2 << 13)]]));
  assert.deepEqual([...square(r, 328, 100)], [colour(vdp, 0x2c)]);
  assert.equal(at(r, 327, 100), colour(vdp, BACKDROP));
  assert.equal(at(r, 336, 100), colour(vdp, BACKDROP));
  assert.equal(at(r, 330, 99), colour(vdp, BACKDROP));
  assert.equal(at(r, 330, 108), colour(vdp, BACKDROP));
});

test("an extra sprite over the console's own columns draws nothing there", () => {
  const vdp = makeChip();
  const r = draw(vdp, withExtra([[100, 100, 0, SOLID_12 | (2 << 13)]]));
  assert.deepEqual([...square(r, 100, 100)], [colour(vdp, BACKDROP)]);
  // Half in the margin: only the margin half shows.
  const half = draw(vdp, withExtra([[316, 50, 0, SOLID_12 | (2 << 13)]]));
  assert.equal(at(half, 319, 52), colour(vdp, BACKDROP));
  assert.equal(at(half, 320, 52), colour(vdp, 0x2c));
  assert.equal(at(half, 323, 52), colour(vdp, 0x2c));
});

test("an extra sprite is drawn behind a sprite of the game's own list", () => {
  const vdp = makeChip();
  // The game's sprite 0: 8 x 8 at (328, 100), colour 6 of palette line 1.
  put16(vdp, SPRITES, 100 + 128);
  vdp.vram[SPRITES + 2] = 0;
  vdp.vram[SPRITES + 3] = 0;
  mirrorSat(vdp, SPRITES + 2);
  mirrorSat(vdp, SPRITES + 3);
  put16(vdp, SPRITES + 4, SOLID_6 | (1 << 13));
  put16(vdp, SPRITES + 6, 328 + 128);
  const r = draw(vdp, withExtra([[332, 100, 0, SOLID_12 | (2 << 13)]]));
  assert.equal(at(r, 328, 104), colour(vdp, 0x16));
  assert.equal(at(r, 335, 104), colour(vdp, 0x16));
  assert.equal(at(r, 336, 104), colour(vdp, 0x2c));
  assert.equal(at(r, 339, 104), colour(vdp, 0x2c));
});

test("among extra sprites the first is in front", () => {
  const vdp = makeChip();
  const r = draw(
    vdp,
    withExtra([
      [328, 100, 0, SOLID_6 | (1 << 13)],
      [332, 100, 0, SOLID_12 | (2 << 13)],
    ]),
  );
  assert.equal(at(r, 334, 104), colour(vdp, 0x16));
  assert.equal(at(r, 338, 104), colour(vdp, 0x2c));
});

test("with extraCount 0 or without the members nothing changes", () => {
  const vdp = makeChip();
  const plain = picture(draw(vdp, source()));
  const zero = withExtra([[328, 100, 0, SOLID_12 | (2 << 13)]]);
  zero.extraCount = 0;
  const none = picture(draw(vdp, zero));
  assert.deepEqual(none, plain);
  const noEntries = source();
  noEntries.extraCount = 1;
  assert.deepEqual(picture(draw(vdp, noEntries)), plain);
  const r = draw(vdp, zero);
  assert.deepEqual([...square(r, 328, 100)], [colour(vdp, BACKDROP)]);
});
