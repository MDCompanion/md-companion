// What Starflight's panels say, as HTML text built from the session's view (session.ts). Pure: no
// browser and no Node, so the same words are tested in Node (test/panels.test.ts) and drawn by the
// panels on the PC page, the second screen and the layer over the game. What the player has opened,
// picked or switched is `Ui`.
//
// This file holds what several panels share (Ui, names, ship and plan helpers, the status line);
// each panel's text is in its own file under html/.

import { fuelFor, fuelRule, homeOutOfReach, reachOneWay, reachWithReturn, verdict } from "../core/session/planner.ts";
import type { Course, FuelRule, Home, Point, ReturnReach, Verdict } from "../core/session/planner.ts";
import type { TravelSystem } from "../core/session/travel.ts";
import type { SessionView } from "../session.ts";
import { RACE_NAMES } from "../core/ram/map-rev01.ts";
import { sentenceCase, titleCase } from "../../shared/sentencecase.ts";

export const STAR_COLOURS: Record<number, string> = {
  10: "#ff6b5a",
  11: "#ff9f4a",
  12: "#ffd866",
  13: "#f4f4e8",
  14: "#9fd0ff",
  15: "#6aa5ff",
};
export const PSTATE_COLOUR: Record<string, string> = { scanned: "#58a6ff", orbited: "#56d364", landed: "#e3b341", unvisited: "#8593a3" };
export const VERDICT_COLOUR: Record<string, string> = { return: "#56d364", oneway: "#e8c170", out: "#ff8b82" };

export const esc = (s: unknown): string =>
  String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export interface Picked {
  x: number;
  y: number;
  star: boolean;
  lead: string | null;
}

/** What the player has opened, picked or switched on the panels: one for the page, shared by every panel. */
export interface Ui {
  /** True where there are keys to type with (the PC page): notes, adding a lead, the find boxes. */
  keys: boolean;
  picked: Picked | null;
  selLead: string | null;
  editingNote: string | null;
  openMessages: Set<string>;
  showDone: boolean;
  pinsOn: boolean;
  ringsOn: boolean;
  homeWarnOn: boolean;
  travelShow: "all" | "open";
  openSystems: Map<string, boolean>;
  openPlanets: Set<string>;
  tfilter: string;
  jfilter: string;
  objOpen: Set<string>;
  objConfirm: string | null;
  objFold: boolean;
  objShow: boolean;
  hintButtons: boolean;
  recapAuto: boolean;
  mapView: "galaxy" | "system" | "surface";
  mapManual: boolean;
  lastClass: string | null;
  lastJumps: number;
  view: { cx: number; cy: number; scale: number; follow: boolean };
  sysPick: number | null;
  tip: { id: string; pinned: boolean } | null;
  /** The station whose commands the Bridge panel shows (0 science to 4 doctor). */
  station: number;
  /** Text: Easy to read (true, the default: the game's capitals in sentence case) or As in the game. */
  textEasy: boolean;
  /** Go to rooms: Fast (true, the default: the walk to a starport door runs at fast forward) or Normal speed. */
  roomsFast: boolean;
}

export function newUi(read: (key: string) => string | null = () => null): Ui {
  return {
    keys: false,
    picked: null,
    selLead: null,
    editingNote: null,
    openMessages: new Set(),
    showDone: read("sfc.leadsDone") === "1",
    pinsOn: read("sfc.pins") !== "0",
    ringsOn: read("sfc.rings") !== "0",
    homeWarnOn: read("sfc.homeWarn") !== "0",
    travelShow: read("sfc.travelShow") === "open" ? "open" : "all",
    openSystems: new Map(),
    openPlanets: new Set(),
    tfilter: "",
    jfilter: "",
    objOpen: new Set(),
    objConfirm: null,
    objFold: read("sfc.objFold") !== "0",
    objShow: read("sfc.objectives") !== "0",
    hintButtons: read("sfc.hintButtons") !== "0",
    recapAuto: read("sfc.recapAuto") !== "0",
    mapView: "galaxy",
    mapManual: false,
    lastClass: null,
    lastJumps: 0,
    view: { cx: 125, cy: 110, scale: 3, follow: true },
    sysPick: null,
    tip: null,
    station: 0,
    textEasy: (read("sfp.starflight.logText") ?? read("sfc.text")) !== "game",
    roomsFast: read("sfc.rooms") !== "normal",
  };
}

