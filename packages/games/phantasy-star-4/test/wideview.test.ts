// wideview.ts on an invented machine: a cartridge of our own that only loops, a map written
// into work RAM by the test (as the game would hold one), and the planes filled with the same
// words MapCopy.tile gives, scrolled to the cameras. Tiles, colours and the map are made up.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../../../machine/src/genesis.ts";
import { Explored } from "../../shared/explored.ts";
import {
  CAMERA_X_BG,
  CAMERA_X_FG,
  CAMERA_Y_BG,
  CAMERA_Y_FG,
  CHUNKS,
  GAME_MODE,
  LAYOUT_BG,
  LAYOUT_FG,
  MAP_INDEX,
  MODE_ROUTINE,
  MapCopy,
  ROUTINE_BATTLE_STARTING,
  SIZE_BG,
  SIZE_FG,
} from "../map.ts";
import { SAVE_IMAGE, SAVE_SLOT, SLOT_BYTES, SLOT_START, WideView, isDark } from "../wideview.ts";
import { factOf } from "../discovery.ts";
import { HOLD_FRAMES, MISMATCH_LIMIT, SizeChooser } from "../../shared/widesize.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import type { WideRenderer } from "../../../wideview/render.ts";

test("the size chooser follows the wanted size at once when dark or when asked to", () => {
  const s = new SizeChooser();
  assert.equal(s.current, "console");
  assert.equal(s.step("wide", true), "wide");
  assert.equal(s.step("console", false, true), "console");
});

test("while lit the size changes only after more than HOLD_FRAMES frames that all want it", () => {
  const s = new SizeChooser();
  for (let f = 0; f < HOLD_FRAMES; f++) assert.equal(s.step("wide", false), "console", `frame ${f}`);
  assert.equal(s.step("wide", false), "wide");
  // One frame wanting the current size starts the count again.
  for (let f = 0; f < HOLD_FRAMES - 1; f++) s.step("console", false);
  s.step("wide", false);
  for (let f = 0; f < HOLD_FRAMES; f++) assert.equal(s.step("console", false), "wide", `after the reset, frame ${f}`);
  assert.equal(s.step("console", false), "console");
});

/** A 64 KB cartridge of our own whose program and every handler are an endless loop. */
function cart(): Uint8Array {
  const rom = new Uint8Array(0x10000);
  const w16 = (a: number, v: number) => {
    rom[a] = (v >> 8) & 0xff;
    rom[a + 1] = v & 0xff;
  };
  const w32 = (a: number, v: number) => {
    w16(a, v >>> 16);
    w16(a + 2, v & 0xffff);
  };
  w32(0, 0xffffff00);
  w32(4, 0x200);
  w16(0x1f0, 0x60fe); // bra.s to itself
  for (let v = 2; v < 64; v++) w32(v * 4, 0x1f0);
  w16(0x200, 0x60fe);
  // Save memory declared in the header (odd bytes, 8 KB), as this game's cartridge has; the
  // program never touches it, the tests do.
  rom[0x1b0] = 0x52;
  rom[0x1b1] = 0x41;
  rom[0x1b2] = 0xf8;
  w32(0x1b4, 0x200001);
  w32(0x1b8, 0x203fff);
  return rom;
}

const PLANE_A = 0xc000; // reg 2 = 0x30
const PLANE_B = 0xe000; // reg 4 = 0x07
const HSCROLL = 0xac00; // reg 13 = 0x2b
const GARBAGE = 0x007f; // a tile left empty in video memory, and never a word of the invented map

const ramW16 = (ram: Uint8Array, at: number, v: number) => {
  ram[at] = (v >> 8) & 0xff;
  ram[at + 1] = v & 0xff;
};
const vramW16 = (m: Genesis, at: number, v: number) => {
  m.vdp.vram[at & 0xffff] = (v >> 8) & 0xff;
  m.vdp.vram[(at + 1) & 0xffff] = v & 0xff;
};
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Cameras: foreground and background, in pixels. */
const CAM = { fgX: 32, fgY: 16, bgX: 8, bgY: 24 };
/** Both layers are 12 x 8 chunks: 384 x 256 pixels. */
const COLUMNS = 12;
const ROWS = 8;

function planeCell(layer: number, cx: number, cy: number): number {
  return (layer ? PLANE_B : PLANE_A) + ((mod(cy, 32) * 64 + mod(cx, 64)) << 1);
}

