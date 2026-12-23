// The dungeon map records only the blocks the picture has shown, and only on a dungeon floor.

import { test } from "node:test";
import assert from "node:assert/strict";
import { FloorBook, isDungeon } from "../dungeon.ts";
import { GAME_MODE, MAP_HEIGHT, MAP_INDEX, MAP_WIDTH, MODE_MAP } from "../wideview.ts";

const LAYOUT_A = 0xa800;

function word(ram: Uint8Array, at: number, value: number): void {
  ram[at] = (value >> 8) & 0xff;
  ram[at + 1] = value & 0xff;
}

function ramOf(map: number): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[GAME_MODE] = MODE_MAP;
  word(ram, MAP_INDEX, map);
  word(ram, MAP_WIDTH, 10 * 32);
  word(ram, MAP_HEIGHT, 8 * 32);
  for (let i = 0; i < 80; i++) ram[LAYOUT_A + i] = i < 10 ? 1 : 2;
  word(ram, 0xe400, 0x14);
  word(ram, 0xe400 + 0x0a, 16);
  word(ram, 0xe400 + 0x0e, 16);
  word(ram, 0xe400 + 0x2a, 9);
  word(ram, 0xe440, 0x39);
  word(ram, 0xe440 + 0x0a, 80);
  word(ram, 0xe440 + 0x0e, 16);
  return ram;
}

test("a town is not a dungeon floor, and the first dungeon is", () => {
  assert.equal(isDungeon(0), false);
  assert.equal(isDungeon(4), false);
  assert.equal(isDungeon(0x17), true);
});

test("seen blocks fill in, a chest stays, and leaving the floor marks a stair", () => {
  const book = new FloorBook();
  const ram = ramOf(0x17);
  const first = book.observe(ram);
  assert.equal(first.on, true);
  assert.equal(first.cells[0], "1", "the block under the party is floor");
  assert.equal(first.cells[1], "1", "the same floor byte elsewhere in the picture");
  assert.ok(first.cells.includes("2"), "a different byte in the picture is a wall");
  assert.equal(first.cells.length, 80);
  assert.deepEqual(first.party, { x: 0, y: 0, facing: 9 });
  assert.deepEqual(first.chests, [[2, 0]]);
  word(ram, 0xf71e, 32 * 6);
  const later = book.observe(ram);
  assert.equal(later.chests.length, 1, "the chest stays after it leaves the picture");
  assert.equal(later.cells[70], "0", "a block the picture has not reached stays unseen");
  word(ram, MAP_INDEX, 0x18);
  const next = book.observe(ram);
  assert.equal(next.map, 0x18);
  const back = book.observe(ramOf(0x17));
  assert.deepEqual(back.stairs, [[0, 0]]);
});

test("a town draws nothing", () => {
  const book = new FloorBook();
  assert.equal(book.observe(ramOf(4)).on, false);
});

test("a battle keeps the floor shown; a town between floors, or a jump in time, marks no stair", () => {
  const book = new FloorBook();
  const ram = ramOf(0x17);
  assert.equal(book.observe(ram, 100).on, true);
  ram[GAME_MODE] = 0x14;
  const battle = book.observe(ram, 110);
  assert.equal(battle.on, true, "the battle keeps the map");
  assert.equal(battle.map, 0x17);
  ram[GAME_MODE] = MODE_MAP;
  // An escape to a town, then another dungeon: no stair on the floor left.
  book.observe(ramOf(4), 120);
  book.observe(ramOf(0x20), 130);
  assert.deepEqual(book.observe(ramOf(0x17), 140).stairs, [], "no stair from the escape");
  // A saved state of another floor, loaded: no stair either (a step back in frames).
  assert.deepEqual(book.observe(ramOf(0x18), 50).stairs, []);
  assert.deepEqual(book.observe(ramOf(0x17), 60).stairs, [], "no stair from the jump");
});

test("floors seen are kept and taken back by a fresh book, with chests and stairs", () => {
  const book = new FloorBook();
  const ram = ramOf(0x17);
  const first = book.observe(ram);
  word(ram, MAP_INDEX, 0x18);
  book.observe(ram);
  book.observe(ramOf(0x17));
  const kept = JSON.parse(JSON.stringify(book.keep()));
  const again = new FloorBook();
  again.restore(kept);
  const back = again.observe(ramOf(0x17));
  assert.equal(back.cells, first.cells);
  assert.deepEqual(back.chests, first.chests);
  assert.deepEqual(back.stairs, [[0, 0]]);
  const far = ramOf(0x17);
  word(far, 0xf71e, 32 * 6);
  assert.equal(again.observe(far).cells.length, first.cells.length);
  const edits = again.edits;
  again.restore({ floors: { 5: { width: 3, height: 3, seen: [1, 2], byte: [], floorBytes: [], chests: [], stairs: [] } } });
  assert.equal(again.observe(ramOf(5)).on, false, "a damaged floor is left out, never thrown");
  assert.ok(again.edits > edits);
});

test("in a town every block the top screen shows is seen, the wide view's margins too", () => {
  const ram = new Uint8Array(0x10000);
  ram[GAME_MODE] = MODE_MAP;
  word(ram, MAP_INDEX, 4);
  word(ram, MAP_WIDTH, 20 * 32);
  word(ram, MAP_HEIGHT, 10 * 32);
  word(ram, 0xf71e, 128);
  const seenRow = (view?: { left: number; top: number; width: number; height: number; pixelAspect: number }) => {
    const book = new FloorBook();
    book.observe(ram, undefined, view);
    return book.seenCells(4, 20, 10).slice(0, 20);
  };
  // The console's 320 pixels from x 128: blocks 4 to 13.
  assert.equal(seenRow(), "00004444444444000000");
  // A picture 424 wide starting 52 pixels left of the camera: blocks 2 to 15.
  assert.equal(seenRow({ left: 52, top: 0, width: 424, height: 224, pixelAspect: 1 }), "00444444444444440000");
});