// ---- the game's text, easy to read or as in the game (the log keeps the game's own form)

/**
 * Proper nouns the game's capitals keep in the readable form: our own short list of the game's
 * places, peoples and the company, then whatever this playthrough's data names (ship, captain,
 * crew and their races).
 */
export const STARFLIGHT_NAMES = [
  "Interstel",
  "Starport",
  "Arth",
  "Earth",
  "Mars",
  "Spemin",
  "Thrynn",
  "Elowan",
  "Velox",
  "Veloxi",
  "Mechan",
  "Mechans",
  "Gazurtoid",
  "Gazurtoids",
  "Uhlek",
  "Mysterion",
  "Ancients",
  "Nomad",
  "Endurium",
];
const namesFor = new WeakMap<object, string[]>();
export function namesOf(v: V): string[] {
  let n = namesFor.get(v);
  if (!n) {
    const s = v.state;
    n = [
      ...STARFLIGHT_NAMES,
      ...RACE_NAMES,
      ...(s?.ship ? [s.ship.name, s.ship.captain] : []),
      ...(s ? s.crew.map((c) => c.name) : []),
      v.campaign.captain ?? "",
    ].filter((x): x is string => !!x);
    namesFor.set(v, n);
  }
  return n;
}
/** How a line the game showed is put on screen: in sentence case with the known names, or unchanged. */
export function textOf(v: V | null, ui: Ui): (s: string) => string {
  if (!ui.textEasy) return (s) => s;
  const names = v ? namesOf(v) : STARFLIGHT_NAMES;
  return (s) => sentenceCase(s, names);
}
/** A name the game showed (ship, captain, crew member): with a capital to each word, or unchanged. */
export const nameOf = (ui: Ui, s: string): string => (ui.textEasy && s && !/[a-z]/.test(s) ? titleCase(s) : s);

type V = SessionView;
const conf = (v: V): Record<string, string> => (v.state as { confidence?: Record<string, string> } | null)?.confidence ?? {};
const unverified = (v: V, names: string[]) => names.some((n) => conf(v)[n] && conf(v)[n] !== "confirmed");
export const unv = (v: V, names: string[]) =>
  unverified(v, names) ? '<span class="unv" title="Not yet confirmed against the game">unverified</span>' : "";
export const unvMark = (v: V, names: string[]) =>
  unverified(v, names) ? '<sup class="q" title="Not yet confirmed against the game">?</sup>' : "";

/** The ship on the galaxy map: where the game shows it, else where it was last, else where the log last saw it. */
export function shipAt(v: V): Point | null {
  return v.state?.location.galaxy ?? v.state?.lastGalaxy ?? v.campaign.lastKnown ?? null;
}
/** The ship's place when a game is running (drawn bright), null when only the log knows it. */
export function shipLive(v: V): Point | null {
  return v.state?.location.galaxy ?? v.state?.lastGalaxy ?? null;
}
export function shipFuel(v: V): number | null {
  return v.state?.ship ? v.state.ship.fuel : (v.campaign.lastFuel ?? null);
}
export function planRule(v: V): FuelRule {
  return fuelRule(v.state?.ship ? v.state.ship.engineClass : null, v.campaign.plan?.learned ?? null);
}
export interface PlanInputs {
  g: Point;
  fuel: number;
  R: FuelRule;
  home: Home;
}
export function planInputs(v: V): PlanInputs | null {
  const g = shipAt(v),
    fuel = shipFuel(v),
    plan = v.campaign.plan;
  return g && fuel != null && plan ? { g, fuel, R: planRule(v), home: plan.home } : null;
}
export function planReach(v: V): { g: Point; one: number; ret: ReturnReach | null } | null {
  const p = planInputs(v);
  return p ? { g: p.g, one: reachOneWay(p.fuel, p.R), ret: reachWithReturn(p.g, p.fuel, p.home, p.R) } : null;
}
export function pickVerdict(v: V, ui: Ui): Verdict | null {
  const p = planInputs(v);
  return p && ui.picked ? verdict(p.g, p.fuel, ui.picked, p.home, p.R) : null;
}
export const m3 = (n: number) => Math.abs(n).toFixed(1);
export function verdictText(x: Verdict): string {
  if (x.kind === "return") return "Enough to go and return, with about " + m3(x.left) + " m³ left";
  if (x.kind === "oneway") return "Enough to go, not to return (about " + m3(x.short) + " m³ short)";
  return "Out of reach by about " + x.short.toFixed(1) + " map units";
}
export const courseText = (c: Course | null) =>
  c
    ? (c.between ? "fly " + c.compass + " and " + c.otherCompass + " in turn" : "fly " + c.compass) + " (" + Math.round(c.degrees) + "°)"
    : "";