/** Writes the invented map into work RAM, in the map mode. */
function writeMap(ram: Uint8Array, mode = 12): void {
  for (let c = 0; c < 8; c++)
    for (let k = 0; k < 16; k++) {
      const tile = 1 + ((c * 5 + k) % 15);
      const palette = (c + k) & 3;
      // Every other word has bit 14 set, which the game's drawing clears.
      ramW16(ram, CHUNKS + c * 32 + k * 2, tile | (palette << 13) | (k & 1 ? 0x4000 : 0));
    }
  for (let row = 0; row < ROWS; row++)
    for (let col = 0; col < COLUMNS; col++) {
      ram[LAYOUT_FG + row * COLUMNS + col] = (col * 3 + row) % 8;
      ram[LAYOUT_BG + row * COLUMNS + col] = (col + row) % 8;
    }
  ram[SIZE_FG] = COLUMNS - 1;
  ram[SIZE_FG + 1] = ROWS - 1;
  ram[SIZE_BG] = COLUMNS - 1;
  ram[SIZE_BG + 1] = ROWS - 1;
  ramW16(ram, CAMERA_X_FG, CAM.fgX);
  ramW16(ram, CAMERA_Y_FG, CAM.fgY);
  ramW16(ram, CAMERA_X_BG, CAM.bgX);
  ramW16(ram, CAMERA_Y_BG, CAM.bgY);
  ramW16(ram, GAME_MODE, mode);
  ramW16(ram, MAP_INDEX, 3);
}

/** The cells on screen of one layer, as (cell x, cell y) pairs. */
function screenCells(layer: number, cam = CAM): [number, number][] {
  const ox = layer ? cam.bgX : cam.fgX;
  const oy = layer ? cam.bgY : cam.fgY;
  const out: [number, number][] = [];
  for (let cy = Math.floor(oy / 8); cy <= Math.floor((oy + 223) / 8); cy++)
    for (let cx = Math.floor(ox / 8); cx <= Math.floor((ox + 319) / 8); cx++) out.push([cx, cy]);
  return out;
}

/** A machine whose planes show the map in its work RAM, as the game would leave them. */
function makeMachine(mode = 12): Genesis {
  const m = new Genesis(cart(), { render: drawWide });
  const vdp = m.vdp;
  const reg = vdp.reg;
  reg[1] = 0x40; // display on
  reg[2] = 0x30;
  reg[4] = 0x07;
  reg[5] = 0x5c;
  reg[7] = 0x20;
  reg[11] = 0;
  reg[12] = 0x81; // 320 wide
  reg[13] = 0x2b;
  reg[16] = 0x01; // planes 64 x 32 cells
  reg[17] = 0;
  reg[18] = 0;
  // Tiles 1 to 15: every pixel of tile t is colour t.
  for (let t = 1; t < 16; t++) for (let i = 0; i < 32; i++) vdp.vram[t * 32 + i] = (t << 4) | t;
  for (let i = 0; i < 64; i++) vdp.cram[i] = ((i & 7) << 1) | (((i >> 3) & 7) << 5) | (((i * 5 + 3) & 7) << 9);
  writeMap(m.ram, mode);
  paint(m, CAM);
  return m;
}

/** Puts the cameras at `cam` in work RAM and draws the planes to match, as the game would. */
function paint(m: Genesis, cam: typeof CAM): void {
  ramW16(m.ram, CAMERA_X_FG, cam.fgX);
  ramW16(m.ram, CAMERA_Y_FG, cam.fgY);
  ramW16(m.ram, CAMERA_X_BG, cam.bgX);
  ramW16(m.ram, CAMERA_Y_BG, cam.bgY);
  const copy = new MapCopy();
  copy.take(m.ram);
  for (let layer = 0; layer < 2; layer++) {
    const ox = layer ? cam.bgX : cam.fgX;
    const oy = layer ? cam.bgY : cam.fgY;
    vramW16(m, HSCROLL + layer * 2, -ox & 0x3ff);
    m.vdp.vsram[layer] = oy & 0x3ff;
    for (const [cx, cy] of screenCells(layer, cam)) vramW16(m, planeCell(layer, cx, cy), copy.tile(layer, cx, cy));
  }
}

function frame(m: Genesis, view: WideView | null): void {
  if (view) view.beforeFrame();
  m.runFrame();
}

const rgba = (r: number, g: number, b: number) => ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
const BLACK = rgba(0, 0, 0);

/** The renderer's pixels as R, G, B, A packed into one number each. */
function picture(r: WideRenderer): Uint32Array {
  const bytes = new Uint8Array(r.pixels.buffer, r.pixels.byteOffset, r.pixels.length * 4);
  const out = new Uint32Array(r.pixels.length);
  for (let i = 0; i < out.length; i++)
    out[i] = ((bytes[i * 4] << 24) | (bytes[i * 4 + 1] << 16) | (bytes[i * 4 + 2] << 8) | bytes[i * 4 + 3]) >>> 0;
  return out;
}

