// Shining in the Darkness: module takeover, pure automap/party/companion logic, route traces,
// and (when the cartridge and saved positions are present) live verification against saved states
// made by buttons only from power-on — including on-screen HP from the game's Plane A HUD.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { shiningDarkness } from "../../catalogue/games.ts";
import { CATALOGUE, GAMES } from "../../index.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { ROUTE_TO_CHEST, ROUTE_TO_CORRIDOR, ROUTE_TO_DOOR, traceSegments } from "../bot/reach.ts";
import { openCompanion, SETTINGS_FILE } from "../companion.ts";
import { game } from "../module.ts";
import { localPath } from "../../shared/localdata.ts";
import {
  DUNGEON_MODE,
  EXP_ADDR,
  FACING_ADDR,
  FLOOR_ADDR,
  FLOOR_NAMES,
  FLOOR_NUMBERS,
  GOLD_ADDR,
  GRID_SIZE,
  HP_ADDR,
  HP_MAX_ADDR,
  LEVEL_ADDR,
  MAP_RAM,
  MP_ADDR,
  MP_MAX_ADDR,
  NAME_ADDR,
  PARTY_FLAGS,
  POS_X_ADDR,
  POS_Y_ADDR,
  SCENE_MODE,
  STATUS_ADDR,
  VISITED_RAM,
  VISITED_STRIDE,
  classifyTile,
  countVisited,
  decodeName,
  formatFloorTitle,
  inDungeon,
  isVisited,
  readAutomap,
  readParty,
} from "../panels.ts";

const found = findGames().find((g) => g.known.game.id === "shining-in-the-darkness");
const stateCandidates = [localPath("states/shining-in-the-darkness")];
const stateDir = stateCandidates.find((d) => existsSync(join(d, "labyrinth-1-entrance.state"))) ?? null;

const put16 = (r: Uint8Array, at: number, v: number) => {
  r[at] = (v >> 8) & 0xff;
  r[at + 1] = v & 0xff;
};
const put32 = (r: Uint8Array, at: number, v: number) => {
  r[at] = (v >>> 24) & 0xff;
  r[at + 1] = (v >>> 16) & 0xff;
  r[at + 2] = (v >>> 8) & 0xff;
  r[at + 3] = v & 0xff;
};
const markVisited = (r: Uint8Array, floor: number, x: number, y: number) => {
  const at = VISITED_RAM + floor * VISITED_STRIDE + (y - 1) * 4;
  const cur = ((r[at] << 24) | (r[at + 1] << 16) | (r[at + 2] << 8) | r[at + 3]) >>> 0;
  put32(r, at, (cur | (1 << (31 - x))) >>> 0);
};
const encodeName = (s: string): number[] =>
  [...s].map((ch) => {
    const c = ch.charCodeAt(0);
    if (c >= 0x30 && c <= 0x39) return 0x01 + (c - 0x30);
    if (c >= 0x61 && c <= 0x7a) return 0x0b + (c - 0x61);
    if (c >= 0x41 && c <= 0x5a) return 0x25 + (c - 0x41);
    return 0x3f;
  });

/** Decodes a span of tile indices on Plane A ($E000, 64 columns wide) using the game's font table. */
function readPlaneAText(vram: Uint8Array, row: number, colStart: number, count: number): string {
  const planeA = 0xe000;
  let out = "";
  for (let i = 0; i < count; i++) {
    const at = planeA + (row * 32 + colStart + i) * 2;
    const tile = ((vram[at] << 8) | vram[at + 1]) & 0x7ff;
    if (tile === 0) out += " ";
    else if (tile >= 0x01 && tile <= 0x0a) out += String.fromCharCode(0x30 + (tile - 0x01));
    else if (tile >= 0x0b && tile <= 0x24) out += String.fromCharCode(0x61 + (tile - 0x0b));
    else if (tile >= 0x25 && tile <= 0x3e) out += String.fromCharCode(0x41 + (tile - 0x25));
  }
  return out;
}

