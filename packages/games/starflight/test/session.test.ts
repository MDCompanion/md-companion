// Starflight: the companion session in the page (session.ts, pagecompanion.ts).
//
// With saved answers (skipped without them): invented test logs kept in the gitignored local/ folder,
// replayed here, give the leads, route, travel log, goals, "Last time", journal, visits and planets
// saved with them. With a ROM in the library and a test position: the session fed by the machine as
// the page feeds it keeps a playthrough's log in a page store with `t` on every line, takes the
// panels' actions, and reads the same back after a restart.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CompanionFeed } from "../../../companion-kit/src/feed.ts";
import { CHUNK, PageShelf, safeName } from "../../../companion-kit/src/pagelog.ts";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { watch } from "../companion.ts";
import { game } from "../module.ts";
import { OBJECTIVES } from "../core/data/objectives-data.ts";
import { validateObjectives, workForEngine } from "../core/index.ts";
import type { ObjectiveDef, WorkFile } from "../core/index.ts";
import { openPageCompanion } from "../pagecompanion.ts";
import { StarflightSession } from "../session.ts";
import { ownRomFile } from "./ownfiles.ts";
import { localPath } from "../../shared/localdata.ts";

/** A page store in memory (IndexedDB in the page). */
function memoryStore(map = new Map<string, Uint8Array>()): PanelStore & { map: Map<string, Uint8Array> } {
  return {
    map,
    get: async (k) => map.get(k) ?? null,
    set: async (k, b) => void map.set(k, b.slice()),
    keys: async (p) => [...map.keys()].filter((k) => k.startsWith(p)).sort(),
  };
}

const enc = (s: string) => new TextEncoder().encode(s);

// To write objectives-data.ts again after objectives.json changed: the head of that file, then
// JSON.stringify(json), then ";".
test("the goals data the page imports is objectives.json", () => {
  const json = JSON.parse(readFileSync(join(import.meta.dirname, "../core/data/objectives.json"), "utf8"));
  assert.deepEqual(OBJECTIVES, json);
});

const file = ownRomFile();
const SAVED = localPath("sf7");
const replayReady =
  file && existsSync(join(SAVED, "expected")) ? false : "needs the ROM and the saved test logs with their expected answers";

test("replaying the saved test logs gives the saved answers", { skip: replayReady }, async () => {
  let compared = 0;
  for (const folder of readdirSync(join(SAVED, "expected"))) {
    const dir = join(SAVED, folder);
    const work = join(dir, "invented.work.json");
    let objectives: { defs: ObjectiveDef[]; phrases: Map<string, string> } | undefined;
    if (existsSync(work)) {
      const { file: data, phrases } = workForEngine(JSON.parse(readFileSync(work, "utf8")) as WorkFile);
      assert.deepEqual(validateObjectives(data), []);
      objectives = { defs: data.objectives, phrases };
    }
    for (const name of readdirSync(join(SAVED, "expected", folder))) {
      const expected = JSON.parse(readFileSync(join(SAVED, "expected", folder, name), "utf8"));
      const meta = JSON.parse(readFileSync(join(dir, name.replace(/\.json$/, ""), "campaign.json"), "utf8"));
      const lines = readFileSync(join(dir, name.replace(/\.json$/, ""), "events.jsonl"), "utf8")
        .split("\n")
        .filter((l) => l.trim());
      // The log as the page keeps it: the kit's chunks in the page store.
      const store = memoryStore();
      const base = `log/${safeName(meta.key)}`;
      store.map.set(
        `${base}/meta`,
        enc(JSON.stringify({ key: meta.key, label: meta.captain, tagged: meta.tagged, createdAt: meta.createdAt })),
      );
      for (let n = 0; n * CHUNK < lines.length; n++)
        store.map.set(`${base}/events/${String(n).padStart(6, "0")}`, enc(lines.slice(n * CHUNK, (n + 1) * CHUNK).join("\n") + "\n"));
      const shelf = await PageShelf.load(store, { later: null });
      const session = new StarflightSession(file!, shelf, { now: () => expected.now, objectives });
      assert.ok(session.openLog(meta.key), `${folder}/${name}`);
      const view = JSON.parse(JSON.stringify(session.campaign(expected.now)));
      assert.equal(session.current!.events.length, expected.events, `${folder}/${name}: events`);
      for (const k of ["leads", "plan", "travel", "objectives", "recap", "journal", "visits", "planets", "lastKnown", "lastFuel"]) {
        assert.deepEqual(view[k], expected[k], `${folder}/${name}: ${k}`);
      }
      compared++;
    }
  }
  assert.ok(compared >= 5, `${compared} playthroughs compared`);
});