/** Colour of a pixel counted from the console picture's top-left. */
const at = (r: WideRenderer, sx: number, sy: number) => picture(r)[(r.top + sy) * r.outWidth + r.left + sx];

function colour(m: Genesis, entry: number): number {
  const v = m.vdp.cram[entry];
  return rgba(((v >> 1) & 7) * 34, ((v >> 5) & 7) * 34, ((v >> 9) & 7) * 34);
}

/** What the foreground shows at a world pixel: the tiles are solid, so plane A covers plane B. */
function foregroundColour(m: Genesis, wx: number, wy: number): number {
  const copy = new MapCopy();
  copy.take(m.ram);
  const e = copy.tile(0, Math.floor(wx / 8), Math.floor(wy / 8));
  return colour(m, (((e >> 13) & 3) << 4) | (e & 15));
}

function wideMachine(): { m: Genesis; view: WideView; r: WideRenderer } {
  const m = makeMachine();
  const view = new WideView(m);
  view.viewWidth = 448;
  view.viewHeight = 288;
  frame(m, view);
  frame(m, view);
  return { m, view, r: wideRenderer(m)! };
}

test("the screen is dark with the display off or every palette entry black", () => {
  const m = makeMachine();
  assert.equal(isDark(m), false);
  m.vdp.reg[1] = 0;
  assert.equal(isDark(m), true);
  m.vdp.reg[1] = 0x40;
  m.vdp.cram.fill(0);
  assert.equal(isDark(m), true);
  m.vdp.cram[63] = 0x0002;
  assert.equal(isDark(m), false);
});

test("with the planes showing the map the margins are drawn from it, and black beyond its edge", () => {
  const { m, view, r } = wideMachine();
  assert.equal(r.left, 64);
  assert.equal(r.right, 64);
  assert.equal(r.top, 32);
  assert.equal(r.bottom, 32);
  assert.equal(r.outWidth, 448);
  assert.equal(r.outHeight, 288);
  assert.equal(r.around, "map");
  assert.equal(r.mapDrawn, true);
  assert.equal(view.scene, "map");
  assert.equal(view.matched, true);
  // Left margin over the map: screen x -8 is world x 24.
  assert.equal(at(r, -8, 100), foregroundColour(m, CAM.fgX - 8, CAM.fgY + 100));
  // Top margin over the map: screen y -10 is world y 6.
  assert.equal(at(r, 50, -10), foregroundColour(m, CAM.fgX + 50, CAM.fgY - 10));
  // Right margin over the map (world x 360) and beyond it (world x 390).
  assert.equal(at(r, 328, 100), foregroundColour(m, CAM.fgX + 328, CAM.fgY + 100));
  assert.equal(at(r, 358, 100), BLACK);
  // Left of the map's edge (world x -16) and above it (world y -8).
  assert.equal(at(r, -48, 100), BLACK);
  assert.equal(at(r, 50, -24), BLACK);
});

test("the middle of the big picture is the console's own picture, pixel for pixel", () => {
  const { r } = wideMachine();
  const plain = makeMachine();
  frame(plain, null);
  frame(plain, null);
  const small = picture(wideRenderer(plain)!);
  assert.equal(plain.renderer!.outWidth, 320);
  const big = picture(r);
  let differ = 0;
  for (let y = 0; y < 224; y++)
    for (let x = 0; x < 320; x++) if (big[(r.top + y) * r.outWidth + r.left + x] !== small[y * 320 + x]) differ++;
  assert.equal(differ, 0);
});

function spoilPlaneB(m: Genesis, cells: number): void {
  const list = screenCells(1);
  // Cells wholly inside the picture: the camera is on the cell grid, so all of them.
  for (let i = 0; i < cells; i++) {
    const [cx, cy] = list[i * 7];
    vramW16(m, planeCell(1, cx, cy), GARBAGE);
  }
}

test("with plane B holding MISMATCH_LIMIT other cells the map is still drawn", () => {
  const { m, view, r } = wideMachine();
  spoilPlaneB(m, MISMATCH_LIMIT);
  frame(m, view);
  assert.equal(r.mapDrawn, true);
});

