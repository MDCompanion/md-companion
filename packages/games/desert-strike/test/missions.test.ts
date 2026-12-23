// The Strike games reveal their missions as a campaign goes on, and the panels list only those the
// game has revealed unless the player chose "Show all missions" (off by default, on the PC page
// only). The rule is the map screen's own (objects.ts revealedMissions): a mission is named unless
// its campaign names them one by one and it is neither done nor the first not done, and its place
// is shown once the mission its map-list entry names is done. With the ROMs in the library (found
// by library.ts, skipped without them) the flights are reached by buttons from power-on; the reveal
// after a mission is done is checked on a copy of work RAM given to the observer, never on the
// game's own memory.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { DESERT_OBJECTS, readMapList, revealedMissions } from "../objects.ts";
import type { MapEntry, ObjectFacts } from "../objects.ts";
import { DESERT_STATUS, SETTINGS_NAME, strikeViews } from "../panels.ts";
import type { LevelView, StrikeViews } from "../panels.ts";
import { DESERT_LEVEL } from "../module.ts";
import { drawLevel, hiddenMissions, legendRows } from "../companion/draw.ts";
import { strikeLogic } from "../companion/pagepanels.ts";
import { strikeHost } from "../host.ts";
import { JUNGLE_LEVEL, JUNGLE_OBJECTS } from "../../jungle-strike/module.ts";
import { JUNGLE_STATUS } from "../../jungle-strike/panels.ts";
import { u16 as word, u32 as long } from "../../shared/bytes.ts";

const put = (ram: Uint8Array, at: number, v: number) => ((ram[at] = (v >> 8) & 0xff), (ram[at + 1] = v & 0xff));

/** Mission words for an observer's input: minus the count left, 0 or more once done. */
function progress(facts: ObjectFacts, words: number[]): Uint8Array {
  const ram = new Uint8Array(0x10000);
  words.forEach((w, i) => {
    put(ram, facts.reveal!.progress + i * 2, w & 0xffff);
  });
  return ram;
}

const entry = (mission: number, after: number): MapEntry => ({ name: `M${mission}`, kind: mission, record: 0, page: 0, mission, after });

test("the map screen's rule: a mission waits for the one its entry names; a one-by-one campaign names only the done and the first not done", () => {
  const list = [entry(1, 0), entry(2, 1), entry(3, 0), entry(4, 3), { ...entry(0, 0), name: "Fuel" }];
  const facts: ObjectFacts = { ...JUNGLE_OBJECTS, reveal: { progress: 0x10da, oneByOne: [7] } };
  const all = (ram: Uint8Array, campaign: number) => [...revealedMissions(ram, list, facts, campaign)!].sort();
  // Nothing done: missions 1 and 3 need nothing; 2 and 4 wait.
  assert.deepEqual(all(progress(facts, [-3, -2, -5, -1, 0, 0, 0, 0]), 0), [1, 3]);
  // Mission 1 done: mission 2 opens.
  assert.deepEqual(all(progress(facts, [0, -2, -5, -1, 0, 0, 0, 0]), 0), [1, 2, 3]);
  // One by one: only the first not done is named, so 3 waits even though it needs nothing.
  assert.deepEqual(all(progress(facts, [-3, -2, -5, -1, 0, 0, 0, 0]), 7), [1]);
  assert.deepEqual(all(progress(facts, [1, -2, -5, -1, 0, 0, 0, 0]), 7), [1, 2]);
  assert.deepEqual(all(progress(facts, [1, 0, 0, -1, 0, 0, 0, 0]), 7), [1, 2, 3, 4]);
  // A game without the facts reveals everything.
  assert.equal(revealedMissions(new Uint8Array(0x10000), list, { ...facts, reveal: undefined }, 0), null);
});

