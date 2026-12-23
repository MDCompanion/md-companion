// The party panel reads the list and the records. The area map fills in only the cells the console has
// shown; walls are the game's own collision test (bit 14 of the chunk words, by 16-pixel block); the
// open field is recorded block by block from the band of rows in memory.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { decodeState } from "../../../machine/src/state.ts";
import { loadRom } from "../tools/sweep.ts";
import {
  AreaBook,
  blockMask,
  nextLevelReader,
  panelViews,
  CHEST_FLAG_AT,
  CHEST_FLAGS,
  CHEST_KIND,
  chestOpened,
  chestsOf,
  COLLISION_ON_BG,
  isClosed,
  isWay,
  partyView,
  reachable,
  WHITE_CHEST_KIND,
} from "../panels.ts";
import {
  nextText,
  thousands,
  areaLayout,
  areaPixels,
  areaPlan,
  areaTitle,
  AREA_COLOURS,
  chestLine,
  barFill,
  conditionWords,
  dragStep,
  FIELD_VIEW,
  ZOOM_MAX_CELL,
} from "../companion/draw.ts";
import type { MapDrag, MapZoom } from "../companion/draw.ts";
import { CARD_COLUMNS, STYLE, mapFit, stepZoom } from "../companion/pagepanels.ts";
import type { AreaView } from "../panels.ts";
import { HP_AT, HP_MAX_AT, LEVEL_AT, PARTY, RECORD, RECORD_BYTES, TP_AT } from "../bot/read.ts";
import {
  CAMERA_X_FG,
  CAMERA_Y_FG,
  GAME_MODE,
  LAYOUT_BG,
  LAYOUT_FG,
  MAP_INDEX,
  MapCopy,
  MODE_MAP,
  MODE_ROUTINE,
  SIZE_BG,
  SIZE_FG,
} from "../map.ts";
import { localPath } from "../../shared/localdata.ts";
import { mapName } from "../mapnames.ts";

const word = (ram: Uint8Array, at: number, value: number): void => {
  ram[at] = (value >> 8) & 0xff;
  ram[at + 1] = value & 0xff;
};

function member(
  ram: Uint8Array,
  id: number,
  name: number[],
  level: number,
  hp: number,
  hpMax: number,
  tp: number,
  tpMax: number,
  status: number,
): void {
  const base = RECORD + id * RECORD_BYTES;
  ram.set(name, base);
  ram[base + name.length] = 0xfe;
  word(ram, base + LEVEL_AT, level);
  word(ram, base + HP_AT, hp);
  word(ram, base + HP_MAX_AT, hpMax);
  word(ram, base + TP_AT, tp);
  word(ram, base + TP_AT + 2, tpMax);
  ram[base + 0x16] = status;
}

test("the party lists names, levels, points and status", () => {
  const ram = new Uint8Array(0x10000);
  ram[PARTY] = 1;
  ram[PARTY + 1] = 0;
  ram[PARTY + 2] = 0xff;
  member(ram, 1, [1, 57], 9, 10, 20, 3, 8, 0x01);
  member(ram, 0, [2], 4, 0, 30, 1, 1, 0);
  const party = partyView(ram);
  assert.equal(party.length, 2);
  assert.equal(party[0].name, "Aa");
  assert.equal(party[0].level, 9);
  assert.equal(party[0].hp, 10);
  assert.equal(party[0].hpMax, 20);
  assert.equal(party[0].tp, 3);
  assert.equal(party[0].tpMax, 8);
  assert.equal(party[0].poisoned, true);
  assert.equal(party[0].down, false);
  assert.equal(party[1].name, "B");
  assert.equal(party[1].down, true);
  assert.equal(party[1].poisoned, false);
});

test("five members, member numbers 8 to 10 included (Raja, Kyra, Seth), all read", () => {
  const ram = new Uint8Array(0x10000);
  // The window charset: 1-26 capitals, 57-82 small letters.
  const enc = (s: string) => [...s].map((c) => (c >= "a" ? 57 + c.charCodeAt(0) - 97 : 1 + c.charCodeAt(0) - 65));
  ram.set([0, 1, 8, 9, 10, 0xff], PARTY);
  const names: [number, string][] = [
    [0, "Chaz"],
    [1, "Alys"],
    [8, "Raja"],
    [9, "Kyra"],
    [10, "Seth"],
  ];
  for (const [id, name] of names) member(ram, id, enc(name), 20 + id, 50, 60, 10, 20, 0);
  const party = partyView(ram);
  assert.deepEqual(
    party.map((m) => m.name),
    ["Chaz", "Alys", "Raja", "Kyra", "Seth"],
  );
  assert.deepEqual(
    party.map((m) => m.level),
    [20, 21, 28, 29, 30],
  );
  ram[PARTY + 2] = 11;
  assert.equal(partyView(ram).length, 2, "a number past Seth ends the list");
});

const CHUNKS = 0x6000;
/** Chunk 1: a wall as the game draws one, bit 14 on the bottom-right word of each 16-pixel block (value 8). */
const WALL = 1;
/** Chunk 2: a way in or out, bit 14 on the top-left word of its top-left block only (value 1). */
const WAY = 2;