test("with plane B holding something else in more than MISMATCH_LIMIT cells the margins are not drawn from the map, and the view returns to the console's size at the next dark frame", () => {
  const { m, view, r } = wideMachine();
  spoilPlaneB(m, MISMATCH_LIMIT + 1);
  frame(m, view);
  assert.equal(r.mapDrawn, false);
  assert.equal(view.matched, false);
  assert.equal(at(r, -8, 100), BLACK);
  // In the map mode the size holds for as long as the screen is lit: black round the console's picture.
  for (let f = 0; f < HOLD_FRAMES + 20; f++) {
    frame(m, view);
    assert.equal(r.outWidth, 448, `frame ${f}`);
    assert.equal(r.mapDrawn, false);
  }
  // On a dark screen the size follows at once.
  m.vdp.reg[1] &= ~0x40;
  frame(m, view);
  assert.equal(r.outWidth, 320);
  assert.equal(r.outHeight, 224);
  assert.equal(view.scene, "console");
});

/** Fills a block of plane B with other words: `x`, `y` in cells from the console picture's top-left. */
function pictureOnPlaneB(m: Genesis, x: number, y: number, w: number, h: number): void {
  const cx0 = CAM.bgX >> 3;
  const cy0 = CAM.bgY >> 3;
  for (let cy = cy0 + y; cy < cy0 + y + h; cy++) for (let cx = cx0 + x; cx < cx0 + x + w; cx++) vramW16(m, planeCell(1, cx, cy), GARBAGE);
}

test("a framed picture drawn into plane B over the map (the talk's comic pictures, 14 x 10 cells) keeps the surroundings drawn", () => {
  const { m, view, r } = wideMachine();
  pictureOnPlaneB(m, 13, 2, 14, 10);
  for (let f = 0; f < HOLD_FRAMES + 20; f++) {
    frame(m, view);
    assert.equal(r.mapDrawn, true, `frame ${f}`);
  }
  assert.equal(view.matched, true);
  assert.equal(r.outWidth, 448);
  assert.equal(at(r, -8, 100), foregroundColour(m, CAM.fgX - 8, CAM.fgY + 100));
  assert.ok(view.framesPicture > 0);
});

test("a block of plane B too big, along the picture's edge, or mostly the map still blacks out the surroundings", () => {
  const cases: [string, number, number, number, number][] = [
    ["too wide", 4, 2, 30, 10],
    ["too tall", 13, 1, 14, 20],
    ["at the left edge", 0, 2, 14, 10],
    ["at the bottom edge", 13, 18, 14, 10],
  ];
  for (const [what, x, y, w, h] of cases) {
    const { m, view, r } = wideMachine();
    pictureOnPlaneB(m, x, y, w, h);
    frame(m, view);
    assert.equal(r.mapDrawn, false, what);
    assert.equal(view.matched, false, what);
  }
  // Two corners of a 20 x 12 block: few of its cells differ.
  const { m, view, r } = wideMachine();
  pictureOnPlaneB(m, 5, 3, 5, 3);
  pictureOnPlaneB(m, 20, 12, 5, 3);
  frame(m, view);
  assert.equal(r.mapDrawn, false, "sparse block");
});

test("with a mode other than the map mode the view is the console's size", () => {
  const m = makeMachine(5);
  const view = new WideView(m);
  view.viewWidth = 448;
  view.viewHeight = 288;
  frame(m, view);
  frame(m, view);
  const r = wideRenderer(m)!;
  assert.equal(r.outWidth, 320);
  assert.equal(r.outHeight, 224);
  assert.equal(r.left + r.right + r.top + r.bottom, 0);
  assert.equal(r.around, "none");
  assert.equal(view.scene, "console");
  // From the big picture: a change of mode while dark is followed at once.
  const wide = wideMachine();
  ramW16(wide.m.ram, GAME_MODE, 5);
  wide.m.vdp.reg[1] = 0;
  frame(wide.m, wide.view);
  assert.equal(wide.r.outWidth, 320);
});

test("while the chunk definitions are used as scratch memory the margins are drawn from the ones trusted before", () => {
  const { m, view, r } = wideMachine();
  const before = picture(r);
  for (let a = CHUNKS; a < CHUNKS + 4 * 32; a += 2) ramW16(m.ram, a, GARBAGE);
  // The planes no longer agree with the chunks as they are in work RAM.
  const copy = new MapCopy();
  copy.take(m.ram);
  let differ = 0;
  for (const [cx, cy] of screenCells(1)) {
    const a = planeCell(1, cx, cy);
    if (((m.vdp.vram[a] << 8) | m.vdp.vram[a + 1]) !== copy.tile(1, cx, cy)) differ++;
  }
  assert.ok(differ > MISMATCH_LIMIT, `${differ} cells differ`);
  frame(m, view);
  assert.equal(r.mapDrawn, true);
  assert.equal(view.matched, true);
  const after = picture(r);
  assert.equal(after.length, before.length);
  let changed = 0;
  for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) changed++;
  assert.equal(changed, 0);
});

