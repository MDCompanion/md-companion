// Desert Strike's and Jungle Strike's panels: registered for the page host, fed by the same
// observer as the Node host (strikeViews), and (with the ROMs in the library, found by library.ts,
// skipped without them) the page host's views in flight equal the Node host's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { GAMES } from "../../index.ts";
import { findGames } from "../../library.ts";
import { PageHost } from "../../../standalone/pagehost.ts";
import type { ViewsMessage } from "../../../standalone/panelchannel.ts";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { DESERT_STATUS, LEVEL_OFF } from "../panels.ts";
import { fitRows, strikeLogic } from "../companion/pagepanels.ts";
import { GAME_STYLE_EVENT } from "../../shared/gamestyle.ts";
import { MISSION_SHOT_EVENT, PAUSE_SHOTS_EVENT, pauseShotsWanted } from "../pauseshots.ts";
import { missionStepOf, wholeScale } from "../companion/pausepanels.ts";
import { DESERT_LEVEL } from "../module.ts";
import type { StrikeViews } from "../panels.ts";
import { createCompanionHost as desertHost } from "../host.ts";
import { createCompanionHost as jungleHost } from "../../jungle-strike/host.ts";
import { JUNGLE_STATUS } from "../../jungle-strike/panels.ts";

const store: PanelStore = { get: async () => null, set: async () => {}, keys: async () => [] };
const word = (ram: Uint8Array, at: number, v: number) => ((ram[at] = (v >> 8) & 0xff), (ram[at + 1] = v & 0xff));

async function pageViews(id: string, rom: Uint8Array, ram: Uint8Array): Promise<StrikeViews> {
  const known = GAMES.find((g) => g.game.id === id)!;
  const posted: ViewsMessage[] = [];
  const host = await PageHost.open({ id, title: known.game.title }, known.pagePanels!, (m) => posted.push(m as ViewsMessage), {
    rom,
    store,
    now: () => 0,
  });
  host.offer(4, ram);
  return posted[0].views as StrikeViews;
}

async function nodeViews(make: typeof desertHost, rom: Uint8Array, ram: Uint8Array): Promise<StrikeViews> {
  const node = make({ rom, dataDir: "" });
  node.sink.deliver({ frame: 4, ram, events: [] });
  let body = "";
  const res = {
    writeHead() {},
    end(s: string) {
      body = s;
    },
  } as unknown as Parameters<typeof node.routes>[1];
  assert.equal(await node.routes({} as Parameters<typeof node.routes>[0], res, new URL("http://localhost/companion/panels")), true);
  return JSON.parse(body) as StrikeViews;
}

test("both Strike games have page panels: the level overview, and the status with the missions, from the ROM and work RAM", () => {
  for (const id of ["desert-strike", "jungle-strike"]) {
    const known = GAMES.find((g) => g.game.id === id)!;
    assert.ok(known.pagePanels?.open, id);
    // Both games' object records are known, so both list their missions and the map's key too.
    assert.deepEqual(
      known.pagePanels.panels.map((p) => p.id),
      // Desert Strike also shows its own pause screen's three pages.
      id === "desert-strike" ? ["level", "status", "pause-map", "pause-mission", "pause-status"] : ["level", "status"],
      id,
    );
    assert.ok(known.host, "the Node host stays");
  }
});

test("the map's tab reads Map: and the campaign where the game names it, else Map", () => {
  const level = (id: string) => GAMES.find((g) => g.game.id === id)!.pagePanels!.panels.find((p) => p.id === "level")!;
  const views = (campaignName?: string) => ({ status: { on: true, ...(campaignName ? { campaignName } : {}) } });
  assert.equal(level("desert-strike").tabLabel!(views("Air superiority")), "Map: Air superiority");
  assert.equal(level("jungle-strike").tabLabel!(views()), "Map");
});

