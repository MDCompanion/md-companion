// Starflight's panels: the look's unit rule, what the panels say for a view, and the PC host's routes
// (the session over files). The host tests need a ROM in the library (skipped without it); nothing here
// touches a real playthrough: the data folder is a fresh temporary one.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";
import { CampaignStore } from "../../../companion-kit/src/store.ts";
import { headerParts, newUi } from "../companion/html.ts";
import { goalsHtml } from "../companion/html/goals.ts";
import { journalHtml } from "../companion/html/journal.ts";
import { leadsHtml, pickHtml, routeHtml } from "../companion/html/leads.ts";
import { recapHtml } from "../companion/html/recap.ts";
import { crewHtml, shipHtml } from "../companion/html/ship.ts";
import { systemsHtml } from "../companion/html/systems.ts";
import { deskPanels, followPanel, openRecap, pagePanels, recapShown, recapTabChange } from "../companion/pagepanels.ts";
import { DISPLAY_SETTINGS, keepPanelText, keptPanelText, panelTextScale } from "../companion/paneltext.ts";
import { pickView, systemScale } from "../companion/map.ts";
import { SessionTracker } from "../core/session/tracker.ts";
import { PLANE_BYTES } from "../core/screen/text.ts";
import { convert, panelStyle } from "../companion/style.ts";
import { clipOf, lastTop, nextTop, pagesOf, rowsOf } from "../companion/pages.ts";
import { createCompanionHost } from "../host.ts";
import type { SessionView } from "../session.ts";
import { ownRomFile } from "./ownfiles.ts";

test("the look keeps hairlines and turns every other length into the panel's own units", () => {
  assert.equal(
    convert("a { font-size: 0.9rem; padding: 8px 14px; border: 1px solid red; margin-left: -6px; color: #0b0d12d9; }"),
    "a { font-size: var(--fs-s, max(calc(var(--r) * 0.9), var(--min))); padding: calc(var(--u) * 8) calc(var(--u) * 14); border: 1px solid red; margin-left: calc(var(--u) * -6); color: #0b0d12d9; }",
  );
  assert.ok(!/\drem\b/.test(panelStyle));
  // On the PC page the units are the source's own; on a surface, at Panel text Large, text is
  // 5 layout units and never under 4.
  assert.match(panelStyle, /\.sf\.desk \{ --r: 16px; --u: 1px; --min: 0px;/);
  assert.match(
    panelStyle,
    /\.sf\.touch \{ --r: calc\(var\(--mm\) \* 5\); --u: calc\(var\(--mm\) \* 0\.3125\); --min: calc\(var\(--mm\) \* 4\);/,
  );
});

test("six panels on a surface (Mission holds the goals, leads and route; Planets the systems; Log the journal), eight on the PC page; the map first; the game says which suits the moment", () => {
  assert.deepEqual(
    pagePanels.panels.map((p) => p.id),
    ["map", "bridge", "goals", "systems", "journal", "ship"],
  );
  assert.deepEqual(
    pagePanels.panels.map((p) => p.title),
    ["Map", "Bridge", "Mission", "Planets", "Log", "Ship"],
  );
  assert.deepEqual(
    deskPanels.map((p) => p.id),
    ["map", "goals", "leads", "systems", "journal", "ship", "crew", "bridge"],
  );
  const at = (cls: string) => pagePanels.follow!({ state: { location: { class: cls } } } as unknown as SessionView);
  assert.equal(at("starport"), "ship");
  assert.equal(at("hyperspace"), "map");
  assert.equal(at("surface"), "map");
  assert.equal(at("title"), null);
});

test("with no game and no playthrough every panel says so", () => {
  const v: SessionView = {
    status: { rom: { revision: "REV01", support: "supported", message: "" }, campaign: null, snapshots: 0, frame: 0 },
    state: null,
    stars: [],
    campaign: {
      campaign: null,
      journal: [],
      visits: [],
      planets: [],
      travel: null,
      leads: [],
      recap: null,
      plan: null,
      objectives: [],
      objectivesOn: true,
    },
  };
  const ui = newUi();
  assert.deepEqual(headerParts(v), { date: "--:-- -- ----", where: "no data yet", pos: "", campaign: "" });
  assert.match(shipHtml(v), /Waiting for a game in progress/);
  assert.match(crewHtml(v), /No crew yet/);
  assert.match(journalHtml(v, ui).html, /Message lines appear here/);
  assert.match(systemsHtml(v, ui).html, /Star systems appear here/);
  assert.match(leadsHtml(v, ui).html, /Coordinates mentioned in the game's messages/);
  assert.doesNotMatch(leadsHtml(v, ui).html, /by hand/); // no keys on a second screen
  assert.match(goalsHtml(v, ui).html, /Objectives appear here/);
  assert.equal(routeHtml(v, ui), "");
  assert.equal(pickHtml(v, ui), "");
  assert.match(recapHtml(null, ui), /No earlier play session/);
});

const rom = ownRomFile();
const needsRom = rom ? false : "needs a ROM in the library";

// biome-ignore lint/suspicious/noExplicitAny: the route's JSON, read field by field by the tests
type RouteJson = any;

/** Calls the host's routes as the server does, with a request made here. */
async function ask(
  host: ReturnType<typeof createCompanionHost>,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ code: number; json: RouteJson; text: string }> {
  const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method });
  let code = 0,
    text = "";
  const res = { writeHead: (c: number) => void (code = c), end: (t: string) => void (text = t) };
  assert.equal(await host.routes(req as never, res as never, new URL(path, "http://127.0.0.1")), true);
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON (the journal)
  }
  return { code, json, text };
}

