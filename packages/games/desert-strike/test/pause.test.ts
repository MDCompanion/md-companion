// What the Strike games' own pause screen shows, read live for the panels (pause.ts), against the
// pause screen itself: with a ROM in the library (found by library.ts, skipped without it) a flight is
// reached by buttons from power-on, the helicopter is flown by buttons to the nearest gun, takes
// its fire and destroys it with rockets; then the game is paused by its own button and the figures
// it prints (read from the plane the pause screen draws its letters on) are compared with what the
// panels showed on the frame before. Nothing is written to the game's memory.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { decodeArtMap } from "../../shared/artmap.ts";
import { ART_CELL, artKey, buildLevelArt } from "../artlevel.ts";
import { setTiles } from "../level.ts";
import { DESERT_OBJECTS, readMapList, readStructures, readThings } from "../objects.ts";
import { DESERT_STATUS, ART_EVERY_MS, markKey, readHelicopter, strikeViews } from "../panels.ts";
import type { LevelView, StatusView } from "../panels.ts";
import { DESERT_LEVEL } from "../module.ts";
import { DESERT_PAUSE, lowLevels, readEntryPage, readMissionStates, readOrder, taggedEntry } from "../pause.ts";
import type { StrikeFacts } from "../level.ts";
import { briefText, drawLevel, keyKinds, lineShown, missionState, plainWords, statusRows } from "../companion/draw.ts";
import { strikeLogic } from "../companion/pagepanels.ts";
import { JUNGLE_LEVEL } from "../../jungle-strike/module.ts";
import { JUNGLE_STATUS } from "../../jungle-strike/panels.ts";
import { u16 as word } from "../../shared/bytes.ts";

/** The first 16 hex digits of a text's SHA-256: how a test checks the game's own words without holding them. */
const hash16 = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const put = (ram: Uint8Array, at: number, v: number) => ((ram[at] = (v >> 8) & 0xff), (ram[at + 1] = v & 0xff));
const found = (id: string) => findGames().find((g) => g.known.game.id === id);
const desert = found("desert-strike");
const jungle = found("jungle-strike");

const run = (m: Genesis, steps: [number, string][]) => {
  for (const [frames, button] of steps)
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, button ? buttonMask(button as never) : 0);
      m.runFrame();
    }
};
/** Into the first flight from the frigate (as the page panels' test). */
const DESERT_FLIGHT: [number, string][] = [
  [400, ""],
  [10, "Start"],
  [290, ""],
  [10, "Start"],
  [290, ""],
  [10, "Start"],
  [600, ""],
  [20, "Up"],
  [880, ""],
  [24, "Right"],
  [176, ""],
  [1000, "Up"],
  [500, ""],
];
const JUNGLE_FLIGHT: [number, string][] = [
  [1500, ""],
  [10, "Start"],
  [600, ""],
  [10, "Start"],
  [600, ""],
  [10, "Start"],
  [600, ""],
  [10, "Start"],
  [1200, ""],
];

/**
 * What the pause screen prints on a row of its letters' plane (plane A): the game's font sits in
 * video memory in the order of the alphabet, then the digits, which the frame's own words give
 * ("GUNS" and the digits of a known number), so a row reads back as text.
 */
function pauseRow(m: Genesis, row: number, letterA: number, digit0: number): string {
  const vdp = m.vdp;
  const base = (vdp.reg[2] & 0x38) << 10;
  let out = "";
  for (let c = 0; c < 40; c++) {
    const t = word(vdp.vram, base + (row * 64 + c) * 2) & 0x7ff;
    out +=
      t >= letterA && t < letterA + 26 ? String.fromCharCode(65 + t - letterA) : t >= digit0 && t < digit0 + 10 ? String(t - digit0) : " ";
  }
  return out.trim().replace(/\s+/g, " ");
}

