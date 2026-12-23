// Phantasy Star II's panels: the party from the character records, and the dungeon floor
// (dungeon.ts) as the shared map panel draws it. Invented work RAM only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { GAMES } from "../../index.ts";
import {
  ASLEEP,
  HP_AT,
  HP_MAX_AT,
  PARALYSIS_AT,
  LEVEL_AT,
  NAME_AT,
  PARTY_IDS,
  PARTY_LESS_ONE,
  RECORDS,
  RECORD_BYTES,
  TP_AT,
  TP_MAX_AT,
  floorArea,
  panelViews,
  partyView,
} from "../panels.ts";
import type { PanelViews } from "../panels.ts";
import { PageHost } from "../../../standalone/pagehost.ts";
import type { PanelMessage, ViewsMessage } from "../../../standalone/panelchannel.ts";
import { createCompanionHost } from "../host.ts";
import { GAME_MODE, MAP_HEIGHT, MAP_INDEX, MAP_WIDTH, MODE_MAP } from "../wideview.ts";

const word = (ram: Uint8Array, at: number, v: number) => ((ram[at] = (v >> 8) & 0xff), (ram[at + 1] = v & 0xff));

/** A name in the game's letters: A is $27, a space $26; four spaces first, as the game keeps it. */
function member(ram: Uint8Array, id: number, name: string, level: number, hp: number): void {
  const base = RECORDS + id * RECORD_BYTES;
  const letters = ("    " + name.padEnd(4)).split("").map((c) => (c === " " ? 0x26 : 0x27 + c.charCodeAt(0) - 65));
  ram.set(letters, base + NAME_AT);
  word(ram, base + LEVEL_AT, level);
  word(ram, base + HP_AT, hp);
  word(ram, base + HP_MAX_AT, 19);
  word(ram, base + TP_AT, 4);
  word(ram, base + TP_MAX_AT, 15);
}

function dungeonRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[GAME_MODE] = MODE_MAP;
  word(ram, MAP_INDEX, 0x17);
  word(ram, MAP_WIDTH, 10 * 32);
  word(ram, MAP_HEIGHT, 8 * 32);
  for (let i = 0; i < 80; i++) ram[0xa800 + i] = i < 10 ? 1 : 2;
  word(ram, 0xe400, 0x14);
  word(ram, 0xe40a, 16);
  word(ram, 0xe40e, 16);
  word(ram, 0xe42a, 3);
  word(ram, 0xe440, 0x39);
  word(ram, 0xe44a, 80);
  word(ram, 0xe44e, 16);
  word(ram, PARTY_LESS_ONE, 1);
  word(ram, PARTY_IDS, 0);
  word(ram, PARTY_IDS + 2, 2);
  member(ram, 0, "ROLF", 1, 15);
  member(ram, 2, "RUDO", 4, 0);
  ram[RECORDS + 0] = 0x80;
  return ram;
}

test("the party is the members the list names, the leader first", () => {
  const ram = dungeonRam();
  assert.deepEqual(
    partyView(ram).map((m) => [m.name, m.level, m.hp, m.hpMax, m.tp, m.tpMax, m.poisoned, m.down]),
    [
      ["ROLF", 1, 15, 19, 4, 15, true, false],
      ["RUDO", 4, 0, 19, 4, 15, false, true],
    ],
  );
  assert.deepEqual(partyView(new Uint8Array(0x10000)), [], "nothing before a game starts");
});

test("asleep and paralysed come from the condition byte and the paralysis timer; other bits are not conditions", () => {
  const ram = dungeonRam();
  assert.equal(partyView(ram)[0].conditions, undefined, "poisoned alone: no other words");
  ram[RECORDS + 0] = 0x80 | ASLEEP | 0x03;
  ram[RECORDS + 2 * RECORD_BYTES + PARALYSIS_AT] = 5;
  const [rolf, rudo] = partyView(ram);
  assert.deepEqual(rolf.conditions, ["asleep"]);
  assert.equal(rolf.poisoned, true);
  assert.deepEqual(rudo.conditions, ["paralysed"]);
});

