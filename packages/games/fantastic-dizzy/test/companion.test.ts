// Fantastic Dizzy's companion on the page host: the status card's figures and the things carried
// from made-up work RAM, the screens visited kept in the page's key store under the game's id and
// read back by the next page, the item helper Off by default and stepped by an `act`. With a
// ROM in the library (skipped without it): the object table and where things are used, read from the ROM,
// and the opening route by buttons only (OPENING below) into the village with
// the plank.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { GAMES } from "../../index.ts";
import { pickups } from "../pickups.ts";
import { findGames } from "../../library.ts";
import { PageHost } from "../../../standalone/pagehost.ts";
import { MemoryStore, companionStore } from "../../../standalone/routes.ts";
import {
  AREA,
  CARRIED,
  DAMAGE,
  DIZZY_X,
  DIZZY_Y,
  IN_PLAY,
  ITEM_NOTES,
  LIVES,
  OBJECT_COUNT,
  OBJECTS_RAM,
  STARS_LEFT,
  VISITS_NAME,
  areaName,
  cellOf,
  lyingIn,
  openCompanion,
  readObjects,
} from "../companion.ts";
import type { DizzyViews } from "../companion.ts";
import { mapNotes, mapPlan, nextReveal, statusLines } from "../companion/pagepanels.ts";

const DIZZY = GAMES.find((g) => g.game.id === "fantastic-dizzy")!;
const found = findGames().find((g) => g.known.game.id === "fantastic-dizzy");
const put = (r: Uint8Array, at: number, v: number) => ((r[at] = (v >> 8) & 0xff), (r[at + 1] = v & 0xff));

function ram(area: number, x: number, y: number, carried: number[] = []): Uint8Array {
  const r = new Uint8Array(0x10000);
  r[IN_PLAY] = 1;
  put(r, LIVES, 3);
  put(r, DAMAGE, 16);
  put(r, STARS_LEFT, 240);
  put(r, AREA, area);
  put(r, DIZZY_X, x);
  put(r, DIZZY_Y, y);
  CARRIED.forEach((at, i) => {
    put(r, at, carried[i] ?? 0xffff);
  });
  return r;
}

async function page(store: MemoryStore, rom = new Uint8Array(0)) {
  let clock = 0;
  const host = await PageHost.open(
    { id: DIZZY.game.id, title: DIZZY.game.title },
    DIZZY.pagePanels!,
    () => {},
    { rom, store: companionStore(store, DIZZY.game.id), now: () => clock },
    { now: () => clock },
  );
  return { host, offer: (r: Uint8Array) => ((clock += 250), host.offer(clock, r)), views: () => host.latest()!.views as DizzyViews };
}
const settle = () => new Promise((done) => setTimeout(done, 0));

test("the game has two page panels, status and map, from PagePanels.open", () => {
  assert.ok(DIZZY.pagePanels?.open);
  assert.deepEqual(
    DIZZY.pagePanels.panels.map((p) => p.id),
    ["map", "status"],
  );
});

test("the status card: lives, the bar, stars found of 250, the things carried; help off by default", async () => {
  const p = await page(new MemoryStore());
  p.offer(ram(21, 160, 152, [0, 1]));
  const v = p.views();
  assert.equal(v.on, true);
  const lines = statusLines(v);
  assert.equal(lines.lives, "Lives 3");
  assert.equal(lines.stars, "Stars 10 of 250");
  assert.match(lines.bar, /^Bar 16 of 64/);
  assert.deepEqual(
    lines.items.map((i) => i.name),
    ["Dizzy's door key", "Wooden plank"],
  );
  assert.ok(
    lines.items.every((i) => i.help === ""),
    "Off shows no help",
  );
  assert.equal(lines.reveal, "Item help: Off");
  const off = new Uint8Array(0x10000);
  p.offer(off);
  assert.equal(p.views().on, false, "the title and the subgame menu are not play");
});

test("the item helper steps Off, Hints, Full by an act, and is kept", async () => {
  const store = new MemoryStore();
  const p = await page(store);
  p.offer(ram(21, 160, 152, [0]));
  assert.equal(nextReveal("off"), "hints");
  assert.equal(nextReveal("full"), "off");
  p.host.act({ type: "reveal", level: "hints" });
  p.offer(ram(21, 160, 152, [0]));
  assert.equal(p.views().carried[0].help, "It opens a door in this house.");
  p.host.act({ type: "reveal", level: "full" });
  p.offer(ram(21, 161, 152, [0]));
  assert.match(p.views().carried[0].help, /right end/);
  await settle();
  const q = await page(store);
  q.offer(ram(21, 160, 152, [0]));
  assert.equal(q.views().reveal, "full", "kept for the next page");
});