const rom = file ? cartridgeImage(file) : null;
const POSITION = localPath("runtime/dev/starflight_space_free.state");
const liveReady = rom && existsSync(POSITION) ? false : "needs the ROM and local/runtime/dev/starflight_space_free.state";

test("fed as the page feeds it, the session keeps the playthrough's log with t, takes actions, and reads the same after a restart", {
  skip: liveReady,
}, async () => {
  const state = decodeState(new Uint8Array(readFileSync(POSITION))) as MachineState;
  const m = new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge) });
  const feed = new CompanionFeed(m, () => "fresh", game.atTitle!);
  const w = watch(m, feed);
  m.restore(state);
  w.reset();
  feed.loaded("alpha");
  const store = memoryStore();
  let clock = Date.parse("2026-12-05T10:00:00Z");
  const context = { rom: file!, store, now: () => clock };
  const page = await openPageCompanion(context, { later: null });
  let pending: HookEvent[] = [];
  for (let i = 0; i < 600; i++) {
    m.runFrame();
    w.afterFrame();
    pending.push(...feed.afterFrame());
    // The player delivers every fourth frame: the work RAM and the events since the last.
    if (i % 4 === 3) {
      page.take(m.frame, m.ram.slice(), pending);
      pending = [];
      clock += 67;
    }
  }
  const s = page.session;
  assert.equal(s.supported, true);
  const log = s.current;
  assert.ok(log, "a playthrough is open");
  assert.match(log.campaign, /^alpha-/);
  assert.ok(log.events.length >= 1);
  for (const e of log.events) assert.equal(typeof e.t, "number");
  const view = page.views();
  assert.equal(view.campaign.campaign, log.campaign);
  assert.ok(view.state && view.state.location.class !== "title");
  assert.ok(view.stars.length > 200);

  // The panels' actions: a lead by hand, a stop on the route, home; refusals change nothing.
  const before = log.events.length;
  assert.deepEqual(s.act({ on: "leads", body: { do: "add", x: 10, y: 20, note: "look here" } }), { ok: true });
  assert.deepEqual(s.act({ on: "plan", body: { do: "add", x: 30, y: 40 } }), { ok: true });
  assert.deepEqual(s.act({ on: "plan", body: { do: "home", x: 50, y: 60 } }), { ok: true });
  assert.ok("error" in s.act({ on: "plan", body: { do: "add", x: 999, y: 0 } }));
  assert.ok("error" in s.act({ on: "objectives", body: { do: "mark", id: "nothing", done: true } }));
  assert.equal(log.events.length, before + 3);
  const leads = s.campaign().leads;
  assert.ok(leads.some((l) => l.origin === "manual" && l.system?.x === 10 && l.system?.y === 20 && l.note === "look here"));
  const plan = s.campaign().plan!;
  assert.deepEqual(
    plan.stops.map((p) => [p.x, p.y]),
    [[30, 40]],
  );
  assert.deepEqual([plan.home.x, plan.home.y], [50, 60]);

  // A restart: the page store as it was written, opened again.
  page.close!();
  await page.shelf.flush();
  const again = await openPageCompanion({ ...context, store: memoryStore(new Map(store.map)) }, { later: null });
  assert.equal(again.session.current?.campaign, log.campaign);
  assert.deepEqual(JSON.parse(JSON.stringify(again.session.current!.events)), JSON.parse(JSON.stringify(log.events)));
  const view2 = again.views().campaign;
  assert.deepEqual(view2.leads, s.campaign().leads);
  assert.deepEqual(view2.plan, s.campaign().plan);
});

test("a playthrough split off mid-game starts its own log from a summary of the game", { skip: liveReady }, async () => {
  const m = new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge) });
  const feed = new CompanionFeed(m, () => "fresh", game.atTitle!);
  const w = watch(m, feed);
  m.restore(decodeState(new Uint8Array(readFileSync(POSITION))) as MachineState);
  w.reset();
  const page = await openPageCompanion(
    { rom: file!, store: memoryStore(), now: () => Date.parse("2026-12-05T10:00:00Z") },
    { later: null },
  );
  // Snapshots only: with no campaign tag from the feed the playthrough is known by its captain, the case a split is for.
  const run = (frames: number) => {
    for (let i = 0; i < frames; i++) {
      m.runFrame();
      w.afterFrame();
      feed.afterFrame();
      if (i % 4 === 3) page.take(m.frame, m.ram.slice(), []);
    }
  };
  run(400);
  const first = page.session.current!.campaign;
  assert.deepEqual(page.session.act({ on: "split" }), { ok: true });
  run(40);
  const log = page.session.current!;
  assert.equal(log.campaign, `${first}#2`);
  assert.equal(log.events[0]?.type, "state_discontinuity");
});
