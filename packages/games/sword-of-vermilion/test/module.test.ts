// Sword of Vermilion: the module is the catalogue line with three Tweaks and page panels; the views
// mark what the hero sees and read his figures from work RAM; and, with a local game file and saved
// states (skipped without them), the world read from the ROM, each Tweak's effect on the running
// game, and a game state made with a Tweak on running on in the plain ROM.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { patchFits, patchValid, patchesOverlap, writePatch } from "../../../machine/src/patch.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { swordOfVermilion } from "../../catalogue/games.ts";
import { GAMES, gameFor } from "../../index.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { Explored } from "../../shared/explored.ts";
import { SEEN_FILE, openCompanion, worldOf } from "../companion.ts";
import { CAVES_LIT, DOUBLE_BOTH, DOUBLE_EXP, DOUBLE_KIMS, FEWER_FIGHTS, HOUSE_RULES, NO_FIGHTS } from "../houserules.ts";
import { game } from "../module.ts";
import {
  CAVE_LIGHT,
  CAVE_ROOM,
  FACING,
  FIRST_PERSON,
  GAMEPLAY_STATE,
  IN_CAVE,
  MAP_REVEALED,
  OVERWORLD_MAP,
  POS_X,
  POS_Y,
  PROGRAM_STATE,
  SECTOR_X,
  SECTOR_Y,
  bcd,
  caveMap,
  markSeen,
  readMap,
  readParty,
} from "../panels.ts";
import { WORLD_H, WORLD_W, groundOf, unpack } from "../world.ts";
import type { World } from "../world.ts";
import { mapLine, mapPlan, partyRows } from "../companion/pagepanels.ts";

const found = findGames().find((g) => g.known.game.id === "sword-of-vermilion");
const states = localPath("states/sword-of-vermilion");
const haveStates = !!found && existsSync(join(states, "outside-wyclif.state"));

const ALL_PATCHES: RomPatch[] = [FEWER_FIGHTS, NO_FIGHTS, CAVES_LIT, DOUBLE_BOTH, DOUBLE_EXP, DOUBLE_KIMS];

test("the module is the catalogue line with three Tweaks and the Map and Party panels", () => {
  assert.equal(game.id, swordOfVermilion.id);
  assert.equal(game.title, swordOfVermilion.title);
  assert.equal(game.wideView, undefined);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["encounters", "caves-lit", "rewards"],
  );
  for (const p of ALL_PATCHES) assert.ok(patchValid(p, 0xa0000), p.id);
  // Patches of different Tweaks may be on together.
  for (const a of [FEWER_FIGHTS, NO_FIGHTS]) for (const b of [CAVES_LIT, DOUBLE_BOTH]) assert.equal(patchesOverlap(a, b), false);
  assert.equal(patchesOverlap(CAVES_LIT, DOUBLE_BOTH), false);
  const known = GAMES.find((g) => g.game === game)!;
  assert.deepEqual(
    known.pagePanels!.panels.map((p) => p.id),
    ["map", "party"],
  );
  assert.equal(known.pagePanels!.quick?.panel, "map");
});

test("a packed sector: literal squares and runs of n + 1", () => {
  const rom = new Uint8Array([0x01, 0x02, 0xff, 0x00, 0xfc, 0x00, 0x05]); // 2 + 128 + 125 + 1
  const s = unpack(rom, 0)!;
  assert.equal(s[0], 1);
  assert.equal(s[1], 2);
  assert.equal(s[254], 0);
  assert.equal(s[255], 5);
  assert.equal(unpack(new Uint8Array([0xff, 0x07]), 0), null); // 128 squares, then the ROM ends
  assert.equal(groundOf(0x80), "town");
  assert.equal(groundOf(0x1d), "cave");
  assert.equal(groundOf(0x9a), "cave");
  assert.equal(groundOf(0xff), "exit");
  assert.equal(bcd(0x00000200), 200);
  assert.equal(bcd(0x00999999), 999999);
});

/** A small made-up world: ground everywhere, one tree, a cave room with an exit. */
function fakeWorld(): World {
  const overworld = new Uint8Array(WORLD_W * WORLD_H);
  overworld[109 * WORLD_W + 9] = 1;
  const room = new Uint8Array(256).fill(5);
  room[12 * 16 + 7] = 0;
  room[13 * 16 + 7] = 0xff;
  return { overworld, caves: [room], items: ["Herbs"], spells: ["Aero"], equipment: ["Bronze Sword", "Iron Sword"] };
}

function playingRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  const put16 = (a: number, v: number) => {
    ram[a] = v >> 8;
    ram[a + 1] = v & 0xff;
  };
  put16(PROGRAM_STATE, 0x0f);
  put16(GAMEPLAY_STATE, 0x13);
  ram[FIRST_PERSON] = 0xff;
  put16(SECTOR_X, 0);
  put16(SECTOR_Y, 6);
  put16(POS_X, 8);
  put16(POS_Y, 13);
  put16(FACING, 4);
  return ram;
}