function chunks(ram: Uint8Array): void {
  for (const i of [5, 7, 13, 15]) ram[CHUNKS + WALL * 32 + i * 2] = 0x40;
  ram[CHUNKS + WAY * 32] = 0x40;
}

/** A 16 x 16 chunk floor (64 x 64 cells): a wall along the top of chunk column 1, a closed ring of walls round chunk (4, 2), a way at chunk (0, 2). */
function mapRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  word(ram, GAME_MODE, MODE_MAP);
  word(ram, MAP_INDEX, 72);
  ram[SIZE_FG] = 15;
  ram[SIZE_FG + 1] = 15;
  ram[SIZE_BG] = 15;
  ram[SIZE_BG + 1] = 15;
  ram[COLLISION_ON_BG] = 1;
  chunks(ram);
  ram[LAYOUT_BG + 1] = WALL;
  for (let y = 1; y <= 3; y++) for (let x = 3; x <= 5; x++) if (x !== 4 || y !== 2) ram[LAYOUT_BG + y * 16 + x] = WALL;
  ram[LAYOUT_BG + 2 * 16] = WAY;
  word(ram, 0xc030, 8);
  word(ram, 0xc034, 8);
  word(ram, 0xc006, 4);
  return ram;
}

const at = (v: { width: number; cells: string }, x: number, y: number) => v.cells[y * v.width + x];

test("walls are the game's collision value per 16-pixel block: 8 to 12 closed, 1 a way, the rest open", () => {
  assert.deepEqual([0, 1, 2, 4, 7, 8, 9, 11, 12, 13, 15].map(isClosed), [
    false,
    false,
    false,
    false,
    false,
    true,
    true,
    true,
    true,
    false,
    false,
  ]);
  assert.equal(isWay(1), true);
  assert.equal(isWay(9), false);
  const copy = new MapCopy();
  const ram = mapRam();
  copy.take(ram);
  assert.equal(blockMask(copy, 1, 2, 0), 8, "the wall chunk's top-left block");
  assert.equal(blockMask(copy, 1, 0, 4), 1, "the way's top-left block");
  assert.equal(blockMask(copy, 1, 1, 4), 0);
  assert.equal(blockMask(copy, 0, 2, 0), 0, "the foreground's layout has no walls here");
});

test("returning to an earlier save masks later rooms without discarding the atlas", () => {
  const book = new AreaBook();
  const ram = mapRam();
  book.observe(ram);
  const early = book.keep().explored;
  word(ram, CAMERA_X_FG, 320);
  assert.equal(at(book.observe(ram), 50, 0), "1");
  const later = book.keep().explored;
  word(ram, CAMERA_X_FG, 0);
  book.restoreExploration(early);
  assert.equal(at(book.observe(ram), 50, 0), "0");
  assert.equal(book.keep().explored, later);
  book.restoreExploration(later);
  assert.equal(at(book.observe(ram), 50, 0), "1");
});

test("a floor fills in from the picture with its walls, the black beyond them unseen, and a battle keeps it", () => {
  const book = new AreaBook();
  const ram = mapRam();
  const first = book.observe(ram);
  assert.equal(first.on, true);
  assert.equal(first.field, false);
  assert.equal(first.cellPixels, 8);
  assert.equal(first.map, 72);
  assert.equal(first.width, 64);
  assert.equal(at(first, 0, 0), "1");
  assert.equal(at(first, 4, 0), "2", "the wall along the top of chunk column 1");
  assert.equal(at(first, 7, 3), "2");
  assert.equal(at(first, 4, 4), "1", "below that wall");
  assert.equal(at(first, 0, 8), "3", "the way in or out");
  assert.equal(at(first, 2, 8), "1");
  assert.equal(at(first, 12, 4), "2", "the ring of walls");
  assert.equal(at(first, 18, 10), "5", "inside the ring: seen, open by the test, but out of reach");
  assert.equal(at(first, 50, 0), "0", "never on screen");
  assert.deepEqual(first.party, { x: 1, y: 3, facing: 4 }, "the leader's feet, 16 pixels below its y");
  word(ram, CAMERA_X_FG, 320);
  const later = book.observe(ram);
  assert.equal(at(later, 50, 0), "1");
  ram[COLLISION_ON_BG] = 0;
  assert.equal(at(book.observe(ram), 4, 0), "1", "with $EC24 clear the foreground's chunks are tested, and they hold no walls");
  ram[COLLISION_ON_BG] = 1;
  word(ram, GAME_MODE, 16);
  word(ram, CAMERA_X_FG, 0);
  const battle = book.observe(ram);
  assert.equal(battle.on, true);
  assert.equal(at(battle, 50, 0), "1", "a battle does not wipe cells already seen");
});