/** Desert Strike's pause frame as numbers: the rounds from row 1, then fuel, armour, load, lives and score from their boxes. */
function desertPause(m: Genesis): Record<string, number> {
  const row = (r: number) => pauseRow(m, r, 0x5c2, 0x5dc);
  const top = /GUNS (\d+) HYDRAS (\d+) HELLFIRES (\d+)/.exec(row(1));
  assert.ok(top, `the pause frame's first row reads as the three weapons: "${row(1)}"`);
  return {
    guns: Number(top[1]),
    hydras: Number(top[2]),
    hellfires: Number(top[3]),
    fuel: Number(row(5)),
    armour: Number(row(10)),
    load: Number(row(15)),
    lives: Number(row(20)),
    score: Number(row(25)),
  };
}

const figures = (s: StatusView) => ({
  guns: s.guns,
  hydras: s.hydras,
  hellfires: s.hellfires,
  fuel: s.fuel,
  armour: s.armour,
  load: s.load,
  lives: s.lives,
  score: s.score,
});

test("a figure is coloured by the game's own table: caution at or under the first amount, warning at or under the second", () => {
  const rom = new Uint8Array(0x40);
  // Made-up amounts for guns, hydras, hellfires, fuel and armour.
  for (const [i, v] of [50, 25, 8, 4, 2, 1, 30, 15, 90, 45].entries()) {
    rom[0x10 + i * 2] = v >> 8;
    rom[0x11 + i * 2] = v & 0xff;
  }
  const facts = { pause: { low: 0x10 } } as StrikeFacts;
  assert.deepEqual(lowLevels(rom, facts, { guns: 51, hydras: 8, hellfires: 1, fuel: 31, armour: 45 }), {
    hydras: 1,
    hellfires: 2,
    armour: 2,
  });
  assert.deepEqual(lowLevels(rom, facts, { fuel: 30 }), { fuel: 1 });
  assert.deepEqual(lowLevels(rom, { pause: {} } as StrikeFacts, { fuel: 0 }), {}, "no table known: nothing is coloured");
});