export const placeName = (pt: Point) => pt.x + ", " + pt.y;
export const homeLabel = (h: Home) =>
  h.source === "player" ? "chosen by you" : h.source === "starport" ? "the starting starport" : "the starting starport (from the docs)";
export function travelSystem(v: V, x: number, y: number): TravelSystem | null {
  return v.campaign.travel ? (v.campaign.travel.systems.find((s) => s.x === x && s.y === y) ?? null) : null;
}
export const countText = (s: TravelSystem) =>
  s.listed ? s.visited + " of " + s.known + " planets visited" : s.visited + (s.visited === 1 ? " planet" : " planets") + " visited";
/** The system the ship is in now (in it, in orbit, or on one of its planets), as "x,y". */
export function hereSystem(v: V): string | null {
  const l = v.state?.location;
  return l && l.galaxy && (l.class === "system" || l.class === "surface") ? l.galaxy.x + "," + l.galaxy.y : null;
}

const PLACE_NAMES: Record<string, string> = {
  title: "Title screen",
  starport: "Starport",
  system: "In a star system",
  hyperspace: "Hyperspace",
  surface: "On a planet's surface",
  unknown: "Unknown",
};

/** The status line's three parts: the game's date, where the ship is, and its place on the galaxy map. */
export function headerParts(v: V): { date: string; where: string; pos: string; campaign: string } {
  const s = v.state,
    c = v.campaign;
  const campaign = c.campaign ? "Playthrough: " + c.captain + (c.tagged ? "" : " (by captain name)") : "";
  if (!s)
    return { date: "--:-- -- ----", where: v.status.rom.support === "supported" ? "no data yet" : v.status.rom.message, pos: "", campaign };
  const detail = s.location.class === "surface" ? null : s.location.inOrbit ? "in orbit" : s.location.screen;
  const g = s.location.galaxy ?? s.lastGalaxy;
  return {
    date: s.stardate ? s.stardate.text : "--:-- -- ----",
    where: (PLACE_NAMES[s.location.class] || "Unknown") + (detail ? " · " + detail : ""),
    pos: g ? g.x + ", " + g.y + (s.location.galaxy ? "" : " <small>last known</small>") : "",
    campaign,
  };
}
export function headerHtml(v: V): string {
  const h = headerParts(v);
  return (
    '<span class="date">' + esc(h.date) + '</span><span class="where dim">' + esc(h.where) + '</span><span class="pos">' + h.pos + "</span>"
  );
}

/** The one warning: in hyperspace, once the fuel left no longer covers the way home. Empty when there is none. */
export function homeWarning(v: V, ui: Ui): string {
  const p = planInputs(v),
    s = v.state;
  if (!ui.homeWarnOn || !p || !s || !homeOutOfReach(s.location.class, p.g, s.ship && s.ship.fuel, p.home, p.R)) return "";
  const d = Math.hypot(p.home.x - p.g.x, p.home.y - p.g.y);
  return (
    "The fuel left no longer covers the way home: about " +
    m3(fuelFor(d, p.R)) +
    " m³ needed for the " +
    d.toFixed(1) +
    " map units to home at " +
    placeName(p.home) +
    ", " +
    m3(p.fuel) +
    " m³ in the tank."
  );
}

/** One labelled figure in a panel's grid of stats. */
export const stat = (k: string, val: string) => '<div class="stat"><div class="k">' + k + '</div><div class="v">' + val + "</div></div>";