function syntheticDungeon(): Uint8Array {
  const r = new Uint8Array(0x10000);
  put16(r, SCENE_MODE, DUNGEON_MODE);
  r[FLOOR_ADDR] = 0;
  r[POS_X_ADDR] = 16;
  r[POS_Y_ADDR] = 30;
  r[FACING_ADDR] = 0;
  r.fill(0xc0, MAP_RAM, MAP_RAM + GRID_SIZE * GRID_SIZE);
  r[MAP_RAM + 30 * GRID_SIZE + 16] = 0x21;
  r[MAP_RAM + 29 * GRID_SIZE + 16] = 0x00;
  r[MAP_RAM + 31 * GRID_SIZE + 16] = 0x81; // Floor 0 exit (opened at $F852)
  r[MAP_RAM + 28 * GRID_SIZE + 22] = 0x81; // locked bronze door (Dwarf's Key)
  r[MAP_RAM + 12 * GRID_SIZE + 8] = 0x82; // locked Rune Key door
  r[MAP_RAM + 26 * GRID_SIZE + 28] = 0x85;
  r[MAP_RAM + 30 * GRID_SIZE + 4] = 0x86;
  markVisited(r, 0, 16, 30);

  // Party: Hero active, Milo and Pyra pre-seeded with max HP/MP but not yet joined ($FF1600 = 0).
  r[PARTY_FLAGS] = 0;
  put32(r, GOLD_ADDR, 200);
  put16(r, LEVEL_ADDR, 1);
  put16(r, HP_ADDR, 24);
  put16(r, HP_MAX_ADDR, 24);
  put16(r, MP_ADDR, 0);
  put16(r, MP_MAX_ADDR, 0);
  put32(r, EXP_ADDR, 0);
  r.set(encodeName("HIRO"), NAME_ADDR);

  put16(r, LEVEL_ADDR + 2, 1);
  put16(r, HP_ADDR + 2, 0);
  put16(r, HP_MAX_ADDR + 2, 20);
  put16(r, MP_ADDR + 2, 7);
  put16(r, MP_MAX_ADDR + 2, 7);
  r.set(encodeName("Milo"), NAME_ADDR + 5);

  put16(r, LEVEL_ADDR + 4, 1);
  put16(r, HP_ADDR + 4, 0);
  put16(r, HP_MAX_ADDR + 4, 16);
  put16(r, MP_ADDR + 4, 10);
  put16(r, MP_MAX_ADDR + 4, 10);
  r.set(encodeName("Pyra"), NAME_ADDR + 10);

  return r;
}

test("module takes over the catalogue line with host and pagePanels", () => {
  assert.equal(game.id, shiningDarkness.id);
  assert.equal(game.title, shiningDarkness.title);
  const known = GAMES.find((g) => g.game.id === "shining-in-the-darkness");
  assert.ok(known, "registered in GAMES");
  assert.equal(known.host, "packages/games/shining-in-the-darkness/host.ts");
  assert.ok(known.pagePanels, "exposes no-server pagePanels");
  assert.equal(
    CATALOGUE.some((g) => g.game.id === "shining-in-the-darkness"),
    false,
    "not duplicated in CATALOGUE",
  );
});

test("floor titles pair areas from the stair table at $6144 with level numbers from $CA96", () => {
  const titles = FLOOR_NAMES.map((name, i) => formatFloorTitle(name, FLOOR_NUMBERS[i]));
  assert.deepEqual(titles, [
    "Labyrinth, Level 1",
    "Labyrinth, Level 2",
    "Labyrinth, Level 3",
    "Labyrinth, Level 4",
    "Labyrinth, Level 5",
    "Cave of Wisdom, Level 1",
    "Cave of Wisdom, Level 2",
    "Cave, Level 3",
    "Cave of Truth, Level 1",
    "Cave of Strength, Level 1",
    "Cave of Strength / Courage, Level 2",
    "Cave of Courage, Level 1",
    "Cave, Level 2",
  ]);
});

test("decodeName and classifyTile handle the game's encodings", () => {
  const buf = new Uint8Array([0x2c, 0x2d, 0x36, 0x33, 0x00, 0x31, 0x13, 0x16, 0x19, 0x00]);
  assert.equal(decodeName(buf, 0), "HIRO");
  assert.equal(decodeName(buf, 5), "Milo");

  assert.equal(classifyTile(0xc0, false), "#");
  assert.equal(classifyTile(0xd3, false), "#");
  assert.equal(classifyTile(0x00, false), ".");
  assert.equal(classifyTile(0x21, true), ",");
  assert.equal(classifyTile(0x07, false), "p"); // hidden trap floor
  assert.equal(classifyTile(0x08, false), "p"); // open pit
  assert.equal(classifyTile(0x1e, false), "d"); // opened doorway
  assert.equal(classifyTile(0x1f, false), "d"); // opened cell gate
  assert.equal(classifyTile(0x81, false), "l"); // locked bronze door (Dwarf's Key)
  assert.equal(classifyTile(0x82, false), "l"); // locked Rune Key door
  assert.equal(classifyTile(0x83, false), "l"); // locked cell door (Cell Key)
  assert.equal(classifyTile(0x8b, false), "d"); // unlocked swinging door
  assert.equal(classifyTile(0x84, false), "u");
  assert.equal(classifyTile(0x85, false), "v");
  assert.equal(classifyTile(0x86, false), "c");
  assert.equal(classifyTile(0x8d, false), "o");
  assert.equal(classifyTile(0x8f, false), "f");
  assert.equal(classifyTile(0x92, false), "s");
});

