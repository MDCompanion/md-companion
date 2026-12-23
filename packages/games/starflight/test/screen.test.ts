// The second-screen panels (companion/screen/): their pure words and sums, what Mission, Planets, Log
// and the Hold say for a made-up playthrough, and the game's pictures read alike from both revisions.

import assert from "node:assert/strict";
import { test } from "node:test";
import { readArt } from "../art.ts";
import { FUEL_ELEMENT } from "../core/ram/map-rev01.ts";
import { ELEMENT_NAMES } from "../core/ram/trade.ts";
import { PLANE_BYTES, readoutShown } from "../core/screen/text.ts";
import { SessionTracker } from "../core/session/tracker.ts";
import type { Lead } from "../core/session/leads.ts";
import type { ObjectiveView } from "../core/session/objectives.ts";
import { ui } from "../companion/panelstate.ts";
import type { Scene } from "../companion/screen/engine.ts";
import { compass, cellPlace, leadName, sitesToSee, surfacePlace, wayBack } from "../companion/screen/facts.ts";
import { logHtml } from "../companion/screen/log.ts";
import { mapHtml } from "../companion/screen/map.ts";
import { missionHtml } from "../companion/screen/mission.ts";
import { planetsHtml } from "../companion/screen/planets.ts";
import { shipPage, shipPanelHtml } from "../companion/screen/ship.ts";
import { mapView, noteScene, st } from "../companion/screen/state.ts";
import { taps } from "../companion/screen/taps.ts";
import type { SessionView } from "../session.ts";
import { ownRom00, ownRomFile } from "./ownfiles.ts";

const lead = (id: string, x: number, y: number, seq: number, state: Lead["state"] = "new"): Lead => ({
  id,
  origin: "heard",
  kind: "galaxy",
  system: { x, y },
  planet: null,
  site: null,
  text: `${x},${y}`,
  sentence: `AN INVENTED LINE NAMING ${x},${y}.`,
  message: `AN INVENTED LINE NAMING ${x},${y}. AND MORE.`,
  stardate: "06:01-02-4620",
  heardAt: { x: 125, y: 100 },
  seq,
  t: null,
  state,
  stateBy: null,
  stateStardate: null,
  note: "",
});
const goal = (id: string, group: ObjectiveView["group"], title: string, leads: string[]): ObjectiveView => ({
  id,
  group,
  state: "active",
  title,
  body: "An invented goal.",
  learnedFrom: [],
  knownSince: null,
  doneHow: null,
  doneSince: null,
  doneBy: [],
  fromMemory: false,
  tickOnly: false,
  hintCount: 3,
  hints: [],
  leads,
});

/** A playthrough with no game running: two messages, three leads, two goals and a stop. */
function scene(state: unknown = null): Scene {
  const v = {
    status: { rom: null, campaign: null, snapshots: 0, frame: 0 },
    state,
    stars: [],
    pilot: null,
    campaign: {
      campaign: "c",
      objectivesOn: true,
      objectives: [goal("side1", "side", "An invented side goal", []), goal("main1", "main", "An invented main goal", ["a"])],
      leads: [lead("a", 123, 101, 2), lead("b", 145, 107, 3), lead("c", 140, 60, 3, "visited")],
      journal: [
        {
          type: "text_line",
          text: "THE FIRST INVENTED MESSAGE.",
          message: 1,
          stardate: "06:01-02-4620",
          galaxy: { x: 125, y: 100 },
          source: "message",
          seq: 1,
        },
        {
          type: "text_line",
          text: "AN INVENTED LINE NAMING 123,101.",
          message: 2,
          stardate: "07:01-02-4620",
          galaxy: { x: 125, y: 100 },
          source: "message",
          seq: 2,
        },
      ],
      plan: { stops: [{ x: 123, y: 101 }], home: { x: 125, y: 100, source: "start" } },
      travel: null,
      visits: [],
      lastKnown: null,
    },
  } as unknown as SessionView;
  return { v, size: { width: 1280, height: 960, mm: 14 } as Scene["size"], dpr: 1, art: null };
}