test("the PC host: the view in parts, a panel's actions into the log, and the journal to keep", { skip: needsRom }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "psc-starflight-host-"));
  const empty = createCompanionHost({ rom: rom!, dataDir: join(dir, "none") });
  assert.equal((await ask(empty, "POST", "/companion/act", { on: "leads", body: { do: "add", x: 10, y: 20 } })).code, 400);
  assert.equal(await empty.routes({ method: "GET" } as never, {} as never, new URL("http://127.0.0.1/companion/log?p=x")), false); // the kit's log routes are the server's

  // A playthrough kept from before (invented): with no game running it is the one on show.
  new CampaignStore(dir, "tag-ABCD", "ABCD", true).append(
    {
      type: "text_line",
      id: "t1",
      text: "AN INVENTED LINE: MEET AT 140,60.",
      message: 7,
      stardate: "06:01-02-4620",
      galaxy: { x: 125, y: 100 },
      fuel: 20,
    },
    "s",
    "message",
    1_795_000_000_000,
  );
  const host = createCompanionHost({ rom: rom!, dataDir: dir, now: () => 1_795_000_100_000 });
  const first = (await ask(host, "GET", "/companion/view")).json;
  assert.equal(first.campaign.campaign, "tag-ABCD");
  assert.equal(first.campaign.captain, "ABCD");
  assert.equal(first.state, null);
  assert.equal(first.stars.length, 270);
  assert.deepEqual(
    first.campaign.leads.map((l: { text: string }) => l.text),
    ["140,60"],
  );
  // Asked again with what it has, the page gets the status only.
  const again = (await ask(host, "GET", `/companion/view?s=${first.s}&c=${encodeURIComponent(first.c)}&stars=1`)).json;
  assert.deepEqual(Object.keys(again).sort(), ["c", "s", "status"]);

  const lead = first.campaign.leads[0].id as string;
  assert.equal((await ask(host, "POST", "/companion/act", { on: "leads", body: { do: "note", lead, note: "try this first" } })).code, 200);
  assert.equal((await ask(host, "POST", "/companion/act", { on: "plan", body: { do: "add", x: 140, y: 60 } })).code, 200);
  assert.equal((await ask(host, "POST", "/companion/act", { on: "plan", body: { do: "add", x: 999, y: 60 } })).code, 400);
  assert.equal((await ask(host, "POST", "/companion/act", { on: "nothing" })).code, 400);
  const lines = readFileSync(join(dir, "tag-ABCD", "events.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  assert.deepEqual(
    lines.map((l) => l.type),
    ["text_line", "lead_note", "route_added"],
  );
  assert.ok(lines.every((l) => typeof l.t === "number"));

  const view = (await ask(host, "GET", `/companion/view?s=${first.s}&c=${encodeURIComponent(first.c)}&stars=1`)).json;
  assert.ok(view.campaign && !("state" in view));
  const v: SessionView = { status: view.status, state: null, campaign: view.campaign, stars: first.stars };
  const ui = newUi();
  assert.match(leadsHtml(v, ui).html, /<mark>140,60<\/mark>.*try this first/);
  assert.match(routeHtml(v, ui), /1 stop, then home.*140, 60.*Home 125, 100/);
  // Text: Easy to read (the default) shows the game's capitals in sentence case; As in the game, as the log keeps them.
  assert.match(journalHtml(v, ui).html, /06:01-02-4620 · 125, 100.*An invented line: meet at 140,60\./);
  ui.jfilter = "invented";
  assert.match(journalHtml(v, ui).count, /1 matches/);
  ui.jfilter = "";
  ui.textEasy = false;
  assert.match(journalHtml(v, ui).html, /06:01-02-4620 · 125, 100.*AN INVENTED LINE/);
  assert.match(leadsHtml(v, ui).html, /<mark>140,60<\/mark>/);
  ui.textEasy = true;
  ui.picked = { x: 140, y: 60, star: false, lead: null };
  assert.match(pickHtml(v, ui), /Point at 140, 60 · 42\.7 units/); // from where the log last saw the ship, with the fuel it had
  // What is known there (the open lead), and the course in its own span (left out on a second screen).
  assert.match(pickHtml(v, ui), /<div class="phere">1 open lead here<\/div>/);
  assert.match(pickHtml(v, ui), /<span class="pcourse">fly [^<]*<\/span>/);
  assert.match((await ask(host, "GET", "/companion/journal.md")).text, /AN INVENTED LINE/);
});