test("the panels leave out a hidden mission and its marks only while hiding; a hidden target building is drawn as a building", () => {
  const v: LevelView = {
    on: true,
    campaign: 1,
    width: 2,
    height: 1,
    squares: "33",
    at: null,
    legend: [
      { name: "Monuments", type: "goal", mission: 1, total: 1, left: 1 },
      { name: "Terrorist HQ", type: "goal", mission: 2, total: 1, left: 1, hidden: true },
      { name: "Car bombs", type: "goal", mission: 3, total: 1, left: 1, hidden: true },
      { name: "Buildings", type: "structure", mission: 0, total: 1, left: 1 },
    ],
    marks: [
      [0, 5, 5, 0],
      [1, 5, 5, 0, 3],
      [2, 15, 5, 0],
      [3, 15, 5, 0],
    ],
  };
  assert.deepEqual(
    legendRows(v, true).map((r) => r.text),
    ["1. Monuments", "Buildings"],
  );
  assert.deepEqual(
    legendRows(v).map((r) => r.text),
    ["1. Monuments", "2. Terrorist HQ", "3. Car bombs", "Buildings"],
  );
  assert.equal(hiddenMissions(v), 2);
  // A stand-in canvas that records the colours filled (marks fill once each).
  const fills = (hide: boolean) => {
    const seen: string[] = [];
    let fillStyle = "";
    const ctx = new Proxy(
      {},
      {
        get: (_t, key) => (key === "fill" ? () => seen.push(fillStyle) : key === "fillStyle" ? fillStyle : () => {}),
        set: (_t, key, value) => (key === "fillStyle" ? (fillStyle = value) : 0, true),
      },
    ) as unknown as CanvasRenderingContext2D;
    drawLevel(ctx, v, 8, hide);
    return seen;
  };
  const red = (s: string[]) => s.filter((c) => c === "#ff2d2d").length;
  const grey = (s: string[]) => s.filter((c) => c === "#454953").length;
  assert.deepEqual([red(fills(false)), grey(fills(false))], [3, 1], "all three missions marked");
  assert.deepEqual([red(fills(true)), grey(fills(true))], [1, 2], "only mission 1; the hidden HQ is a building; the car bomb not drawn");
});

test("only the PC page keeps the choice, by its box; the panels list only what the game revealed", async () => {
  const kept: Record<string, unknown> = {};
  const logic = strikeLogic({ rom: null, kept: {}, keep: (name, value) => void (kept[name] = value) }, JUNGLE_STATUS, JUNGLE_LEVEL);
  const ram = new Uint8Array(0x10000);
  assert.equal(logic.observe(ram).allMissions, false);
  // The panels have no Show all missions button: the action is not taken.
  logic.act({ allMissions: true });
  assert.equal(logic.observe(ram).allMissions, false);
  assert.equal(kept[SETTINGS_NAME], undefined);
  // The other two choices are kept: the kinds hidden with the key and the map's look.
  logic.act({ hide: "fuel", on: true });
  logic.act({ simple: true });
  assert.deepEqual(kept[SETTINGS_NAME], { hidden: ["structure", "fuel"], simple: true });
  assert.deepEqual([logic.observe(ram).hidden, logic.observe(ram).simple], [["structure", "fuel"], true]);
  logic.act({ something: "else" });
  assert.equal(logic.observe(ram).simple, true);
  // The key has no row for the buildings: a kept choice that showed them is hidden again.
  const again = strikeLogic(
    { rom: null, kept: { [SETTINGS_NAME]: { allMissions: true, hidden: ["fuel"], simple: true } }, keep: () => {} },
    JUNGLE_STATUS,
    JUNGLE_LEVEL,
  );
  assert.deepEqual([again.observe(ram).hidden, again.observe(ram).allMissions], [["fuel", "structure"], false]);

  const node = strikeHost(new Uint8Array(0), DESERT_STATUS, DESERT_LEVEL);
  let body = "";
  const res = {
    writeHead() {},
    end(s: string) {
      body = s;
    },
  } as unknown as Parameters<typeof node.routes>[1];
  const ask = async (path: string) => {
    assert.equal(await node.routes({} as Parameters<typeof node.routes>[0], res, new URL(`http://localhost${path}`)), true);
    return JSON.parse(body) as StrikeViews;
  };
  assert.equal((await ask("/companion/panels")).allMissions, false);
  assert.deepEqual(await ask("/companion/option?allMissions=1"), { allMissions: true });
  assert.equal((await ask("/companion/panels")).allMissions, true);
  await ask("/companion/option?allMissions=0");
  assert.equal((await ask("/companion/panels")).allMissions, false);
});