test("the screens visited are kept under the game's id and read back by the next page", async () => {
  const store = new MemoryStore();
  const p = await page(store);
  p.offer(ram(21, 160, 152));
  p.offer(ram(21, 437, 152));
  p.offer(ram(1, 708, 160));
  await settle();
  const kept = JSON.parse(new TextDecoder().decode((await store.get(`companion/fantastic-dizzy/${VISITS_NAME}`))!.bytes));
  assert.deepEqual(kept, { areas: { "1": ["2,0"], "21": ["0,0", "1,0"] }, frames: { "1": [0], "21": [0, 0] } });
  const q = await page(store);
  q.offer(ram(1, 508, 160));
  const v = q.views();
  assert.deepEqual(v.map!.cells, [
    [1, 0],
    [2, 0],
  ]);
  assert.deepEqual(
    v.areas.map((a) => [a.area, a.screens]),
    [
      [1, 2],
      [21, 2],
    ],
  );
  assert.equal(v.map!.name, "Treehouse village (area 1)");
  assert.deepEqual(cellOf(639, 191), [1, 0]);
  assert.deepEqual(
    v.areas.map((a) => [a.area, a.cells]),
    [
      [
        1,
        [
          [1, 0],
          [2, 0],
        ],
      ],
      [
        21,
        [
          [0, 0],
          [1, 0],
        ],
      ],
    ],
  );
  assert.equal(v.unexplored, "shown", "Unexplored starts Shown");
  const back = mapPlan(v, 21)!;
  assert.deepEqual(
    [back.here, back.name, back.dizzy, back.hidden],
    [false, "Dizzy's house (area 21)", null, []],
    "looking back at an area visited earlier",
  );
  q.host.act({ type: "unexplored", value: "hidden" });
  q.offer(ram(1, 508, 160));
  assert.deepEqual(mapPlan(q.views(), 21)!.hidden, [], "no ROM: no size, so nothing to darken");
});

test("at Full the map shows the things lying in this area, from the RAM copy of the object table", async () => {
  const p = await page(new MemoryStore());
  const r = ram(1, 708, 160);
  const thing = (i: number, area: number, x: number, y: number) => (
    put(r, OBJECTS_RAM + i * 16, area), put(r, OBJECTS_RAM + i * 16 + 2, x), put(r, OBJECTS_RAM + i * 16 + 4, y)
  );
  for (let i = 0; i < 62; i++) thing(i, 30, 0, 0);
  thing(1, 1, 498, 168); // the plank by the torch
  thing(13, 1, 312, 137); // Denzil's lift key
  thing(53, 1, 0xfff0, 0); // given later: not lying yet
  thing(8, 0xffff, 0, 0); // carried
  assert.deepEqual(
    lyingIn(r, 1).map((t) => t.index),
    [1, 13],
  );
  p.offer(r);
  assert.deepEqual(p.views().map!.lying, [], "not at Off");
  p.host.act({ type: "reveal", level: "full" });
  p.offer(r);
  const v = p.views();
  assert.deepEqual(
    v.map!.lying.map((t) => [t.name, t.x]),
    [
      ["Wooden plank", 498],
      ["Lift key (Denzil's lift)", 312],
    ],
  );
  assert.equal(mapNotes(v), "Lying here (green): Wooden plank, Lift key (Denzil's lift).");
});

test("the item helper names 38 of the 62 things, and the areas they are used in", () => {
  assert.equal(Object.keys(ITEM_NOTES).length, 38);
  for (const n of Object.values(ITEM_NOTES)) assert.ok(n.name && n.hint && n.full, n.name);
  assert.equal(ITEM_NOTES[11].name, "Wrench");
  assert.equal(areaName(15), "Diamond mines (area 15)");
  assert.equal(areaName(99), "Area 99");
});