test("the summary's lists and the map's key fit the Duo's bottom screen on one page in whole rows", () => {
  // The Duo: the panel page's unit is 8.13 device pixels (0.58 mm); 655 and 675 are about the heights left there.
  const mm = 8.13;
  const summary = (longest: number) => fitRows(longest, 655, 12 * mm, 8 * mm, mm);
  assert.deepEqual(summary(4), { rows: 4, row: 97 }, "rows of 7 mm while they fit");
  assert.deepEqual(summary(8), { rows: 8, row: 74 }, "the longest campaigns have eight missions");
  assert.deepEqual(summary(12), { rows: 9, row: 65 }, "past nine a list goes on in another column");
  const key = (kinds: number) => fitRows(kinds, 675, 10 * mm, 8 * mm, 0.3 * mm);
  assert.deepEqual(key(6), { rows: 6, row: 81 });
  assert.deepEqual(key(9), { rows: 9, row: 72 });
  assert.deepEqual(key(0), { rows: 1, row: 81 });
});

test("without a ROM the status still shows and the map stays off; the same as the Node host's", async () => {
  for (const [id, facts, make] of [
    ["desert-strike", DESERT_STATUS, desertHost],
    ["jungle-strike", JUNGLE_STATUS, jungleHost],
  ] as const) {
    const ram = new Uint8Array(0x10000);
    word(ram, facts.fuel, 77);
    word(ram, facts.lives, 2);
    word(ram, facts.load, 3);
    word(ram, facts.campaign, 1);
    const v = await pageViews(id, new Uint8Array(0), ram);
    assert.deepEqual(JSON.parse(JSON.stringify(v)), v, "JSON-safe");
    assert.equal(v.status.on, true);
    assert.equal(v.status.fuel, 77);
    assert.equal(v.status.lives, 2);
    assert.equal(v.status.load, 3);
    assert.equal(v.status.campaign, 2, "counted from 1");
    assert.deepEqual(v.map, LEVEL_OFF);
    assert.deepEqual(await nodeViews(make, new Uint8Array(0), ram), v, id);
  }
});

const run = (m: Genesis, steps: [number, string][]) => {
  for (const [frames, button] of steps)
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, button ? buttonMask(button) : 0);
      m.runFrame();
    }
};

/** Into the first flight from the frigate (the wide view's check flight, shorter). */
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
/** Four Starts into the first campaign. */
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

for (const [id, flight, make] of [
  ["desert-strike", DESERT_FLIGHT, desertHost],
  ["jungle-strike", JUNGLE_FLIGHT, jungleHost],
] as const) {
  const found = findGames().find((g) => g.known.game.id === id);
  test(`${id}: in flight the page host's views are the Node host's, with the level and the place on it`, {
    skip: found ? false : `no ${id} ROM found`,
  }, async () => {
    const rom = new Uint8Array(readFileSync(found!.path));
    const m = new Genesis(rom);
    run(m, flight);
    const ram = m.ram.slice();
    const v = await pageViews(id, rom, ram);
    assert.equal(v.status.on, true);
    assert.equal(v.status.campaign, 1);
    // Desert Strike lists its campaigns by name in the ROM; Jungle Strike's tab says Map.
    assert.equal(typeof v.status.campaignName, id === "desert-strike" ? "string" : "undefined");
    assert.equal(v.status.lives, 3);
    assert.ok(v.status.armour > 0, "armour read");
    assert.equal(v.map.on, true);
    assert.equal(v.map.squares.length, v.map.width * v.map.height);
    assert.ok(v.map.at, "the place on screen");
    assert.deepEqual(await nodeViews(make, rom, ram), v);
    // Power cycle: frame goes back to 0 and work RAM is zeroed — the level view drops back to LEVEL_OFF.
    const posted: ViewsMessage[] = [];
    const known = GAMES.find((g) => g.game.id === id)!;
    const host = await PageHost.open(
      { id, title: known.game.title },
      known.pagePanels!,
      (m) => posted.push(m as ViewsMessage),
      { rom, store, now: () => 0 },
      { everyMs: 0 },
    );
    host.offer(4000, ram);
    assert.equal((posted.at(-1)!.views as StrikeViews).map.on, true, "flight has a map before reset");
    host.offer(0, new Uint8Array(0x10000));
    const after = posted.at(-1)!.views as StrikeViews;
    assert.equal(after.status.on, false, "status is off after power cycle");
    assert.deepEqual(after.map, LEVEL_OFF, "map drops back to LEVEL_OFF after power cycle");
  });
}