test("reachable walks four ways round closed blocks, and rules nothing out from a closed start", () => {
  const closed = Uint8Array.from([0, 1, 0, 0, 1, 0, 1, 1, 0]);
  assert.deepEqual(Array.from(reachable(closed, 3, 3, 0, 0)!), [1, 0, 0, 1, 0, 0, 0, 0, 0]);
  assert.equal(reachable(closed, 3, 3, 1, 0), null);
});

/** The open field: 128 x 128 chunks, kept in memory as a band of 32 rows. */
function fieldRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  word(ram, GAME_MODE, MODE_MAP);
  word(ram, MAP_INDEX, 0);
  ram[SIZE_FG] = 127;
  ram[SIZE_FG + 1] = 127;
  ram[SIZE_BG] = 127;
  ram[SIZE_BG + 1] = 127;
  ram[COLLISION_ON_BG] = 1;
  chunks(ram);
  ram[LAYOUT_BG + 2 * 128 + 3] = WALL; // chunk (3, 2)
  ram[LAYOUT_BG + 1 * 128 + 5] = WAY; // chunk (5, 1)
  word(ram, 0xc030, 40);
  word(ram, 0xc034, 40);
  return ram;
}

test("the open field is drawn block by block from the band, with its entrances and the places entered", () => {
  const book = new AreaBook();
  const ram = fieldRam();
  const v = book.observe(ram);
  assert.equal(v.on, true);
  assert.equal(v.field, true);
  assert.equal(v.cellPixels, 16);
  assert.equal(v.width, 256);
  assert.equal(v.height, 256);
  assert.equal(v.cells.length, 256 * 256);
  assert.equal(at(v, 6, 4), "2", "the wall chunk's first block");
  assert.equal(at(v, 10, 2), "3", "an entrance");
  assert.equal(at(v, 0, 0), "1");
  assert.equal(at(v, 19, 13), "1", "the picture's last block");
  assert.equal(at(v, 20, 14), "0", "beyond the picture");
  assert.deepEqual(v.party, { x: 2, y: 3, facing: 0 });
  // Far down the field the band holds row 40 at slot 8: what is there now is chunk row 40.
  word(ram, CAMERA_Y_FG, 40 * 32);
  ram[LAYOUT_BG + 8 * 128 + 3] = WALL;
  const far = book.observe(ram);
  assert.equal(at(far, 6, 80), "2");
  assert.equal(at(far, 6, 4), "2", "what was seen stays");
  // The map word changes before the map does: no second field, and nothing recorded under it.
  word(ram, MAP_INDEX, 29);
  assert.equal(book.observe(ram).map, 0);
  // The town is loaded: the field's last block is a place.
  ram[SIZE_FG] = 31;
  ram[SIZE_FG + 1] = 15;
  ram[SIZE_BG] = 31;
  ram[SIZE_BG + 1] = 15;
  assert.equal(book.observe(ram).field, false);
  ram[SIZE_FG] = 127;
  ram[SIZE_FG + 1] = 127;
  ram[SIZE_BG] = 127;
  ram[SIZE_BG + 1] = 127;
  word(ram, MAP_INDEX, 0);
  const back = book.observe(ram);
  assert.deepEqual(back.places, [{ x: 2, y: 3, to: 29 }]);
  assert.equal(at(back, 6, 80), "2", "the field record outlives the town");
  // The other open field (same size, its own layout): shown as itself, not held as the way out of the first.
  word(ram, MAP_INDEX, 1);
  ram.fill(7, LAYOUT_FG, LAYOUT_FG + 0x1000);
  assert.equal(book.observe(ram).map, 1);
});

test("a saved position loaded from the field into another map is not a place entered", () => {
  const book = new AreaBook();
  const ram = fieldRam();
  book.observe(ram);
  // Straight to a loaded town, with no snapshot of the game leaving the field.
  word(ram, MAP_INDEX, 29);
  ram[SIZE_FG] = 31;
  ram[SIZE_FG + 1] = 15;
  ram[SIZE_BG] = 31;
  ram[SIZE_BG + 1] = 15;
  assert.equal(book.observe(ram).field, false);
  const back = book.observe(fieldRam());
  assert.deepEqual(back.places, []);
});

test("the field is a window of fixed cells on the party, and a way in is gold", () => {
  const book = new AreaBook();
  const v = book.observe(fieldRam());
  const fit = { width: 460, height: 460, minCell: 2, maxCell: 10 };
  const { box, cell } = areaLayout(v, fit);
  assert.equal(cell, Math.floor(460 / FIELD_VIEW));
  // The party at (2, 3), near the field's top left corner: the window is held at the edge.
  assert.deepEqual(box, { x0: 0, y0: 0, w: Math.floor(460 / cell), h: Math.floor(460 / cell) });
  const whole = areaLayout({ ...v, cells: "1".repeat(256 * 256) }, fit);
  assert.deepEqual(whole, { box, cell }, "seeing the whole field changes neither the window nor the cell");
  const px = areaPixels(v, box);
  const k = (2 * box.w + 10) * 4;
  assert.deepEqual(Array.from(px.slice(k, k + 3)), AREA_COLOURS[3]);
  assert.equal(areaTitle(v, mapName), "Motavia field");
  assert.equal(areaTitle({ ...v, places: [{ x: 1, y: 1, to: 29 }] }, mapName), "Motavia field, 1 place entered");
});