test("the Status page's lines, the order above them and a Mission page read from made-up tables", () => {
  const rom = new Uint8Array(0x400);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) rom[at + i] = s.charCodeAt(i);
    return at + s.length + 1;
  };
  const facts = { ...DESERT_LEVEL, pause: { ...DESERT_PAUSE, statusList: 0x200, statusIndex: 0x10, statusHeader: 0x300 } };
  put(rom, 0x202, 0x210);
  // Two missions: one of two words, one counted.
  put(rom, 0x210, 1);
  let at = 0x212;
  rom.set([0, 8, 6], at);
  at = text(at + 3, " FIRST ONE   :");
  rom.set([0, 1, 1, 0], at);
  at = text(at + 4, "ACTIVE");
  rom.set([2, 0, 0], at);
  at = text(at + 3, "DESTROYED");
  rom[at++] = 0xff;
  rom.set([0, 8, 7], at);
  at = text(at + 3, "10 OF THEM   :");
  rom.set([2, 1, 1, 0, 0xff], at);
  rom.set([2, 9, 3], 0x300);
  at = text(0x303, "  CAMPAIGN MISSIONS");
  rom.set([2, 8, 0x11], at);
  at = text(at + 3, " RETURN HOME ONCE");
  rom.set([2, 8, 0x12], at);
  at = text(at + 3, " THE JOBS ARE COMPLETED");
  rom[at] = 0xff;
  const ram = new Uint8Array(0x10000);
  put(ram, 0x10c2, 0xfffe);
  put(ram, 0x10c4, 0xfff9);
  put(ram, 0x10d4, 2);
  put(ram, 0x10d6, 10);
  assert.deepEqual(readMissionStates(ram, rom, facts), [
    { name: "FIRST ONE", state: "ACTIVE", done: false, count: -1, total: 2 },
    { name: "10 OF THEM", state: "", done: false, count: 3, total: 10 },
  ]);
  put(ram, 0x10c2, 0);
  assert.equal(readMissionStates(ram, rom, facts)[0].state, "DESTROYED");
  assert.equal(readOrder(rom, facts), "RETURN HOME ONCE THE JOBS ARE COMPLETED");
  // A page: ten bytes, the target's lines (colour 2), the briefing's (colour 3).
  const page = 0x380;
  at = page + 10;
  rom.set([2, 0x14, 2], at);
  at = text(at + 3, "COMMAND");
  rom.set([2, 0x14, 3], at);
  at = text(at + 3, "CENTER");
  rom.set([2, 0x14, 4], at);
  at = text(at + 3, "ARMOR: 250");
  rom.set([3, 8, 0xc], at);
  at = text(at + 3, "4. DESTROY THE ENEMY");
  rom.set([3, 8, 0xd], at);
  at = text(at + 3, "COMMAND CENTERS. FIND HIM.");
  rom[at] = 0xff;
  assert.deepEqual(readEntryPage(rom, page), {
    title: "COMMAND CENTER",
    armour: 250,
    notes: [],
    brief: "4. DESTROY THE ENEMY COMMAND CENTERS. FIND HIM.",
  });
  assert.equal(briefText("4. DESTROY THE ENEMY COMMAND CENTERS. FIND HIM."), "Destroy the enemy command centers. Find him.");
  assert.equal(briefText("1.protect the monument. these are shrines!"), "Protect the monument. These are shrines!");
  assert.equal(plainWords("IN DANGER"), "In danger");
  assert.equal(missionState({ name: "", type: "goal", mission: 1, total: 0, left: 0, count: [3, 10] }), "3 of 10");
  // With no state read from the game, the key's rule: no target left (and not one to protect) is done, in the list as in the key.
  assert.equal(missionState({ name: "", type: "goal", mission: 1, total: 2, left: 0 }), "Done");
  assert.equal(missionState({ name: "", type: "goal", mission: 1, total: 2, left: 0, protect: true }), "");
  // The tag: twice the entry's number in Desert Strike, with the byte after it above 0.
  rom[0x3d0 + 0x16] = 0xfa;
  rom[0x3d0 + 0x17] = 1;
  assert.equal(taggedEntry(rom, DESERT_PAUSE, 0x3d0, false, 12), 2, "minus six: the third entry");
  rom[0x3d0 + 0x17] = 0;
  assert.equal(taggedEntry(rom, DESERT_PAUSE, 0x3d0, false, 12), -1);
});

test("the key hides kinds of mark, the buildings by default; one line alone shows only its own", () => {
  const v: LevelView = {
    on: true,
    campaign: 1,
    width: 4,
    height: 1,
    squares: "3333",
    at: null,
    legend: [
      { name: "Radar sites", type: "goal", mission: 1, total: 1, left: 1 },
      { name: "Power station", type: "goal", mission: 2, total: 1, left: 0 },
      { name: "VDA", type: "enemy", mission: 0, total: 2, left: 1 },
      { name: "Fuel drums", type: "fuel", mission: 0, total: 1, left: 1 },
      { name: "Buildings", type: "structure", mission: 0, total: 1, left: 1 },
    ],
    marks: [
      [0, 5, 5, 0],
      [1, 15, 5, 1],
      [2, 25, 5, 0],
      [2, 26, 5, 1],
      [3, 35, 5, 0],
      [4, 35, 5, 0],
    ],
  };
  assert.deepEqual(
    keyKinds(v).map((k) => [k.key, k.name, k.left, k.total]),
    [
      ["goal", "Missions", 1, 2],
      ["enemy:VDA", "VDA", 1, 2],
      ["fuel", "Fuel drums", 1, 1],
      ["structure", "Buildings", 1, 1],
    ],
  );
  assert.equal(markKey(v.legend![2]), "enemy:VDA");
  const logic = strikeLogic({ rom: null, kept: {}, keep: () => {} }, DESERT_STATUS, DESERT_LEVEL);
  assert.deepEqual(
    logic.observe(new Uint8Array(0x10000)).hidden,
    ["structure"],
    "the buildings' marks are off until the player shows them",
  );
  assert.equal(lineShown(v.legend!, 4, { hidden: ["structure"], only: -1 }), false);
  assert.equal(lineShown(v.legend!, 4, { hidden: ["structure"], only: 4 }), true, "a line chosen alone shows whatever the key hides");
  // A stand-in canvas that counts the marks filled or (for a gone one) stroked.
  const drawn = (look?: { hidden: string[]; only: number }) => {
    let fills = 0;
    let strokes = 0;
    const ctx = new Proxy(
      {},
      { get: (_t, key) => (key === "fill" ? () => fills++ : key === "stroke" ? () => strokes++ : () => {}), set: () => true },
    ) as unknown as CanvasRenderingContext2D;
    drawLevel(ctx, v, 4, false, look);
    return [fills, strokes];
  };
  // No look (the page beside the game): all six, the two gone ones as outlines.
  assert.deepEqual(drawn(), [4, 6]);
  // The default: no building; the gone enemy is left out, the done mission's target stays as an outline.
  assert.deepEqual(drawn({ hidden: ["structure"], only: -1 }), [3, 4]);
  assert.deepEqual(drawn({ hidden: ["structure", "goal", "fuel"], only: -1 }), [1, 1]);
  // One line alone: both its marks, the standing one ringed.
  assert.deepEqual(drawn({ hidden: ["structure"], only: 2 }), [1, 3]);
});