test("after a power cycle, strikeLogic drops the kept game style and pause shots", () => {
  const logic = strikeLogic({ rom: null, kept: {}, keep: () => {} }, DESERT_STATUS, DESERT_LEVEL);
  const flying = new Uint8Array(0x10000);
  word(flying, DESERT_STATUS.fuel, 100);
  word(flying, DESERT_STATUS.lives, 3);
  logic.event({
    frame: 100,
    kind: GAME_STYLE_EVENT,
    fields: { glyphs: "AA==", palette: ",#fff", frame: "AA==", back: "#000", text: "#fff" },
    data: new Uint8Array(0),
  });
  logic.event({ frame: 100, kind: PAUSE_SHOTS_EVENT, fields: { pages: "map", sizes: "4" }, data: new Uint8Array([1, 2, 3, 4]) });
  logic.event({ frame: 100, kind: MISSION_SHOT_EVENT, fields: {}, data: new Uint8Array([1, 2, 3]) });
  const before = logic.observe(flying, 120);
  assert.equal(before.missionShot, "AQID", "the Mission frame's latest picture rides in the views");
  assert.equal(before.status.on, true);
  assert.ok(before.gameStyle, "game style kept while flying");
  assert.equal(before.pauseShots, 1, "pause shots kept while flying");
  const reset = logic.observe(new Uint8Array(0x10000), 0);
  assert.equal(reset.status.on, false);
  assert.deepEqual(reset.map, LEVEL_OFF);
  assert.equal(reset.gameStyle, undefined, "game style cleared on power cycle");
  assert.equal(reset.pauseShots, undefined, "pause shots cleared on power cycle");
  assert.equal(reset.missionShot, undefined, "and the Mission frame's picture");
});

test("a touch on the Mission picture steps the hidden console's target: a tap to its own side, a drag as a page turns", () => {
  // 100 wide, 2 pixels a unit: a finger that moved 10 or less tapped.
  assert.equal(missionStepOf(0, 20, 100, 2), -1, "a tap on the left half: the target before");
  assert.equal(missionStepOf(4, 80, 100, 2), 1, "a tap on the right half: the next");
  assert.equal(missionStepOf(-40, 20, 100, 2), 1, "a drag to the left, wherever it ends: the next");
  assert.equal(missionStepOf(40, 80, 100, 2), -1, "a drag to the right: the one before");
  const logic = strikeLogic({ rom: null, kept: {}, keep: () => {} }, DESERT_STATUS, DESERT_LEVEL);
  pauseShotsWanted.steps = 0;
  logic.act!({ missionStep: 1 });
  logic.act!({ missionStep: 1 });
  logic.act!({ missionStep: -1 });
  logic.act!({ missionStep: 5 }); // not a step
  assert.equal(pauseShotsWanted.steps, 1);
  pauseShotsWanted.steps = 0;
});

test("the Mission picture is shown at the largest whole scale that fits, centred on whole device pixels", () => {
  // The panel's room on the Duo's bottom screen: 1216 x 819 device pixels at a ratio of 2.25.
  const canvas = { width: 192, height: 152, style: {} as Record<string, string>, dataset: {} as Record<string, string> };
  const k = wholeScale(canvas as unknown as HTMLCanvasElement, { width: 1216 / 2.25, height: 819 / 2.25 }, 2.25);
  assert.equal(k, 5, "6 would need 912 pixels of height");
  assert.equal(parseFloat(canvas.style.width!) * 2.25, 960);
  assert.equal(Math.round(parseFloat(canvas.style.height!) * 2.25), 760);
  // 128 pixels spare a side across rounds down to 128; 29.5 above rounds down to 29.
  assert.deepEqual(
    canvas.style.margin!.split(" ").map((px) => Math.round(parseFloat(px) * 2.25)),
    [29, 0, 0, 128],
  );
  assert.equal(wholeScale(canvas as unknown as HTMLCanvasElement, { width: 100, height: 100 }, 1), 1, "never under 1");
});