test("the ROM's object table: 62 things, and where each is used", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const objects = readObjects(rom);
  assert.equal(objects.length, 62);
  assert.deepEqual([objects[0].area, objects[0].x, objects[0].y], [21, 108, 40], "Dizzy's door key in the rafters of the opening house");
  assert.deepEqual(objects[0].uses, [{ area: 21, x: 418, y: 142, width: 16, height: 32 }], "used at the house's door");
  assert.deepEqual(
    objects[1].uses.map((u) => [u.area, u.x]),
    [
      [0, 1320],
      [0, 1430],
    ],
    "the plank, on the forest floor",
  );
  assert.deepEqual(
    [10, 31, 42].map((i) => objects[i].uses[0]),
    [0, 0, 0].map(() => ({ area: 26, x: 326, y: 112, width: 80, height: 64 })),
    "three makings at one cauldron",
  );
  assert.deepEqual(readObjects(new Uint8Array(0x80000)), [], "another ROM gives nothing");
  // The names matched from the walkthrough agree with the table: the makings at the cauldron, the
  // jigsaws one kind with no use, the cow and the caged Pogie given later.
  for (const i of [10, 31, 42]) assert.match(ITEM_NOTES[i].full, /cauldron/);
  for (const i of [27, 36, 45, 57, 59]) assert.deepEqual([ITEM_NOTES[i].name, objects[i].kind, objects[i].uses.length], ["Jigsaw", 47, 0]);
  assert.deepEqual(
    [objects[52].area, objects[52].x, objects[52].uses[0].area],
    [22, 0xfff0, 18],
    "the cow: given in Dylan's house, used in the town",
  );
  assert.deepEqual([objects[53].area, objects[53].uses[0].area], [1, 22], "the caged Pogie: made by Dizzy's house, given to Dylan");
});

/** The opening, after Nash's walkthrough: power-on, the key from the rafters, out of the door, the plank. */
export const OPENING: [number, string][] = [
  [300, ""],
  [5, "Start"],
  [199, ""],
  [5, "Start"],
  [199, ""],
  [5, "Start"],
  [199, ""],
  [5, "Start"],
  [283, ""],
  [20, "Right"],
  [10, ""],
  [5, "C"],
  [60, ""],
  [5, "C"],
  [60, ""],
  [5, "C"],
  [60, ""],
  [5, "Left+C"],
  [40, "Left"],
  [70, ""],
  [5, "B"],
  [90, ""],
  [250, "Right"],
  [60, ""],
  [8, "Left"],
  [10, ""],
  [5, "B"],
  [150, ""],
  [5, "B"],
  [200, ""],
  [100, "Left"],
  [30, ""],
  [5, "B"],
  [90, ""],
];

test("the opening route by buttons: out of the house with the plank, both areas on the map", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const kept: Record<string, unknown> = {};
  const logic = openCompanion({ rom, kept: {}, keep: (n, v) => (kept[n] = v) });
  logic.act({ type: "reveal", level: "full" });
  const m = new Genesis(rom);
  let frame = 0;
  let sawKey = false;
  for (const [frames, button] of OPENING) {
    const mask = button ? button.split("+").reduce((k, b) => k | buttonMask(b), 0) : 0;
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, mask);
      m.runFrame();
      if (++frame % 4 === 0 && logic.observe(m.ram).carried.some((c) => c.index === 0)) sawKey = true;
    }
  }
  const v = logic.observe(m.ram);
  assert.ok(sawKey, "the key was carried on the way");
  assert.deepEqual([v.on, v.lives, v.map!.area], [true, 2, 1]);
  assert.deepEqual(
    v.carried.map((c) => c.name),
    ["Wooden plank"],
  );
  assert.match(v.carried[0].help, /forest floor \(area 0\), about x 1333 or x 1443/i);
  // Dizzy's screens and the screens the game's picture covered, each with the frame first seen on.
  assert.deepEqual(kept[VISITS_NAME], {
    areas: { "1": ["0,0", "1,0", "2,0"], "21": ["0,0", "1,0"] },
    frames: { "1": [2217, 2217, 2133], "21": [917, 1001] },
  });
  assert.deepEqual([v.map!.width, v.map!.picture], [2496, "area-1.json"]);
  assert.ok(kept["area-21.json"] && kept["area-1.json"], "both areas' pictures kept");
});

// Invented observations only. No machine or saved state is modified.
function questCard() {
  const logic = openCompanion({ rom: null, kept: {}, keep() {} });
  logic.act({ type: "reveal", level: "full" });
  const r = ram(49, 0, 0);
  for (let i = 0; i < OBJECT_COUNT; i++) put(r, OBJECTS_RAM + 16 * i, 100);
  return { logic, r };
}