test("a surface pages a list by whole lines: never half a line at the top or the bottom", () => {
  // Lines 26 tall from 0, a button 32 tall beside the third line, then lines again; the page is 100 tall.
  const spans = [0, 26, 52, 78, 104, 130, 156, 182, 208].map((t) => ({ top: t, bottom: t + 26 }));
  const rows = rowsOf([...spans, { top: 49, bottom: 81 }]);
  assert.deepEqual(
    rows.slice(0, 4),
    [
      { top: 0, bottom: 26 },
      { top: 26, bottom: 52 },
      { top: 49, bottom: 81 },
      { top: 78, bottom: 104 },
    ],
    "the button and the line beside it are one row",
  );
  // Page 1 shows the rows ending by 100: three, so the 19 below the button is hidden.
  assert.equal(clipOf(rows, 0, 100), 19);
  assert.equal(nextTop(rows, 0, 100), 78);
  // From plain lines: four whole lines (104 would cut the fifth), the rest hidden.
  const plain = rowsOf(spans);
  assert.equal(clipOf(plain, 0, 100), 100 - 78);
  assert.equal(nextTop(plain, 0, 100), 78);
  // The last page starts at a line, with every line to the end whole: none half at its top.
  assert.equal(lastTop(plain, 100), 156);
  assert.equal(clipOf(plain, 156, 100), 100 - 78);
  const { starts, index } = pagesOf(plain, 156, 100);
  assert.deepEqual(starts, [0, 78, 156]);
  assert.equal(index, 2);
  // A list opened past its end, or moved half a page, is on the page whose start is at or above it.
  assert.equal(pagesOf(plain, 900, 100).index, 2);
  assert.equal(pagesOf(plain, 120, 100).index, 1);
  // The last page ends with the list: its start is lastTop even where the page before reached further.
  assert.deepEqual(pagesOf(plain, 0, 120).starts, [0, 104, 130]);
  // Text boxes that run two pixels into the next line stay separate lines.
  assert.equal(rowsOf([0, 26, 52].map((t) => ({ top: t - 1, bottom: t + 28 }))).length, 3);
  // A row taller than the page is shown as far as it goes.
  assert.equal(clipOf(rowsOf([{ top: 0, bottom: 300 }]), 0, 100), 0);
});

