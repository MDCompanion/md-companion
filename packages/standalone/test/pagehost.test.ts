// Companion panels with no server: the page host turns the
// player's work-RAM snapshots into a game's panel views and posts them on the channel; the
// page's stand-in for the server hands it the snapshots; the panel page sizes itself from its
// address. Invented work RAM only, no game data.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { GAMES } from "../../games/index.ts";
import { createCompanionHost } from "../../games/phantasy-star-4/host.ts";
import { HP_AT, HP_MAX_AT, LEVEL_AT, PARTY, RECORD, TP_AT } from "../../games/phantasy-star-4/bot/read.ts";
import type { PanelViews } from "../../games/phantasy-star-4/panels.ts";
import { encodeState } from "../../machine/src/state.ts";
import { PageHost } from "../pagehost.ts";
import { PANEL_CHANNEL, readMessage } from "../panelchannel.ts";
import type { PanelMessage, ViewsMessage } from "../panelchannel.ts";
import { edgeCheckLine, surfaceSize } from "../panelpage.ts";
import { MemoryStore, answer, companionStore } from "../routes.ts";

const PS4 = GAMES.find((g) => g.game.id === "phantasy-star-4")!;

/** Work RAM with a party of one: a member named by window-charset bytes, with level and points. */
function partyRam(name: number[], level: number, hp: number): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[PARTY] = 0;
  ram[PARTY + 1] = 0xff;
  const base = RECORD;
  ram.set(name, base);
  ram[base + name.length] = 0xfe;
  const word = (at: number, v: number) => ((ram[at] = v >> 8), (ram[at + 1] = v & 0xff));
  word(base + LEVEL_AT, level);
  word(base + HP_AT, hp);
  word(base + HP_MAX_AT, 40);
  word(base + TP_AT, 5);
  word(base + TP_AT + 2, 9);
  return ram;
}

function host(everyMs = 250) {
  let clock = 0;
  const posted: PanelMessage[] = [];
  const h = new PageHost({ id: PS4.game.id, title: PS4.game.title }, PS4.pagePanels!, (m) => posted.push(m), { everyMs, now: () => clock });
  return { h, posted, tick: (ms: number) => (clock += ms) };
}

test("an explicit panel refresh gets the new cursor through the ordinary delivery delay", () => {
  const { h } = host();
  const ram = partyRam([1], 1, 10);
  assert.equal(h.offer(120, ram), true);
  assert.equal(h.offer(121, ram), false);
  assert.equal(h.offer(122, ram, [{ frame: 122, kind: "panel_refresh", fields: {}, data: new Uint8Array() }]), true);
  assert.equal(h.offer(123, ram), false);
});

test("the page host turns a snapshot into the game's panel views, the same as the Node host's", () => {
  assert.ok(PS4.pagePanels, "Phantasy Star IV has panels that run in the page");
  const ram = partyRam([1, 57], 7, 33);
  const { h, posted } = host();
  assert.equal(h.offer(120, ram), true);
  assert.equal(posted.length, 1);
  const m = posted[0] as ViewsMessage;
  assert.equal(m.kind, "views");
  assert.equal(m.game, "phantasy-star-4");
  assert.equal(m.title, "Phantasy Star IV");
  assert.equal(m.frame, 120);
  const views = m.views as PanelViews;
  assert.deepEqual(
    views.party.map((p) => [p.name, p.level, p.hp, p.hpMax, p.tp, p.tpMax]),
    [["Aa", 7, 33, 40, 5, 9]],
  );
  assert.equal(views.area.on, false);
  // The views cross the channel as they are: plain JSON.
  assert.deepEqual(JSON.parse(JSON.stringify(views)), views);
  // The Node host on the PC runs the same panel code on the same snapshot.
  const node = createCompanionHost({ rom: new Uint8Array(0), dataDir: "" });
  node.sink.deliver({ frame: 120, ram, events: [] });
  const fromNode = node.status() as PanelViews;
  assert.deepEqual({ party: fromNode.party, area: fromNode.area, scene: fromNode.scene }, views);
});

