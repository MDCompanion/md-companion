// The renderer's "map" drawing with horizontal scroll per line (render.ts, placeMap): each line's
// margins are placed by that line's own scroll. The oracle is the renderer's full-screen-scroll
// drawing (covered by render-map.test.ts): line l of the per-line picture must
// equal line l of a picture drawn with one scroll value, line l's, for the whole screen.
// Tiles, palette and world are invented here; nothing comes from any game.

import { test } from "node:test";
import assert from "node:assert/strict";
import { WideRenderer } from "../render.ts";
import type { MapSource } from "../render.ts";
import { Vdp } from "../../machine/src/vdp.ts";
import type { VdpHost } from "../../machine/src/vdp.ts";

const LINES = 224;
const PLANE_A = 0xc000;
const PLANE_B = 0xe000;
const HSCROLL = 0xac00; // reg 13 = 0x2b
const host: VdpHost = {
  dmaRead16: () => 0,
  cpuMclk: () => 0,
  setCpuMclk: () => {},
  setIrq: () => {},
  openBus: () => 0,
  count: () => {},
};
const mod = (a: number, n: number) => ((a % n) + n) % n;
const world = (layer: number, cx: number, cy: number) =>
  (1 + mod(cx * 7 + cy * 3 + layer * 5, 31)) | (mod(cx + cy + layer, 4) << 13) | (mod(cx + 2 * cy, 4) << 11);
/** Layer B's offset from its line-0 position on line l: a deformation like a far background's. */
const deform = (l: number) => Math.round(40 * Math.sin(l / 17)) + (l >> 5) * 3;

function chip(hMode: number): Vdp {
  const vdp = new Vdp(host);
  const r = vdp.reg;
  r[1] = 0x40;
  r[2] = 0x30;
  r[4] = 0x07;
  r[5] = 0x5c;
  r[7] = 0x20;
  r[11] = hMode;
  r[12] = 0x81;
  r[13] = 0x2b;
  r[16] = 0x01;
  for (let t = 0; t < 32; t++)
    for (let py = 0; py < 8; py++)
      for (let px = 0; px < 8; px += 2) {
        const c = (x: number) => (t === 0 ? 0 : ((x * 5 + py * 3 + t * 7) ^ (x * py)) & 15);
        vdp.vram[t * 32 + py * 4 + (px >> 1)] = (c(px) << 4) | c(px + 1);
      }
  for (let i = 0; i < 64; i++) vdp.cram[i] = ((i & 7) << 1) | (((i >> 3) & 7) << 5) | (((i * 5 + 3) & 7) << 9);
  return vdp;
}

const put16 = (vdp: Vdp, at: number, v: number) => {
  vdp.vram[at & 0xffff] = (v >> 8) & 0xff;
  vdp.vram[(at + 1) & 0xffff] = v & 0xff;
};

/** Planes hold the world under every line's camera; `xs(layer, l)` is the world x at the console's left on line l. */
function fill(vdp: Vdp, xs: (layer: number, l: number) => number, oy: number[]): void {
  for (let layer = 0; layer < 2; layer++) {
    vdp.vsram[layer] = oy[layer] & 0x3ff;
    for (let l = 0; l < LINES; l++) {
      put16(vdp, HSCROLL + l * 4 + layer * 2, -xs(layer, l) & 0x3ff);
      const wy = oy[layer] + l;
      for (let wx = xs(layer, l) - 8; wx < xs(layer, l) + 328; wx += 8)
        put16(vdp, (layer ? PLANE_B : PLANE_A) + ((mod(wy >> 3, 32) * 64 + mod(wx >> 3, 64)) << 1), world(layer, wx >> 3, wy >> 3));
    }
  }
}

function source(ox: number[], oy: number[]): MapSource {
  return {
    tile: world,
    originX: Int32Array.from(ox),
    originY: Int32Array.from(oy),
    scrollX: Int32Array.from(ox.map((x) => -x & 0x3ff)),
    scrollY: Int32Array.from(oy.map((y) => y & 0x3ff)),
    primary: 0,
    cover: () => 0,
    coverRgb: new Uint8Array(12),
    maskLeft: 0,
    parkedY: -1,
    spriteSet: new Uint8Array(80),
    spriteEntry: new Int16Array(320),
    ready: () => true,
  };
}

function draw(vdp: Vdp, map: MapSource, view: number[]): Uint32Array {
  const r = new WideRenderer(vdp);
  r.setView(view[0], view[1], view[2], view[3]);
  r.around = "map";
  r.map = map;
  for (let y = 0; y < LINES; y++) r.renderLine(y);
  assert.ok(r.mapDrawn, "the map source was used");
  return r.pixels.slice();
}

const OX = [1000, 333];
const OY = [40, 16];
const VIEW = [96, 72, 8, 8];
const OUT_W = VIEW[0] + 320 + VIEW[1];
const row = (px: Uint32Array, y: number) => px.subarray((VIEW[2] + y) * OUT_W, (VIEW[2] + y + 1) * OUT_W);

test("map with scroll per line: each line's margins follow that line's own scroll", () => {
  const xs = (layer: number, l: number) => OX[layer] + (layer ? deform(l) : 0);
  const perLine = chip(3);
  fill(perLine, xs, OY);
  const got = draw(perLine, source(OX, OY), VIEW);
  const oracleLine = (l: number) => {
    const one = chip(0);
    fill(one, (layer) => xs(layer, l), OY);
    return draw(one, source([xs(0, l), xs(1, l)], OY), VIEW);
  };
  for (const l of [0, 1, 7, 8, 50, 111, 150, 223]) {
    const want = oracleLine(l);
    assert.deepEqual(row(got, l), row(want, l), `line ${l}`);
    // Rows above the picture go with line 0, rows below with line 223.
    if (l === 0) assert.deepEqual(row(got, -1), row(want, -1), "row above");
    if (l === 223) assert.deepEqual(row(got, LINES), row(want, LINES), "row below");
  }
});

test("map with scroll per line but one value on every line draws as full-screen scroll does", () => {
  const xs = (layer: number) => OX[layer];
  const a = chip(3);
  const b = chip(0);
  fill(a, xs, OY);
  fill(b, xs, OY);
  assert.deepEqual(draw(a, source(OX, OY), VIEW), draw(b, source(OX, OY), VIEW));
});

test("map still refuses per-column vertical scroll", () => {
  const vdp = chip(4);
  fill(vdp, (layer) => OX[layer], OY);
  const r = new WideRenderer(vdp);
  r.setView(16, 16, 0, 0);
  r.around = "map";
  r.map = source(OX, OY);
  for (let y = 0; y < LINES; y++) r.renderLine(y);
  assert.equal(r.mapDrawn, false);
});