test("the floor is drawn by the shared map panel: a stair a way out, a chest a ring, the facing turned", () => {
  const observe = panelViews();
  const v = observe(dungeonRam()) as PanelViews;
  assert.equal(v.area.on, true);
  assert.equal(v.area.width, 10);
  assert.deepEqual(v.area.party, { x: 0, y: 0, facing: 0 }, "facing down");
  assert.deepEqual(v.area.places, [{ x: 2, y: 0, to: -1 }]);
  assert.equal(v.areaTitle, "Map 23");
  assert.equal(floorArea({ on: true, map: 1, width: 2, height: 1, cells: "12", party: null, chests: [], stairs: [[1, 0]] }).cells, "13");
  const town = dungeonRam();
  word(town, MAP_INDEX, 4);
  const t = panelViews()(town);
  assert.equal(t.areaTitle, "Map 4");
  assert.equal(t.area.on, true);
  assert.deepEqual(t.spot?.party, { x: 24, y: 24, angle: 90 }, "the leader's cell centre, facing down");
});

test("the page host posts the same floor the Node host serves", async () => {
  const ps2 = GAMES.find((g) => g.game.id === "phantasy-star-2")!;
  assert.ok(ps2.pagePanels?.observe);
  assert.deepEqual(
    ps2.pagePanels.panels.map((p) => p.id),
    ["map", "party"],
  );
  const posted: PanelMessage[] = [];
  const store = { get: async () => null, set: async () => {}, keys: async () => [] };
  const host = await PageHost.open(
    { id: ps2.game.id, title: ps2.game.title },
    ps2.pagePanels,
    (m) => posted.push(m),
    { rom: new Uint8Array(0), store, now: () => 0 },
    { now: () => 0 },
  );
  const ram = dungeonRam();
  host.offer(4, ram);
  const v = (posted[0] as ViewsMessage).views as PanelViews;
  assert.deepEqual(JSON.parse(JSON.stringify(v)), v);
  const node = createCompanionHost({ rom: new Uint8Array(0), dataDir: "" });
  node.sink.deliver({ frame: 4, ram, events: [] });
  const floor = (node.status() as { floor: Parameters<typeof floorArea>[0] }).floor;
  assert.deepEqual(floorArea(floor), v.area);
});

test("the page's observer keeps the floors seen in the companion storage and takes them back", async () => {
  const { observeCompanion, KEPT_NAME } = await import("../companion/pagepanels.ts");
  const mem = new Map<string, Uint8Array>();
  const store = {
    get: async (k: string) => mem.get(k) ?? null,
    set: async (k: string, b: Uint8Array) => void mem.set(k, b),
    keys: async () => [...mem.keys()],
  };
  const context = { rom: new Uint8Array(0), store, now: () => 0 };
  const a = await observeCompanion(context);
  const ram = new Uint8Array(0x10000);
  ram[0xf600] = 0x0c;
  word(ram, 0xc640, 0x17);
  word(ram, 0xf722, 32 * 4);
  word(ram, 0xf720, 32 * 4);
  a.take(1, ram, []);
  const first = a.views().area;
  assert.equal(first.on, true);
  a.close?.();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(mem.has(KEPT_NAME));
  const b = await observeCompanion(context);
  b.take(1, new Uint8Array(0x10000), []);
  assert.equal(b.views().area.on, false);
  ram[0xf600] = 0x0c;
  b.take(2, ram, []);
  assert.equal(b.views().area.cells, first.cells);
});

test("chests come from the object table, opened by their flag byte", async () => {
  const { chestDetailsOf } = await import("../panels.ts");
  const ram = new Uint8Array(0x10000);
  const put = (at: number, value: number) => {
    ram[at] = value >> 8;
    ram[at + 1] = value & 0xff;
  };
  // Two Motavia chests (kind $3A) with flag numbers $14 and $15; only $14's flag byte is set.
  put(0xe800, 0x3a);
  put(0xe80a, 1048);
  put(0xe80e, 536);
  ram[0xe82f] = 0x14;
  put(0xe840, 0x3a);
  put(0xe84a, 312);
  put(0xe84e, 216);
  ram[0xe86f] = 0x15;
  ram[0xc794] = 1;
  assert.deepEqual(chestDetailsOf(ram), [
    { x: 1048, y: 536, opened: true, white: false },
    { x: 312, y: 216, opened: false, white: false },
  ]);
});