test("a lead's place is written as the game writes places, with no marks its font lacks", () => {
  const l = lead("a", 123, 101, 1);
  assert.equal(leadName(l), "123,101");
  assert.equal(leadName({ ...l, planet: 2 }), "123,101 planet 2");
  assert.equal(compass(270), "west");
  assert.equal(compass(10), "north");
  assert.equal(cellPlace({ x: 0, y: 0 }), "89N 179W");
  assert.equal(surfacePlace(4096, { x: 2048, y: 2048 }), "0N 0W");
});

test("the Science officer's readout counts as shown after Scan alone, its lines still ???", () => {
  assert.equal(readoutShown(["ATMOSPHERE: ???", "HYDROSPHERE: ???", "LITHOSPHERE: ???"]), true);
  assert.equal(readoutShown(["ATMOSPHERE: OXYGEN"]), false);
});

test("the way back to the ship and the sites worth a visit, nearest first", () => {
  const map = {
    key: "k",
    world: 4096,
    ship: { x: 1000, y: 1000 },
    vehicle: { x: 1000 + 32 * 4, y: 1000, heading: 90 },
    sites: [
      { x: 1000 + 32 * 30, y: 1000, kind: 2, says: true },
      { x: 1000 + 32 * 4, y: 1000 - 32 * 2, kind: 1, says: true },
      { x: 1200, y: 1200, kind: 3, says: false },
    ],
    deposits: [],
    ore: [],
    elements: [],
    burn: null,
  };
  const v = { surfaceMap: map, state: { vehicle: { fuel: 50 } } } as unknown as SessionView;
  const back = wayBack(v)!;
  assert.equal(back.squares, 4);
  assert.equal(back.bearing, 270, "the ship is west of the vehicle");
  assert.equal(back.state, "ok");
  const see = sitesToSee(map as never);
  assert.deepEqual(
    see.map((x) => [x.name, x.bearing]),
    [
      ["Ruins with a message", 0],
      ["Pyramid", 90],
    ],
    "only the sites with something to read or take, nearest first",
  );
});

test("Mission: the main goal first with its lead, the others as rows; leads nearest first; the route with home", () => {
  st.mission = "next";
  st.goal = null;
  const s = scene();
  const next = missionHtml(s);
  assert.ok(next.indexOf("An invented main goal") < next.indexOf("An invented side goal"), "the main thread comes first");
  assert.match(next, /data-do="leadMap" data-id="a"><b class="h lead grow cut">123,101<\/b>/);
  assert.match(next, /Hint 1<\/button>/);
  assert.match(next, /Message<\/button>|Mark done/);
  assert.match(next, /Last time/);
  st.mission = "leads";
  const leads = missionHtml(s);
  assert.match(leads, /Leads 2/, "the tab counts the open leads");
  assert.ok(!leads.includes("140,60"), "a visited lead waits behind Finished");
  assert.match(leads, /Finished 1/);
  st.lead = "b";
  assert.match(missionHtml(s), /and more\..*Show on map.*To route.*Visited.*Dismiss.*Back/is);
  st.lead = null;
  st.mission = "route";
  assert.match(missionHtml(s), /1 stop, then home.*123,101.*Home.*125,100/s);
  st.mission = "next";
});

test("Log: newest first, the places a message names as buttons; With places keeps only those", () => {
  const s = scene();
  st.log = "all";
  const all = logHtml(s);
  assert.ok(all.indexOf("NAMING") < all.indexOf("FIRST INVENTED") || all.indexOf("naming") < all.indexOf("first invented"));
  assert.match(all, /data-do="leadMap" data-id="a">123,101<\/button>/);
  st.log = "places";
  assert.doesNotMatch(logHtml(s), /first invented/i);
  st.log = "all";
});

test("Planets: with no system yet it says how they come; Where is ore says how to scan", () => {
  const s = scene();
  st.planets = "systems";
  assert.match(planetsHtml(s), /No systems yet/);
  st.planets = "ore";
  assert.match(planetsHtml(s), /No planet scanned yet/);
  st.planets = "systems";
});