test("Desert Strike: taking a hit and destroying a gun by buttons, every figure on the panels is the pause screen's", {
  skip: desert ? false : "no desert-strike ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(desert!.path));
  const m = new Genesis(rom, { render: false });
  run(m, DESERT_FLIGHT);
  const views = strikeViews(rom, DESERT_STATUS, DESERT_LEVEL);
  const before = views(m.ram).status;
  assert.deepEqual([before.guns, before.hydras, before.hellfires, before.armour, before.score], [1178, 38, 8, 600, 0]);
  // The nearest gun (an entry of the game's own list that is neither a mission nor a pickup).
  const list = readMapList(rom, DESERT_OBJECTS, 0);
  const guns = list.filter((e) => e.mission === 0 && ["AAA", "VDA", "RAPIER"].includes(e.name)).map((e) => e.kind);
  const h0 = readHelicopter(m.ram, DESERT_LEVEL)!;
  const target = readThings(m.ram, rom, DESERT_OBJECTS)
    .filter((t) => guns.includes(t.kind) && t.armour > 0)
    .sort((a, b) => Math.hypot(a.x - h0.x, a.y - h0.y) - Math.hypot(b.x - h0.x, b.y - h0.y))[0];
  const armourOf = () => readThings(m.ram, rom, DESERT_OBJECTS).find((t) => t.at === target.at)!.armour;
  // Turn to it, fly up to it, and fire rockets (B) once close and lined up, until it is gone.
  let frames = 0;
  let live = before;
  let sawHit = -1;
  for (; frames < 4000 && armourOf() > 0; frames++) {
    const h = readHelicopter(m.ram, DESERT_LEVEL)!;
    const want = (Math.atan2(target.y - h.y, target.x - h.x) / (Math.PI * 2)) * 16;
    let turn = (((want - h.facing * 16) % 16) + 16) % 16;
    if (turn > 8) turn -= 16;
    const far = Math.hypot(target.x - h.x, target.y - h.y);
    let buttons = 0;
    if (Math.abs(turn) > 0.4) buttons |= buttonMask(turn > 0 ? "Right" : "Left");
    if (far > 150 && Math.abs(turn) < 2) buttons |= buttonMask("Up");
    if (far < 220 && Math.abs(turn) < 0.6 && frames % 12 < 2) buttons |= buttonMask("B");
    m.setButtons(0, buttons);
    m.runFrame();
    // The panel's armour falls on the frame the game's does, without a pause.
    const was = live.armour;
    live = views(m.ram).status;
    if (live.armour < was && sawHit < 0) sawHit = frames;
  }
  assert.ok(armourOf() <= 0, `the gun was destroyed (${frames} frames)`);
  assert.ok(sawHit >= 0 && live.armour < 600, `the panel's armour fell in flight (to ${live.armour}), first on frame ${sawHit}`);
  assert.ok(live.hydras! < 38, "rockets were fired, and the panel counted them");
  assert.equal(word(m.ram, DESERT_STATUS.armour), 600, "the word the panel used to read is the starting armour: it never fell");
  run(m, [[90, ""]]);
  const panel = views(m.ram);
  assert.ok(panel.status.score! > 0, "the score for the gun, before any pause");
  // The enemy's line of the key counts one fewer.
  const line = panel.map.legend!.find((l) => l.type === "enemy" && l.left < l.total);
  assert.ok(line, "one enemy fewer on the key");
  // Now the game's own pause screen, by its button.
  run(m, [
    [6, "Start"],
    [120, ""],
  ]);
  assert.deepEqual(desertPause(m), figures(panel.status), "the pause screen prints what the panels showed");
  assert.deepEqual(
    statusRows(panel.status).map((r) => r[0]),
    ["Campaign", "Fuel", "Armour", "Lives", "Load", "Guns", "Hydras", "Hellfires", "Score"],
  );
  // The Status page (C): each mission's state as the panels word it.
  run(m, [
    [6, "C"],
    [60, ""],
  ]);
  const states = panel.map.legend!.filter((l) => l.mission > 0).map((l) => l.state);
  assert.deepEqual(states, ["ACTIVE", "ACTIVE", "ACTIVE", "ACTIVE", "LOST"]);
  // The page picks each line's word by the long the pause screen made for it at $FF02A0 on (0 the first word, 1 the second).
  panel.map
    .legend!.filter((l) => l.mission > 0)
    .forEach((l, i) => {
      assert.equal(word(m.ram, 0x02a0 + i * 4 + 2), l.done ? 1 : 0, `mission ${i + 1}`);
    });
  assert.equal(hash16(panel.map.order ?? ""), "ecff73252dc34c54"); // the game's own words, held as a hash
});