test("route segments in bot/reach.ts end on the route's written coordinates", () => {
  const corridor = traceSegments(16, 30, ROUTE_TO_CORRIDOR);
  assert.deepEqual(corridor, { x: 21, y: 26, steps: 9 });
  const door = traceSegments(corridor.x, corridor.y, ROUTE_TO_DOOR);
  assert.deepEqual(door, { x: 23, y: 28, steps: 6 });
  const chest = traceSegments(16, 30, ROUTE_TO_CHEST);
  assert.deepEqual(chest, { x: 3, y: 30, steps: 33 });
});

test("readParty respects join flags ($FF1600) and decodes conditions", () => {
  const r = syntheticDungeon();
  const solo = readParty(r);
  assert.equal(solo.on, true);
  assert.equal(solo.gold, 200);
  assert.equal(solo.members.length, 1);
  assert.deepEqual(solo.members[0], {
    slot: 0,
    name: "HIRO",
    level: 1,
    hp: 24,
    hpMax: 24,
    mp: 0,
    mpMax: 0,
    exp: 0,
    condition: "Good",
  });

  // Join Milo (bit 0) and Pyra (bit 1), give HP and status flags.
  r[PARTY_FLAGS] = 3;
  put16(r, HP_ADDR + 2, 18);
  r[STATUS_ADDR + 4 + 1] = 1; // Milo poisoned
  put16(r, HP_ADDR + 4, 0); // Pyra dead
  r[STATUS_ADDR + 0] = 1; // Hero paralyzed
  r[STATUS_ADDR + 2] = 1; // Hero cursed

  const full = readParty(r);
  assert.equal(full.members.length, 3);
  assert.equal(full.members[0].condition, "Paralyzed, Cursed");
  assert.equal(full.members[1].name, "Milo");
  assert.equal(full.members[1].condition, "Poisoned");
  assert.equal(full.members[2].name, "Pyra");
  assert.equal(full.members[2].condition, "Dead");
});

test("readAutomap and openCompanion default to Unexplored Shown and toggle to Hidden", () => {
  const r = syntheticDungeon();
  assert.equal(inDungeon(r), true);
  assert.equal(isVisited(r, 0, 16, 30), true);
  assert.equal(isVisited(r, 0, 16, 29), false);
  assert.equal(countVisited(r, 0), 1);

  const kept: Record<string, unknown> = {};
  const logic = openCompanion({ rom: null, kept: {}, keep: (k, v) => (kept[k] = v) });
  const shown = logic.observe(r);
  assert.equal(shown.unexplored, "shown");
  assert.equal(shown.automap.on, true);
  assert.equal(shown.automap.floorName, "Labyrinth");
  assert.equal(shown.automap.floorNumber, 1);
  assert.equal(formatFloorTitle(shown.automap.floorName, shown.automap.floorNumber), "Labyrinth, Level 1");
  assert.equal(shown.automap.cells[30 * GRID_SIZE + 16], ",");
  assert.equal(shown.automap.cells[31 * GRID_SIZE + 16], "d", "Floor 0 exit (16,31) drawn as exit/open door");
  assert.equal(shown.automap.cells[28 * GRID_SIZE + 22], "l", "$81 bronze door drawn as locked door");
  assert.equal(shown.automap.cells[12 * GRID_SIZE + 8], "l", "$82 Rune Key door drawn as locked door");
  assert.equal(shown.automap.cells[30 * GRID_SIZE + 4], "c", "unvisited chest shown by default");

  logic.act?.({ unexplored: "hidden" });
  assert.deepEqual(kept[SETTINGS_FILE], { unexplored: "hidden" });
  const hidden = logic.observe(r);
  assert.equal(hidden.unexplored, "hidden");
  assert.equal(hidden.automap.cells[30 * GRID_SIZE + 16], ",", "visited party square visible");
  assert.equal(hidden.automap.cells[29 * GRID_SIZE + 16], ".", "orthogonal corridor ahead visible");
  assert.equal(hidden.automap.cells[30 * GRID_SIZE + 15], "#", "flanking wall visible");
  assert.equal(hidden.automap.cells[31 * GRID_SIZE + 16], "d", "entrance exit door behind visible");
  assert.equal(hidden.automap.cells[30 * GRID_SIZE + 4], " ", "distant unvisited chest hidden");

  // Leaving dungeon turns automap off while party stays visible.
  put16(r, SCENE_MODE, 0);
  const town = logic.observe(r);
  assert.equal(town.automap.on, false);
  assert.equal(town.party.on, true);
});

