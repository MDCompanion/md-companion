// Might and Magic II's panels: the page host runs the same logic as the Node host, keeps the
// automap, the pins and the settings in the page's key store under the game's id, and takes a pin
// or a setting from a panel as an `act`. Made-up work RAM only: no ROM is needed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { GAMES } from "../../index.ts";
import { PageHost, panelSetup } from "../../../standalone/pagehost.ts";
import { readMessage } from "../../../standalone/panelchannel.ts";
import type { PanelMessage, ViewsMessage } from "../../../standalone/panelchannel.ts";
import { MemoryStore, companionStore } from "../../../standalone/routes.ts";

/** Where a game's companion keeps a record in the page's key store. */
const keptKey = (gameId: string, name: string) => `companion/${gameId}/${name}`;
import { createCompanionHost } from "../host.ts";
import { PARTY, RECORD_BYTES } from "../panels.ts";
import { AUTOMAP_FILE, ORIGINAL, SETTINGS_FILE, STOCK_PINS, settingsFrom } from "../views.ts";
import type { PageViews } from "../views.ts";
import { HOLD_MS, pickedLine, squareAt } from "../companion/panels/map.ts";
import { nextOf } from "../companion/panels/shared.ts";

const MM2 = GAMES.find((g) => g.game.id === "might-and-magic-2")!;

/** A made-up area: a corridor along y 0 from x 0 to x 3, walls elsewhere; one member, with or without a skill. */
function ram(x: number, y: number, skill = 0): Uint8Array {
  const r = new Uint8Array(0x10000);
  r[0xf3a4] = x;
  r[0xf3a6] = y;
  r[0xf3b4] = "N".charCodeAt(0);
  const cell = (w: number, s: number, e: number, n: number) => w | (s << 2) | (e << 4) | (n << 6);
  r.fill(cell(1, 1, 1, 1), 0xf422, 0xf422 + 256);
  r[0xf422 + 0] = cell(1, 1, 0, 1);
  r[0xf422 + 1] = cell(0, 1, 0, 1);
  r[0xf422 + 2] = cell(0, 1, 0, 1);
  r[0xf422 + 3] = cell(0, 1, 1, 1);
  const name = "Tester";
  r[PARTY] = name.length;
  for (let i = 0; i < name.length; i++) r[PARTY + 1 + i] = name.charCodeAt(i);
  r[PARTY + 0x55] = skill;
  r[PARTY + 0x63] = 11;
  r[PARTY + 0x65] = 12;
  r[PARTY + RECORD_BYTES] = 0;
  return r;
}

/** A game page: a page host for the game over a key store, as boot.ts makes it. */
async function page(store: MemoryStore) {
  let clock = 0;
  const posted: PanelMessage[] = [];
  const host = await PageHost.open(
    { id: MM2.game.id, title: MM2.game.title },
    MM2.pagePanels!,
    (m) => posted.push(m),
    { rom: new Uint8Array(0), store: companionStore(store, MM2.game.id), now: () => clock },
    { now: () => clock },
  );
  const views = () => host.latest()!.views as PageViews;
  return { host, posted, views, offer: (r: Uint8Array) => ((clock += 250), host.offer(clock, r)) };
}

/** Lets the key store's writes (which the page never waits for) land. */
const settle = () => new Promise((done) => setTimeout(done, 0));

test("the game is on the page host, with five panels for a touch screen", () => {
  assert.ok(MM2.pagePanels, "Might and Magic II has panels that run in the page");
  assert.ok(MM2.host, "and still has its Node host");
  assert.deepEqual(
    MM2.pagePanels!.panels.map((p) => p.id),
    ["map", "world", "fight", "place", "party"],
  );
  // One row of tabs: at most five, each a short word.
  assert.ok(MM2.pagePanels!.panels.length <= 5);
  for (const p of MM2.pagePanels!.panels) assert.ok(p.title.length <= 12, p.title);
});