/** A field of 256 x 256 cells with only the cells in `seen` (x, y pairs) seen, the party at (px, py). */
function field(seen: [number, number][], px: number, py: number): AreaView {
  const c = new Array<string>(256 * 256).fill("0");
  for (const [x, y] of seen) c[y * 256 + x] = "1";
  return {
    on: true,
    map: 0,
    width: 256,
    height: 256,
    cells: c.join(""),
    party: { x: px, y: py, facing: 0 },
    field: true,
    cellPixels: 16,
    places: [],
  };
}

/** Where the party's cell is drawn, in pixels from the canvas's top left. */
function partyPixel(v: AreaView, plan: { box: { x0: number; y0: number }; cell: number }): { x: number; y: number } {
  return { x: (v.party!.x - plan.box.x0) * plan.cell, y: (v.party!.y - plan.box.y0) * plan.cell };
}

test("on the field, more seen never moves or rescales the map; the window follows the party", () => {
  const fit = { width: 1200, height: 600, minCell: 2, maxCell: 48 };
  const before = field([[100, 100]], 100, 100);
  const after = field(
    [
      [100, 100],
      [101, 100],
      [140, 90],
      [20, 200],
      [255, 255],
    ],
    100,
    100,
  );
  const a = areaLayout(before, fit);
  const b = areaLayout(after, fit);
  assert.deepEqual(a, b);
  assert.equal(a.cell, Math.floor(600 / FIELD_VIEW));
  assert.deepEqual(partyPixel(before, a), partyPixel(after, b));
  // In the middle of the field the party is drawn in the middle of the window, wherever it walks.
  const moved = field([[100, 100]], 104, 98);
  const m = areaLayout(moved, fit);
  assert.equal(m.cell, a.cell);
  assert.deepEqual({ w: m.box.w, h: m.box.h }, { w: a.box.w, h: a.box.h });
  assert.deepEqual(partyPixel(moved, m), partyPixel(before, a));
  // At the field's edge the window stops and the party moves across it instead.
  const edge = areaLayout(field([], 250, 3), fit);
  assert.equal(edge.box.x0 + edge.box.w, 256);
  assert.equal(edge.box.y0, 0);
});

/** A floor of w x h cells with only the cells in `seen` (x, y pairs) seen, the party at (px, py). */
function floor(w: number, h: number, seen: [number, number][], px: number, py: number): AreaView {
  const c = new Array<string>(w * h).fill("0");
  for (const [x, y] of seen) c[y * w + x] = "1";
  return {
    on: true,
    map: 7,
    width: w,
    height: h,
    cells: c.join(""),
    party: { x: px, y: py, facing: 0 },
    field: false,
    cellPixels: 8,
    places: [],
  };
}

test("the single map row leaves more room than the old header even before it wrapped", () => {
  const mm = 14.02 * 0.58;
  const size = { width: 1280 - 6 * mm, height: 960 - (6 + 9.5) * mm, mm };
  const fit = mapFit(size);
  assert.equal(fit.width, size.width);
  assert.ok(fit.height > size.height - 11 * mm);
  assert.equal(fit.height, size.height - 9 * mm);
  assert.match(STYLE, /\.ps4-head \{[^}]*height: calc\(var\(--mm\) \* 9\)/);
});

test("a floor is drawn whole at one scale from the first step, and more seen changes nothing", () => {
  // A panel of 1280 x 960 pixels with a unit of 13.9, larger than the page's own on the Duo (8.13).
  const mm = Math.min(1280 / 91, 960 / 69);
  const fit = mapFit({ width: 1280 - 6 * mm, height: 960 - 6 * mm - 12 * mm, mm });
  const first = floor(128, 64, [[10, 10]], 10, 10);
  const later = floor(
    128,
    64,
    [
      [10, 10],
      [11, 10],
      [60, 30],
      [127, 63],
    ],
    10,
    10,
  );
  const a = areaLayout(first, fit);
  const b = areaLayout(later, fit);
  assert.deepEqual(a.box, { x0: 0, y0: 0, w: 128, h: 64 }, "the whole floor, not the part seen");
  assert.deepEqual(a, b);
  assert.equal(a.cell, Math.min(Math.floor(fit.width / 128), Math.floor(fit.height / 64)));
  assert.deepEqual(partyPixel(first, a), partyPixel(later, b), "the party stays where it was");
  const walked = floor(
    128,
    64,
    [
      [10, 10],
      [12, 10],
    ],
    12,
    10,
  );
  const w = areaLayout(walked, fit);
  assert.deepEqual(w.box, a.box);
  assert.deepEqual(partyPixel(walked, w), { x: 12 * a.cell, y: 10 * a.cell }, "the party's arrow at its true cell");
  // A zoom the player chose stays when more is seen.
  const zoom = stepZoom(first, fit, null, true)!;
  assert.equal(areaPlan(first, fit, zoom).zoomed, true);
  assert.equal(areaPlan(later, fit, zoom).zoomed, true);
  assert.deepEqual(areaPlan(later, fit, zoom).box, areaPlan(first, fit, zoom).box);
});

