// MapCopy (map.ts) on an invented 64 KB work RAM: sizes, cameras, chunk words and the repeat
// beyond a layer's size. Every byte here is made up for the test.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BG_PLAIN,
  CAMERA_X_BG,
  CAMERA_X_FG,
  CAMERA_Y_BG,
  CAMERA_Y_FG,
  CHUNKS,
  GAME_MODE,
  LAYOUT_BG,
  LAYOUT_FG,
  MAP_INDEX,
  MapCopy,
  WorldTables,
  SIZE_BG,
  SIZE_FG,
  STEP_X_BG,
  STEP_X_FG,
  STEP_Y_BG,
  STEP_Y_FG,
} from "../map.ts";

const w16 = (ram: Uint8Array, at: number, v: number) => {
  ram[at] = (v >> 8) & 0xff;
  ram[at + 1] = v & 0xff;
};
const w32 = (ram: Uint8Array, at: number, v: number) => {
  w16(ram, at, (v >>> 16) & 0xffff);
  w16(ram, at + 2, v & 0xffff);
};

/** Writes word `k` (0-15, four cells a row) of chunk `chunk`. */
const chunkWord = (ram: Uint8Array, chunk: number, k: number, v: number) => w16(ram, CHUNKS + chunk * 32 + k * 2, v);

/** A foreground of 3 x 2 chunks and a background of 6 x 2 chunks. */
function smallMap(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[SIZE_FG] = 2;
  ram[SIZE_FG + 1] = 1;
  ram[SIZE_BG] = 5;
  ram[SIZE_BG + 1] = 1;
  return ram;
}

test("take reads the layer sizes, the cameras with their offsets, the mode and the map index", () => {
  const ram = smallMap();
  w32(ram, CAMERA_X_FG, 0x0123_8000);
  w32(ram, STEP_X_FG, 0x0005_0000);
  w32(ram, CAMERA_Y_FG, 0xfff0_0000); // -16
  w32(ram, STEP_Y_FG, 0x0002_ffff);
  w32(ram, CAMERA_X_BG, 0x0040_0000);
  w32(ram, STEP_X_BG, 0xffff_0000); // -1
  w32(ram, CAMERA_Y_BG, 0x0010_1234);
  w32(ram, STEP_Y_BG, 0x0000_0000);
  w16(ram, GAME_MODE, 12);
  w16(ram, MAP_INDEX, 0x0042);
  const copy = new MapCopy();
  copy.take(ram);
  const [fg, bg] = copy.layers;
  assert.equal(fg.columns, 3);
  assert.equal(fg.rows, 2);
  assert.equal(bg.columns, 6);
  assert.equal(bg.rows, 2);
  assert.equal(fg.cameraX, 0x128);
  assert.equal(fg.cameraY, -14);
  assert.equal(bg.cameraX, 0x3f);
  assert.equal(bg.cameraY, 0x10);
  assert.equal(copy.mode, 12);
  assert.equal(copy.map, 0x42);
  assert.equal(copy.valid, true);
});

test("tile takes the chunk from the layer's own layout and the word from the chunk, without bit 14", () => {
  const ram = smallMap();
  // Foreground row 1, column 2 (byte 1 * 3 + 2 = 5) is chunk 7; background row 1, column 2 (byte 1 * 6 + 2 = 8) is chunk 9.
  ram[LAYOUT_FG + 5] = 7;
  ram[LAYOUT_BG + 8] = 9;
  // Cell (1, 2) of a chunk is its word 2 * 4 + 1 = 9.
  chunkWord(ram, 7, 9, 0xc123);
  chunkWord(ram, 9, 9, 0xe5a7);
  chunkWord(ram, 7, 0, 0x4001);
  const copy = new MapCopy();
  copy.take(ram);
  assert.equal(copy.tile(0, 2 * 4 + 1, 1 * 4 + 2), 0x8123);
  assert.equal(copy.tile(1, 2 * 4 + 1, 1 * 4 + 2), 0xa5a7);
  assert.equal(copy.tile(0, 8, 4), 0x0001);
  // Other cells of the same chunk come from its other words.
  assert.equal(copy.tile(0, 2 * 4 + 2, 1 * 4 + 2), 0);
});

test("with the plain-background byte set only the background words lose their top three bits", () => {
  const ram = smallMap();
  ram[LAYOUT_FG + 5] = 7;
  ram[LAYOUT_BG + 8] = 9;
  chunkWord(ram, 7, 9, 0xe5a7);
  chunkWord(ram, 9, 9, 0xe5a7);
  ram[BG_PLAIN] = 1;
  const copy = new MapCopy();
  copy.take(ram);
  assert.equal(copy.layers[1].mask, 0x1fff);
  assert.equal(copy.layers[0].mask, 0xbfff);
  assert.equal(copy.tile(1, 9, 6), 0x05a7);
  assert.equal(copy.tile(0, 9, 6), 0xa5a7);
});

