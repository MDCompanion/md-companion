// The renderer's "map" drawing (render.ts, MapSource) on a video chip filled in by hand: the
// tiles, the palette and the world are invented here, nothing comes from any game. A world is a
// pure function from (layer, cell x, cell y) to a name-table entry; the test writes the part
// under the camera into the planes as a game would, and hands the renderer the same function as
// its map source. The expected picture is worked out here, pixel by pixel, from the same tiles.

import { test } from "node:test";
import assert from "node:assert/strict";
import { WideRenderer } from "../render.ts";
import type { Around, MapSource } from "../render.ts";
import { Vdp } from "../../machine/src/vdp.ts";
import type { VdpHost } from "../../machine/src/vdp.ts";

const LINES = 224;
const PLANE_A = 0xc000; // reg 2 = 0x30
const PLANE_B = 0xe000; // reg 4 = 0x07
const HSCROLL = 0xac00; // reg 13 = 0x2b
const SPRITES = 0xb800; // reg 5 = 0x5c
const BACKDROP = 0x20; // reg 7: palette line 2, colour 0 (never shown by a tile)

/** Tiles whose every pixel is one colour, for sprites up to 4 x 4 cells. */
const SOLID_12 = 0x40;
const SOLID_6 = 0x50;
const SOLID_3 = 0x60;

const host: VdpHost = {
  dmaRead16: () => 0,
  cpuMclk: () => 0,
  setCpuMclk: () => {},
  setIrq: () => {},
  openBus: () => 0,
  count: () => {},
};

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Colour (0-15) of pixel (px, py) of invented tile t: 0 empty, 1-15 solid, 16-31 patterned with holes, then the solid sprite blocks. */
function tilePixel(t: number, px: number, py: number): number {
  if (t === 0) return 0;
  if (t < 16) return t;
  if (t < 32) return ((px * 5 + py * 3 + t * 7) ^ (px * py)) & 15;
  if (t >= SOLID_12 && t < SOLID_12 + 16) return 12;
  if (t >= SOLID_6 && t < SOLID_6 + 16) return 6;
  if (t >= SOLID_3 && t < SOLID_3 + 16) return 3;
  return 0;
}

interface Mode {
  name: string;
  h40: boolean;
  width: number;
  planeW: number;
}
// The 320-wide mode gets 64-cell-wide planes: a 32-cell plane would wrap inside its picture.
const MODES: Mode[] = [
  { name: "256 wide", h40: false, width: 256, planeW: 32 },
  { name: "320 wide", h40: true, width: 320, planeW: 64 },
];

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

function makeChip(mode: Mode): Vdp {
  const vdp = new Vdp(host);
  const reg = vdp.reg;
  reg[1] = 0x40; // display on
  reg[2] = 0x30;
  reg[4] = 0x07;
  reg[5] = 0x5c;
  reg[7] = BACKDROP;
  reg[11] = 0; // one scroll value for the whole screen
  reg[12] = mode.h40 ? 0x81 : 0x00;
  reg[13] = 0x2b;
  reg[16] = mode.h40 ? 0x01 : 0x00; // 64 x 32 or 32 x 32 cells
  reg[17] = 0;
  reg[18] = 0; // no window
  for (let t = 0; t < 128; t++)
    for (let py = 0; py < 8; py++)
      for (let px = 0; px < 8; px += 2) vdp.vram[t * 32 + py * 4 + (px >> 1)] = (tilePixel(t, px, py) << 4) | tilePixel(t, px + 1, py);
  // 64 distinct colours: red and green levels spell the entry number.
  for (let i = 0; i < 64; i++) vdp.cram[i] = ((i & 7) << 1) | (((i >> 3) & 7) << 5) | (((i * 5 + 3) & 7) << 9);
  return vdp;
}

type World = (layer: number, cellX: number, cellY: number) => number;

const entry = (tile: number, palette: number, high = false, flips = 0) => tile | (flips << 11) | (palette << 13) | (high ? 0x8000 : 0);

/** Patterned tiles with holes, all four palette lines, flips, and some high-priority cells. */
const patterned: World = (layer, cx, cy) =>
  entry(16 + mod(cx * 7 + cy * 13 + layer * 5, 16), mod(cx + 2 * cy + layer, 4), mod(cx * 3 + cy + layer, 5) === 0, mod(cx + cy * 5, 4));
/** The same without priority, so that any sprite shows over it. */
const lowPatterned: World = (layer, cx, cy) => patterned(layer, cx, cy) & 0x7fff;

function planeCell(mode: Mode, layer: number, cx: number, cy: number): number {
  return (layer ? PLANE_B : PLANE_A) + ((mod(cy, 32) * mode.planeW + mod(cx, mode.planeW)) << 1);
}

/** Puts the camera at (ox[layer], oy[layer]) the way a game does: scroll = -x and y, and the cells under the camera written into the planes, left to right. */
function showWorld(vdp: Vdp, mode: Mode, world: World, ox: number[], oy: number[]): void {
  for (let layer = 0; layer < 2; layer++) {
    put16(vdp, HSCROLL + layer * 2, -ox[layer] & 0x3ff);
    vdp.vsram[layer] = oy[layer] & 0x3ff;
    for (let cy = Math.floor(oy[layer] / 8); cy <= Math.floor((oy[layer] + LINES - 1) / 8); cy++)
      for (let cx = Math.floor(ox[layer] / 8); cx <= Math.floor((ox[layer] + mode.width - 1) / 8); cx++)
        put16(vdp, planeCell(mode, layer, cx, cy), world(layer, cx, cy));
  }
}