test("a floor too big for the smallest cell scrolls with the party and keeps its scale", () => {
  // The narrow column beside the game on the PC.
  const fit = mapFit({ width: 300, height: 400, mm: 3.6 });
  const v = floor(256, 256, [[30, 30]], 30, 30);
  const a = areaLayout(v, fit);
  assert.equal(a.cell, fit.minCell);
  assert.deepEqual({ w: a.box.w, h: a.box.h }, { w: Math.floor(300 / fit.minCell), h: Math.floor((400 - 3.6 * 11) / fit.minCell) });
  const seenMore = areaLayout(
    floor(
      256,
      256,
      [
        [30, 30],
        [200, 200],
        [255, 0],
      ],
      30,
      30,
    ),
    fit,
  );
  assert.deepEqual(seenMore, a, "more seen: the same window and cell");
  const moved = areaLayout(floor(256, 256, [[30, 30]], 128, 128), fit);
  assert.equal(moved.cell, a.cell, "the window moves; the scale does not");
  assert.deepEqual({ w: moved.box.w, h: moved.box.h }, { w: a.box.w, h: a.box.h });
  assert.ok(
    moved.box.x0 <= 128 && 128 < moved.box.x0 + moved.box.w && moved.box.y0 <= 128 && 128 < moved.box.y0 + moved.box.h,
    "the party is inside the window",
  );
  assert.equal(a.box.x0, 0, "near the corner the window is held at the map's edge");
});

/** A town of 60 x 40 cells, all seen, the party at (50, 5). */
function town(): AreaView {
  return {
    on: true,
    map: 3,
    width: 60,
    height: 40,
    cells: "1".repeat(60 * 40),
    party: { x: 50, y: 5, facing: 0 },
    field: false,
    cellPixels: 8,
    places: [],
  };
}

test("the Duo's map panel zooms by whole cells, follows the party, keeps inside the map, and pans", () => {
  const v = town();
  // The Duo's bottom screen at 150 per cent, 853 x 640 CSS pixels, less margins and tabs. The unit
  // is 9.33 here; the page's own there is 5.42.
  const mm = 14 / 1.5;
  const size = { width: 853 - 6 * mm, height: 640 - 6 * mm - 12 * mm, mm };
  const fit = mapFit(size);
  const whole = areaPlan(v, fit, null);
  assert.equal(whole.zoomed, false);
  assert.deepEqual(whole.box, { x0: 0, y0: 0, w: 60, h: 40 });
  const zin = stepZoom(v, fit, null, true)!;
  assert.equal(zin.cell, whole.cell * 2, "+ doubles the cell");
  const near = areaPlan(v, fit, zin);
  assert.equal(near.zoomed, true);
  assert.ok(near.box.w < 60 && near.box.w * near.cell <= fit.width && near.box.h * near.cell <= fit.height, "a window that fits the room");
  assert.equal(near.box.x0 + near.box.w, 60, "the party near the right edge: the window stops at the map's edge");
  assert.equal(near.box.y0, 0);
  // A drag moves the centre; a drag far past the edge is held at the edge.
  const moved = areaPlan(v, fit, { cell: zin.cell, centre: { x: 28, y: 20 } });
  assert.ok(Math.abs(moved.centre.x - 28) <= 1 && Math.abs(moved.centre.y - 20) <= 1);
  assert.equal(areaPlan(v, fit, { cell: zin.cell, centre: { x: -500, y: 20 } }).box.x0, 0);
  // - halves it, and at the fit it is the fit again.
  assert.equal(stepZoom(v, fit, zin, false), null);
  let z: ReturnType<typeof stepZoom> = null;
  for (let i = 0; i < 12; i++) z = stepZoom(v, fit, z, true);
  assert.equal(z!.cell, ZOOM_MAX_CELL, "+ stops at the largest cell");
  assert.equal(areaPlan(v, fit, { cell: 1, centre: null }).zoomed, false, "a zoom smaller than the fit is the fit");
});