test("Desert Strike: the level's picture is made once, from the ROM's own tiles and colours, and again only when a building falls", {
  skip: desert ? false : "no desert-strike ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(desert!.path));
  const m = new Genesis(rom, { render: false });
  run(m, DESERT_FLIGHT);
  let clock = 0;
  const made: { key: string; bytes: Uint8Array }[] = [];
  const views = strikeViews(rom, DESERT_STATUS, DESERT_LEVEL, { art: (key, bytes) => made.push({ key, bytes }), now: () => clock });
  const v = views(m.ram);
  views(m.ram);
  assert.equal(made.length, 1, "once");
  assert.deepEqual(v.map.art, {
    key: made[0].key,
    width: v.map.width * 8 * ART_CELL,
    height: v.map.height * 8 * ART_CELL,
    scale: 8 / ART_CELL,
  });
  const pic = decodeArtMap(made[0].bytes)!;
  assert.equal(pic.key, made[0].key);
  assert.ok(made[0].bytes.length < 400_000, `small enough to keep and send (${made[0].bytes.length} bytes)`);
  // The colours are the ones the game loaded for the level, and the land's set unpacks to the tiles in video memory.
  // (The game turns a few of the sea's colours round as it plays; the rest are the same words.)
  let colours = 0;
  for (let i = 1; i < 64; i++) if (pic.cram[i] === m.vdp.cram[i]) colours++;
  assert.ok(colours >= 56, `${colours} of 63 colours are the ones on screen`);
  const sets = ((word(m.ram, 0x255c) << 16) | word(m.ram, 0x255e)) >>> 0;
  const header = ((word(rom, 0x97360) << 16) | word(rom, 0x97362)) >>> 0;
  const table = ((word(rom, header + 0x62) << 16) | word(rom, header + 0x64)) >>> 0;
  const long = (at: number) => ((word(rom, at) << 16) | word(rom, at + 2)) >>> 0;
  let land = 0;
  for (let i = 0; i < word(rom, header) && !land; i++) {
    const set = long(sets + word(rom, long(table + i * 16) + 4));
    if ((rom[set] & 2) === 0) land = set;
  }
  const tiles = setTiles(rom, long(land + 0x1a));
  assert.ok(tiles.length >= 16 * 64, "the land's tiles unpack");
  let same = 0;
  for (let i = 0; i < tiles.length; i++) if (tiles[i] === word(m.vdp.vram, DESERT_OBJECTS.fixedBase * 32 + i * 2)) same++;
  assert.equal(same, tiles.length, "word for word what the game put in video memory");
  // Land and sea both drawn: the picture's corners differ, and most pieces are not one colour.
  assert.notEqual(pic.tiles[pic.grid[0] * 64], pic.tiles[pic.grid[pic.cellsX - 1] * 64]);
  assert.ok(pic.tileCount > 200);
  // A building destroyed (its record given the rubble's placement, in a copy): another key, made again, but not within two seconds.
  const ram = m.ram.slice();
  const structures = readStructures(ram, rom, DESERT_OBJECTS);
  const one = structures.find((s) => s.target && s.present)!;
  const other = structures.find((s) => s.placement !== one.placement && s.piece !== one.piece)!;
  ram.set(m.ram.subarray(other.at + 8, other.at + 12), one.at + 8);
  assert.notEqual(artKey(0, readStructures(ram, rom, DESERT_OBJECTS)), made[0].key);
  clock = ART_EVERY_MS - 1;
  assert.equal(views(ram).map.art!.key, made[0].key, "too soon: the picture on show stays");
  clock = ART_EVERY_MS;
  assert.notEqual(views(ram).map.art!.key, made[0].key);
  assert.equal(made.length, 2);
  // Without a taker no picture is made (the views stay small).
  assert.equal(strikeViews(rom, DESERT_STATUS, DESERT_LEVEL)(m.ram).map.art, undefined);
  assert.ok(buildLevelArt(rom, DESERT_LEVEL, 0, m.ram, structures));
});

