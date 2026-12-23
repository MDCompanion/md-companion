// Beyond Oasis: the module keeps its six-button pad; the status, the room grid and the item names
// are read from made-up memory and a made-up ROM; the companion keeps the rooms seen and holds its
// views through the pause menu; and each of the six builds is taken for itself alone. The opening
// route by buttons on the player's own ROMs is in played.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { beyondOasis } from "../../catalogue/games.ts";
import { GAMES } from "../../index.ts";
import { BUILDS, buildOf } from "../builds.ts";
import { game } from "../module.ts";
import { openCompanion } from "../companion.ts";
import { statusLines } from "../companion/pagepanels.ts";
import { stamp } from "./builds.ts";
import {
  BOONS,
  CELL,
  COMPANION,
  GRID_A,
  HP,
  HP_MAX,
  KEYS,
  MISC,
  MODE,
  OBJECTS,
  OBJECT_BYTES,
  ROOM,
  SPIRITS_MET,
  SP,
  SP_MAX,
  STATE_A,
  STONES,
  WEAPONS,
  WEAPON_CHOSEN,
  X,
  Y,
  cellKind,
  inPlay,
  itemNames,
  readRoom,
  readStatus,
  roomLabel,
} from "../panels.ts";

const put = (r: Uint8Array, at: number, v: number) => ((r[at] = (v >> 8) & 0xff), (r[at + 1] = v & 0xff));
const names = Array.from({ length: 64 }, (_, i) => `N${i}`);

/** Made-up work RAM with Ali in room 0-1B, a 16 by 8 room of floor with a wall row and some water. */
function field(): Uint8Array {
  const r = new Uint8Array(0x10000);
  put(r, MODE, 0x0c);
  put(r, ROOM, 0x001b);
  put(r, OBJECTS, 2);
  put(r, OBJECTS + X, 80);
  put(r, OBJECTS + Y, 40);
  put(r, HP_MAX, 200);
  put(r, HP, 150);
  put(r, SP_MAX, 50);
  put(r, SP, 10);
  // The grid descriptor: base $FF4FAC, row shift 4 (16 cells a row); the room 16 by 8 cells.
  r.set([0x00, 0xff, 0x4f, 0xac], GRID_A);
  put(r, GRID_A + 8, 4);
  put(r, STATE_A + 0x20, 16);
  put(r, STATE_A + 0x22, 8);
  put(r, STATE_A, 0);
  put(r, STATE_A + 4, 8);
  for (let i = 0; i < 16 * 8; i++) r[0x4fac + i] = i < 16 ? 0x31 : i >= 16 * 7 ? 0x21 : 1;
  // One other in the room, in the fourth record.
  put(r, OBJECTS + 3 * OBJECT_BYTES, 0x32);
  put(r, OBJECTS + 3 * OBJECT_BYTES + X, 32);
  put(r, OBJECTS + 3 * OBJECT_BYTES + Y, 24);
  return r;
}

test("the module is the catalogue line with its six-button pad, registered with a host and page panels", () => {
  assert.equal(game.id, beyondOasis.id);
  assert.equal(game.title, beyondOasis.title);
  assert.equal(beyondOasis.sixButton, true, "the header asks for six buttons");
  assert.equal(game.sixButton, true);
  const known = GAMES.find((g) => g.game.id === "beyond-oasis")!;
  assert.equal(known.game, game);
  assert.equal(known.host, "packages/games/beyond-oasis/host.ts");
  assert.deepEqual(
    known.pagePanels!.panels.map((p) => p.id),
    ["map", "status", "items", "spirits"],
  );
});

