// What the second-screen panels say, worked out from the session's view in plain words: where the
// game is, the planets of a system, what an element sells for, how far the ship can go. Pure: tested
// in Node (test/screen.test.ts).

import { ELEMENT_NAMES } from "../../core/ram/trade.ts";
import { richnessNow } from "../../core/ram/decode.ts";
import { verdict } from "../../core/session/planner.ts";
import type { Point } from "../../core/session/planner.ts";
import type { Lead } from "../../core/session/leads.ts";
import type { PlanetState, TravelPlanet, TravelSystem } from "../../core/session/travel.ts";
import { numberSystemObjects } from "../../core/session/travel.ts";
import { STARPORT_SHAPE } from "../../art.ts";
import type { Art, Globe } from "../../art.ts";
import type { SessionView } from "../../session.ts";
import { planInputs, shipAt, travelSystem } from "../html.ts";

type V = SessionView;

// ---- colours that mean something, on every panel (each at least 4.5 to 1 on black)

export const INK = {
  place: "#7fdcff",
  lead: "#ffc857",
  ok: "#6fe08a",
  bad: "#ff8b82",
  dim: "#9aa6bd",
  home: "#ffffff",
} as const;
export const PLANET_INK: Record<PlanetState, string> = { landed: INK.ok, scanned: INK.place, orbited: "#d9c2ff", unvisited: INK.dim };
export const PLANET_WORD: Record<PlanetState, string> = {
  landed: "Landed",
  scanned: "Scanned",
  orbited: "Orbited",
  unvisited: "Not visited",
};
export const VERDICT_INK = { return: INK.ok, oneway: INK.lead, out: INK.bad } as const;
export const STAR_CLASS: Record<number, [name: string, colour: string]> = {
  10: ["M", "#ff6b5a"],
  11: ["K", "#ff9f4a"],
  12: ["G", "#ffd866"],
  13: ["F", "#f4f4e8"],
  14: ["A", "#9fd0ff"],
  15: ["B or O", "#6aa5ff"],
};
/** The four elements of a planet, by their slot: the same colours on its map and beside their names. */
export const ORE_INK = ["#2dd4bf", "#f472b6", "#fb923c", "#cbd5e1"] as const;

export const place = (p: Point): string => `${p.x},${p.y}`;
/** Where a lead points, as the game writes places: "123,101 planet 2". */
export const leadName = (l: Lead): string =>
  [l.system ? place(l.system) : "", l.planet ? `planet ${l.planet}` : "", l.site?.text ?? ""].filter(Boolean).join(" ") || l.text;
export const many = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;
export const money = (n: number): string => n.toLocaleString("en-US");

const ROOMS: Record<string, string> = {
  "starport.corridor": "Starport",
  "starport.operations": "Operations",
  "starport.personnel": "Personnel",
  "starport.shipConstruction": "Ship configuration",
  "starport.tradeDepot": "Trade depot",
  "starport.dockingBay": "Docking bay",
};
export type Moment = "none" | "starport" | "flight" | "orbit" | "space" | "meeting" | "surface";

/** The kind of moment the game is in. */
export function moment(v: V): Moment {
  const l = v.state?.location;
  if (!l || l.class === "title" || l.class === "unknown") return "none";
  if (l.class === "surface") return "surface";
  if (v.state!.combat) return "meeting";
  if (l.class === "starport") return "starport";
  if (l.class === "hyperspace") return "space";
  return l.inOrbit ? "orbit" : "flight";
}

export function whereText(v: V, art: Art | null): string {
  const s = v.state,
    m = moment(v);
  if (!s || m === "none") {
    const last = v.campaign.lastKnown;
    return last ? `Last seen at ${place(last)}` : "Starflight";
  }
  const at = s.location.galaxy ?? s.lastGalaxy;
  if (m === "starport") return ROOMS[s.location.screen ?? ""] ?? "Starport";
  if (m === "meeting") return "Encounter";
  if (m === "space") return at ? `Hyperspace ${place(at)}` : "Hyperspace";
  const planet = m === "flight" ? null : (s.planet ?? s.lastPlanet);
  if (planet && at) {
    const name = planetName(v, art, at, planet.index ?? null, planet.x, planet.y);
    return m === "orbit" ? `In orbit: ${name}` : `On ${name.toLowerCase()}`;
  }
  if (m === "surface") return "On a planet";
  return at ? `System ${place(at)}` : "In flight";
}