test("followPanel follows every place: corridor rooms on Bridge, Operations on Goals, other rooms on Ship, flight and surface on Map", () => {
  const mk = (cls: string, screen: string | null = null, corridor = false) =>
    ({ state: { location: { class: cls, screen } }, pilot: { corridor } }) as unknown as SessionView;
  assert.equal(followPanel(mk("starport", "starport.corridor", true)), "bridge");
  assert.equal(followPanel(mk("starport", "starport.corridor", false)), "bridge");
  assert.equal(followPanel(mk("starport", null, true)), "bridge");
  assert.equal(followPanel(mk("starport", "starport.operations", false)), "goals");
  assert.equal(followPanel(mk("starport", "starport.personnel", false)), "ship");
  assert.equal(followPanel(mk("starport", "starport.tradeDepot", false)), "ship");
  assert.equal(followPanel(mk("starport", "starport.dockingBay", false)), "ship");
  assert.equal(followPanel(mk("starport", "starport.room", false)), "ship");
  assert.equal(followPanel(mk("system", "flight", false)), "map");
  assert.equal(followPanel(mk("hyperspace", "flight", false)), "map");
  assert.equal(followPanel(mk("surface", null, false)), "map");
  assert.equal(followPanel(mk("title", "title", false)), null);
});

test("pickView hands the map view back to the game after a jump in time even within the same location class", () => {
  const ui = newUi();
  const mk = (cls: string, jumps: number) =>
    ({
      status: { rom: { revision: "REV01", support: "supported", message: "" }, campaign: null, snapshots: 1, frame: 1, jumps },
      state: { location: { class: cls }, surface: null },
    }) as unknown as SessionView;
  assert.equal(pickView(mk("system", 0), ui), "system");
  ui.mapView = "galaxy";
  ui.mapManual = true;
  ui.view.follow = false;
  assert.equal(pickView(mk("system", 0), ui), "galaxy", "manual view holds while no jump happens");
  assert.equal(pickView(mk("system", 1), ui), "system", "a jump in time hands the view back to the game");
  assert.equal(ui.mapManual, false);
  assert.equal(ui.view.follow, true);
});