test("saved states confirm town, labyrinth walking, door kinds, on-screen HP HUD, rewind and Level 1 map", {
  skip: !found || !stateDir ? "ROM or saved states absent" : false,
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const cart = readCartridge(rom, game.cartridge);
  const version = versionRegister(resolveConsole(game.region?.(rom), cart.regions, undefined));
  const m = new Genesis(rom, { render: false, sound: false, battery: true, cartridge: cart, version });

  const load = (name: string) => m.restore(decodeState(new Uint8Array(readFileSync(join(stateDir!, name)))) as MachineState);
  const step = (n: number, btn?: string) => {
    const k = btn ? buttonMask(btn) : 0;
    for (let i = 0; i < n; i++) {
      m.setButtons(0, k);
      m.runFrame();
    }
  };
  const tap = (btn: string) => {
    step(10, btn);
    step(46);
  };

  // 1. Town state: automap off, Hero HIRO Lv 1 HP 24/24 Gold 200.
  load("town.state");
  assert.equal(inDungeon(m.ram), false);
  const townMap = readAutomap(m.ram);
  assert.equal(townMap.on, false);
  const townParty = readParty(m.ram);
  assert.equal(townParty.on, true);
  assert.equal(townParty.gold, 200);
  assert.equal(townParty.members.length, 1);
  assert.equal(townParty.members[0].name, "HIRO");
  assert.equal(townParty.members[0].level, 1);
  assert.equal(townParty.members[0].hp, 24);
  assert.equal(townParty.members[0].hpMax, 24);
  assert.equal(townParty.members[0].condition, "Good");

  // 2. Labyrinth Level 1 entrance: (16, 30) facing North, 1 visited square.
  load("labyrinth-1-entrance.state");
  const entranceSnap = m.snapshot();
  const entrance = readAutomap(m.ram);
  assert.equal(entrance.on, true);
  assert.equal(entrance.floor, 0);
  assert.equal(entrance.floorName, "Labyrinth");
  assert.equal(entrance.floorNumber, 1);
  assert.equal(formatFloorTitle(entrance.floorName, entrance.floorNumber), "Labyrinth, Level 1");
  assert.deepEqual(entrance.party, { x: 16, y: 30, facing: "N" });
  assert.equal(entrance.visitedCount, 1);

  // Compare live Floor 0 RAM against RPGClassics Labyrinth Level 1 map features.
  const cellAt = (v: typeof entrance, x: number, y: number) => v.cells[y * GRID_SIZE + x];
  assert.equal(cellAt(entrance, 16, 30), ",", "start square visited");
  assert.equal(cellAt(entrance, 16, 31), "d", "Labyrinth exit door south");
  assert.equal(cellAt(entrance, 15, 30), "#", "west wall at entrance");
  assert.equal(cellAt(entrance, 17, 30), "#", "east wall at entrance");
  assert.equal(cellAt(entrance, 16, 28), "#", "north wall blocking past (16,29)");
  assert.equal(cellAt(entrance, 22, 28), "l", "locked bronze door ($81) east wing");
  assert.equal(cellAt(entrance, 8, 12), "l", "locked Rune Key door ($82)");
  assert.equal(cellAt(entrance, 2, 1), "f", "northwest fountain");
  for (const [sx, sy] of [
    [6, 8],
    [28, 1],
    [18, 22],
    [28, 26],
  ]) {
    assert.equal(cellAt(entrance, sx, sy), "v", `stairs down at (${sx},${sy})`);
  }
  for (const [cx, cy] of [
    [10, 1],
    [23, 7],
    [14, 16],
    [30, 16],
    [18, 18],
    [24, 20],
    [26, 20],
    [28, 20],
    [14, 21],
    [4, 22],
    [8, 28],
    [4, 30],
  ]) {
    assert.equal(cellAt(entrance, cx, cy), "c", `closed chest at (${cx},${cy})`);
  }

  // Turning South at (16, 30) triggers the exit check at $F852, which opens (16, 31) ($81 -> $1E) without a key.
  tap("Right");
  tap("Right");
  step(150);
  assert.equal(m.ram[MAP_RAM + 31 * GRID_SIZE + 16], 0x1e, "the exit check at $F852 opens Labyrinth exit (16,31) on South turn");

  // Restore entrance, step forward by button, bump north wall, turn East, then rewind to entrance.
  m.restore(entranceSnap);
  tap("Up");
  const afterStep = readAutomap(m.ram);
  assert.deepEqual(afterStep.party, { x: 16, y: 29, facing: "N" });
  assert.equal(afterStep.visitedCount, 2);
  tap("Up");
  assert.deepEqual(readAutomap(m.ram).party, { x: 16, y: 29, facing: "N" }, "north wall at (16,28) blocks step");
  tap("Right");
  assert.deepEqual(readAutomap(m.ram).party, { x: 16, y: 29, facing: "E" });
  m.restore(entranceSnap);
  assert.equal(readAutomap(m.ram).visitedCount, 1, "visited bitmap follows rewind/state restore");

  // 3. Corridor state: (21, 26) facing East, 10 visited squares.
  load("labyrinth-1-corridor.state");
  const corridor = readAutomap(m.ram);
  assert.deepEqual(corridor.party, { x: 21, y: 26, facing: "E" });
  assert.equal(corridor.visitedCount, 10);

  // 4. Door state: (23, 28) facing West at locked bronze door ($81) at (22, 28); Up bumps and stays locked.
  load("labyrinth-1-door.state");
  const door = readAutomap(m.ram);
  assert.deepEqual(door.party, { x: 23, y: 28, facing: "W" });
  assert.equal(door.visitedCount, 16);
  assert.equal(cellAt(door, 22, 28), "l");
  tap("Up");
  assert.deepEqual(readAutomap(m.ram).party, { x: 23, y: 28, facing: "W" }, "$81 bronze door blocks walking");
  assert.equal(m.ram[MAP_RAM + 28 * GRID_SIZE + 22], 0x81, "$81 stays locked without Dwarf's Key");

  // 5. Chest state: (3, 30) facing East, 34 visited squares, chest (4, 30) flipped to opened ('o').
  load("labyrinth-1-chest.state");
  const chest = readAutomap(m.ram);
  assert.deepEqual(chest.party, { x: 3, y: 30, facing: "E" });
  assert.equal(chest.visitedCount, 34);
  assert.equal(cellAt(chest, 4, 30), "o");

  // 6. Compare readParty() HP and name against the game's own on-screen Plane A status window
  //    (opened by pressing C in the labyrinth) on three positions. HP differs from one remake of
  //    the positions to the next (battles are random), so the screen is compared with readParty() only.
  for (const file of ["labyrinth-1-entrance.state", "labyrinth-1-corridor.state", "labyrinth-1-chest.state"]) {
    load(file);
    const ramParty = readParty(m.ram).members[0];
    step(10, "C");
    step(30);
    const screenName = readPlaneAText(m.vdp.vram, 1, 4, 4).trim();
    const screenHpLabel = readPlaneAText(m.vdp.vram, 2, 3, 2);
    const screenHp = Number(readPlaneAText(m.vdp.vram, 2, 6, 3).trim());
    assert.equal(screenName, ramParty.name, `${file}: on-screen name matches RAM`);
    assert.equal(screenHpLabel, "HP", `${file}: on-screen HP label present on Plane A`);
    assert.equal(screenHp, ramParty.hp, `${file}: on-screen HP matches readParty()`);
  }

  // 7. Nothing stale after a load: the panels' views follow each loaded position, dungeon to town and back.
  const logic = openCompanion({ rom: null, kept: {}, keep: () => {} });
  load("labyrinth-1-chest.state");
  assert.equal(logic.observe(m.ram).automap.visitedCount, 34);
  load("town.state");
  const inTown = logic.observe(m.ram);
  assert.equal(inTown.automap.on, false, "map goes off when a town position is loaded");
  assert.equal(inTown.party.gold, 200, "party shows the loaded position's gold");
  load("labyrinth-1-corridor.state");
  assert.equal(logic.observe(m.ram).automap.visitedCount, 10);
});