test("forceConsole gives the console's size whatever the scene", () => {
  const { m, view, r } = wideMachine();
  view.forceConsole = true;
  frame(m, view);
  assert.equal(r.outWidth, 320);
  assert.equal(r.outHeight, 224);
  assert.equal(view.scene, "console");
  view.forceConsole = false;
  frame(m, view);
  assert.equal(r.outWidth, 448);
});

/** The console's picture at CAM: foreground cells 4 to 43 across and 2 to 29 down. */
const CONSOLE_CELLS = 40 * 28;
const MAP_CELLS_W = COLUMNS * 4;
const MAP_CELLS_H = ROWS * 4;
const moved = (fgX: number) => ({ ...CAM, fgX });

test("the console's picture is marked as explored at the console's size, under the map's number", () => {
  const m = makeMachine();
  const view = new WideView(m); // 320 x 224: the wide view off, as with View: Original
  frame(m, view);
  frame(m, view);
  assert.equal(m.renderer!.outWidth, 320);
  assert.equal(view.explored.count(3), CONSOLE_CELLS);
  assert.deepEqual(view.explored.mapNumbers(), [3]);
  assert.equal(view.explored.has(3, 4, 2), true);
  assert.equal(view.explored.has(3, 43, 29), true);
  assert.equal(view.explored.has(3, 3, 2), false);
  // Walking left by 16 pixels explores two more columns.
  paint(m, moved(16));
  frame(m, view);
  frame(m, view);
  assert.equal(view.explored.count(3), CONSOLE_CELLS + 2 * 28);
});

test("the console's picture is marked with the wide view on, and only the console's picture", () => {
  const { view } = wideMachine();
  assert.equal(view.explored.count(3), CONSOLE_CELLS);
});

test("nothing is marked on a dark frame, on a frame that does not fit the map, or on a frame held through a battle's start", () => {
  // Dark.
  let w = wideMachine();
  w.view.explored = new Explored();
  w.m.vdp.reg[1] &= ~0x40;
  frame(w.m, w.view);
  frame(w.m, w.view);
  assert.equal(w.view.explored.count(), 0, "dark");
  // Does not fit.
  w = wideMachine();
  w.view.explored = new Explored();
  spoilPlaneB(w.m, MISMATCH_LIMIT + 1);
  frame(w.m, w.view);
  assert.equal(w.r.mapDrawn, false);
  assert.equal(w.view.explored.count(), 0, "does not fit");
  // Held: a battle is starting and the game draws over the map, which is unchanged in memory.
  w = wideMachine();
  w.view.explored = new Explored();
  ramW16(w.m.ram, MODE_ROUTINE, ROUTINE_BATTLE_STARTING);
  spoilPlaneB(w.m, MISMATCH_LIMIT + 1);
  frame(w.m, w.view);
  assert.equal(w.r.mapDrawn, true, "the surroundings are held");
  assert.equal(w.view.framesHeld, 1);
  assert.equal(w.view.explored.count(), 0, "held");
});

test("a new map number is not taken up while the old map is still on screen, only at a dark frame or with new layouts", () => {
  const { m, view } = wideMachine();
  // The game writes the next map's number while its old map still fits the planes.
  ramW16(m.ram, MAP_INDEX, 4);
  paint(m, moved(16));
  frame(m, view);
  frame(m, view);
  assert.equal(view.explored.count(4), 0);
  assert.equal(view.explored.count(3), CONSOLE_CELLS + 2 * 28);
  // A dark frame: the number in memory is taken up.
  m.vdp.reg[1] &= ~0x40;
  frame(m, view);
  m.vdp.reg[1] |= 0x40;
  paint(m, moved(64));
  frame(m, view);
  assert.equal(view.explored.count(3), CONSOLE_CELLS + 2 * 28, "the old map's record is unchanged");
  assert.equal(view.explored.count(4), CONSOLE_CELLS);
  // New layouts on a lit frame that fits: the number in memory is taken up at once.
  ramW16(m.ram, MAP_INDEX, 5);
  m.ram[LAYOUT_FG] = 7;
  m.ram[LAYOUT_BG + 20] = 6;
  paint(m, moved(64));
  frame(m, view);
  assert.equal(view.matched, true);
  assert.equal(view.explored.count(5), CONSOLE_CELLS);
});

