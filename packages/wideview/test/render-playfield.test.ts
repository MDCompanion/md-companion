// "playfield" bigger pictures on invented cartridges: a terrain source in the margins, margins
// changed while running, status panels moved to the edges, a parked sprite shown where it was
// meant to be. The tests of Starflight's own rules are in
// packages/games/starflight/test/wideview.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../../machine/src/genesis.ts";
import { SCREEN_HEIGHT, SCREEN_WIDTH } from "../../machine/src/render.ts";
import { NO_TRUE_Y, WideRenderer } from "../render.ts";

/** Where the invented game below parks a sprite it hides (Starflight's place: one line below the screen). */
const PARKED_SPRITE_Y = 0x161;

/** A 64 KB cartridge of our own: vectors, then `words` at $200. Handlers default to an endless loop. */
function cart(words: number[]): Uint8Array {
  const rom = new Uint8Array(0x10000);
  const w16 = (a: number, v: number) => {
    rom[a] = (v >> 8) & 0xff;
    rom[a + 1] = v & 0xff;
  };
  w16(0, 0xffff);
  w16(2, 0xff00);
  w16(6, 0x200);
  w16(0x1f0, 0x60fe); // bra.s to itself
  for (let v = 2; v < 64; v++) w16(v * 4 + 2, 0x1f0);
  words.forEach((w, i) => {
    w16(0x200 + i * 2, w);
  });
  return rom;
}

/** A machine with a 16-pixel margin all round, a red tile (1), a green tile (2) and a blue sprite palette. */
function pictureMachine(): { m: Genesis; r: WideRenderer; px: (x: number, y: number) => string; at: (addr: number, code: number) => void } {
  const m = new Genesis(cart([0x60fe]), { render: (vdp) => new WideRenderer(vdp, { left: 16, right: 16, top: 16, bottom: 16 }) });
  const r = m.renderer as WideRenderer;
  const ctl = (w: number) => m.write16(0xc00004, w);
  const at = (addr: number, code: number) => {
    ctl(code | (addr & 0x3fff));
    ctl(addr >> 14);
  };
  // Mode 5, display on, 40 columns, plane A at $C000, plane B at $E000, sprites at $F800, scroll table at $FC00.
  for (const w of [0x8004, 0x8144, 0x8c81, 0x8f02, 0x8230, 0x8407, 0x857c, 0x8d3f, 0x9001, 0x8700]) ctl(w);
  at(0x0002, 0xc000);
  m.write16(0xc00000, 0x000e); // palette 0 colour 1: red
  m.write16(0xc00000, 0x00e0); // palette 0 colour 2: green
  at(0x0022, 0xc000);
  m.write16(0xc00000, 0x0e00); // palette 1 colour 1: blue
  at(32, 0x4000);
  for (let i = 0; i < 16; i++) m.write16(0xc00000, 0x1111);
  for (let i = 0; i < 16; i++) m.write16(0xc00000, 0x2222);
  const px = (x: number, y: number) => {
    const v = r.pixels[y * r.outWidth + x];
    return [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff].join(",");
  };
  return { m, r, px, at };
}

const RED = "238,0,0";
const GREEN = "0,238,0";
const BLUE = "0,0,238";
const BLACK = "0,0,0";

test("a terrain source fills the margins of a bigger picture and leaves the console's picture alone", () => {
  const { r, px } = pictureMachine();
  // A chequerboard of world cells: green where x + y is even, red where it is odd.
  r.around = "playfield";
  r.terrain = (cellX, cellY) => ((cellX + cellY) & 1 ? 1 : 2);
  for (let y = 0; y < SCREEN_HEIGHT; y++) r.renderLine(y);
  assert.equal(r.outWidth, SCREEN_WIDTH + 32);
  assert.equal(r.outHeight, SCREEN_HEIGHT + 32);
  // Left margin of the first picture row: world cells -2 (even) and -1 (odd).
  assert.equal(px(0, 16), GREEN);
  assert.equal(px(8, 16), RED);
  // The console's own picture has empty planes here.
  assert.equal(px(16, 16), BLACK);
  assert.equal(px(16 + 319, 16 + 223), BLACK);
  // Right margin: world cells 40 (even) and 41 (odd).
  assert.equal(px(16 + 320, 16), GREEN);
  assert.equal(px(16 + 328, 16), RED);
  // Rows above and below are terrain all the way across: world rows -2 and 28.
  assert.equal(px(16, 0), GREEN);
  assert.equal(px(24, 0), RED);
  assert.equal(px(16, 16 + 224), GREEN);
  // The world origin moves the pattern: one cell to the right swaps the colours.
  r.terrainWorldX = 8;
  for (let y = 0; y < SCREEN_HEIGHT; y++) r.renderLine(y);
  assert.equal(px(0, 16), RED);
  // Without a source the same margins are whatever plane A holds: nothing.
  r.terrain = null;
  for (let y = 0; y < SCREEN_HEIGHT; y++) r.renderLine(y);
  assert.equal(px(0, 16), BLACK);
});