export interface PlanetFacts {
  /** Its record in the game's table, when known. */
  index: number | null;
  number: number | null;
  name: string;
  globe: Globe | null;
  station: boolean;
  state: PlanetState;
  log: TravelPlanet | null;
  x: number;
  y: number;
}

export const globeAt = (art: Art | null, system: Point, index: number | null): Globe | null =>
  index ? (art?.systems[place(system)]?.[index - 1] ?? null) : null;

export function planetName(v: V, art: Art | null, system: Point, index: number | null, x: number, y: number): string {
  const p = planetsOf(v, art, system).find((q) => (index ? q.index === index : Math.hypot(q.x - x, q.y - y) < 250));
  return p?.name ?? "Planet";
}

/** The planets of a system the player has been in, outward from the star: from the game now, else from the log. */
export function planetsOf(v: V, art: Art | null, system: Point): PlanetFacts[] {
  const known = travelSystem(v, system.x, system.y),
    here = v.state?.location;
  const row = (index: number | null, number: number | null, x: number, y: number, log: TravelPlanet | null): PlanetFacts => {
    const globe = globeAt(art, system, index),
      station = globe?.[0] === STARPORT_SHAPE;
    return {
      index,
      number,
      name: station ? "Starport" : number ? `Planet ${number}` : "Planet",
      globe,
      station,
      state: log?.state ?? "unvisited",
      log,
      x,
      y,
    };
  };
  const objects = here?.galaxy && place(here.galaxy) === place(system) ? here.systemObjects : [];
  if (objects.length) {
    const numbers = numberSystemObjects(objects);
    return objects
      .slice(1)
      .map((o) =>
        row(
          o.index,
          numbers.get(o.index) ?? null,
          o.x,
          o.y,
          known?.planets.find((p) => (p.index == null ? Math.hypot(p.x - o.x, p.y - o.y) < 250 : p.index === o.index)) ?? null,
        ),
      )
      .sort((a, b) => (a.number ?? 99) - (b.number ?? 99));
  }
  return (known?.planets ?? []).map((p) => row(p.index, p.number, p.x, p.y, p));
}

/** How rich a scanned planet is now, the game's own numbers of 0 to 127. */
export function richness(v: V, p: TravelPlanet | null): { bio: number | null; minerals: number | null } {
  const m = v.state?.minerals,
    at = p?.minerals?.place;
  if (!m || at == null) return { bio: null, minerals: null };
  return { bio: m.bio[at] ?? null, minerals: richnessNow(m, at, v.state!.location.class === "surface") };
}

/** An element's name and its Trade Depot price in MU for a cubic metre (null when not known). */
export const element = (v: V, e: number): { name: string; price: number | null } => ({
  name: ELEMENT_NAMES[e] ?? "?",
  price: v.state?.trade?.prices[e] ?? null,
});

export interface OrePlanet {
  system: TravelSystem;
  planet: PlanetFacts;
  elements: { name: string; price: number | null }[];
  best: number;
  minerals: number | null;
  away: number | null;
}
/** Every scanned planet by what its best element sells for, then by how much is left. */
export function orePlanets(v: V, art: Art | null): OrePlanet[] {
  const ship = shipAt(v),
    out: OrePlanet[] = [];
  for (const system of v.campaign.travel?.systems ?? [])
    for (const planet of planetsOf(v, art, system)) {
      const found = planet.log?.minerals;
      if (!found) continue;
      const elements = [...new Set(found.elements)].map((e) => element(v, e)).sort((a, b) => (b.price ?? 0) - (a.price ?? 0));
      out.push({
        system,
        planet,
        elements,
        best: elements[0]?.price ?? 0,
        minerals: richness(v, planet.log).minerals,
        away: ship && Math.hypot(system.x - ship.x, system.y - ship.y),
      });
    }
  return out.sort((a, b) => b.best - a.best || (b.minerals ?? 0) - (a.minerals ?? 0));
}

export interface Trip {
  distance: number;
  kind: keyof typeof VERDICT_INK;
  text: string;
  /** Cubic metres there. */
  there: number;
  /** Cubic metres left once home again (below 0: short by that much). */
  left: number;
}
export function tripTo(v: V, to: Point): Trip | null {
  const p = planInputs(v);
  if (!p) return null;
  const x = verdict(p.g, p.fuel, to, p.home, p.R);
  const text = x.kind === "return" ? "Enough to get home" : x.kind === "oneway" ? "Not enough to get home" : "Too far for the fuel";
  return { distance: x.distance, kind: x.kind, text, there: x.fuelThere, left: x.left };
}