test("Jungle Strike: the rounds, armour and score are the pause screen's, and the missions carry the game's words", {
  skip: jungle ? false : "no jungle-strike ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(jungle!.path));
  const m = new Genesis(rom, { render: false });
  run(m, JUNGLE_FLIGHT);
  let art = 0;
  const v = strikeViews(rom, JUNGLE_STATUS, JUNGLE_LEVEL, { art: (_k, bytes) => (art = bytes.length) })(m.ram);
  assert.deepEqual([v.status.guns, v.status.hydras, v.status.hellfires, v.status.armour, v.status.score], [1000, 60, 9, 1000, 0]);
  assert.deepEqual(
    v.map.legend!.filter((l) => l.mission > 0).map((l) => missionState(l)),
    ["Attacked", "Occupied", "0 of 5", "Captive", "In danger", "At large"],
  );
  assert.equal(hash16(v.map.order ?? ""), "a39feccd8b922276"); // the game's own words, held as a hash
  assert.ok(v.map.legend![0].brief!.length > 40, "the first mission's briefing");
  assert.ok(art > 10_000 && v.map.art, "the level's picture");
  // The game's own pause screen copies the same words as it opens: the rounds to $FF10B6 on, the armour after them.
  run(m, [
    [6, "Start"],
    [150, ""],
  ]);
  assert.deepEqual([word(m.ram, 0x10b6), word(m.ram, 0x10ba), word(m.ram, 0x10be)], [v.status.guns, v.status.hydras, v.status.hellfires]);
  assert.equal(((word(m.ram, 0x10d0) << 16) | word(m.ram, 0x10d2)) >>> 0, v.status.score, "the score the pause screen added up");
});