test("the margins can be changed while running, and the picture keeps its place", () => {
  const { r, px, at, m } = pictureMachine();
  // Plane A, cell (1,0): tile 1 (red).
  at(0xc002, 0x4000);
  m.write16(0xc00000, 0x0001);
  r.around = "none";
  const draw = () => {
    for (let y = 0; y < SCREEN_HEIGHT; y++) r.renderLine(y);
  };
  draw();
  assert.equal(px(16 + 8, 16), RED);
  assert.equal(px(8, 16), BLACK);
  const before = r.pixels;
  assert.equal(r.setView(16, 16, 16, 16), false); // nothing changed
  assert.equal(r.setView(40, 8, 0, 32), true); // same height, other width: a new buffer
  assert.notEqual(r.pixels, before);
  assert.equal(r.outWidth, SCREEN_WIDTH + 48);
  assert.equal(r.outHeight, SCREEN_HEIGHT + 32);
  draw();
  assert.equal(px(40 + 8, 0), RED);
  const same = r.pixels;
  assert.equal(r.setView(8, 40, 32, 0), false); // same size, other split: the buffer stays
  assert.equal(r.pixels, same);
  draw();
  assert.equal(px(8 + 8, 32), RED);
  assert.equal(r.setView(0, 0, 0, 0), true);
  draw();
  assert.equal(r.pixels.length, SCREEN_WIDTH * SCREEN_HEIGHT);
  assert.equal(px(8, 0), RED);
});

/**
 * A machine with margins of 40 and 24 pixels whose plane B holds four panels: a bar along the top
 * row, a bar along the bottom row, a 2 by 2 box near the top-left corner and one near the right
 * edge half-way down; the world (plane A) is green all over.
 */
function panelMachine(): { r: WideRenderer; px: (x: number, y: number) => string; draw: () => void } {
  const m = new Genesis(cart([0x60fe]), { render: (vdp) => new WideRenderer(vdp, { left: 40, right: 40, top: 24, bottom: 24 }) });
  const r = m.renderer as WideRenderer;
  const ctl = (w: number) => m.write16(0xc00004, w);
  const at = (addr: number, code: number) => {
    ctl(code | (addr & 0x3fff));
    ctl(addr >> 14);
  };
  // 40 columns, 64 by 32 planes, plane A at $C000, plane B at $E000, sprites at $F800, scroll table at $FC00.
  for (const w of [0x8004, 0x8144, 0x8c81, 0x8f02, 0x8230, 0x8407, 0x857c, 0x8d3f, 0x9001, 0x8700]) ctl(w);
  at(0x0002, 0xc000);
  m.write16(0xc00000, 0x000e); // palette 0 colour 1: red
  m.write16(0xc00000, 0x00e0); // palette 0 colour 2: green
  at(0x0022, 0xc000);
  m.write16(0xc00000, 0x0e00); // palette 1 colour 1: blue
  at(32, 0x4000);
  for (let i = 0; i < 16; i++) m.write16(0xc00000, 0x1111); // tile 1
  for (let i = 0; i < 16; i++) m.write16(0xc00000, 0x2222); // tile 2
  // Plane A (the world): green everywhere on screen.
  for (let row = 0; row < 28; row++) {
    at(0xc000 + row * 128, 0x4000);
    for (let col = 0; col < 40; col++) m.write16(0xc00000, 0x0002);
  }
  // Plane B (panels), high priority, red: a bar along the top row, a bar along the bottom row,
  // a 2 by 2 box near the top-left corner, a 2 by 2 box near the right edge half-way down.
  const cell = (col: number, row: number) => {
    at(0xe000 + row * 128 + col * 2, 0x4000);
    m.write16(0xc00000, 0x8001);
  };
  for (let col = 0; col < 40; col++) cell(col, 0);
  for (let col = 0; col < 40; col++) cell(col, 27);
  for (const [c, w] of [
    [1, 2],
    [2, 2],
    [1, 3],
    [2, 3],
    [37, 13],
    [38, 13],
    [37, 14],
    [38, 14],
  ])
    cell(c, w);
  // A high-priority blue sprite on the top-left box (it belongs to the panel), and a low-priority
  // blue sprite in the open (it belongs to the world).
  at(0xf800, 0x4000);
  for (const w of [128 + 20, 0x0001, 0xa001, 128 + 12]) m.write16(0xc00000, w);
  for (const w of [128 + 100, 0x0000, 0x2001, 128 + 100]) m.write16(0xc00000, w);
  const px = (x: number, y: number) => {
    const v = r.pixels[y * r.outWidth + x];
    return [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff].join(",");
  };
  const draw = () => {
    for (let y = 0; y < SCREEN_HEIGHT; y++) r.renderLine(y);
  };
  r.around = "playfield";
  return { r, px, draw };
}

