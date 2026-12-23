// The companion run inside the page (pagecompanion.ts): the same deliveries give the same views as
// the PC's working part (session.ts, which host.ts wraps), and what it keeps in the page's storage
// (the companion kit's pagelog.ts) brings the same playthrough back next time. Invented snapshots
// and events, storage in memory: no disk, no game data.

import { test } from "node:test";
import assert from "node:assert/strict";
import { CHUNK, LOG_SCHEMA, PageShelf } from "../../../companion-kit/src/pagelog.ts";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import type { LoggedEvent, StoredEvent } from "../../../companion-kit/src/store.ts";
import { GAMES } from "../../index.ts";
import { COPY_BYTES } from "../mapimage.ts";
import { hashBytes as copyHash } from "../../shared/fog.ts";
import { FLAG, MAP } from "../memory-map.ts";
import { openPageCompanion } from "../pagecompanion.ts";
import { CompanionSession, RisingFrames } from "../session.ts";
import type { LogShelf } from "../session.ts";
import { blankRam, putRecord, setFlag } from "./images.ts";
import { panelContext } from "../companion/ui.ts";

const none = new Uint8Array(0);
const hook = (frame: number, kind: string, fields: Record<string, string>, data = none) => ({ frame, kind, fields, data });
const ROM = new Uint8Array(0x400);
const NOW = Date.parse("2026-12-05T10:00:00Z");

function partyRam(): Uint8Array {
  const ram = blankRam();
  ram[MAP.map.addr] = 3;
  putRecord(ram, MAP.allies.addr, 0, { name: "AB", level: 1, hpMax: 12, items: [4] });
  putRecord(ram, MAP.allies.addr, 1, { name: "C", level: 1, hpMax: 11 });
  setFlag(ram, FLAG.joined);
  return ram;
}

/** A map copy of the right size (its contents do not matter here). */
const copy = (() => {
  const c = new Uint8Array(COPY_BYTES);
  for (let i = 0; i < c.length; i++) c[i] = (i * 7) & 0xff;
  return c;
})();

type Delivery = { frame: number; ram: Uint8Array | null; events: ReturnType<typeof hook>[] };
function stretch(): Delivery[] {
  const ram = partyRam();
  const out: Delivery[] = [
    { frame: 2, ram: null, events: [hook(2, "campaign", { id: "tagA" })] },
    { frame: 10, ram: ram.slice(), events: [] },
    {
      frame: 12,
      ram: null,
      events: [hook(12, "text", { message: "9", kind: "dialogue", speaker: "4", map: "3", battle: "" }, Uint8Array.from([2, 3]))],
    },
    {
      frame: 14,
      ram: null,
      events: [
        hook(14, "scene", { kind: "exploring", detail: "" }),
        hook(14, "map_picture", { map: "3", plane: "A", backdrop: "5" }, copy),
      ],
    },
    { frame: 200, ram: ram.slice(), events: [hook(200, "save_slot", { slot: "0", op: "saved" })] },
  ];
  setFlag(ram, FLAG.joined + 1);
  out.push({ frame: 204, ram: ram.slice(), events: [] });
  return out;
}

/** The page's storage, in memory. */
function memoryStore(): PanelStore & { map: Map<string, Uint8Array> } {
  const map = new Map<string, Uint8Array>();
  return {
    map,
    get: async (k) => map.get(k) ?? null,
    set: async (k, b) => void map.set(k, b.slice()),
    keys: async (p) => [...map.keys()].filter((k) => k.startsWith(p)).sort(),
  };
}

/** A shelf of plain logs in memory, standing in for the PC's files (store.ts's rules). */
function plainShelf(): LogShelf {
  const logs = new Map<
    string,
    { campaign: string; events: StoredEvent[]; append(e: LoggedEvent, s: string, src: string): StoredEvent | null }
  >();
  return {
    open(key) {
      let log = logs.get(key);
      if (!log) {
        const events: StoredEvent[] = [];
        const ids = new Set<string>();
        log = {
          campaign: key,
          events,
          append(e, session, source) {
            if (typeof e.id === "string" && ids.has(e.id)) return null;
            if (typeof e.id === "string") ids.add(e.id);
            const stored = { schema: LOG_SCHEMA, campaign: key, session, source, seq: events.length + 1, ...e } as StoredEvent;
            events.push(stored);
            return stored;
          },
        };
        logs.set(key, log);
      }
      return log;
    },
    latest: () => null,
    keepFile: () => {},
  };
}