test("the page host's views are the Node host's, from the same logic", async () => {
  const p = await page(new MemoryStore());
  p.offer(ram(1, 0, 3));
  const { settings, ...views } = p.views();
  assert.deepEqual(settings, ORIGINAL, "every setting starts as the original game");
  assert.equal(views.automap.on, true, "a member has the Cartographer skill");
  assert.deepEqual(
    views.party.map((m) => [m.name, m.hp, m.hpMax]),
    [["Tester", 11, 12]],
  );
  // The Node host on the same snapshot, asked with the same settings. Its folder cannot be made
  // (it lies under a file), so nothing is written: a record that cannot be kept never stops it.
  const node = createCompanionHost({ rom: new Uint8Array(0), dataDir: join(import.meta.filename, "nowhere") });
  node.sink.deliver({ frame: 1, ram: ram(1, 0, 3), events: [] });
  let body = "";
  const res = { writeHead() {}, end: (text: string) => (body = text) } as unknown as ServerResponse;
  assert.equal(
    await node.routes(
      { method: "GET" } as IncomingMessage,
      res,
      new URL("http://x/companion/panels?automap=with&notes=off&foes=off&compare=off&item=0"),
    ),
    true,
  );
  assert.deepEqual(JSON.parse(body), JSON.parse(JSON.stringify(views)));
});

test("a pin from a panel is kept under the game's id and is there after a reload", async () => {
  const store = new MemoryStore();
  const first = await page(store);
  first.offer(ram(0, 0, 3));
  first.offer(ram(1, 0, 3));
  const area = first.views().automap.area;
  // The panel page posts the pin on the channel; the game page's host answers with new views at once.
  const before = first.posted.length;
  first.host.receive(readMessage({ kind: "act", game: MM2.game.id, action: { kind: "note", area, x: 3, y: 0, text: "danger" } })!);
  assert.equal(first.posted.length, before + 1, "the new views are posted without waiting for a snapshot");
  assert.deepEqual((first.posted.at(-1) as ViewsMessage).views, first.views());
  assert.deepEqual(first.views().automap.notes, [{ x: 3, y: 0, text: "danger" }]);
  // An act for another game, or one that is not an action, changes nothing.
  first.host.receive({ kind: "act", game: "another-game", action: { kind: "note", area, x: 2, y: 0, text: "shop" } });
  first.host.act("nonsense");
  first.host.act({ kind: "note", area, x: 99, y: 0, text: "shop" });
  assert.equal(first.views().automap.notes.length, 1);
  await settle();
  assert.deepEqual(await store.keys("companion/"), [keptKey(MM2.game.id, AUTOMAP_FILE)]);
  // The page is opened again: the squares stood on and the pin come back from the store.
  const second = await page(store);
  second.offer(ram(0, 0, 3));
  assert.deepEqual(second.views().automap.notes, [{ x: 3, y: 0, text: "danger" }]);
  // (The made-up game has no Auto-Map record of its own, so the companion's record is asked for.)
  second.host.act({ kind: "set", settings: { automap: "always" } });
  assert.ok(second.views().automap.cells[1] >= 0, "the square stood on last time is still on the map");
  // An empty pin removes it.
  second.host.act({ kind: "note", area, x: 3, y: 0, text: "" });
  assert.deepEqual(second.views().automap.notes, []);
});

test("a setting changed on a panel is obeyed at once and kept", async () => {
  const store = new MemoryStore();
  const first = await page(store);
  first.offer(ram(1, 0));
  assert.equal(first.views().automap.on, false, "as the original game: no map without a Cartographer");
  first.host.act({ kind: "set", settings: { automap: "always" } });
  assert.equal(first.views().automap.on, true);
  assert.equal(first.views().settings.automap, "always");
  first.host.act({ kind: "set", settings: { foes: "everything", notes: "hints" } });
  assert.deepEqual(
    first.views().settings,
    { ...ORIGINAL, automap: "always", notes: "hints" },
    "a value that is not one of the setting's is as the original game",
  );
  await settle();
  const second = await page(store);
  second.offer(ram(1, 0));
  assert.equal(second.views().settings.automap, "always");
  assert.equal(second.views().automap.on, true);
  assert.deepEqual(
    settingsFrom(JSON.parse(new TextDecoder().decode((await store.get(keptKey(MM2.game.id, SETTINGS_FILE)))!.bytes))),
    second.views().settings,
  );
});