test("the status is read from Ali's record and the inventory bytes", () => {
  const r = field();
  r.set([1, 0xff, 3, 12], WEAPONS);
  r[WEAPON_CHOSEN] = 1;
  r.set([0x20, 2, 0x21, 0], MISC);
  r[KEYS + 1] = 2;
  r[STONES] = 1;
  r[BOONS] = 0b0101;
  r[SPIRITS_MET] = 0b0011;
  put(r, COMPANION, 0x1a);
  const s = readStatus(r, names);
  assert.deepEqual([s.hp, s.hpMax, s.sp, s.spMax], [150, 200, 10, 50]);
  assert.equal(s.spirit, "Efreet");
  assert.deepEqual(s.met, ["Dytto", "Efreet"]);
  assert.deepEqual(s.stones, [1, 0, 0, 0]);
  assert.deepEqual(s.weapons, [
    { name: "N1", count: null, chosen: false },
    { name: "N3", count: 12, chosen: true },
  ]);
  assert.deepEqual(s.items, [
    { name: "N32", count: 2 },
    { name: "N33", count: null },
  ]);
  assert.deepEqual(s.keys, [{ name: "N14", count: 2 }]);
  assert.deepEqual(s.boons, ["N22", "N24"]);
  put(r, COMPANION, 0x16);
  assert.equal(readStatus(r, names).spirit, null, "the orb with no spirit");
  const lines = statusLines(s);
  assert.equal(lines.hp, "150 / 200");
  assert.equal(lines.weapons, "Weapons: N1, [N3 12] uses");
  assert.equal(lines.spirit, "Spirit: Efreet (met Dytto, Efreet)");
});

test("the room is read from the collision grid, with Ali, the others and the screen", () => {
  const r = field();
  assert.ok(inPlay(r));
  const room = readRoom(r)!;
  assert.equal(room.room, 0x1b);
  assert.equal(roomLabel(room.room), "0-1B");
  assert.deepEqual([room.width, room.height], [16, 8]);
  assert.equal(room.cells.slice(0, 16), String(CELL.wall).repeat(16));
  assert.equal(room.cells.slice(16, 32), String(CELL.floor).repeat(16));
  assert.equal(room.cells.slice(-16), String(CELL.water).repeat(16));
  assert.deepEqual(room.ali, { x: 10, y: 5 });
  assert.deepEqual(room.others, [{ x: 4, y: 3 }]);
  assert.deepEqual(room.view, { x: 0, y: 1, width: 40, height: 28 });
  assert.equal(readRoom(r, 30)!.view!.height, 30, "a build that draws 240 lines");
  assert.deepEqual([0, 1, 0x12, 0x2f, 0x31, 0x90].map(cellKind), [CELL.none, CELL.floor, CELL.object, CELL.water, CELL.wall, CELL.wall]);
  put(r, MODE, 0x10);
  assert.ok(!inPlay(r), "the title's mode");
});

test("item names come from 8-letter records in the ROM, and none from a ROM without them", () => {
  const NAMES = BUILDS[0].names[1];
  const rom = stamp(new Uint8Array(0x200000));
  for (let i = 0; i < 64; i++)
    rom.set(
      Array.from(`ITEM${String(i).padStart(2, "0")}  `, (c) => c.charCodeAt(0)),
      NAMES + i * 8,
    );
  const got = itemNames(rom);
  assert.equal(got.length, 64);
  assert.equal(got[5], "ITEM05");
  rom[NAMES + 3] = 0;
  assert.deepEqual(itemNames(rom), []);
  rom[NAMES + 3] = 0x4d;
  assert.equal(itemNames(rom).length, 64);
  rom[BUILDS[0].names[0] + 3] ^= 2;
  assert.deepEqual(itemNames(rom), [], "a ROM whose code reads its names elsewhere");
  assert.deepEqual(itemNames(null), []);
  assert.equal(readStatus(Object.assign(field(), {}), [])?.weapons.length, 0);
});

test("the companion keeps the rooms seen and holds its views through the pause menu", () => {
  const kept: Record<string, unknown> = { "visited.json": [0x0102] };
  const logic = openCompanion({ rom: null, kept, keep: (name, value) => (kept[name] = JSON.parse(JSON.stringify(value))) });
  const r = field();
  const v = logic.observe(r);
  assert.ok(v.on);
  assert.deepEqual(v.visited, [0x0102, 0x001b]);
  assert.deepEqual(kept["visited.json"], [0x0102, 0x001b]);
  put(r, OBJECTS, 0); // the pause menu clears Ali's kind for a moment
  assert.equal(logic.observe(r), v);
  put(r, ROOM, 0x0001);
  assert.equal(logic.observe(r).on, false, "another room: off until Ali is back");
});

test("each build is taken for itself alone, and one changed byte of what it is known by for none", () => {
  for (const build of BUILDS) {
    const rom = stamp(new Uint8Array(0x200000), build);
    assert.equal(buildOf(rom), build, build.version);
    rom[build.sprites] ^= 1;
    assert.equal(buildOf(rom), null, build.version);
  }
  assert.equal(buildOf(null), null);
  assert.equal(buildOf(new Uint8Array(0x400)), null);
});