test("a slow drag on a zoomed map adds up, and a drag past the edge comes straight back", () => {
  const v = town();
  const mm = 14 / 1.5;
  const fit = mapFit({ width: 853 - 6 * mm, height: 640 - 6 * mm - 12 * mm, mm });
  const zin = stepZoom(v, fit, null, true)!;
  const start = areaPlan(v, fit, { cell: zin.cell, centre: { x: 30, y: 20 } });
  assert.ok(start.zoomed && start.cell > 6, "each 3-pixel move is under half a cell");
  // Thirty moves of 3 pixels to the left: the map moves 90 pixels' worth of cells. Restarting from the
  // rounded window after each move would not move it at all.
  let drag: MapDrag = { x: 0, y: 0, centre: start.centre, cell: start.cell };
  let zoom: MapZoom = { cell: start.cell, centre: start.centre };
  for (let i = 1; i <= 30; i++) ({ zoom, drag } = dragStep(v, fit, drag, -3 * i, 0));
  const slow = areaPlan(v, fit, zoom);
  assert.ok(Math.abs(slow.centre.x - (start.centre.x + 90 / start.cell)) <= 1, `moved to ${slow.centre.x}`);
  assert.equal(slow.centre.y, start.centre.y);
  // Far past the left edge the window stops there; two cells back and it leaves the edge at once.
  drag = { x: 0, y: 0, centre: start.centre, cell: start.cell };
  ({ zoom, drag } = dragStep(v, fit, drag, 50 * start.cell, 0));
  assert.equal(areaPlan(v, fit, zoom).box.x0, 0);
  ({ zoom, drag } = dragStep(v, fit, drag, 48 * start.cell, 0));
  assert.equal(areaPlan(v, fit, zoom).box.x0, 2, "nothing owed for the drag past the edge");
});

test("the party card's bars and words", () => {
  assert.equal(barFill(9, 21), 43);
  assert.equal(barFill(5, 0), 0, "no technique points: an empty bar");
  assert.equal(barFill(30, 20), 100);
  assert.deepEqual(
    conditionWords({ name: "A", level: 1, hp: 0, hpMax: 9, tp: 0, tpMax: 0, poisoned: true, down: true, conditions: ["asleep"] }),
    ["down", "poisoned", "asleep"],
  );
  assert.deepEqual(AREA_COLOURS.length, 5, "a colour for seen ground not known to be open or blocked");
});

/** A chest object in slot `slot` of the object table, standing at (x, y) in pixels, with chest number `n`. */
function chest(ram: Uint8Array, slot: number, x: number, y: number, n: number): void {
  const o = 0xc000 + slot * 0x40;
  word(ram, o, CHEST_KIND);
  ram[o + 2] = 0x4c;
  word(ram, o + 0x30, x);
  word(ram, o + 0x34, y);
  ram[o + CHEST_FLAG_AT] = n;
}

test("chest flags are read top bit first, as the game's own test at $57638 reads them", () => {
  const ram = new Uint8Array(0x10000);
  ram[CHEST_FLAGS + 3] = 0x80;
  assert.equal(chestOpened(ram, 0x18), true, "number $18: byte 3, bit 7 (opened by buttons in map 21)");
  assert.equal(chestOpened(ram, 0x19), false);
  assert.equal(chestOpened(ram, 0x1f), false);
  ram[CHEST_FLAGS + 3] = 0x01;
  assert.equal(chestOpened(ram, 0x1f), true);
  chest(ram, 13, 640, 128, 0x1f);
  chest(ram, 14, 224, 304, 0x19);
  word(ram, 0xc000 + 15 * 0x40, 0x803c);
  ram[0xc000 + 15 * 0x40 + CHEST_FLAG_AT] = 0x1f;
  assert.deepEqual(
    chestsOf(ram),
    [
      { x: 640, y: 144, opened: true },
      { x: 224, y: 320, opened: false },
    ],
    "only chest objects, each at its foot, 16 pixels below its y as for the party",
  );
  ram[0xc000 + 14 * 0x40 + 2] |= 0x02;
  assert.equal(chestsOf(ram).length, 1, "a hidden object is not drawn");
});

test("a floor's chests show once their cell is seen, gold or grey, with a count of every chest in the title", () => {
  const book = new AreaBook();
  const ram = mapRam();
  chest(ram, 13, 200, 84, 0x18);
  chest(ram, 14, 480, 300, 0x19);
  const first = book.observe(ram);
  assert.deepEqual(first.chests, [{ x: 25, y: 12, opened: false }], "the far chest is not on screen yet");
  assert.deepEqual(first.chestCount, { opened: 0, total: 2 });
  assert.equal(areaTitle(first, mapName), "Tonoe Basement B1, Chests 0 / 2 opened");
  ram[CHEST_FLAGS + 3] = 0x80;
  word(ram, CAMERA_X_FG, 320);
  word(ram, CAMERA_Y_FG, 224);
  const later = book.observe(ram);
  assert.deepEqual(
    later.chests,
    [
      { x: 25, y: 12, opened: true },
      { x: 60, y: 39, opened: false },
    ],
    "a cell once seen stays seen, and the opened flag turns the first grey",
  );
  assert.equal(chestLine(later), "Chests 1 / 2 opened");
  word(ram, GAME_MODE, 8);
  word(ram, MAP_INDEX, 73);
  const loading = book.observe(ram);
  assert.equal(loading.chestCount, undefined, "while another map loads, the last map's chests are not shown on it");
  assert.equal(areaTitle(loading, mapName), "Tonoe Basement B2");
});