test("Hidden blacks out margin cells not yet explored and shows explored ones; beyond the map stays black", () => {
  const { m, view, r } = wideMachine();
  // Shown (the default): the left margin is the map.
  assert.equal(view.showUnexplored, true);
  assert.equal(at(r, -8, 100), foregroundColour(m, CAM.fgX - 8, CAM.fgY + 100));
  view.showUnexplored = false;
  frame(m, view);
  assert.equal(at(r, -8, 100), BLACK, "cell 3 has not been inside the console's picture");
  assert.equal(at(r, 100, 100), foregroundColour(m, CAM.fgX + 100, CAM.fgY + 100), "the middle is the console's");
  // Walk left by 16 pixels and back: cells 2 and 3 have been shown.
  paint(m, moved(16));
  frame(m, view);
  paint(m, CAM);
  frame(m, view);
  frame(m, view);
  assert.equal(at(r, -8, 100), foregroundColour(m, CAM.fgX - 8, CAM.fgY + 100), "explored: drawn");
  assert.equal(at(r, -24, 100), BLACK, "cell 1: not explored");
  assert.equal(at(r, -48, 100), BLACK, "beyond the map's edge");
  assert.equal(at(r, 50, -10), BLACK, "the row above the picture: not explored");
});

test("Shown is the picture as before: identical with an empty record and with Hidden over a fully explored map", () => {
  const { m, view, r } = wideMachine();
  frame(m, view);
  const shown = picture(r);
  view.explored = new Explored();
  frame(m, view);
  assert.deepEqual(picture(r), shown, "Shown does not depend on the record");
  view.explored.mark(3, MAP_CELLS_W, MAP_CELLS_H, { x0: 0, y0: 0, x1: MAP_CELLS_W - 1, y1: MAP_CELLS_H - 1 });
  view.showUnexplored = false;
  frame(m, view);
  assert.deepEqual(picture(r), shown, "Hidden over a map explored everywhere equals Shown");
});

test("a sprite the wide view adds over an unexplored cell is not drawn when Hidden", () => {
  const run = (shown: boolean) => {
    const { m, view, r } = wideMachine();
    view.showUnexplored = shown;
    view.beforeFrame();
    // One 8 x 8 sprite of tile 15, palette 3, in front, 16 pixels left of the console's picture.
    view.extra.count = 1;
    view.extra.entries.set([-16, 96, 0, 0x8000 | (3 << 13) | 15]);
    m.runFrame();
    return { pixel: at(r, -12, 100), sprite: colour(m, 3 * 16 + 15), ground: foregroundColour(m, CAM.fgX - 12, CAM.fgY + 100) };
  };
  const shown = run(true);
  assert.equal(shown.pixel, shown.sprite, "Shown: the sprite is drawn");
  assert.notEqual(shown.sprite, shown.ground);
  assert.equal(run(false).pixel, BLACK, "Hidden: black, sprite and all");
});

test("a saved state carries the record: loading it gives back the record of that moment", () => {
  const { m, view } = wideMachine();
  const snap = m.snapshot();
  const text = view.stateSave();
  assert.match(text, /^[0-9a-z:;,]+$/);
  paint(m, moved(16));
  frame(m, view);
  assert.equal(view.explored.count(3), CONSOLE_CELLS + 2 * 28);
  m.restore(snap);
  view.stateLoad(text);
  assert.equal(view.explored.count(3), CONSOLE_CELLS);
  frame(m, view);
  frame(m, view);
  assert.equal(view.explored.count(3), CONSOLE_CELLS, "the cells explored after the save are gone");
  assert.equal(view.explored.has(3, 2, 10), false);
  // A state without a record: an empty one, then only what is shown from there on.
  paint(m, moved(16));
  frame(m, view);
  m.restore(snap);
  view.stateLoad(null);
  assert.equal(view.explored.count(), 0);
  frame(m, view);
  assert.equal(view.explored.count(3), CONSOLE_CELLS);
});

test("a step back in time (a rewind) drops what was marked after it", () => {
  const { m, view } = wideMachine();
  const snap = m.snapshot();
  paint(m, moved(16));
  frame(m, view);
  frame(m, view);
  paint(m, moved(0));
  frame(m, view);
  assert.equal(view.explored.count(3), CONSOLE_CELLS + 4 * 28);
  // Back to the snapshot's frame, as the player's rewind does: restore, then a frame from there.
  m.restore(snap);
  frame(m, view);
  frame(m, view); // play goes on: the record is rebuilt
  assert.equal(view.explored.count(3), CONSOLE_CELLS);
  assert.equal(view.explored.has(3, 1, 10), false);
  // A jump forward to a moment never played here: nothing is known of what was shown before it,
  // so the record holds only what is on screen there (cells 8 to 47).
  const later = makeMachine();
  paint(later, moved(64));
  for (let i = 0; i < 50; i++) later.runFrame();
  m.restore(later.snapshot());
  view.beforeFrame();
  assert.equal(view.explored.count(), CONSOLE_CELLS);
  assert.equal(view.explored.has(3, 4, 10), false);
});