test("in the page, the same deliveries give the same views as the PC's companion", async () => {
  const store = memoryStore();
  const page = await openPageCompanion({ rom: ROM, store, now: () => NOW }, { session: "s1", later: null });
  const pc = new CompanionSession(ROM, plainShelf(), { session: "s1", now: () => NOW });
  const frames = new RisingFrames();
  for (const d of stretch()) {
    page.take(d.frame, d.ram, d.events);
    const at = frames.delivery(d.frame);
    for (const e of d.events) pc.hook({ ...e, frame: frames.event(e.frame, at) });
    if (d.ram) pc.snapshot(at, d.ram);
  }
  const before = page.version!();
  const views = page.views();
  assert.equal(views.view.playthrough, "tagA");
  assert.deepEqual(views.view, pc.view());
  assert.deepEqual(views.live, pc.live());
  assert.deepEqual(views.lines, pc.lines());
  assert.equal(views.lines.length, 1);
  assert.equal(views.view.saves.length, 1, "the game's own save is in the log");
  // The map's picture: where its copy is kept, as host.ts names the file.
  assert.deepEqual(views.pictures, { 3: { file: `3-${copyHash(copy)}.bin`, backdrop: 5, roof: null } });
  assert.equal(views.logDir, "log/tagA");
  assert.equal(views.view.maps.find((m) => m.map === 3)?.picture, true);
  // Squares the wide view showed beyond the console's picture count as seen.
  assert.equal(pc.tracker.seen.has(3, 60, 60), false);
  pc.hook({ kind: "seen_squares", frame: 1e6, fields: { map: "3", x0: "59", y0: "59", x1: "60", y1: "60" }, data: new Uint8Array(0) });
  assert.equal(pc.tracker.seen.has(3, 60, 60), true);
  // The views cross the channel as they are.
  assert.deepEqual(JSON.parse(JSON.stringify(views)), views);
  assert.equal(page.version!(), before, "nothing new: the same version");
  // A name the player gives a map, from a panel anywhere.
  page.act!({ kind: "label", what: "map", index: 3, label: "Home" });
  assert.notEqual(page.version!(), before);
  assert.equal(page.views().view.labels.map[3], "Home");
});

test("what the page companion keeps comes back next time, under the game's own keys", async () => {
  const store = memoryStore();
  const first = await openPageCompanion({ rom: ROM, store, now: () => NOW }, { session: "s1", later: null });
  for (const d of stretch()) first.take(d.frame, d.ram, d.events);
  first.close!();
  await first.shelf.flush();
  const keys = [...store.map.keys()].sort();
  assert.deepEqual(keys, ["log/tagA/events/000000", `log/tagA/maps/3-${copyHash(copy)}.bin`, "log/tagA/meta"]);
  assert.deepEqual(store.map.get(`log/tagA/maps/3-${copyHash(copy)}.bin`), copy);
  // Next session: nothing delivered yet, and the last playthrough is on show, journal and all.
  const second = await openPageCompanion({ rom: ROM, store, now: () => NOW + 60_000 }, { session: "s2", later: null });
  const again = second.views();
  const was = first.views();
  assert.equal(again.view.playthrough, "tagA");
  assert.deepEqual(again.lines, was.lines);
  assert.deepEqual(again.view.roster, was.view.roster);
  assert.deepEqual(again.pictures, was.pictures);
  assert.equal(again.live.connected, false);
  // ...but no game is under way yet: the panels get nothing of it (the Last time card keeps its names).
  assert.equal(again.live.playing, false);
  const idle = panelContext(again.view, again.live, [...again.lines], "handheld", async () => false);
  assert.ok(again.view.maps.length > 0 && again.lines.length > 0);
  assert.equal(idle.view.maps.length, 0);
  assert.equal(idle.lines.length, 0);
  assert.equal(idle.member(0), "Ab");
  // The same line seen again (a saved state loaded) is not logged twice.
  for (const d of stretch()) second.take(d.frame, d.ram, d.events);
  assert.equal(second.views().lines.length, 1);
  assert.equal(second.views().live.playing, true);
});