test("the Hold with a mixed cargo: the dearest load first, fuel kept apart, what the rest sells for", () => {
  const hold = new Array(ELEMENT_NAMES.length).fill(0),
    prices: (number | null)[] = new Array(ELEMENT_NAMES.length).fill(100);
  hold[FUEL_ELEMENT] = 200;
  hold[1] = 50;
  hold[2] = 300;
  prices[1] = 400;
  prices[2] = 120;
  const s = scene({
    location: { class: "starport", screen: "starport.tradeDepot", galaxy: null },
    ship: { holdUsed: 55, holdRoom: 100, fuel: 20, balance: 1000 },
    trade: { hold, prices, value: 0 },
    stardate: { month: 1, day: 2 },
    crew: [],
  });
  st.ship = null;
  ui.textEasy = true;
  const h = shipPanelHtml(s);
  assert.match(h, /Hold<\/button>/);
  const at = (name: string) => h.indexOf(`<b class="cut">${name}</b>`);
  assert.ok(at(ELEMENT_NAMES[2]) >= 0 && at(ELEMENT_NAMES[2]) < at(ELEMENT_NAMES[1]), "3,600 MU of the one before 2,000 of the other");
  assert.match(h, /Sell all but the fuel<\/span><b class="f lead">5,600 MU/);
  assert.match(h, /Keep Endurium/);
});

const rom01 = ownRomFile(),
  rom00 = ownRom00();
test("the game's pictures are read alike from revisions 00 and 01", { skip: !rom01 || !rom00 ? "needs both revisions" : false }, () => {
  const a = readArt(rom00!)!,
    b = readArt(rom01!)!;
  assert.ok(a && b);
  assert.deepEqual(Object.keys(a.pictures).sort(), Object.keys(b.pictures).sort());
  assert.ok(Object.keys(a.pictures).some((k) => k.startsWith("alien")) && Object.keys(a.pictures).some((k) => k.startsWith("site")));
  assert.deepEqual(a.pixels, b.pixels);
});

test("after an earlier save is loaded the screen is read again: a plane at a lower frame than the last reading lets go of it", () => {
  const tracker = new SessionTracker();
  const inside = tracker as unknown as { planesReadAt: number; planesChangedAt: number };
  inside.planesReadAt = 500; // a reading made late in the session
  tracker.onHook({ frame: 600, kind: "vram", fields: { plane: "0" }, data: new Uint8Array(PLANE_BYTES) });
  assert.equal(inside.planesReadAt, 500, "a later plane keeps the last reading: it is read once settled");
  tracker.onHook({ frame: 120, kind: "vram", fields: { plane: "0" }, data: new Uint8Array(PLANE_BYTES) });
  assert.equal(inside.planesChangedAt, 120);
  assert.equal(inside.planesReadAt, -1, "the earlier save's planes are read, not held off until frame 500");
});

test("the surface and Trade Depot start on Hold, Personnel on Crew, and only a change of scene clears a manual pick", () => {
  const visit = (room: string) => {
    const s = scene({ location: { class: room === "surface" ? "surface" : "starport", screen: room } });
    noteScene(s.v);
    return shipPage(s);
  };
  st.ship = null;
  assert.equal(visit("starport.tradeDepot"), "hold");
  st.ship = "crew";
  assert.equal(visit("starport.tradeDepot"), "crew");
  assert.equal(visit("starport.shipConstruction"), "ship");
  assert.equal(visit("starport.personnel"), "crew");
  assert.equal(visit("surface"), "hold");
});

test("links from Mission, Log and Planets show the chosen coordinates without issuing orders", () => {
  const s = scene({ crew: [], location: { class: "starport", screen: "starport.operations" } });
  noteScene(s.v);
  const opened: string[] = [];
  const mount = { views: s.v, tools: { show: (id: string) => opened.push(id), act: () => assert.fail("unexpected order") } } as never;
  try {
    st.hint = "main1";
    assert.match(missionHtml(s), /data-do="noHint" data-back="1"/);
    st.hint = null;
    taps.openLead({ id: "a" }, mount, null as never);
    assert.equal(st.mission, "leads");
    assert.match(missionHtml(s), /Show on map/);
    taps.leadMap({ id: "a" }, mount, null as never);
    assert.deepEqual(ui.picked, { x: 123, y: 101, lead: "a", star: false });
    assert.equal(mapView(s.v), "galaxy");
    assert.match(mapHtml(s), /Point 123,101/);
    taps.systemMap({ x: "85", y: "12" }, mount, null as never);
    assert.deepEqual(ui.picked, { x: 85, y: 12, lead: null, star: false });
    assert.deepEqual(opened, ["goals", "map", "map"]);
  } finally {
    st.map = st.lead = st.hint = ui.picked = null;
    st.show = false;
    st.mission = "next";
  }
});