test("each star tally keeps the quest separate from the count until the last star", () => {
  const { logic, r } = questCard();
  for (let left = 250; left >= 0; left--) {
    put(r, STARS_LEFT, left);
    logic.act({ type: "reveal", level: "hints" });
    const hint = logic.observe(r);
    assert.equal(hint.goal, left === 0 ? "All stars found" : "Find " + left + (left === 1 ? " more star" : " more stars"));
    logic.act({ type: "reveal", level: "full" });
    const full = logic.observe(r);
    assert.equal(full.starsLeft, left);
    assert.match(
      full.goal!,
      left === 0 ? /^All stars found\. Climb the tower, jump as Zak fires, then jump to Daisy$/ : new RegExp("Find " + left + " more star"),
    );
  }
});

const steps: [number, RegExp][] = [
  [0, /dresser/],
  [1, /plank/],
  [2, /lift key/],
  [3, /weedkiller/],
  [13, /Denzil.*lift/],
  [4, /unlock Denzil/],
  [30, /straw/],
  [17, /Dylan.*lift/],
  [15, /Dylan.*house/],
  [14, /Dora/],
  [5, /Daisy/],
  [6, /Catch Pogie/],
  [53, /cow/],
  [41, /weight/],
  [7, /Dozy/],
  [11, /wrench/],
  [16, /Grand Dizzy.*lift/],
  [9, /meeting hall/],
  [10, /mushroom/],
  [31, /plant/],
  [42, /bottle/],
  [47, /medicine/],
  [25, /frog/],
  [29, /boar/],
  [28, /guard/],
  [18, /rum/],
  [37, /hatch/],
  [38, /boulder/],
  [48, /dragon/],
  [52, /minecart.*bean/],
  [43, /graveyard/],
  [54, /bucket/],
  [33, /leprechaun/],
  [49, /Plant/],
  [32, /straw/],
  [19, /bubble.*wreck/],
  [35, /bridge.*cymbals/],
  [34, /Dozy.*rug/],
  [39, /gate.*crossbow/],
  [51, /skeleton key/],
  [21, /salt/],
  [40, /Zak/],
  [44, /lift/],
  [55, /fire/],
  [56, /spikes/],
];

for (const [index, match] of steps) {
  test("next errand for object " + index, () => {
    const { logic, r } = questCard();
    const p = OBJECTS_RAM + index * 16;
    put(r, p, 1);
    const goal = logic.observe(r).goal!;
    assert.match(goal, match);
    assert.match(goal, /^[A-Z]/);
    put(r, p + 2, 0xfff0);
    assert.doesNotMatch(logic.observe(r).goal!, match);
    put(r, p + 2, 50);
    assert.equal(logic.observe(r).goal, goal);
  });
}

test("the active item has advice even for optional items and reusable tools", () => {
  const { logic, r } = questCard();
  for (let i = 0; i < OBJECT_COUNT; i++) {
    put(r, CARRIED[2], i);
    const view = logic.observe(r);
    const item = view.carried[0];
    assert.ok(item.help.length > 0);
    const match = steps.find(([index]) => i === index);
    if (match) assert.match(view.goal!, match[1]);
    else assert.ok(view.goal!.includes(item.help), item.name);
    assert.doesNotMatch(view.goal!, /\*/, item.name);
  }
});

test("the next star follows the cartridge flags, including a return to an earlier observation", { skip: !found }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const logic = openCompanion({ rom, kept: {}, keep() {} });
  logic.act({ type: "reveal", level: "full" });
  const { r } = questCard();
  put(r, STARS_LEFT, 1);
  const star = pickups(rom, 49).find((p) => p.kind === 2)!;
  const before = logic.observe(r).goal!;
  assert.ok(before.includes("x " + star.x));
  const collected = r.slice();
  for (let a = 0; a < 50; a++) for (const p of pickups(rom, a)) if (p.kind === 2) collected[0xa31a + (p.id >> 3)] |= 1 << (p.id & 7);
  assert.match(logic.observe(collected).goal!, /minecart.*bubble/);
  assert.equal(logic.observe(r).goal, before);
  logic.act({ type: "unexplored", value: "hidden" });
  assert.doesNotMatch(logic.observe(r).goal!, /at x/);
});

test("the next trade advances with the live objects and goes back on load", () => {
  const { logic, r } = questCard();
  for (const [i] of steps) put(r, OBJECTS_RAM + 16 * i, 1);
  const earlier = r.slice();
  for (const [i, pattern] of steps) {
    assert.match(logic.observe(r).goal!, pattern);
    put(r, OBJECTS_RAM + 16 * i, 100);
  }
  assert.match(logic.observe(earlier).goal!, /dresser/);
});