test("the page's log: store.ts's numbering and once-only ids, CHUNK events to a key, only changes written", async () => {
  const store = memoryStore();
  let timer: (() => void) | null = null;
  const shelf = await PageShelf.load(store, { now: () => NOW, later: (fn) => (timer = fn) });
  const log = shelf.open("p:1");
  assert.equal(log.dir, "log/p_1", "the same folder-safe name as on disk");
  for (let i = 0; i < CHUNK + 3; i++) assert.ok(log.append({ type: "x", n: i }, "s", "native"));
  assert.equal(log.append({ type: "y", id: "once" }, "s", "native")?.seq, CHUNK + 4);
  assert.equal(log.append({ type: "y", id: "once" }, "s", "native"), null);
  assert.ok(timer, "a write is due");
  timer!();
  await shelf.flush();
  assert.deepEqual([...store.map.keys()].sort(), ["log/p_1/events/000000", "log/p_1/events/000001", "log/p_1/meta"]);
  const firstChunk = store.map.get("log/p_1/events/000000");
  log.append({ type: "z" }, "s", "native");
  await shelf.flush();
  assert.equal(store.map.get("log/p_1/events/000000"), firstChunk, "a full chunk is never written again");
  const back = await PageShelf.load(store, { later: null });
  const reread = back.open("p:1");
  assert.equal(reread.events.length, CHUNK + 5);
  assert.deepEqual(
    reread.events.map((e) => e.seq),
    Array.from({ length: CHUNK + 5 }, (_, i) => i + 1),
  );
  assert.equal(reread.append({ type: "y", id: "once" }, "s", "native"), null, "ids read back too");
  assert.equal(back.latest(), "p:1");
  assert.deepEqual(
    back.list().map((m) => m.key),
    ["p:1"],
  );
});

test("Shining Force II is registered with the page host, all five panels, and frames only go up", () => {
  const sf2 = GAMES.find((g) => g.game.id === "shining-force-2")!;
  assert.ok(sf2.pagePanels?.observe, "its companion opens in the page");
  assert.equal(sf2.pagePanels.views, undefined);
  assert.deepEqual(
    sf2.pagePanels.panels.map((p) => p.id),
    ["maps", "battle", "party", "items", "journal"],
  );
  assert.ok(sf2.pagePanels.panels.every((p) => p.title.length <= 12));
  const f = new RisingFrames();
  assert.equal(f.delivery(100), 100);
  assert.equal(f.delivery(4), 101, "a state loaded: the count carries on");
  assert.equal(f.event(2, 101), 99);
  assert.equal(f.delivery(10), 107);
});

test("a save loaded on the title screen is logged in the playthrough that starts from it", () => {
  const shelf = plainShelf();
  const s = new CompanionSession(ROM, shelf, { now: () => NOW, session: "s1" });
  s.hook(hook(1, "campaign", { id: "" }));
  s.hook(hook(5, "save_slot", { slot: "1", op: "loaded" }));
  s.hook(hook(9, "campaign", { id: "tagA" }));
  s.hook(hook(11, "campaign", { id: "" }));
  s.hook(hook(12, "save_slot", { slot: "0", op: "loaded" }));
  s.hook(hook(13, "jump", {}));
  s.hook(hook(14, "campaign", { id: "tagB" }));
  const types = (key: string) => shelf.open(key).events.map((e) => [e.type, (e as { slot?: number }).slot]);
  assert.deepEqual(types("tagA"), [["game_loaded", 1]]);
  assert.deepEqual(types("tagB"), [], "a saved state put in later is not that load");
});

test("a new map copy (a roof taken off) is in storage at once, for the panels to draw", async () => {
  const store = memoryStore();
  const pc = await openPageCompanion({ rom: ROM, store, now: () => NOW }, { session: "s1", later: () => {} }); // the timed write never comes
  pc.take(2, null, [hook(2, "campaign", { id: "tagA" })]);
  pc.take(14, null, [hook(14, "map_picture", { map: "3", plane: "A", backdrop: "5" }, copy)]);
  await new Promise((done) => setTimeout(done, 0)); // the write already under way lands
  assert.deepEqual(store.map.get(`log/tagA/maps/3-${copyHash(copy)}.bin`), copy);
});