test("a white chest is a chest too, and a town room's chests read as a dungeon floor's do", () => {
  const ram = new Uint8Array(0x10000);
  // Map 71 (under Tonoe's warehouse): chest numbers $1F and $20, the first opened.
  chest(ram, 13, 160, 96, 0x1f);
  chest(ram, 14, 320, 96, 0x20);
  ram[CHEST_FLAGS + 3] = 0x01;
  // A white chest (kind $1D4 while live), as in the later plants and fortresses: chest number $26.
  chest(ram, 15, 64, 64, 0x26);
  word(ram, 0xc000 + 15 * 0x40, WHITE_CHEST_KIND);
  ram[CHEST_FLAGS + 4] = 0x02;
  assert.deepEqual(chestsOf(ram), [
    { x: 160, y: 112, opened: true },
    { x: 320, y: 112, opened: false },
    { x: 64, y: 80, opened: true },
  ]);
  word(ram, 0xc000 + 15 * 0x40, 0x01d4);
  assert.equal(chestsOf(ram).length, 2, "a white chest record not yet started (high bit clear) is not counted");
});

test("a map with no chests keeps the plain title", () => {
  const v: AreaView = {
    on: true,
    map: 16,
    width: 4,
    height: 4,
    cells: "1".repeat(16),
    party: null,
    field: false,
    cellPixels: 8,
    places: [],
    chests: [],
  };
  assert.equal(chestLine(v), "");
  assert.equal(areaTitle(v, mapName), "Piata");
});

test("experience to the next level reads as Next: with comma thousands, and a dash at the top level", () => {
  assert.equal(thousands(0), "0");
  assert.equal(thousands(999), "999");
  assert.equal(thousands(5200), "5,200");
  assert.equal(thousands(1000000), "1,000,000");
  assert.equal(nextText(5200), "Next: 5,200");
  assert.equal(nextText(1000000), "Next: 1,000,000");
  assert.equal(nextText(7), "Next: 7");
  assert.equal(nextText(null), "Next: -");
  const ram = new Uint8Array(0x10000);
  ram[PARTY] = 0;
  ram[PARTY + 1] = 0xff;
  member(ram, 0, [3], 99, 1, 1, 0, 0, 0);
  assert.equal(partyView(ram)[0].next, undefined, "without the ROM's table there is no next");
  const top: Parameters<typeof partyView>[1] = (_id, level) => (level >= 99 ? null : 5);
  assert.equal(partyView(ram, top)[0].next, null);
});

const rom = loadRom();
const devState = (name: string) => localPath(`runtime/dev/${name}.state`);
const skipFor = (name: string) =>
  !rom
    ? "no ROM: local/config.json or the ROM it names is absent"
    : existsSync(devState(name))
      ? false
      : `no saved position ${name} (local/runtime/dev)`;
const ramOf = (name: string) => (decodeState(new Uint8Array(readFileSync(devState(name)))) as { ram: Uint8Array }).ram;

// The field numbers are the NX of the game's own STATE screen.
for (const [name, expected] of [
  [
    "ps4map_field",
    [
      ["Alys", 7, 1185],
      ["Chaz", 3, 157],
      ["Hahn", 3, 182],
    ],
  ],
  [
    "ps4map_town",
    [
      ["Alys", 7, 1212],
      ["Chaz", 3, 184],
      ["Hahn", 2, 7],
    ],
  ],
] as const) {
  test(`the experience still needed matches the game's level table in ${name}`, { skip: skipFor(name) }, () => {
    const party = panelViews(rom)(ramOf(name)).party;
    assert.deepEqual(
      party.map((m) => [m.name, m.level, m.next]),
      expected,
    );
  });
}

test("the ROM's level table: no next level at 99, and each member's first row", { skip: rom ? false : "no ROM" }, () => {
  const next = nextLevelReader(rom)!;
  assert.ok(next, "the level-up routine is found in the ROM");
  assert.equal(next(0, 99, 9999999), null);
  assert.equal(next(0, 1, 0), 21, "Chaz needs 21 for level 2");
  assert.equal(next(0, 98, 0), 6689442);
  assert.equal(next(1, 6, 0), undefined, "Alys starts at level 7");
  assert.equal(next(0, 1, 50), 0, "never below 0");
  assert.equal(nextLevelReader(new Uint8Array(0x1000)), null);
});