const run = (m: Genesis, steps: [number, string][]) => {
  for (const [frames, button] of steps)
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, button ? buttonMask(button as Parameters<typeof buttonMask>[0]) : 0);
      m.runFrame();
    }
};

const jungle = findGames().find((g) => g.known.game.id === "jungle-strike");
const desert = findGames().find((g) => g.known.game.id === "desert-strike");

test("Jungle Strike: the map lists say which mission opens which, and the level headers say which campaigns name them one by one", {
  skip: jungle ? false : "no jungle-strike ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(jungle!.path));
  const after = (c: number) =>
    readMapList(rom, JUNGLE_OBJECTS, c)
      .filter((e) => e.mission > 0)
      .map((e) => e.after);
  assert.deepEqual(after(0), [0, 1, 2, 3, 4, 4]);
  assert.deepEqual(after(7), [0, 1, 2, 3, 4, 5, 6, 7]);
  // Byte +$22 of each campaign's level header, bit 1 (read at $3AA06): set for campaigns 8 and 9 only.
  const oneByOne = Array.from({ length: 9 }, (_, c) => c).filter((c) => (rom[long(rom, JUNGLE_LEVEL.levelList + c * 4) + 0x22] & 2) !== 0);
  assert.deepEqual(oneByOne, JUNGLE_OBJECTS.reveal!.oneByOne);
});

/** Four Starts into the first campaign (as the page panels' test). */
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

test("Jungle Strike campaign 1 at its start: only the first mission is revealed; the second opens once the first is done", {
  skip: jungle ? false : "no jungle-strike ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(jungle!.path));
  const m = new Genesis(rom);
  run(m, JUNGLE_FLIGHT);
  assert.equal(word(m.ram, JUNGLE_LEVEL.campaign), 0);
  const ram = m.ram.slice();
  const v = strikeViews(rom, JUNGLE_STATUS, JUNGLE_LEVEL)(ram);
  assert.equal(v.allMissions, false, "off by default");
  const missions = (view: LevelView, hide: boolean) =>
    legendRows(view, hide)
      .filter((r) => r.line.mission > 0)
      .map((r) => r.text);
  assert.deepEqual(missions(v.map, true), ["1. Monuments"]);
  assert.equal(missions(v.map, false).length, 6, "all six with Show all missions");
  assert.equal(hiddenMissions(v.map), 5);
  // The terrorist headquarters' buildings stay on the map as buildings while their mission is hidden.
  const legend = v.map.legend!;
  const buildings = legend.findIndex((l) => l.type === "structure");
  const hq = v.map.marks!.filter((k) => k[0] === 1);
  assert.ok(hq.length > 0 && hq.every((k) => k[4] === buildings));
  // The first mission done (its word 0 or more, in a copy given to the observer): the second opens, the third still waits.
  put(ram, JUNGLE_OBJECTS.reveal!.progress, 0);
  const done = strikeViews(rom, JUNGLE_STATUS, JUNGLE_LEVEL)(ram);
  assert.deepEqual(missions(done.map, true), ["1. Monuments", "2. Terrorist HQ"]);
});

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

test("Desert Strike reveals the same way: campaign 1's secret agent waits for the command centres; campaign 4 names its missions one by one", {
  skip: desert ? false : "no desert-strike ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(desert!.path));
  const after = (c: number) =>
    readMapList(rom, DESERT_OBJECTS, c)
      .filter((e) => e.mission > 0)
      .map((e) => e.after);
  assert.deepEqual(after(0), [0, 0, 0, 0, 4]);
  // Campaign 4, nothing done: only its first mission is named.
  const list = readMapList(rom, DESERT_OBJECTS, 3);
  assert.deepEqual([...revealedMissions(progress(DESERT_OBJECTS, [-1, -1, -1, -1, -1, -1, -1, -1]), list, DESERT_OBJECTS, 3)!], [1]);
  const m = new Genesis(rom);
  run(m, DESERT_FLIGHT);
  const v = strikeViews(rom, DESERT_STATUS, DESERT_LEVEL)(m.ram.slice());
  assert.equal(v.status.campaign, 1);
  assert.deepEqual(
    legendRows(v.map, true)
      .filter((r) => r.line.mission > 0)
      .map((r) => r.line.mission),
    [1, 2, 3, 4],
  );
  assert.equal(hiddenMissions(v.map), 1);
});