test("what the hero sees: 3 x 3 on the overworld, revealed sectors whole, a dark cave one square, a lit one 3 x 3", () => {
  const world = fakeWorld();
  const ram = playingRam();
  const seen = new Explored();
  assert.equal(markSeen(ram, seen), 9);
  assert.equal(markSeen(ram, seen), 0);
  let map = readMap(ram, world, seen);
  assert.equal(map.place, "overworld");
  assert.deepEqual(map.hero, { x: 8, y: 109, facing: "south" });
  assert.equal(map.rows[109].slice(7, 10), "..T");
  assert.equal(map.rows[107][8], " ");
  assert.equal(map.seen, 9);
  ram[MAP_REVEALED + 6 * 16 + 1] = 1; // sector (1, 6)
  map = readMap(ram, world, seen);
  assert.equal(map.revealed, 1);
  assert.equal(map.rows[96].slice(16, 32), ".".repeat(16));
  // A town: nothing new is seen, and the map shows the hero at the gate.
  ram[FIRST_PERSON] = 0;
  ram[GAMEPLAY_STATE + 1] = 2;
  assert.equal(markSeen(ram, seen), 0);
  assert.equal(readMap(ram, world, seen).place, "town");
  // A cave, dark then lit.
  ram[FIRST_PERSON] = 0xff;
  ram[IN_CAVE] = 0xff;
  ram[CAVE_ROOM + 1] = 0;
  ram[POS_Y + 1] = 12;
  ram[POS_X + 1] = 7;
  assert.equal(markSeen(ram, seen), 1);
  ram[CAVE_LIGHT] = 1;
  assert.equal(markSeen(ram, seen), 8);
  map = readMap(ram, world, seen);
  assert.equal(map.place, "cave");
  assert.equal(map.rows[13].slice(6, 9), "#X#");
  assert.equal(seen.count(caveMap(0)), 9);
  assert.equal(seen.count(OVERWORLD_MAP), 9);
  assert.ok(mapLine(map).includes("9 squares seen"));
});

test("the party: level from 0, BCD kims and experience, worn kit and lists by name", () => {
  const ram = playingRam();
  const put = (a: number, ...b: number[]) =>
    b.forEach((v, i) => {
      ram[a + i] = v;
    });
  put(0xc620, 0, 0, 0x01, 0x00); // 100 kims
  put(0xc624, 0, 0, 0, 0x14);
  put(0xc628, 0, 0, 0, 0x90);
  put(0xc62c, 0, 8, 0, 33);
  put(0xc640, 0, 0);
  put(0xc4d0, 0x04, 0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff);
  put(0xc482, 0, 2, 0x84, 0x00, 0x06, 0x01);
  put(0xc442, 0, 1, 0x00, 0x00);
  const p = readParty(ram, fakeWorld());
  assert.equal(p.level, 1);
  assert.equal(p.kims, 100);
  assert.equal(p.exp, 14);
  assert.equal(p.next, 90);
  assert.equal(p.sword, "Bronze Sword");
  assert.equal(p.shield, null);
  assert.deepEqual(p.items, ["Herbs"]);
  assert.deepEqual(p.equipment, [
    { name: "Bronze Sword", worn: true, cursed: false },
    { name: "Iron Sword", worn: false, cursed: true },
  ]);
  assert.equal(partyRows(p).find((r) => r[0] === "HP")![2], "bad");
});

test("the map's window: the whole map at the fit, a closer look kept inside the map", () => {
  const view = readMap(playingRam(), fakeWorld(), new Explored());
  assert.deepEqual(mapPlan(view, 512, 256, null), { cell: 2, centre: { x: 128, y: 64 }, zoomed: false });
  const close = mapPlan(view, 160, 160, { cell: 8, centre: null });
  assert.deepEqual(close.centre, { x: 10, y: 109.5 });
  assert.equal(mapPlan(view, 160, 160, { cell: 8, centre: { x: 0, y: 200 } }).centre.y, 118);
});

test("the kept record survives a new session, and a ROM without the tables gives no views", () => {
  const kept: Record<string, unknown> = {};
  const rom = found ? cartridgeImage(new Uint8Array(readFileSync(found.path))) : null;
  const logic = openCompanion({ rom: new Uint8Array(0x1000), kept, keep: (n, v) => (kept[n] = v) });
  assert.equal(logic.observe(playingRam()).on, false);
  if (!rom) return;
  const first = openCompanion({ rom, kept, keep: (n, v) => (kept[n] = v) });
  assert.equal(first.observe(playingRam()).map.seen, 9);
  assert.equal(typeof kept[SEEN_FILE], "string");
  const again = openCompanion({ rom, kept, keep: () => {} });
  assert.equal(again.observe(playingRam()).map.seen, 9);
});