test("Display text-size option defaults to Compact (fits more) and steps up to Medium and Large", () => {
  // The second screen's theme row first, then Panel text, Ore on surface map (on by default) and Messages (easy to read by default).
  assert.deepEqual(
    pagePanels.displaySettings?.map((s) => s.key),
    ["starflight.panelStyle", "starflight.panelText", "starflight.oreMap", "starflight.logText"],
  );
  assert.equal(pagePanels.displaySettings?.[1], DISPLAY_SETTINGS[0]);
  assert.equal(DISPLAY_SETTINGS.length, 3);
  assert.equal(DISPLAY_SETTINGS[1].normal, "on");
  assert.equal(DISPLAY_SETTINGS[2].normal, "easy");
  assert.equal(DISPLAY_SETTINGS[0].label, "Panel text size");
  assert.equal(DISPLAY_SETTINGS[0].normal, "compact");
  assert.deepEqual(
    DISPLAY_SETTINGS[0].choices.map((c) => c.value),
    ["compact", "medium", "large"],
  );
  assert.equal(keptPanelText(), "compact");
  assert.ok(panelTextScale("compact") < panelTextScale("medium") && panelTextScale("medium") < panelTextScale("large"));
  assert.equal(panelTextScale("large"), 1);
  keepPanelText("medium");
  assert.equal(keptPanelText(), "medium");
  keepPanelText("large");
  assert.equal(keptPanelText(), "large");
  keepPanelText("compact");
  assert.equal(keptPanelText(), "compact");
  assert.match(panelStyle, /\.sf\.touch\.ts-compact \{/);
  assert.match(panelStyle, /\.sf\.touch\.ts-medium \{/);
});

test("SessionTracker forgets the remembered starport room on a jump in time", () => {
  const tracker = new SessionTracker();
  const ram = new Uint8Array(0x10000);
  ram[0x802d] = 1; // starport (low byte of $FF802C)
  tracker.onHook({ frame: 1, kind: "layout", fields: { caller: "13edc" }, data: new Uint8Array(0) });
  tracker.onSnapshot(1, ram);
  tracker.onHook({ frame: 2, kind: "jump", fields: {}, data: new Uint8Array(0) });
  const { state, events } = tracker.onSnapshot(2, ram);
  assert.ok(events.some((e) => e.type === "state_discontinuity" && e.reason === "state_restored"));
  assert.equal(state.location.screen, null);
});

test("SessionTracker keeps text planes sent after a jump in the same delivery as the next snapshot", () => {
  const tracker = new SessionTracker();
  const ram = new Uint8Array(0x10000);
  ram[0x802d] = 1;
  tracker.onSnapshot(1, ram);
  const plane = new Uint8Array(PLANE_BYTES).fill(7);
  tracker.onHook({ frame: 2, kind: "jump", fields: {}, data: new Uint8Array(0) });
  tracker.onHook({ frame: 2, kind: "vram", fields: { plane: "0" }, data: plane });
  const { events } = tracker.onSnapshot(4, ram);
  assert.ok(events.some((e) => e.type === "state_discontinuity"));
  assert.equal((tracker as unknown as { planes: (Uint8Array | null)[] }).planes[0], plane, "the new plane is still there to be read");
});

test("the Last time card closes when a surface draws another panel into the same root, and stays on the PC page's own roots", () => {
  const views = { campaign: { campaign: "c1", recap: { end: 7 } } } as unknown as SessionView;
  const surface = {};
  recapTabChange(surface, "map");
  openRecap(views);
  recapTabChange(surface, "map");
  assert.ok(recapShown(), "a redraw of the same panel keeps the card");
  recapTabChange(surface, "log");
  assert.equal(recapShown(), null, "another tab closes it");
  openRecap(views);
  recapTabChange({}, "ship");
  assert.ok(recapShown(), "a panel first drawn in its own root leaves it");
});

test("the system view fits every orbit ring whole: the starting system's outer planet lies off the axes", () => {
  // The starting system's planets from the star, as the game's table holds them (read from a position in flight there).
  const star = { x: 0, y: 0 };
  const planets = [
    { x: -1952, y: 1568 },
    { x: 1536, y: -1408 },
    { x: 1440, y: 1120 },
    { x: 0, y: 896 },
    { x: -544, y: -64 },
  ];
  for (const [w, h] of [
    [600, 600],
    [1280, 760],
    [500, 900],
  ]) {
    const k = systemScale(star, planets, w, h);
    for (const p of planets) assert.ok(Math.hypot(p.x, p.y) * k <= Math.min(w, h) / 2, `ring at ${p.x}, ${p.y} in ${w} by ${h}`);
  }
});

test("a narrow docked map gives the controls a scrollable full row and reserves room for fuel", () => {
  const css = pagePanels.style!;
  assert.match(css, /\.psc-place \.sfx \{ container: sf-column \/ inline-size; \}/);
  const narrow = css.split("@container sf-column ")[1].split("\n}")[0];
  assert.match(narrow, /\[data-sfpanel="map"\] \.split \{ grid-template-columns: minmax\(0, 1fr\); grid-template-rows:/);
  assert.match(narrow, /\.side \{ overflow-y: auto/);
  assert.match(narrow, /\.side \.acts \{ flex-wrap: wrap/);
  assert.match(narrow, /\[data-key="near"\] \.num \{ width: 5ch/);
});