test("status panels on plane B are moved to the edges of a bigger picture", () => {
  const { r, px, draw } = panelMachine();
  draw();
  assert.equal(r.panelCount, 4);
  // Top bar: at the top edge, centred. Bottom bar: at the bottom edge.
  assert.equal(px(40 + 4, 4), RED);
  assert.equal(px(40 + 316, 4), RED);
  assert.equal(px(40 + 4, 24 + 224 + 24 - 4), RED);
  // Where the bars were in the console's picture there is now the world.
  assert.equal(px(40 + 4, 24 + 4), GREEN);
  assert.equal(px(40 + 4, 24 + 220), GREEN);
  // The corner box keeps its distance from the left and top edges: cells (1..2, 2..3).
  assert.equal(px(8 + 2, 16 + 2), RED);
  assert.equal(px(40 + 8 + 2, 24 + 16 + 2), GREEN);
  // Its sprite went with it: 8 by 8 at screen (12, 20).
  assert.equal(px(12 + 3, 20 + 3), BLUE);
  // The right-hand box keeps its distance from the right edge and stays half-way down.
  assert.equal(px(40 + 40 + 37 * 8 + 2, 24 + 13 * 8 + 2), RED);
  assert.equal(px(40 + 37 * 8 + 2, 24 + 13 * 8 + 2), GREEN);
  // The world sprite stays with the world.
  assert.equal(px(40 + 100 + 3, 24 + 100 + 3), BLUE);
  // The world continues around the console's picture (plane A wraps; here it is empty there).
  assert.equal(px(2, 24 + 100), BLACK);

  // Panels left in the middle: the console's picture, untouched, with the world around it.
  r.panelsAtEdges = false;
  draw();
  assert.equal(px(40 + 4, 24 + 4), RED);
  assert.equal(px(40 + 4, 4), BLACK);
  assert.equal(px(40 + 8 + 2, 24 + 16 + 2), RED);
  assert.equal(px(40 + 12 + 3, 24 + 20 + 3), BLUE);
});

test("a sprite the game parked below the screen is shown where it was meant to be, when that is known", () => {
  const { m, r, px, at } = pictureMachine();
  // One 8x8 sprite, parked, at screen x = 4: tile 1 with palette 1 (blue).
  at(0xf800, 0x4000);
  for (const w of [PARKED_SPRITE_Y, 0x0000, 0x2001, 128 + 4]) m.write16(0xc00000, w);
  const trueY = new Int16Array(80).fill(NO_TRUE_Y);
  r.around = "playfield";
  r.spriteTrueY = trueY;
  r.parkedSpriteY = PARKED_SPRITE_Y;
  const draw = () => {
    for (let y = 0; y < SCREEN_HEIGHT; y++) r.renderLine(y);
  };
  // Not known: the sprite stays hidden, also on the line where it is parked.
  draw();
  assert.equal(px(16 + 5, 16 + 225 + 2), BLACK);
  // Known to belong 6 lines below the picture: drawn there.
  trueY[0] = 128 + 224 + 6;
  draw();
  assert.equal(px(16 + 5, 16 + 224 + 8), BLUE);
  assert.equal(px(16 + 5, 16 + 225 + 2), BLACK);
  // Known to belong above the picture.
  trueY[0] = 128 - 12;
  draw();
  assert.equal(px(16 + 5, 16 - 10), BLUE);
});