test("a ROM in the library: recognised, every Tweak fits, and the world and names read", { skip: !found && "no ROM" }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  assert.equal(gameFor(rom).known.game, game);
  assert.deepEqual(readCartridge(rom, game.cartridge).save, { start: 0x200001, end: 0x203fff, lane: "odd", battery: true });
  for (const p of ALL_PATCHES) assert.ok(patchFits(rom, p), p.id);
  const world = worldOf(rom)!;
  assert.ok(world);
  assert.equal(world.items.length, 44);
  assert.equal(world.spells.length, 23);
  assert.equal(world.equipment.length, 57);
  assert.equal(world.overworld.filter((v) => v === 0xfe).length, 4 * 256);
  assert.equal(groundOf(world.overworld[108 * WORLD_W + 8]), "town"); // the first town's gate
  assert.equal(world.caves[0]![13 * 16 + 7], 0xff); // the first cave's way out
  assert.equal(world.caves.filter((c) => c).length, 44);
});

function machineAt(state: string, patches: RomPatch[] = []): Genesis {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  for (const p of patches) writePatch(rom, p, true);
  const m = new Genesis(rom, { render: false, sound: false, battery: true, cartridge: readCartridge(rom, game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(join(states, state)))) as never);
  return m;
}
const frames = (m: Genesis, n: number, button = "") => {
  for (let i = 0; i < n; i++) {
    m.setButtons(0, button ? buttonMask(button) : 0);
    m.runFrame();
  }
};
const word = (m: Genesis, a: number) => (m.ram[a & 0xffff] << 8) | m.ram[(a + 1) & 0xffff];
const long = (m: Genesis, a: number) => ((word(m, a) << 16) | word(m, a + 2)) >>> 0;

/** Steps forward and back on the overworld until a fight starts; the steps taken, or null after `most`. */
function stepsToFight(m: Genesis, most: number): number | null {
  for (let i = 0; i < most; i++) {
    if (word(m, GAMEPLAY_STATE) !== 0x13) return i;
    frames(m, 4, i % 8 < 4 ? "Up" : "Down");
    frames(m, 26);
  }
  return word(m, GAMEPLAY_STATE) !== 0x13 ? most : null;
}

test("Random fights: a fight within 21 steps on the plain ROM, none in 60 steps with None", {
  skip: !haveStates && "no ROM or states",
}, () => {
  const plain = stepsToFight(machineAt("outside-wyclif.state"), 21);
  assert.notEqual(plain, null);
  assert.equal(stepsToFight(machineAt("outside-wyclif.state", [NO_FIGHTS]), 60), null);
});

test("Caves always lit: the first cave is dark on the plain ROM and lit like the Lantern with the Tweak", {
  skip: !haveStates && "no ROM or states",
}, () => {
  for (const [patches, light, seen] of [
    [[], 0, 1],
    [[CAVES_LIT], 1, 9],
  ] as const) {
    const m = machineAt("cave-mouth.state", [...patches]);
    frames(m, 4, "Up");
    frames(m, 400);
    assert.equal(m.ram[IN_CAVE], 0xff);
    assert.equal(m.ram[CAVE_LIGHT], light);
    const world = worldOf(cartridgeImage(new Uint8Array(readFileSync(found!.path))))!;
    const record = new Explored();
    markSeen(m.ram, record);
    const map = readMap(m.ram, world, record);
    assert.equal(map.room, 0);
    assert.deepEqual(map.hero, { x: 7, y: 12, facing: "south" });
    assert.equal(map.seen, seen);
  }
});

test("Battle rewards: twice the kims and experience (or one of them), and the game runs on in the plain ROM", {
  skip: !haveStates && "no ROM or states",
}, () => {
  const gained = (patches: RomPatch[]) => {
    const m = machineAt("fight-last-blow.state", patches);
    const k = long(m, 0xc620);
    const e = long(m, 0xc624);
    frames(m, 10);
    return { m, kims: bcd(long(m, 0xc620)) - bcd(k), exp: bcd(long(m, 0xc624)) - bcd(e) };
  };
  const plain = gained([]);
  assert.deepEqual([plain.kims, plain.exp], [2, 2]);
  const both = gained([DOUBLE_BOTH]);
  assert.deepEqual([both.kims, both.exp], [4, 4]);
  const exp = gained([DOUBLE_EXP]);
  assert.deepEqual([exp.kims, exp.exp], [2, 4]);
  const kims = gained([DOUBLE_KIMS]);
  assert.deepEqual([kims.kims, kims.exp], [4, 2]);
  // The state the Tweak left, in the plain ROM: the game runs on. Left alone, the hero falls to the
  // other enemies and wakes in Wyclif's church with full HP, as in the real game.
  const after = machineAt("fight-last-blow.state");
  after.restore(both.m.snapshot());
  for (let i = 0; i < 300 && !(word(after, GAMEPLAY_STATE) >= 1 && word(after, GAMEPLAY_STATE) <= 6); i++) frames(after, 10);
  assert.equal(word(after, PROGRAM_STATE), 0x0f);
  assert.equal(word(after, GAMEPLAY_STATE), 3);
  assert.equal(word(after, 0xc62c), word(after, 0xc62e));
});