/** A slot's worth of invented save data. */
const SLOT_DATA = Uint8Array.from({ length: SLOT_BYTES }, (_, i) => (i * 7 + 1) & 0xff);

/** After a power cycle: a new machine with that save memory, new rules given what was kept, one frame at camera x 64, then the game reads `data` back from the second slot. */
function powerCycleAndLoad(battery: Uint8Array, kept: string, data: Uint8Array): WideView {
  const m = makeMachine();
  m.battery!.set(battery);
  const view = new WideView(m);
  view.cartridgeLoad(kept);
  paint(m, moved(64));
  frame(m, view);
  m.ram.set(data, SAVE_IMAGE);
  ramW16(m.ram, SAVE_SLOT, 1);
  m.batteryReads += SLOT_BYTES + 256;
  frame(m, view);
  frame(m, view); // at the console's size a frame is settled at the start of the next
  return view;
}

test("the game's own save keeps a snapshot for its slot, and the game's load of that slot brings it back", () => {
  const { m, view } = wideMachine();
  // The game saves into the second slot: its data in work RAM and in save memory, as it leaves them.
  m.ram.set(SLOT_DATA, SAVE_IMAGE);
  ramW16(m.ram, SAVE_SLOT, 1);
  m.battery!.set(SLOT_DATA, SLOT_START + SLOT_BYTES);
  m.batteryWrites += SLOT_BYTES;
  frame(m, view);
  assert.equal(view.lastGameSave && view.lastGameSave.slot, 1);
  assert.equal(view.cartridgeDirty, true);
  // Then more is explored before the console is switched off and on.
  paint(m, moved(16));
  frame(m, view);
  assert.equal(view.explored.count(3), CONSOLE_CELLS + 2 * 28);
  const kept = view.cartridgeSave();
  assert.equal(view.cartridgeDirty, false);
  const v2 = powerCycleAndLoad(m.battery!, kept, SLOT_DATA);
  assert.deepEqual(v2.lastGameLoad, { slot: 1, frame: 1, found: true });
  // The snapshot (cells 4 to 43) and what is shown since (8 to 47); not what was explored after the save.
  assert.equal(v2.explored.count(3), 44 * 28);
  assert.equal(v2.explored.has(3, 4, 10), true);
  assert.equal(v2.explored.has(3, 3, 10), false);
  // The slot holds other bytes (a save made since that was not seen here): no snapshot, an empty record.
  const other = m.battery!.slice();
  other[SLOT_START + SLOT_BYTES + 5] ^= 1;
  const changed = SLOT_DATA.slice();
  changed[5] ^= 1;
  const v3 = powerCycleAndLoad(other, kept, changed);
  assert.deepEqual(v3.lastGameLoad, { slot: 1, frame: 1, found: false });
  assert.equal(v3.explored.count(3), CONSOLE_CELLS, "only what is shown since the load");
  // Work RAM that does not equal the slot is not a load of it.
  const v4 = powerCycleAndLoad(other, kept, SLOT_DATA);
  assert.equal(v4.lastGameLoad, null);
});