test("the page host looks at a few snapshots a second, and posts only when the views change", () => {
  const { h, posted, tick } = host(250);
  const ram = partyRam([2], 3, 10);
  assert.equal(h.offer(4, ram), true);
  tick(100);
  assert.equal(h.offer(8, ram), false, "too soon: not looked at");
  tick(200);
  assert.equal(h.offer(12, ram), true, "looked at");
  assert.equal(posted.length, 1, "nothing changed: nothing posted");
  tick(250);
  assert.equal(h.offer(16, partyRam([2], 3, 9)), true);
  assert.equal(posted.length, 2);
  assert.equal(((posted[1] as ViewsMessage).views as PanelViews).party[0].hp, 9);
  assert.equal(h.offer(20, null), false, "an events-only delivery has no snapshot");
  assert.deepEqual(h.cost.observed, 3);
  assert.equal(h.cost.offered, 5);
});

test("a panel page that says hello gets the latest views; the heartbeat repeats them; the page says bye", () => {
  const { h, posted } = host();
  h.receive({ kind: "hello" });
  assert.equal(posted.length, 0, "nothing to send before the first snapshot");
  const shown: ViewsMessage[] = [];
  h.listen((m) => shown.push(m));
  h.offer(4, partyRam([3], 1, 1));
  assert.equal(shown.length, 1, "the game page's own panels get each change");
  h.receive({ kind: "hello" });
  h.beat();
  assert.equal(posted.length, 3);
  assert.deepEqual(posted[1], posted[0]);
  assert.deepEqual(posted[2], posted[0]);
  assert.equal(shown.length, 1, "repeats are for other pages only");
  h.bye();
  assert.deepEqual(posted[3], { kind: "bye", game: "phantasy-star-4" });
});

test("the channel's messages are checked, and its name is written in one place", () => {
  assert.deepEqual(readMessage({ kind: "hello" }), { kind: "hello" });
  assert.deepEqual(readMessage({ kind: "bye", game: "g" }), { kind: "bye", game: "g" });
  const views = { kind: "views", game: "g", title: "G", frame: 3, views: { a: 1 } };
  assert.deepEqual(readMessage(views), views);
  for (const bad of [null, 3, "hello", {}, { kind: "views", game: "g" }, { kind: "bye" }, { kind: "cmd" }])
    assert.equal(readMessage(bad), null, JSON.stringify(bad));
  // The channel's name appears in no other file of the page.
  const root = resolve(import.meta.dirname, "../..");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".ts") && !path.includes(`${join("standalone", "test")}`)) files.push(path);
    }
  };
  walk(root);
  const naming = files.filter((f) => readFileSync(f, "utf8").includes(PANEL_CHANNEL));
  assert.deepEqual(
    naming.map((f) =>
      f
        .slice(root.length + 1)
        .split("\\")
        .join("/"),
    ),
    ["standalone/panelchannel.ts"],
  );
});