test("on the Duo's bottom screen a five-member card's bars hold HP and TP of 999 / 999", () => {
  // 1280 x 960 pixels with a unit of 14.02, which leaves less room than the page's own 8.13:
  // margins of 3 units, 2 between columns, bar text of 4 with 1.2 of padding each side. "TP 136 /
  // 136" must fit.
  const mm = 14.02;
  const free = 1280 - 2 * 3 * mm - 2 * 2 * mm;
  const share = CARD_COLUMNS.reduce((a, b) => a + b, 0);
  // Digits are tabular, about 0.44 em measured in the browser; 0.5 em leaves room.
  const needed = (text: string) => text.length * 0.5 * 4 * mm + 2 * 1.2 * mm;
  assert.ok((free * CARD_COLUMNS[1]) / share >= needed("HP 999 / 999"), "the HP bar");
  assert.ok((free * CARD_COLUMNS[2]) / share >= needed("TP 999 / 999"), "the TP bar");
  assert.ok((free * CARD_COLUMNS[0]) / share >= 4 * 0.75 * 5.2 * mm * 1.2, "a four-letter name at 5.2 units");
  assert.match(STYLE, /grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1\.4fr\) minmax\(0, 1\.4fr\)/);
});
test("what was seen is kept, and a fresh start takes it back: floors, the open field and its places", () => {
  const kept: unknown[] = [];
  let clock = 0;
  const record = { kept: null as unknown, keep: (v: unknown) => kept.push(JSON.parse(JSON.stringify(v))), now: () => clock };
  const first = panelViews(null, record);
  const floor = first(mapRam()).area;
  assert.equal(kept.length, 1, "the first change is kept at once");
  clock += 5000;
  const field = first(fieldRam()).area;
  assert.ok(floor.cells.includes("1") && field.cells.includes("1"));
  assert.equal(kept.length, 2, "the next change, after a few seconds");
  clock += 1000;
  first(mapRam());
  first.flush();
  assert.equal(kept.length, 2, "nothing new, nothing written");
  // The app is closed and opened again: a new observer from the kept record, with the console showing nothing yet.
  const again = panelViews(null, { kept: kept[kept.length - 1], keep: () => {} });
  const blank = new Uint8Array(0x10000);
  assert.equal(again(blank).area.on, false, "no map is on yet");
  const floorBack = again(mapRam()).area;
  assert.equal(floorBack.cells, floor.cells);
  const fieldBack = again(fieldRam()).area;
  assert.equal(fieldBack.cells, field.cells);
  // Ground seen before the restart shows with the camera elsewhere: move the camera of the floor away.
  const moved = mapRam();
  word(moved, CAMERA_X_FG, 320);
  word(moved, CAMERA_Y_FG, 224);
  const fresh = new AreaBook().observe(moved);
  const restored = again(moved).area;
  assert.ok(
    [...restored.cells].filter((c) => c !== "0").length > [...fresh.cells].filter((c) => c !== "0").length,
    "the part seen before the restart is still seen",
  );
});

test("a kept record that is damaged or of another shape starts the map empty and does not throw", () => {
  for (const bad of [
    null,
    "x",
    7,
    [],
    { explored: 4 },
    { explored: "1", fields: { 0: { width: 2, height: 2, blocks: [9, 9], places: [] } } },
    { fields: { 0: { width: 99999, height: 1, blocks: [], places: [] } } },
  ]) {
    const book = new AreaBook();
    book.restore(bad);
    assert.equal(book.observe(new Uint8Array(0x10000)).on, false);
  }
});

test("changes are written at most every few seconds, and a close writes what is left", () => {
  let writes = 0;
  let clock = 0;
  const first = panelViews(null, { kept: null, keep: () => writes++, now: () => clock });
  const ram = mapRam();
  first(ram);
  assert.equal(writes, 1);
  word(ram, CAMERA_X_FG, 320);
  clock = 1000;
  first(ram);
  assert.equal(writes, 1, "too soon after the last write");
  first.flush();
  assert.equal(writes, 2, "the close keeps it");
  first.flush();
  assert.equal(writes, 2);
});

test("the page's observer keeps what was seen in the companion storage, whatever the map options, and closing writes it", async () => {
  const { PS4PanelObserver, KEPT_NAME } = await import("../artmap.ts");
  const mem = new Map<string, Uint8Array>();
  const store = {
    get: async (k: string) => mem.get(k) ?? null,
    set: async (k: string, b: Uint8Array) => void mem.set(k, b),
    keys: async () => [...mem.keys()],
  };
  const a = await PS4PanelObserver.open(null, store);
  a.act({ mapStyle: "art", unexplored: "shown" });
  a.take(1, mapRam(), []);
  a.close();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(mem.has(KEPT_NAME), "kept with Unexplored shown too");
  const b = await PS4PanelObserver.open(null, store);
  b.act({ unexplored: "hidden" });
  const moved = mapRam();
  word(moved, CAMERA_X_FG, 320);
  word(moved, CAMERA_Y_FG, 224);
  b.take(1, moved, []);
  const seen = (o: { views(): { area: { cells: string } } }) => [...o.views().area.cells].filter((c) => c !== "0").length;
  const fresh = await PS4PanelObserver.open(null, null);
  fresh.take(1, moved, []);
  assert.ok(seen(b) > seen(fresh), "ground seen before the app was closed still counts under Hidden");
});

test("the map says Loading while a map loads and while its place name shows, not in a scripted scene", () => {
  const ram = mapRam();
  const views = panelViews();
  word(ram, GAME_MODE, 8);
  assert.equal(views(ram).loading, true, "mode 8: the map is loading");
  word(ram, GAME_MODE, MODE_MAP);
  word(ram, MODE_ROUTINE, 0x1c);
  assert.equal(views(ram).loading, true, "the place-name window as the map comes up");
  word(ram, MODE_ROUTINE, 0x0c);
  assert.equal(views(ram).loading, undefined, "a scripted scene: no map in this scene");
  word(ram, MODE_ROUTINE, 0);
  assert.equal(views(ram).loading, undefined, "walking");
});