test("onWorldMap is true on a banded world map, stays true across a forceConsole frame, and returns false in a town or battle", () => {
  // Build a ROM containing a 128 x 64 chunk (8192 bytes > 4096 LAYOUT_BYTES) world layout at 0x2000.
  const rom = cart();
  const WCOLS = 128;
  const WROWS = 64;
  const WBASE = 0x2000;
  for (let r = 0; r < WROWS; r++) for (let c = 0; c < WCOLS; c++) rom[WBASE + r * WCOLS + c] = (c + r * 3) & 7;
  const m = new Genesis(rom, { render: drawWide });
  m.vdp.reg[1] = 0x40;
  m.vdp.reg[2] = PLANE_A >> 10;
  m.vdp.reg[4] = PLANE_B >> 13;
  m.vdp.reg[12] = 0x81;
  m.vdp.reg[13] = HSCROLL >> 10;
  m.vdp.reg[16] = 0x01;
  m.vdp.cram[0] = 0x0e;
  const view = new WideView(m);
  view.viewWidth = 480;
  view.viewHeight = 320;
  // Town-sized map (12 x 8 <= 4096): onWorldMap is false.
  writeMap(m.ram);
  paint(m, CAM);
  frame(m, view);
  frame(m, view);
  assert.equal(view.scene, "map");
  assert.equal(view.onWorldMap, false);
  // Switch to the banded world map (128 x 64 > 4096): band of 32 rows copied into LAYOUT_FG and LAYOUT_BG.
  m.ram[SIZE_FG] = WCOLS - 1;
  m.ram[SIZE_FG + 1] = WROWS - 1;
  m.ram[SIZE_BG] = WCOLS - 1;
  m.ram[SIZE_BG + 1] = WROWS - 1;
  m.ram.set(rom.subarray(WBASE, WBASE + 32 * WCOLS), LAYOUT_FG);
  m.ram.set(rom.subarray(WBASE, WBASE + 32 * WCOLS), LAYOUT_BG);
  ramW16(m.ram, MAP_INDEX, 0);
  // Paint the planes to match the new world map.
  const copy = new MapCopy();
  copy.take(m.ram, view.world);
  assert.equal(copy.valid, true);
  for (let layer = 0; layer < 2; layer++) {
    const ox = layer ? CAM.bgX : CAM.fgX;
    const oy = layer ? CAM.bgY : CAM.fgY;
    vramW16(m, HSCROLL + layer * 2, -ox & 0x3ff);
    m.vdp.vsram[layer] = oy & 0x3ff;
    for (const [cx, cy] of screenCells(layer, CAM)) vramW16(m, planeCell(layer, cx, cy), copy.tile(layer, cx, cy));
  }
  frame(m, view);
  frame(m, view);
  assert.equal(view.scene, "map");
  assert.equal(view.onWorldMap, true);
  // A one-frame forceConsole (for a screenshot) does not drop onWorldMap.
  view.forceConsole = true;
  frame(m, view);
  assert.equal(view.onWorldMap, true);
  view.forceConsole = false;
  // Entering a battle (mode 20) on a dark transition clears onWorldMap.
  ramW16(m.ram, GAME_MODE, 20);
  m.vdp.cram.fill(0);
  frame(m, view);
  assert.equal(view.onWorldMap, false);
  // Returning to the town map (loaded while dark, then lit) keeps onWorldMap false.
  writeMap(m.ram);
  paint(m, CAM);
  frame(m, view);
  frame(m, view);
  m.vdp.cram[0] = 0x0e;
  frame(m, view);
  assert.equal(view.scene, "map");
  assert.equal(view.onWorldMap, false);
});

test("what the party finds out goes with the line of play: a saved state, a rewind, the game's own save, a new game", () => {
  const { m, view } = wideMachine();
  const before = m.snapshot();
  const older = view.stateSave();
  frame(m, view);
  view.fog.learn(factOf(7, 3));
  assert.equal(view.explored.knows(factOf(7, 3)), true);
  // A saved state carries what was known when it was made; one made before the find knows nothing
  // of it.
  const snap = m.snapshot();
  const text = view.stateSave();
  assert.match(text, /;f:/);
  frame(m, view);
  view.fog.learn(factOf(8, 1));
  m.restore(snap);
  view.stateLoad(text);
  frame(m, view);
  assert.deepEqual(view.explored.factList(), [factOf(7, 3)]);
  m.restore(before);
  view.stateLoad(older);
  frame(m, view);
  assert.deepEqual(view.explored.factList(), []);
  // A rewind forgets what was found out after the moment it goes back to.
  frame(m, view);
  const back = m.snapshot();
  frame(m, view);
  view.fog.learn(factOf(9, 5));
  frame(m, view);
  assert.equal(view.explored.knows(factOf(9, 5)), true);
  m.restore(back);
  frame(m, view);
  frame(m, view);
  assert.equal(view.explored.knows(factOf(9, 5)), false);
  // The game's own save keeps a snapshot; loading that slot after a power cycle brings it back.
  view.fog.learn(factOf(4, 2));
  m.ram.set(SLOT_DATA, SAVE_IMAGE);
  ramW16(m.ram, SAVE_SLOT, 1);
  m.battery!.set(SLOT_DATA, SLOT_START + SLOT_BYTES);
  m.batteryWrites += SLOT_BYTES;
  frame(m, view);
  view.fog.learn(factOf(5, 2));
  const kept = view.cartridgeSave();
  const v2 = powerCycleAndLoad(m.battery!, kept, SLOT_DATA);
  assert.deepEqual(v2.explored.factList(), [factOf(4, 2)]);
  // A new game (no record) knows nothing.
  const fresh = new WideView(makeMachine());
  assert.equal(fresh.explored.factCount, 0);
});