test("beyond its size a layer repeats, also for negative cells", () => {
  const ram = smallMap();
  for (let i = 0; i < 6; i++) ram[LAYOUT_FG + i] = i + 1;
  for (let i = 0; i < 12; i++) ram[LAYOUT_BG + i] = 20 + i;
  for (let c = 0; c < 32; c++) for (let k = 0; k < 16; k++) chunkWord(ram, c, k, c * 16 + k);
  const copy = new MapCopy();
  copy.take(ram);
  // Foreground: 12 x 8 cells; background: 24 x 8 cells.
  for (const [cx, cy] of [
    [9, 6],
    [0, 0],
    [11, 7],
    [5, 3],
  ]) {
    const fg = copy.tile(0, cx, cy);
    const bg = copy.tile(1, cx, cy);
    for (const [mx, my] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
      [-2, -3],
      [3, 2],
    ]) {
      assert.equal(copy.tile(0, cx + mx * 12, cy + my * 8), fg, `foreground (${cx}, ${cy}) moved by (${mx}, ${my}) layers`);
      assert.equal(copy.tile(1, cx + mx * 24, cy + my * 8), bg, `background (${cx}, ${cy}) moved by (${mx}, ${my}) layers`);
    }
  }
  // Cell (-3, -2) is cell 1 of chunk column 2, cell 2 of chunk row 1: chunk byte 5 (chunk 6), word 9.
  assert.equal(copy.tile(0, -3, -2), 6 * 16 + 9);
});

test("inside is true only on the foreground's own rectangle", () => {
  const ram = smallMap();
  const copy = new MapCopy();
  copy.take(ram);
  assert.equal(copy.inside(0, 0), true);
  assert.equal(copy.inside(11, 7), true);
  assert.equal(copy.inside(12, 0), false); // inside the wider background, outside the foreground
  assert.equal(copy.inside(0, 8), false);
  assert.equal(copy.inside(-1, 0), false);
  assert.equal(copy.inside(0, -1), false);
});

test("a copy is valid only when columns times rows fits 4,096 bytes in both layouts", () => {
  const ram = smallMap();
  const copy = new MapCopy();
  ram[SIZE_FG] = 0xff;
  ram[SIZE_FG + 1] = 0x0f; // 256 x 16 = 4,096
  copy.take(ram);
  assert.equal(copy.valid, true);
  ram[SIZE_FG + 1] = 0x10; // 256 x 17
  copy.take(ram);
  assert.equal(copy.valid, false);
  ram[SIZE_FG + 1] = 0x01;
  ram[SIZE_BG] = 0x40;
  ram[SIZE_BG + 1] = 0x40; // 65 x 65
  copy.take(ram);
  assert.equal(copy.valid, false);
});

test("a band that is not in the ROM is searched for once, not on every frame, and a band that is is still found", () => {
  // An invented ROM holding a 128 x 128 map at $1000 (each byte a function of row and column), and
  // a band of 32 rows (4,096 / 128) of it as the game keeps it, row r at row (r mod 32).
  const columns = 128;
  const rows = 128;
  const kept = 32;
  const base = 0x1000;
  const rom = new Uint8Array(0x20000);
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) rom[base + r * columns + c] = (r * 7 + c * 13 + ((r * c) >> 3)) & 0xff;
  const band = new Uint8Array(4096);
  const cameraRow = 40;
  for (let r = cameraRow - 8; r < cameraRow + 24; r++)
    band.set(rom.subarray(base + r * columns, base + (r + 1) * columns), (r % kept) * columns);
  const world = new WorldTables(rom);
  assert.equal(world.baseFor(0, band, columns, rows, kept, cameraRow), base);
  assert.equal(world.searches, 1);
  assert.equal(world.baseFor(0, band, columns, rows, kept, cameraRow), base);
  assert.equal(world.searches, 1); // the place found is checked, not searched for again

  // Something else in memory under the same map word (a battle or a scene uses it): not found.
  const other = new Uint8Array(4096).fill(0x5a);
  assert.equal(world.baseFor(0, other, columns, rows, kept, cameraRow), -1);
  const after = world.searches;
  for (let frame = 0; frame < 100; frame++) assert.equal(world.baseFor(0, other, columns, rows, kept, cameraRow), -1);
  assert.equal(world.searches, after); // the same bytes give the same answer without a search

  // A changed byte, a different camera row or the other layer is a new question.
  other[5] = 0x11;
  assert.equal(world.baseFor(0, other, columns, rows, kept, cameraRow), -1);
  assert.equal(world.searches, after + 1);
  assert.equal(world.baseFor(0, other, columns, rows, kept, cameraRow + 1), -1);
  assert.equal(world.searches, after + 2);
  assert.equal(world.baseFor(1, other, columns, rows, kept, cameraRow + 1), -1);
  assert.equal(world.searches, after + 3);

  // The real band back again: found at once.
  assert.equal(world.baseFor(0, band, columns, rows, kept, cameraRow), base);
});

test("a camera that passes a block edge before the game loads its new row keeps the place the band was found at", () => {
  // Same invented ROM and band as above (rows 32 to 63 in memory, camera at row 40).
  const columns = 128;
  const rows = 128;
  const kept = 32;
  const base = 0x1000;
  const rom = new Uint8Array(0x20000);
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) rom[base + r * columns + c] = (r * 7 + c * 13 + ((r * c) >> 3)) & 0xff;
  const band = new Uint8Array(4096);
  for (let r = 32; r < 64; r++) band.set(rom.subarray(base + r * columns, base + (r + 1) * columns), (r % kept) * columns);
  const world = new WorldTables(rom);
  assert.equal(world.baseFor(0, band, columns, rows, kept, 40), base);
  // Row 31 is now the camera's, but its slot still holds row 63, a band away: the same map.
  assert.equal(world.baseFor(0, band, columns, rows, kept, 31), base);
  assert.equal(world.searches, 1);
  // Something else in memory is still not this map.
  assert.equal(world.baseFor(0, new Uint8Array(4096).fill(0x5a), columns, rows, kept, 31), -1);
});