test("with page panels the stand-in has a companion: hello says so and each push reaches the page host", async () => {
  const store = new MemoryStore();
  const got: [number, Uint8Array | null][] = [];
  const feed = (frame: number, ram: Uint8Array | null) => void got.push([frame, ram]);
  const req = (method: string, path: string, body: Uint8Array | null = null) => ({ method, path, query: new URLSearchParams(), body });
  const text = (b: Uint8Array | null) => new TextDecoder().decode(b!);
  assert.deepEqual(JSON.parse(text((await answer(store, "phantasy-star-4", req("GET", "/native/hello"), undefined, feed))!.body)), {
    companion: true,
    owner: "",
  });
  const ram = partyRam([4], 2, 2);
  const pushed = (await answer(
    store,
    "phantasy-star-4",
    req("POST", "/native/push", encodeState({ frame: 64, ram, events: [] })),
    undefined,
    feed,
  ))!;
  assert.equal(pushed.status, 200);
  assert.deepEqual(JSON.parse(text(pushed.body)), { commands: [] });
  assert.equal(got.length, 1);
  assert.equal(got[0][0], 64);
  assert.deepEqual(got[0][1], ram);
  await answer(store, "phantasy-star-4", req("POST", "/native/push", encodeState({ frame: 65, ram: null, events: [] })), undefined, feed);
  assert.deepEqual(got[1], [65, null]);
  assert.equal(
    (await answer(store, "phantasy-star-4", req("POST", "/native/push", new Uint8Array([1, 2, 3])), undefined, feed))!.status,
    400,
  );
  assert.equal((await answer(store, "phantasy-star-4", req("POST", "/native/shot"), undefined, feed))!.status, 404);
  // Without page panels, no companion.
  assert.deepEqual(JSON.parse(text((await answer(store, "phantasy-star-4", req("GET", "/native/hello")))!.body)), {
    companion: false,
    owner: "",
  });
  assert.equal(
    (await answer(store, "phantasy-star-4", req("POST", "/native/push", encodeState({ frame: 1, ram, events: [] }))))!.status,
    404,
  );
});

test("the panel page takes its size and millimetres from the address, in device pixels", () => {
  const q = (s: string) => new URLSearchParams(s);
  assert.deepEqual(surfaceSize(q("size=1280x960&mm=14"), { width: 800, height: 600 }, 1), { width: 1280, height: 960, mm: 14 });
  assert.deepEqual(surfaceSize(q("size=1280x960&mm=14"), { width: 800, height: 600 }, 2), { width: 640, height: 480, mm: 7 });
  // No millimetres: scaled as the Duo's bottom screen (91 x 69 mm) would be.
  assert.deepEqual(surfaceSize(q("size=1280x960"), { width: 800, height: 600 }, 1), {
    width: 1280,
    height: 960,
    mm: Math.min(1280 / 91, 960 / 69),
  });
  // No size: the window.
  assert.deepEqual(surfaceSize(q("panel=1"), { width: 910, height: 1380 }, 1), { width: 910, height: 1380, mm: 10 });
  assert.deepEqual(surfaceSize(q("size=huge&mm=-3"), { width: 91, height: 69 }, 1), { width: 91, height: 69, mm: 1 });
});

test("asked to fit, the panel page is never larger than its window; the window's own rounding is left alone", () => {
  const q = (s: string) => new URLSearchParams(s);
  // The handheld's bottom screen at its web view's ratio: 568.89 x 426.67 CSS pixels.
  const whole = { width: 1280 / 2.25, height: 960 / 2.25, mm: 14.02 / 2.25 };
  const named = q("panel=1&size=1280x960&mm=14.02&fit=1");
  assert.deepEqual(surfaceSize(named, { width: 569, height: 427 }, 2.25), whole, "the window rounded up");
  assert.deepEqual(surfaceSize(named, { width: 568, height: 426 }, 2.25), whole, "the window rounded down");
  assert.deepEqual(surfaceSize(named, { width: 0, height: 0 }, 2.25), whole, "a window not yet laid out");
  // Android keeps 48 device pixels at the bottom for a bar: the last row stays in the window.
  assert.deepEqual(surfaceSize(named, { width: 569, height: 405 }, 2.25), { ...whole, height: 405 });
  // Not asked: the size named, as a preview in a smaller window needs.
  assert.equal(surfaceSize(q("panel=1&size=1280x960&mm=14.02"), { width: 569, height: 405 }, 2.25).height, 960 / 2.25);
});

test("the edge check's line gives each layer's size in device pixels, with the app's own account when there is one", () => {
  const sizes = { named: "1280x960", viewport: { width: 569, height: 405 }, surface: { width: 1280 / 2.25, height: 405 }, dpr: 2.25 };
  assert.equal(edgeCheckLine({ ...sizes, app: null }), "named 1280x960 | page 1280x911 (569x405 at 2.25) | panels 1280x911");
  assert.equal(
    edgeCheckLine({ ...sizes, app: "screen 1280x960, window 1280x960" }),
    "named 1280x960 | page 1280x911 (569x405 at 2.25) | panels 1280x911 | app: screen 1280x960, window 1280x960",
  );
});