test("what a game keeps: read by name, written as JSON, and never anything else's", async () => {
  const store = new MemoryStore();
  await store.set("companion/might-and-magic-2/automap.json", new TextEncoder().encode("{not json"));
  await store.set("companion/another-game/automap.json", new TextEncoder().encode('{"a":1}'));
  await store.set("rom/x", new Uint8Array([1, 2, 3]));
  const setup = await panelSetup(companionStore(store, "might-and-magic-2"), new Uint8Array([1, 2, 3]));
  assert.deepEqual(setup.kept, {}, "an unreadable record is left out, and another game's is not this one's");
  assert.deepEqual(setup.rom, new Uint8Array([1, 2, 3]));
  assert.equal((await panelSetup(companionStore(store, "might-and-magic-2"), new Uint8Array(0))).rom, null);
  setup.keep("bestiary.json", { 4: { fights: 1 } });
  setup.keep("../save/state0.bin", { no: 1 });
  setup.keep(
    "loop.json",
    (() => {
      const o: Record<string, unknown> = {};
      o.o = o;
      return o;
    })(),
  );
  await settle();
  assert.deepEqual(await store.keys("companion/might-and-magic-2/"), [
    "companion/might-and-magic-2/automap.json",
    "companion/might-and-magic-2/bestiary.json",
  ]);
  assert.equal(new TextDecoder().decode((await store.get("companion/might-and-magic-2/automap.json"))!.bytes), "{not json", "left alone");
  assert.deepEqual((await panelSetup(companionStore(store, "might-and-magic-2"), null)).kept, { "bestiary.json": { 4: { fights: 1 } } });
});

test("touch on the map: the square under a point, the line for it, the stock pins, a setting's next value", () => {
  const box = { left: 10, top: 20, width: 160, height: 160 };
  assert.deepEqual(squareAt(box, 10, 179), { x: 0, y: 0 }, "y 0 is the bottom row");
  assert.deepEqual(squareAt(box, 169, 20), { x: 15, y: 15 });
  assert.deepEqual(squareAt(box, 85, 145), { x: 7, y: 3 });
  assert.equal(squareAt(box, 9, 100), null);
  assert.equal(squareAt(box, 100, 181), null);
  assert.equal(squareAt({ ...box, width: 0 }, 50, 50), null);
  assert.deepEqual(STOCK_PINS, ["locked", "come back", "danger", "shop", "quest"]);
  assert.ok(HOLD_MS >= 400 && HOLD_MS <= 800);
  const map = {
    on: true,
    why: "",
    area: 1,
    title: "",
    cells: [],
    party: { x: 0, y: 0, facing: "N" as const },
    cartographer: true,
    notes: [{ x: 3, y: 0, text: "shop" }],
    outdoor: false,
  };
  assert.equal(
    pickedLine(map, { x: 3, y: 0 }, [
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
    ]),
    "Square 3, 0: 3 steps. Pin: shop.",
  );
  assert.equal(pickedLine(map, { x: 1, y: 0 }, [{ x: 1, y: 0 }]), "Square 1, 0: 1 step.");
  assert.equal(pickedLine(map, { x: 0, y: 0 }, []), "Square 0, 0: the party is here.");
  assert.equal(pickedLine(map, { x: 9, y: 9 }, null), "Square 9, 9: no way known yet.");
  const list = [{ value: "a" }, { value: "b" }, { value: "c" }];
  assert.equal(nextOf(list, "a"), "b");
  assert.equal(nextOf(list, "c"), "a");
  assert.equal(nextOf(list, "zzz"), "a");
});

test("the channel carries a panel's act, checked like its other messages", () => {
  assert.deepEqual(readMessage({ kind: "act", game: "g", action: { kind: "note" } }), { kind: "act", game: "g", action: { kind: "note" } });
  assert.equal(readMessage({ kind: "act", game: "g" }), null);
  assert.equal(readMessage({ kind: "act", action: 1 }), null);
});