export interface NearStar extends Point {
  starClass: number;
  trip: Trip;
  leads: Lead[];
}
/** Stars not visited yet that the fuel covers there and back home (or, `kind` "oneway", only there): those with a lead first, then the nearest. */
export function nearStars(v: V, count: number, kind: Trip["kind"] = "return"): NearStar[] {
  const been = new Set(v.campaign.visits.map(place));
  const leads = v.campaign.leads.filter((l) => l.state === "new" && l.system),
    homeAt = v.campaign.plan ? place(v.campaign.plan.home) : "";
  return v.stars
    .filter((s) => !been.has(place(s)) && place(s) !== homeAt)
    .flatMap((s) => {
      const trip = tripTo(v, s);
      return trip?.kind === kind
        ? [{ x: s.x, y: s.y, starClass: s.starClass, trip, leads: leads.filter((l) => place(l.system!) === place(s)) }]
        : [];
    })
    .sort((a, b) => Math.sign(b.leads.length) - Math.sign(a.leads.length) || a.trip.distance - b.trip.distance)
    .slice(0, count);
}

/** Per cent of a tank to cross one square of the game's map, on average over a whole tank of mixed ground. */
export const VEHICLE_BURN = 5.2;

export interface WayBack {
  /** Squares to the ship, and its compass degrees (0 north, 90 east). */
  squares: number;
  bearing: number;
  /** Per cent of a tank the way back takes at this drive's rate. */
  needs: number;
  left: number;
  state: "ok" | "soon" | "now";
}
export function wayBack(v: V): WayBack | null {
  const m = v.surfaceMap,
    fuel = v.state?.vehicle?.fuel;
  if (!m?.ship || !m.vehicle || fuel == null) return null;
  const half = m.world / 2,
    wrap = (d: number) => ((((d + half) % m.world) + m.world) % m.world) - half;
  const dx = wrap(m.ship.x - m.vehicle.x),
    dy = wrap(m.ship.y - m.vehicle.y),
    squares = Math.hypot(dx, dy) / 32;
  const needs = squares * (m.burn ?? VEHICLE_BURN);
  return {
    squares,
    bearing: (Math.round((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360,
    needs,
    left: fuel,
    state: squares < 1 || fuel > needs * 1.6 + 5 ? "ok" : fuel > needs * 1.15 ? "soon" : "now",
  };
}

/** Degrees of the game's own readout to a square of its surface map. */
export const SQUARE_DEGREES = 360 / 128;
const SITE_NAMES = ["", "Ruins with a message", "Pyramid", "Artifact", "Lost gear"];
/** The places on this planet with something to read or to take, the nearest to the vehicle first; distances in degrees. */
export function sitesToSee(m: NonNullable<V["surfaceMap"]>): { kind: number; name: string; away: number; bearing: number }[] {
  const from = m.vehicle ?? m.ship;
  if (!from) return [];
  const half = m.world / 2,
    wrap = (d: number) => ((((d + half) % m.world) + m.world) % m.world) - half;
  return m.sites
    .filter((t) => t.says)
    .map((t) => {
      const dx = wrap(t.x - from.x),
        dy = wrap(t.y - from.y);
      return {
        kind: t.kind,
        name: SITE_NAMES[t.kind] ?? "Site",
        away: Math.round((Math.hypot(dx, dy) / 32) * SQUARE_DEGREES),
        bearing: (Math.round((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360,
      };
    })
    .sort((a, b) => a.away - b.away);
}

/** A surface position as the game writes it ("12N 40E"), from world pixels (the game's own sum, ROM $AEF8). */
export function surfacePlace(world: number, at: Point): string {
  const half = world / 2,
    wrap = (d: number) => ((((d + half) % world) + world) % world) - half;
  const lat = Math.trunc((wrap(half - at.y) * 360) / (world * 2)),
    lon = Math.trunc((wrap(half - at.x) * 720) / (world * 2));
  return `${Math.abs(lat)}${lat >= 0 ? "N" : "S"} ${Math.abs(lon)}${lon >= 0 ? "W" : "E"}`;
}
/** A landing's cell of the 128 by 64 planet map, in degrees. */
export function cellPlace(c: Point): string {
  const lon = Math.round(((c.x + 0.5) / 128) * 360 - 180),
    lat = Math.round(90 - ((c.y + 0.5) / 64) * 180);
  return `${Math.abs(lat)}${lat >= 0 ? "N" : "S"} ${Math.abs(lon)}${lon < 0 ? "W" : "E"}`;
}
const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export const compass = (degrees: number): string => COMPASS[Math.round(degrees / 45) & 7];