test("a fuller companion (PagePanels.observe) takes every delivery and its events; its version saves comparing views; panels' actions reach it", async () => {
  const taken: [number, boolean, string[]][] = [];
  const acted: unknown[] = [];
  let version = "v1";
  const panels = {
    panels: [],
    observe: async (ctx: { rom: Uint8Array }) => ({
      take: (frame: number, ram: Uint8Array | null, events: { kind: string }[]) =>
        void taken.push([frame, !!ram, events.map((e) => e.kind)]),
      views: () => ({ version, rom: ctx.rom.length }),
      version: () => version,
      act: (a: unknown) => void acted.push(a),
    }),
  };
  let clock = 0;
  const posted: PanelMessage[] = [];
  const store = new MemoryStore();
  const h = await PageHost.open(
    { id: "g", title: "G" },
    panels,
    (m) => posted.push(m),
    { rom: new Uint8Array(3), store: companionStore(store, "g"), now: () => 0 },
    { now: () => clock },
  );
  const ev = (kind: string) => ({ frame: 1, kind, fields: {}, data: new Uint8Array(0) });
  assert.equal(h.offer(1, null, [ev("text")]), false, "events only: taken, not looked at");
  assert.equal(h.offer(2, new Uint8Array(4), []), true);
  clock += 30;
  assert.equal(h.offer(3, new Uint8Array(4), [ev("scene")]), false, "too soon to look, but taken");
  assert.deepEqual(taken, [
    [1, false, ["text"]],
    [2, true, []],
    [3, true, ["scene"]],
  ]);
  assert.equal(posted.length, 1);
  assert.deepEqual((posted[0] as ViewsMessage).views, { version: "v1", rom: 3 });
  clock += 300;
  h.offer(4, new Uint8Array(4));
  assert.equal(posted.length, 1, "same version: not posted again");
  assert.equal(h.latest()!.frame, 4);
  version = "v2";
  h.receive({ kind: "act", game: "g", action: { kind: "label" } });
  h.receive({ kind: "act", game: "other", action: 1 });
  assert.deepEqual(acted, [{ kind: "label" }], "only this game's actions");
  h.offer(5, new Uint8Array(4));
  assert.equal(posted.length, 2, "an action makes the next delivery look again at once");
  assert.deepEqual(readMessage({ kind: "act", game: "g", action: { a: 1 } }), { kind: "act", game: "g", action: { a: 1 } });
  assert.equal(readMessage({ kind: "act", game: "g" }), null);
});

test("the stand-in hands each delivery's events to the page host, and a game's companion storage is kept under its id", async () => {
  const store = new MemoryStore();
  const got: unknown[][] = [];
  const feed = (frame: number, ram: Uint8Array | null, events: unknown[]) => got.push([frame, ram, events]);
  const text = { frame: 7, kind: "text", fields: { message: "1" }, data: Uint8Array.from([5, 6]) };
  const body = encodeState({ frame: 8, ram: null, events: [text, { nonsense: true }] });
  await answer(store, "shining-force-2", { method: "POST", path: "/native/push", query: new URLSearchParams(), body }, undefined, feed);
  assert.equal(got.length, 1);
  assert.deepEqual(got[0], [8, null, [text]], "events kept as sent; anything malformed left out");
  const kept = companionStore(store, "shining-force-2");
  await kept.set("log/a/meta", Uint8Array.from([1]));
  assert.deepEqual(await store.keys("companion/"), ["companion/shining-force-2/log/a/meta"]);
  assert.deepEqual(await kept.keys("log/"), ["log/a/meta"]);
  assert.deepEqual(await kept.get("log/a/meta"), Uint8Array.from([1]));
  assert.equal(await companionStore(store, "other").get("log/a/meta"), null);
});