/** Any pair of cells from different moved panel groups whose drawn 8 by 8 squares intersect. */
function panelOverlaps(r: WideRenderer): string[] {
  const cells: { g: number; x: number; y: number }[] = [];
  for (let i = 0; i < r.cellGroup.length; i++) {
    const g = r.cellGroup[i];
    if (g === 0) continue;
    cells.push({
      g,
      x: r.left + (i % 40) * 8 + r.groupDx[g],
      y: r.top + Math.floor(i / 40) * 8 + r.groupDy[g],
    });
  }
  const hits: string[] = [];
  for (let i = 0; i < cells.length; i++) {
    for (let j = i + 1; j < cells.length; j++) {
      const a = cells[i];
      const b = cells[j];
      if (a.g === b.g) continue;
      if (a.x < b.x + 8 && b.x < a.x + 8 && a.y < b.y + 8 && b.y < a.y + 8) {
        hits.push(`g${a.g}(${a.x},${a.y})&g${b.g}(${b.x},${b.y})`);
        if (hits.length >= 4) return hits;
      }
    }
  }
  return hits;
}

test("moved edge panels do not overlap each other when a high zoom crops the picture", () => {
  const { m, r, at } = pictureMachine();
  const cell = (col: number, row: number) => {
    at(0xe000 + row * 128 + col * 2, 0x4000);
    m.write16(0xc00000, 0x8001);
  };
  // Top bar (rows 0..3), bottom bar (rows 25..27), top-left box (cols 0..5, rows 4..10),
  // and a right status strip inset one column from the right edge (col 38, rows 5..24).
  for (let row = 0; row <= 3; row++) for (let col = 0; col < 40; col++) cell(col, row);
  for (let row = 25; row <= 27; row++) for (let col = 0; col < 40; col++) cell(col, row);
  for (let row = 4; row <= 10; row++) for (let col = 0; col <= 5; col++) cell(col, row);
  for (let row = 5; row <= 24; row++) cell(38, row);
  r.around = "playfield";
  const draw = () => {
    for (let y = 0; y < SCREEN_HEIGHT; y++) r.renderLine(y);
  };
  const cases = [
    { name: "1920x1080 3x", left: 174, right: 206, top: 52, bottom: 84, seenW: 700, seenH: 360 },
    { name: "1920x1080 4x", left: 86, right: 119, top: 7, bottom: 39, seenW: 525, seenH: 270 },
    { name: "1920x1080 5x", left: 34, right: 66, top: 0, bottom: 0, seenW: 420, seenH: 216 },
    { name: "1920x1080 6x", left: 0, right: 30, top: 0, bottom: 0, seenW: 350, seenH: 180 },
    { name: "1920x1200 6x", left: 0, right: 30, top: 0, bottom: 0, seenW: 350, seenH: 200 },
    { name: "narrow 330x224 at 6x", left: 0, right: 10, top: 0, bottom: 0, seenW: 330, seenH: 180 },
  ];
  for (const c of cases) {
    r.setView(c.left, c.right, c.top, c.bottom);
    r.seenWidth = c.seenW;
    r.seenHeight = c.seenH;
    r.forgetPanels();
    draw();
    assert.equal(r.panelCount, 4, c.name);
    assert.deepEqual(panelOverlaps(r), [], `${c.name}: no panel overlaps another`);
    const cutX = c.seenW < r.outWidth ? Math.ceil((r.outWidth - c.seenW) / 2) : 0;
    const cutY = c.seenH < r.outHeight ? Math.ceil((r.outHeight - c.seenH) / 2) : 0;
    for (let i = 0; i < r.cellGroup.length; i++) {
      const g = r.cellGroup[i];
      if (!g) continue;
      const x = r.left + (i % 40) * 8 + r.groupDx[g];
      const y = r.top + Math.floor(i / 40) * 8 + r.groupDy[g];
      assert.ok(x >= cutX && x + 8 <= r.outWidth - cutX, `${c.name}: cell x inside seen`);
      assert.ok(y >= cutY && y + 8 <= r.outHeight - cutY, `${c.name}: cell y inside seen`);
    }
  }
  // Two stacked boxes in the middle third also stay separate when cropped vertically.
  for (let row = 8; row <= 14; row++) for (let col = 8; col <= 25; col++) cell(col, row);
  for (let row = 16; row <= 18; row++) for (let col = 7; col <= 26; col++) cell(col, row);
  r.setView(0, 30, 0, 0);
  r.seenWidth = 350;
  r.seenHeight = 180;
  r.forgetPanels();
  draw();
  assert.equal(r.panelCount, 6);
  assert.deepEqual(panelOverlaps(r), [], "middle boxes do not collide at 6x");
});