function sourceFor(world: World, ox: number[], oy: number[]): MapSource {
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

function draw(vdp: Vdp, view: number[], around: Around, map: MapSource | null): WideRenderer {
  const r = new WideRenderer(vdp);
  r.setView(view[0], view[1], view[2], view[3]);
  r.around = around;
  r.map = map;
  for (let y = 0; y < LINES; y++) r.renderLine(y);
  return r;
}

const rgba = (r: number, g: number, b: number) => ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
const BLACK = rgba(0, 0, 0);

/** The renderer's pixels as R, G, B, A packed into one number each, whatever the machine's byte order. */
function picture(r: WideRenderer): Uint32Array {
  const bytes = new Uint8Array(r.pixels.buffer, r.pixels.byteOffset, r.pixels.length * 4);
  const out = new Uint32Array(r.pixels.length);
  for (let i = 0; i < out.length; i++)
    out[i] = ((bytes[i * 4] << 24) | (bytes[i * 4 + 1] << 16) | (bytes[i * 4 + 2] << 8) | bytes[i * 4 + 3]) >>> 0;
  return out;
}

function palette(vdp: Vdp): number[] {
  const out: number[] = [];
  for (let i = 0; i < 64; i++) {
    const v = vdp.cram[i];
    out.push(rgba(((v >> 1) & 7) * 34, ((v >> 5) & 7) * 34, ((v >> 9) & 7) * 34));
  }
  return out;
}

/** Priority bit, palette line and colour of one layer at a world pixel, as the chip's line buffers hold them. */
function layerValue(world: World, layer: number, wx: number, wy: number): number {
  const e = world(layer, Math.floor(wx / 8), Math.floor(wy / 8));
  let fx = mod(wx, 8);
  let fy = mod(wy, 8);
  if (e & 0x0800) fx = 7 - fx;
  if (e & 0x1000) fy = 7 - fy;
  return ((e >> 8) & 0x80) | ((e >> 9) & 0x30) | tilePixel(e & 0x7ff, fx, fy);
}

/** A solid sprite as the test places it, counted from the console's top-left: value = priority 0x80 | palette << 4 | colour. */
interface Sprite {
  x: number;
  y: number;
  w: number;
  h: number;
  value: number;
}

/** The console's priority order; -1 for the backdrop. */
function compose(s: number, a: number, b: number): number {
  if (s & 0x80 && s & 15) return s & 0x3f;
  if (a & 0x80 && a & 15) return a & 0x3f;
  if (b & 0x80 && b & 15) return b & 0x3f;
  if (s & 15) return s & 0x3f;
  if (a & 15) return a & 0x3f;
  if (b & 15) return b & 0x3f;
  return -1;
}

interface Expect {
  world: World;
  ox: number[];
  oy: number[];
  view: number[];
  width: number;
  sprites?: Sprite[];
  primary?: number;
  cover?: (cx: number, cy: number) => number;
  coverRgb?: Uint8Array;
  /** First column of the console's picture that the console itself draws (the source's maskLeft). */
  consoleFrom?: number;
  displayOff?: boolean;
}

function expected(vdp: Vdp, e: Expect): Uint32Array {
  const [left, right, top, bottom] = e.view;
  const outW = left + e.width + right;
  const outH = top + LINES + bottom;
  const pal = palette(vdp);
  const back = pal[BACKDROP];
  const p = e.primary ?? 0;
  const sprites = e.sprites ?? [];
  const out = new Uint32Array(outW * outH);
  for (let oy = 0; oy < outH; oy++) {
    for (let ox = 0; ox < outW; ox++) {
      const sx = ox - left;
      const sy = oy - top;
      let c = back;
      if (!e.displayOff) {
        const inConsole = sy >= 0 && sy < LINES && sx >= (e.consoleFrom ?? 0) && sx < e.width;
        const hide = !inConsole && e.cover ? e.cover(Math.floor((e.ox[p] + sx) / 8), Math.floor((e.oy[p] + sy) / 8)) : 0;
        if (hide) {
          const rgb = e.coverRgb!;
          c = rgba(rgb[hide * 3], rgb[hide * 3 + 1], rgb[hide * 3 + 2]);
        } else {
          let s = 0;
          for (const sp of sprites)
            if (sx >= sp.x && sx < sp.x + sp.w && sy >= sp.y && sy < sp.y + sp.h) {
              s = sp.value;
              break;
            }
          const i = compose(s, layerValue(e.world, 0, e.ox[0] + sx, e.oy[0] + sy), layerValue(e.world, 1, e.ox[1] + sx, e.oy[1] + sy));
          c = i < 0 ? back : pal[i];
        }
      }
      out[oy * outW + ox] = c;
    }
  }
  return out;
}

/** The first pixel at which two pictures differ, as text, or null. */
function firstDifference(actual: Uint32Array, wanted: Uint32Array, width: number): string | null {
  if (actual.length !== wanted.length) return `sizes differ: ${actual.length} and ${wanted.length}`;
  for (let i = 0; i < actual.length; i++)
    if (actual[i] !== wanted[i])
      return `at (${i % width}, ${Math.floor(i / width)}): ${actual[i].toString(16)}, wanted ${wanted[i].toString(16)}`;
  return null;
}

/** The console-sized part of a bigger picture, columns `from` onwards of it. */
function middle(r: WideRenderer, from = 0): Uint32Array {
  const px = picture(r);
  const w = r.width - from;
  const out = new Uint32Array(w * LINES);
  for (let y = 0; y < LINES; y++) for (let x = 0; x < w; x++) out[y * w + x] = px[(r.top + y) * r.outWidth + r.left + from + x];
  return out;
}

function at(r: WideRenderer, sx: number, sy: number): number {
  return picture(r)[(r.top + sy) * r.outWidth + r.left + sx];
}

function putSprite(vdp: Vdp, n: number, s: { x: number; y: number; size: number; attr: number; link: number; yWord?: number }): void {
  const a = SPRITES + n * 8;
  put16(vdp, a, s.yWord ?? s.y + 128);
  vdp.vram[a + 2] = s.size;
  vdp.vram[a + 3] = s.link;
  mirrorSat(vdp, a + 2);
  mirrorSat(vdp, a + 3);
  put16(vdp, a + 4, s.attr);
  put16(vdp, a + 6, (s.x + 128) & 0xffff);
}

const OX = [400, 152];
const OY = [320, 96];
const VIEW = [40, 24, 16, 16];

for (const mode of MODES) {
  test(`with margins every pixel is the world, and the middle is the console's own picture (${mode.name})`, () => {
    const vdp = makeChip(mode);
    showWorld(vdp, mode, patterned, OX, OY);
    const src = sourceFor(patterned, OX, OY);
    const big = draw(vdp, VIEW, "map", src);
    assert.equal(big.mapDrawn, true);
    assert.equal(big.outWidth, VIEW[0] + mode.width + VIEW[1]);
    assert.equal(big.outHeight, VIEW[2] + LINES + VIEW[3]);
    assert.equal(
      firstDifference(picture(big), expected(vdp, { world: patterned, ox: OX, oy: OY, view: VIEW, width: mode.width }), big.outWidth),
      null,
    );
    const console = draw(vdp, [0, 0, 0, 0], "none", null);
    assert.equal(firstDifference(middle(big), picture(console), mode.width), null);
  });

  test(`with no margins the map mode changes nothing (${mode.name})`, () => {
    const vdp = makeChip(mode);
    showWorld(vdp, mode, patterned, OX, OY);
    putSprite(vdp, 0, { x: 30, y: 40, size: 5, attr: SOLID_12 | (2 << 13), link: 0 });
    let asked = 0;
    const src = sourceFor(patterned, OX, OY);
    src.ready = () => (asked++, true);
    const withMap = draw(vdp, [0, 0, 0, 0], "map", src);
    const plain = draw(vdp, [0, 0, 0, 0], "none", null);
    assert.equal(withMap.mapDrawn, false);
    assert.equal(asked, 0);
    assert.equal(firstDifference(picture(withMap), picture(plain), mode.width), null);
  });

  test(`a source that is not ready leaves the margins black and the middle as the console draws it (${mode.name})`, () => {
    const vdp = makeChip(mode);
    showWorld(vdp, mode, patterned, OX, OY);
    let asked = 0;
    const src = sourceFor(patterned, OX, OY);
    src.ready = () => (asked++, false);
    const big = draw(vdp, VIEW, "map", src);
    assert.equal(big.mapDrawn, false);
    assert.equal(asked, 1);
    const px = picture(big);
    for (let y = 0; y < big.outHeight; y++)
      for (let x = 0; x < big.outWidth; x++) {
        const inside = x >= big.left && x < big.left + mode.width && y >= big.top && y < big.top + LINES;
        if (!inside) assert.equal(px[y * big.outWidth + x], BLACK, `margin pixel (${x}, ${y})`);
      }
    assert.equal(firstDifference(middle(big), picture(draw(vdp, [0, 0, 0, 0], "none", null)), mode.width), null);
  });

  for (const primary of [0, 1]) {
    test(`the cover is asked in the world of layer ${primary} and hides the map and sprites in the margins (${mode.name})`, () => {
      const vdp = makeChip(mode);
      showWorld(vdp, mode, lowPatterned, OX, OY);
      const sprite: Sprite = { x: -32, y: 40, w: 16, h: 16, value: 0x2c };
      putSprite(vdp, 0, { x: -32, y: 40, size: 5, attr: SOLID_12 | (2 << 13), link: 0 });
      const cover = (cx: number, cy: number) => (mod(cx * 3 + cy, 7) < 3 ? 1 + mod(cx, 3) : 0);
      const coverRgb = new Uint8Array([0, 0, 0, 250, 10, 10, 10, 250, 10, 10, 10, 250]);
      const src = sourceFor(lowPatterned, OX, OY);
      src.primary = primary;
      src.cover = cover;
      (src as { coverRgb: Uint8Array }).coverRgb = coverRgb;
      const big = draw(vdp, VIEW, "map", src);
      const want = expected(vdp, {
        world: lowPatterned,
        ox: OX,
        oy: OY,
        view: VIEW,
        width: mode.width,
        sprites: [sprite],
        primary,
        cover,
        coverRgb,
      });
      assert.equal(firstDifference(picture(big), want, big.outWidth), null);
      // The sprite's square holds both covered and uncovered pixels, so both cases were looked at.
      const seen = new Set<number>();
      for (let y = sprite.y; y < sprite.y + sprite.h; y++) for (let x = sprite.x; x < sprite.x + sprite.w; x++) seen.add(at(big, x, y));
      assert.ok(seen.has(palette(vdp)[0x2c]));
      assert.ok([...seen].some((c) => c === rgba(250, 10, 10) || c === rgba(10, 250, 10) || c === rgba(10, 10, 250)));
    });
  }

  test(`in the margins the layers follow the console's priority order, and empty pixels show what lies behind (${mode.name})`, () => {
    const vdp = makeChip(mode);
    const ox = [400, 400];
    const oy = [320, 320];
    // Five cells in one row of the left margin (world cells 45..49, row 45).
    const special: Record<string, number> = {
      "0,45,45": entry(7, 2), // both low: plane A in front
      "1,45,45": entry(4, 1),
      "0,46,45": entry(7, 2), // plane B high over plane A low
      "1,46,45": entry(4, 1, true),
      "0,47,45": entry(0, 0), // plane A empty: plane B shows
      "1,47,45": entry(5, 3),
      "0,48,45": entry(0, 0), // both empty: the backdrop
      "1,48,45": entry(0, 1),
      "0,49,45": entry(9, 0, true), // both high: plane A in front
      "1,49,45": entry(2, 1, true),
    };
    const world: World = (layer, cx, cy) => special[`${layer},${cx},${cy}`] ?? patterned(layer, cx, cy);
    showWorld(vdp, mode, world, ox, oy);
    const big = draw(vdp, VIEW, "map", sourceFor(world, ox, oy));
    const pal = palette(vdp);
    const pixel = (cx: number) => at(big, cx * 8 + 4 - ox[0], 45 * 8 + 4 - oy[0]);
    assert.equal(pixel(45), pal[0x27]);
    assert.equal(pixel(46), pal[0x14]);
    assert.equal(pixel(47), pal[0x35]);
    assert.equal(pixel(48), pal[BACKDROP]);
    assert.equal(pixel(49), pal[0x09]);
    assert.equal(firstDifference(picture(big), expected(vdp, { world, ox, oy, view: VIEW, width: mode.width }), big.outWidth), null);
  });

  test(`when the chip's scroll differs from the source's, the margins move with the chip (${mode.name})`, () => {
    const vdp = makeChip(mode);
    // The source read the world at OX, OY; the chip shows it 3 pixels further right and 2 further down.
    const shownX = OX.map((x) => x + 3);
    const shownY = OY.map((y) => y + 2);
    showWorld(vdp, mode, patterned, shownX, shownY);
    for (let layer = 0; layer < 2; layer++) {
      const hs = ((vdp.vram[HSCROLL + layer * 2] << 8) | vdp.vram[HSCROLL + layer * 2 + 1]) & 0x3ff;
      assert.equal(hs, ((-OX[layer] & 0x3ff) - 3) & 0x3ff);
      assert.equal(vdp.vsram[layer], (OY[layer] & 0x3ff) + 2);
    }
    const src = sourceFor(patterned, OX, OY);
    // Off the cell grid a plane as wide as the screen has one stale column: hide it as a game does.
    src.maskLeft = 8;
    const big = draw(vdp, VIEW, "map", src);
    assert.equal(big.mapDrawn, true);
    assert.equal(
      firstDifference(
        picture(big),
        expected(vdp, { world: patterned, ox: shownX, oy: shownY, view: VIEW, width: mode.width, consoleFrom: 8 }),
        big.outWidth,
      ),
      null,
    );
  });

  test(`the hidden columns come from the source, without the sprites that hide them, and other sprites cross the edge whole (${mode.name})`, () => {
    const vdp = makeChip(mode);
    showWorld(vdp, mode, lowPatterned, OX, OY);
    // The planes under the hidden columns hold rubbish: the source must be what shows there.
    for (let cy = OY[0] >> 3; cy < (OY[0] + LINES) >> 3; cy++) {
      put16(vdp, planeCell(mode, 0, OX[0] >> 3, cy), entry(1, 0, true));
      put16(vdp, planeCell(mode, 1, OX[1] >> 3, cy), entry(2, 0, true));
    }
    for (let n = 0; n < 7; n++) putSprite(vdp, n, { x: 0, y: n * 32, size: 3, attr: SOLID_3 | (1 << 13) | 0x8000, link: n + 1 });
    putSprite(vdp, 7, { x: mode.width - 8, y: 100, size: 5, attr: SOLID_12 | (2 << 13), link: 0 });
    const src = sourceFor(lowPatterned, OX, OY);
    src.maskLeft = 8;
    const view = [24, 24, 8, 8];
    const big = draw(vdp, view, "map", src);
    const straddler: Sprite = { x: mode.width - 8, y: 100, w: 16, h: 16, value: 0x2c };
    assert.equal(
      firstDifference(
        picture(big),
        expected(vdp, { world: lowPatterned, ox: OX, oy: OY, view, width: mode.width, sprites: [straddler], consoleFrom: 8 }),
        big.outWidth,
      ),
      null,
    );
    const console = draw(vdp, [0, 0, 0, 0], "none", null);
    assert.equal(picture(console)[50 * mode.width + 3], palette(vdp)[0x13], "the console's own picture shows the hiding sprites");
    const consoleRest = new Uint32Array((mode.width - 8) * LINES);
    const cp = picture(console);
    for (let y = 0; y < LINES; y++) for (let x = 8; x < mode.width; x++) consoleRest[y * (mode.width - 8) + x - 8] = cp[y * mode.width + x];
    assert.equal(firstDifference(middle(big, 8), consoleRest, mode.width - 8), null);
  });

  test(`parked sprites stay hidden, and sprites the source supplies are drawn where it says, in list order (${mode.name})`, () => {
    const vdp = makeChip(mode);
    showWorld(vdp, mode, lowPatterned, OX, OY);
    const parkedY = 128 + 230; // would put a sprite in the bottom margin
    putSprite(vdp, 0, { x: -16, y: -4, size: 0, attr: SOLID_3 | (1 << 13), link: 1 });
    putSprite(vdp, 1, { x: 100, y: 0, yWord: parkedY, size: 5, attr: SOLID_12, link: 2 });
    putSprite(vdp, 2, { x: -12, y: -6, size: 5, attr: SOLID_12 | (3 << 13), link: 3 });
    putSprite(vdp, 3, { x: 60, y: 0, yWord: parkedY, size: 5, attr: SOLID_12 | (1 << 13), link: 0 });
    const src = sourceFor(lowPatterned, OX, OY);
    src.parkedY = parkedY;
    src.spriteSet[1] = 1;
    src.spriteEntry.set([-20, -10, 5, SOLID_6 | (2 << 13)], 4);
    const big = draw(vdp, VIEW, "map", src);
    const sprites: Sprite[] = [
      { x: -16, y: -4, w: 8, h: 8, value: 0x13 },
      { x: -20, y: -10, w: 16, h: 16, value: 0x26 },
      { x: -12, y: -6, w: 16, h: 16, value: 0x3c },
    ];
    assert.equal(
      firstDifference(
        picture(big),
        expected(vdp, { world: lowPatterned, ox: OX, oy: OY, view: VIEW, width: mode.width, sprites }),
        big.outWidth,
      ),
      null,
    );
    const pal = palette(vdp);
    assert.equal(at(big, -14, -2), pal[0x13]); // the first sprite in the list is in front
    assert.equal(at(big, -10, 4), pal[0x26]); // the supplied sprite, in front of the one after it
    assert.equal(at(big, -2, 8), pal[0x3c]);
    // The whole picture matched the world under (60..75, 230..239); without the parking rule the sprite would be there.
    src.parkedY = -1;
    const unparked = draw(vdp, VIEW, "map", src);
    for (let y = 230; y < 240; y++)
      for (let x = 60; x < 76; x++) assert.equal(at(unparked, x, y), pal[0x1c], `unparked sprite at (${x}, ${y})`);
  });

  test(`a sprite the source has moved (spriteSet 2) is drawn only where the source says, over the console's middle and the cover too (${mode.name})`, () => {
    const vdp = makeChip(mode);
    showWorld(vdp, mode, lowPatterned, OX, OY);
    putSprite(vdp, 0, { x: 40, y: 50, size: 5, attr: SOLID_12 | (1 << 13), link: 0 });
    const src = sourceFor(lowPatterned, OX, OY);
    // Across the middle's top-left corner.
    src.spriteEntry.set([-8, -10, 5, SOLID_6 | (2 << 13)], 0);
    // Supplied as 1, the game's own sprite still shows in the middle, as the console draws it.
    src.spriteSet[0] = 1;
    const kept = draw(vdp, VIEW, "map", src);
    const pal = palette(vdp);
    assert.equal(at(kept, 44, 54), pal[0x1c]);
    assert.equal(at(kept, -4, -6), pal[0x26]);
    // Moved (2): only where the source put it.
    src.spriteSet[0] = 2;
    const moved = draw(vdp, VIEW, "map", src);
    assert.equal(
      firstDifference(
        picture(moved),
        expected(vdp, {
          world: lowPatterned,
          ox: OX,
          oy: OY,
          view: VIEW,
          width: mode.width,
          sprites: [{ x: -8, y: -10, w: 16, h: 16, value: 0x26 }],
        }),
        moved.outWidth,
      ),
      null,
    );
    assert.equal(at(moved, 4, 2), pal[0x26]); // in the middle
    // Past the world's end, where the cover is drawn, the moved sprite stays in front of it.
    const covered = draw(vdp, VIEW, "map", { ...src, cover: () => 1 });
    assert.equal(at(covered, -4, -6), pal[0x26]);
    assert.notEqual(at(covered, -20, -6), pal[0x26]);
    // At the console's own size nothing is moved.
    const console = draw(vdp, [0, 0, 0, 0], "map", src);
    assert.equal(picture(console)[54 * mode.width + 44], pal[0x1c]);
  });

  test(`a top panel goes to the top corners, split where the source says, and the source is drawn where it was (${mode.name})`, () => {
    const vdp = makeChip(mode);
    showWorld(vdp, mode, patterned, OX, OY);
    const src = sourceFor(patterned, OX, OY);
    src.topPanel = 16;
    src.topPanelSplit = 100;
    const big = draw(vdp, VIEW, "map", src);
    const plain = picture(draw(vdp, [0, 0, 0, 0], "none", null));
    const want = expected(vdp, { world: patterned, ox: OX, oy: OY, view: VIEW, width: mode.width });
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < mode.width; x++) {
        const to = x < 100 ? x : big.outWidth - mode.width + x;
        want[y * big.outWidth + to] = plain[y * mode.width + x];
      }
    assert.equal(firstDifference(picture(big), want, big.outWidth), null);
    // Without margins on both sides nothing moves.
    const oneSide = draw(vdp, [40, 0, 16, 16], "map", src);
    assert.equal(firstDifference(middle(oneSide), plain, mode.width), null);
    // Floating: each corner pixel is the panel's or the map's, the map only in the padding colour,
    // and the part's top-left pixel (padding by definition) shows the map.
    const floating = picture(draw(vdp, VIEW, "map", { ...src, topPanelFloat: true }));
    const map = expected(vdp, { world: patterned, ox: OX, oy: OY, view: VIEW, width: mode.width });
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < mode.width; x++) {
        const to = y * big.outWidth + (x < 100 ? x : big.outWidth - mode.width + x);
        const panel = plain[y * mode.width + x];
        const pad = plain[x < 100 ? 0 : 100];
        if (panel !== pad) assert.equal(floating[to], panel, `panel pixel ${x},${y}`);
        else assert.ok(floating[to] === panel || floating[to] === map[to], `padding pixel ${x},${y}`);
      }
    assert.equal(floating[0], map[0]);
  });

  test(`closed ends: the spacer left of the split becomes the left part's end, the right part gains a copy, both from the panel's left edge (${mode.name})`, () => {
    const vdp = makeChip(mode);
    showWorld(vdp, mode, patterned, OX, OY);
    const src = sourceFor(patterned, OX, OY);
    src.topPanel = 16;
    src.topPanelSplit = 100;
    src.topPanelEnds = 4;
    const plain = picture(draw(vdp, [0, 0, 0, 0], "none", null));
    const big = draw(vdp, VIEW, "map", src);
    const w = big.outWidth;
    const want = expected(vdp, { world: patterned, ox: OX, oy: OY, view: VIEW, width: mode.width });
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < mode.width; x++) want[y * w + (x < 100 ? x : w - mode.width + x)] = plain[y * mode.width + x];
      for (let k = 0; k < 4; k++) {
        want[y * w + 99 - k] = plain[y * mode.width + k];
        want[y * w + w - mode.width + 96 + k] = plain[y * mode.width + k];
      }
    }
    assert.equal(firstDifference(picture(big), want, w), null);
    // Too narrow for both ends and as much open picture again: nothing goes to the corners.
    const narrow = draw(vdp, [4, 4, 16, 16], "map", src);
    assert.equal(narrow.topPanelEndsFit(), false);
    assert.equal(firstDifference(middle(narrow).subarray(0, 16 * mode.width), plain.subarray(0, 16 * mode.width), mode.width), null);
    // Cut both ways as well: the whole panel comes down by the rows cut off the top and in from the
    // nearer cut side, every pixel as the console drew it.
    const cut = new WideRenderer(vdp);
    cut.setView(6, 2, 16, 16);
    cut.around = "map";
    cut.map = src;
    cut.seenWidth = mode.width + 2;
    cut.seenHeight = LINES - 20;
    for (let y = 0; y < LINES; y++) cut.renderLine(y);
    assert.equal(cut.topPanelEndsFit(), false);
    const cw = cut.outWidth;
    const cutX = Math.ceil((cw - cut.seenWidth) / 2);
    const cutY = Math.ceil((cut.outHeight - cut.seenHeight) / 2);
    const x0 = cw - cutX - mode.width; // 6 to the left wanted, 5 the most the cut leaves
    assert.equal(x0, 5);
    const shown = picture(cut);
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < mode.width; x++) assert.equal(shown[(cutY + y) * cw + x0 + x], plain[y * mode.width + x], `kept whole ${x},${y}`);
    // Without ends the check is always true.
    assert.equal(draw(vdp, [4, 4, 16, 16], "map", { ...src, topPanelEnds: undefined }).topPanelEndsFit(), true);
  });

  test("a bottom window replaces only the bottom corners in " + mode.name, () => {
    const vdp = makeChip(mode);
    showWorld(vdp, mode, patterned, OX, OY);
    const src = sourceFor(patterned, OX, OY);
    src.bottomPanel = 32;
    src.topPanelSplit = mode.width / 2;
    const big = draw(vdp, VIEW, "map", src);
    const plain = picture(draw(vdp, [0, 0, 0, 0], "none", null));
    const want = expected(vdp, { world: patterned, ox: OX, oy: OY, view: VIEW, width: mode.width });
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < mode.width; x++) {
        const to = x < mode.width / 2 ? x : big.outWidth - mode.width + x;
        want[(big.outHeight - 32 + y) * big.outWidth + to] = plain[(LINES - 32 + y) * mode.width + x];
      }
    assert.equal(firstDifference(picture(big), want, big.outWidth), null);
  });
  test(`a corner panel's closing ends go in the gap, only where they fit (${mode.name})`, () => {
    const vdp = makeChip(mode);
    showWorld(vdp, mode, patterned, OX, OY);
    const src = sourceFor(patterned, OX, OY);
    src.bottomPanel = 32;
    const half = mode.width / 2;
    src.topPanelSplit = half;
    const plain = picture(draw(vdp, [0, 0, 0, 0], "none", null));
    const parts = picture(draw(vdp, VIEW, "map", src));
    const perLine = Array.from({ length: 32 }, (_, y) => (y < 16 ? 5 : 6));
    const capped = draw(vdp, VIEW, "map", {
      ...src,
      topPanelCaps: { left: [2, 1, 0], right: [mode.width - 1, mode.width - 2, perLine], cover: 1 },
    });
    const w = capped.outWidth;
    const got = picture(capped);
    for (let y = 0; y < 32; y++) {
      const row = (capped.outHeight - 32 + y) * w;
      const line = (LINES - 32 + y) * mode.width;
      // Both parts where they were; the right part's first column covered by the last end column.
      for (let x = 0; x < mode.width; x++) {
        const to = row + (x < half ? x : w - mode.width + x);
        assert.equal(got[to], x === half ? plain[line + perLine[y]] : parts[to], `part pixel ${x},${y}`);
      }
      for (let k = 0; k < 3; k++) assert.equal(got[row + half + k], plain[line + 2 - k], `left end ${k},${y}`);
      assert.equal(got[row + w - half - 2], plain[line + mode.width - 1], `right end 0,${y}`);
      assert.equal(got[row + w - half - 1], plain[line + mode.width - 2], `right end 1,${y}`);
    }
    // Everything above the panel is the same picture as without the ends.
    for (let i = 0; i < (capped.outHeight - 32) * w; i++) assert.equal(got[i], parts[i]);
    // A gap narrower than twice the ends: the parts alone.
    const narrow = [2, 2, 16, 16];
    const tight = draw(vdp, narrow, "map", {
      ...src,
      topPanelCaps: { left: [2, 1, 0], right: [mode.width - 1, mode.width - 2, 5], cover: 1 },
    });
    assert.equal(firstDifference(picture(tight), picture(draw(vdp, narrow, "map", src)), tight.outWidth), null);
  });

  test(`a blank band the game turns the display off for shows the map, only with the source's say-so (${mode.name})`, () => {
    const vdp = makeChip(mode);
    showWorld(vdp, mode, patterned, OX, OY);
    const src = sourceFor(patterned, OX, OY);
    const FROM = 186;
    const blanked = (map: MapSource, band: boolean) => {
      const r = new WideRenderer(vdp);
      r.setView(VIEW[0], VIEW[1], VIEW[2], VIEW[3]);
      r.around = "map";
      r.map = map;
      const on = vdp.reg[1];
      for (let y = 0; y < LINES; y++) {
        if (band && y === FROM) vdp.reg[1] = on & ~0x40;
        r.renderLine(y);
      }
      vdp.reg[1] = on;
      return r;
    };
    const want = expected(vdp, { world: patterned, ox: OX, oy: OY, view: VIEW, width: mode.width });
    // With the option the whole picture is the world, the band's lines included.
    const filled = blanked({ ...src, blankBandFrom: FROM }, true);
    assert.equal(firstDifference(picture(filled), want, filled.outWidth), null);
    // Without it the band is the backdrop, right across.
    const plainBand = picture(blanked(src, true));
    const back = palette(vdp)[BACKDROP];
    for (let y = FROM; y < LINES; y++)
      for (let x = 0; x < filled.outWidth; x++) assert.equal(plainBand[(VIEW[2] + y) * filled.outWidth + x], back);
    // A line drawn with the display on is the console's, with or without the option.
    const shown = blanked({ ...src, blankBandFrom: FROM }, false);
    assert.equal(firstDifference(picture(shown), picture(blanked(src, false)), shown.outWidth), null);
  });

  test(`a moved display keeps inside what the screen shows when a big zoom cuts the picture (${mode.name})`, () => {
    const vdp = makeChip(mode);
    showWorld(vdp, mode, patterned, OX, OY);
    const src = sourceFor(patterned, OX, OY);
    src.topPanel = 16;
    src.topPanelSplit = 100;
    const flat = [40, 24, 0, 0]; // wider, but no taller than the console's picture
    const seen = (width: number, height: number) => {
      const r = new WideRenderer(vdp);
      r.setView(flat[0], flat[1], flat[2], flat[3]);
      r.around = "map";
      r.map = src;
      r.seenWidth = width;
      r.seenHeight = height;
      for (let y = 0; y < LINES; y++) r.renderLine(y);
      return r;
    };
    const whole = draw(vdp, flat, "map", src);
    // Shown whole (or more): the picture is the same.
    assert.equal(firstDifference(picture(seen(Infinity, LINES)), picture(whole), whole.outWidth), null);
    // 20 rows fewer shown: 10 cut off the top, and the corners come down by 10.
    const plain = picture(draw(vdp, [0, 0, 0, 0], "none", null));
    const cut = picture(seen(Infinity, LINES - 20));
    const w = whole.outWidth;
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < mode.width; x++) {
        const to = x < 100 ? x : w - mode.width + x;
        assert.equal(cut[(10 + y) * w + to], plain[y * mode.width + x], `corner pixel ${x},${y}`);
      }
    // Lines kept under the corners come down by the cut too; with nothing cut they are the console's.
    src.topPanelBelow = 8;
    assert.equal(firstDifference(picture(seen(Infinity, LINES)), picture(whole), w), null);
    const strip = picture(seen(Infinity, LINES - 20));
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < mode.width; x++)
        assert.equal(strip[(10 + 16 + y) * w + 40 + x], plain[(16 + y) * mode.width + x], `strip pixel ${x},${y}`);
    src.topPanelBelow = 0;
    // Kept in the middle: the panel comes down by the cut, where the console draws it.
    src.topPanelInMiddle = true;
    assert.equal(
      firstDifference(
        picture(seen(Infinity, LINES)),
        picture(
          draw(
            vdp,
            [0, 0, 0, 0].map((_, i) => flat[i]),
            "map",
            { ...src, topPanel: 0 },
          ),
        ),
        w,
      ),
      null,
    );
    const middle = picture(seen(Infinity, LINES - 20));
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < mode.width; x++) assert.equal(middle[(10 + y) * w + 40 + x], plain[y * mode.width + x], `middle pixel ${x},${y}`);
    src.topPanelInMiddle = false;
    src.topPanel = 0;
    // A moved sprite of a status display (2) near the top-left steps in by the cut at its nearest edges.
    putSprite(vdp, 0, { x: 40, y: 50, size: 5, attr: SOLID_12 | (1 << 13), link: 0 });
    src.spriteEntry.set([-8, 20, 5, 0x8000 | SOLID_6 | (2 << 13)], 0); // in front of the planes
    src.spriteSet[0] = 2;
    const pal = palette(vdp);
    const still = seen(Infinity, Infinity);
    assert.equal(at(still, -4, 24), pal[0x26]);
    const moved = seen(still.outWidth - 16, LINES - 20);
    assert.equal(at(moved, 4, 34), pal[0x26]);
    assert.notEqual(at(moved, -4, 24), pal[0x26]);
  });

  test(`mapMismatches counts the cells wholly inside the shown picture that differ, and mapPlaneEntry reads them (${mode.name})`, () => {
    const vdp = makeChip(mode);
    const ox = [160, 400]; // plane B on the cell grid across, half a cell off it down
    const oy = [96, 324];
    showWorld(vdp, mode, patterned, ox, oy);
    const src = sourceFor(patterned, ox, oy);
    src.maskLeft = 8;
    const r = new WideRenderer(vdp);
    assert.equal(r.mapMismatches(src, 0), 0);
    assert.equal(r.mapMismatches(src, 1), 0);
    const spoil = (cx: number, cy: number) => put16(vdp, planeCell(mode, 1, cx, cy), patterned(1, cx, cy) ^ 0x0101);
    spoil(60, 45);
    spoil(61, 50);
    spoil(70, 60);
    assert.equal(r.mapMismatches(src, 1), 3);
    spoil(50, 50); // under the hidden columns (screen x 0..7)
    spoil(60, 40); // the top row, only half shown
    spoil(60, 68); // the bottom row, only half shown
    assert.equal(r.mapMismatches(src, 1), 3);
    assert.equal(r.mapMismatches(src, 0), 0);
    assert.equal(r.mapMismatches(src, 1, 1), 2, "stops counting past the limit");
    assert.equal(r.mapPlaneEntry(1, 60, 45), patterned(1, 60, 45) ^ 0x0101);
    assert.equal(r.mapPlaneEntry(1, 62, 45), patterned(1, 62, 45));
    r.mapMismatches(src, 0);
    assert.equal(r.mapPlaneEntry(0, 30, 20), patterned(0, 30, 20));
    vdp.reg[11] = 3; // per-line scroll
    assert.ok(r.mapMismatches(src, 1) >= 0x7fffffff);
    vdp.reg[11] = 4; // per-column scroll
    assert.ok(r.mapMismatches(src, 1) >= 0x7fffffff);
  });

  test(`the rows above and below come from the source, and a blank display is all backdrop (${mode.name})`, () => {
    const vdp = makeChip(mode);
    showWorld(vdp, mode, patterned, OX, OY);
    const src = sourceFor(patterned, OX, OY);
    const view = [0, 0, 24, 24];
    const tall = draw(vdp, view, "map", src);
    assert.equal(tall.mapDrawn, true);
    assert.equal(
      firstDifference(picture(tall), expected(vdp, { world: patterned, ox: OX, oy: OY, view, width: mode.width }), tall.outWidth),
      null,
    );
    vdp.reg[1] = 0;
    const off = draw(vdp, VIEW, "map", src);
    assert.equal(
      firstDifference(
        picture(off),
        expected(vdp, { world: patterned, ox: OX, oy: OY, view: VIEW, width: mode.width, displayOff: true }),
        off.outWidth,
      ),
      null,
    );
  });
}
