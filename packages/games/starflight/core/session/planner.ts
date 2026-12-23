// Trip planner: how much fuel a trip across the galaxy map takes, whether the ship can make it and
// get home, and the route the player is planning.
//
// The fuel rule, measured in the running game:
//  - In hyperspace, fuel is taken while the thrust button is held: one tenth of a cubic metre every
//    3 frames with class 1 engines (4, 5, 6 and 9 frames for classes 2 to 5). Coasting is free.
//  - The ship cruises at 1/16 map unit per frame whatever the engines, mass or fuel, so the cost per
//    map unit is 1.6 / (frames per tenth) cubic metres: 0.533 for class 1.
//  - Flying inside a star system, breaking orbit, leaving a system and landing took no fuel.
//  - The ship flies one of 16 directions; a course between two of them is a little longer, and the
//    speed along the slanted ones is up to 1.1% lower. Positions are known to a whole map unit.
// What is not certain is carried as a margin (MARGIN_FACTOR, MARGIN_UNITS) rather than guessed.
// Refuelling is not modelled: a trip is planned on the fuel in the tank now.
//
// The route and a home the player chose are kept in the playthrough log as small events of their
// own, like the player's lead actions; deriveRoute reads them back.
//
// Pure logic: no I/O, no clocks.

import type { EventContext } from "./tracker.ts";
import type { LoggedEvent } from "./leads.ts";
import { GALAXY_MAX_X, GALAXY_MAX_Y, VISIT_SYSTEM_RADIUS } from "./leads.ts";

export interface Point {
  x: number;
  y: number;
}

/** Frames of thrust per tenth of a cubic metre of fuel, by engine class (measured). */
export const FRAMES_PER_TENTH: Readonly<Record<number, number>> = { 1: 3, 2: 4, 3: 5, 4: 6, 5: 9 };
/** Cruising speed in hyperspace: 2 of the game's fine units per frame, 32 fine units to a map unit. */
export const MAP_UNITS_PER_FRAME = 1 / 16;
/**
 * Margin, as a factor on the distance: the 16 directions (a course between two of them is up to
 * 2.0% longer when flown as two legs) and the slower slanted directions (up to 1.1%), rounded up.
 */
export const MARGIN_FACTOR = 1.035;
/**
 * Margin per leg, in map units: the ship's position and the destination are each known to a whole
 * unit (up to 0.7 off on a slant), arriving takes the ship to within a unit or so of the star, and
 * each start from rest costs about 0.2 units' worth (measured: speeding up loses more than coasting
 * gives back).
 */
export const MARGIN_UNITS = 1.5;
/**
 * The starting starport's system, used as home until the log shows where the first launch was
 * (the current system read in the starting system).
 */
export const STARTING_SYSTEM: Point = { x: 125, y: 100 };
/** A rate learned from the log is used only within these bounds of the measured one. */
export const LEARNED_MIN = 0.9,
  LEARNED_MAX = 1.6;
/** Straight-line distance flown in the log before a learned rate is trusted. */
export const LEARN_MIN_DISTANCE = 12;

/** Fuel per map unit (cubic metres), measured for an engine class; null for an unknown class. */
export function measuredRate(engineClass: number | null | undefined): number | null {
  const f = engineClass == null ? undefined : FRAMES_PER_TENTH[engineClass];
  return f ? 0.1 / f / MAP_UNITS_PER_FRAME : null;
}

export interface FuelRule {
  /** Cubic metres per map unit. */
  perUnit: number;
  /** "log": learned from this playthrough's own trips; "measured": the measured rate for the engines; "assumed": engine class unknown, class 1 rate. */
  source: "log" | "measured" | "assumed";
  engineClass: number | null;
  /** The measured rate for these engines, for comparison. */
  measured: number;
  /** What was learned from the log, when anything was (even if not used). */
  learned: LearnedRate | null;
}

export interface LearnedRate {
  perUnit: number;
  distance: number;
  fuel: number;
  trips: number;
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The rate this ship has shown in the playthrough's own log: every trip through hyperspace (from
 * leaving a system to entering one, with nothing in between that breaks the timeline), the fuel
 * used against the straight distance between the positions the log saw. Real courses are never
 * shorter than straight lines, so this rate can only come out a little high, which errs on the
 * safe side. Only trips after the ship was last changed count (new engines change the rate).
 */
export function learnRate(events: Iterable<LoggedEvent>): LearnedRate | null {
  let distance = 0,
    fuel = 0,
    trips = 0;
  let trip: { at: Point; fuel: number; distance: number } | null = null;
  for (const e of events) {
    if (e.type === "ship_changed") {
      distance = 0;
      fuel = 0;
      trips = 0;
      trip = null;
      continue;
    }
    if (e.type === "state_discontinuity" || e.type === "docked" || e.type === "launched") {
      trip = null;
      continue;
    }
    if (e.type === "jumped") {
      trip = e.galaxy && typeof e.fuel === "number" ? { at: e.galaxy, fuel: e.fuel, distance: 0 } : null;
      continue;
    }
    if (!trip) continue;
    if (e.type === "encounter_start") {
      trip = null;
      continue;
    } // what an encounter costs is not known
    if (e.galaxy) {
      trip.distance += dist(trip.at, e.galaxy);
      trip.at = e.galaxy;
    }
    if (e.type === "entered_system") {
      const used = typeof e.fuel === "number" ? trip.fuel - e.fuel : NaN;
      if (Number.isFinite(used) && used >= 0 && trip.distance > 0) {
        distance += trip.distance;
        fuel += used;
        trips++;
      }
      trip = null;
    }
  }
  return trips && distance > 0 ? { perUnit: fuel / distance, distance, fuel, trips } : null;
}

/** The rule to plan with: the log's own rate when there is enough of it and it is believable, else the measured one. */
export function fuelRule(engineClass: number | null | undefined, learned: LearnedRate | null): FuelRule {
  const m = measuredRate(engineClass);
  const measured = m ?? (measuredRate(1) as number);
  const ec = m ? (engineClass as number) : null;
  if (
    learned &&
    learned.distance >= LEARN_MIN_DISTANCE &&
    learned.perUnit >= measured * LEARNED_MIN &&
    learned.perUnit <= measured * LEARNED_MAX
  ) {
    return { perUnit: learned.perUnit, source: "log", engineClass: ec, measured, learned };
  }
  return { perUnit: measured, source: m ? "measured" : "assumed", engineClass: ec, measured, learned };
}

/** Fuel (cubic metres) to fly a leg of this length, margin included. Nothing for no distance. */
export function fuelFor(distance: number, rule: FuelRule): number {
  return distance > 0 ? rule.perUnit * (distance * MARGIN_FACTOR + MARGIN_UNITS) : 0;
}

/** The longest single leg this fuel covers, margin included. */
export function reachOneWay(fuel: number, rule: FuelRule): number {
  return Math.max(0, (fuel / rule.perUnit - MARGIN_UNITS) / MARGIN_FACTOR);
}

/**
 * Where the ship can go and still get home: every point P with |ship P| + |P home| at most `sum`,
 * which is an ellipse with the ship and home as its foci (a circle when the ship is at home).
 * Null when even the way home is out of reach. `farthest` is the farthest such point from the ship
 * (beyond home), `everywhere` the distance reachable in every direction.
 */
export interface ReturnReach {
  ship: Point;
  home: Point;
  sum: number;
  farthest: number;
  everywhere: number;
}
export function reachWithReturn(ship: Point, fuel: number, home: Point, rule: FuelRule): ReturnReach | null {
  const d = dist(ship, home);
  if (d === 0) {
    const r = reachOneWay(fuel / 2, rule);
    return r > 0 ? { ship, home, sum: 2 * r, farthest: r, everywhere: r } : null;
  }
  const sum = (fuel / rule.perUnit - 2 * MARGIN_UNITS) / MARGIN_FACTOR;
  if (sum < d) return null;
  return { ship, home, sum, farthest: (sum + d) / 2, everywhere: (sum - d) / 2 };
}

export type VerdictKind = "return" | "oneway" | "out";
export interface Verdict {
  kind: VerdictKind;
  distance: number;
  /** Fuel to get there, and from there home, margin included. */
  fuelThere: number;
  fuelBack: number;
  /** Fuel left on arrival home ("return"), or on arrival ("oneway", "out": negative). */
  left: number;
  /** "oneway": fuel short of getting home again; "out": map units beyond reach. */
  short: number;
}

/** Can the ship get to `dest`, and back home from there? */
export function verdict(ship: Point, fuel: number, dest: Point, home: Point, rule: FuelRule): Verdict {
  const distance = dist(ship, dest),
    fuelThere = fuelFor(distance, rule),
    fuelBack = fuelFor(dist(dest, home), rule);
  if (fuel >= fuelThere + fuelBack) return { kind: "return", distance, fuelThere, fuelBack, left: fuel - fuelThere - fuelBack, short: 0 };
  if (fuel >= fuelThere)
    return { kind: "oneway", distance, fuelThere, fuelBack, left: fuel - fuelThere, short: fuelThere + fuelBack - fuel };
  return { kind: "out", distance, fuelThere, fuelBack, left: fuel - fuelThere, short: distance - reachOneWay(fuel, rule) };
}

export interface Leg {
  from: Point;
  to: Point;
  distance: number;
  fuel: number;
  totalDistance: number;
  totalFuel: number /** Fuel in the tank on arrival. */;
  left: number;
  ok: boolean;
}
export interface TripPlan {
  legs: Leg[];
  distance: number;
  fuel: number;
  left: number;
  ok: boolean /** Index of the first leg the fuel does not cover, or -1. */;
  firstShort: number;
}

/** The ship's way through the stops in order, then home (when `home` is given), with running totals. */
export function planTrip(ship: Point, fuel: number, stops: Point[], home: Point | null, rule: FuelRule): TripPlan {
  const points = [...stops, ...(home ? [home] : [])];
  const legs: Leg[] = [];
  let at = ship,
    totalDistance = 0,
    totalFuel = 0,
    firstShort = -1;
  for (const to of points) {
    const distance = dist(at, to),
      f = fuelFor(distance, rule);
    totalDistance += distance;
    totalFuel += f;
    const left = fuel - totalFuel,
      ok = left >= 0;
    if (!ok && firstShort < 0) firstShort = legs.length;
    legs.push({ from: at, to, distance, fuel: f, totalDistance, totalFuel, left, ok });
    at = to;
  }
  return { legs, distance: totalDistance, fuel: totalFuel, left: fuel - totalFuel, ok: firstShort < 0, firstShort };
}

/** Sixteen compass points, clockwise from north (+y on the galaxy map). */
export const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"] as const;

/**
 * Which way to fly. The game's ship flies one of 16 directions in hyperspace, 22.5 degrees apart,
 * starting with +y on the map (heading values 0-7 of 128, then 8-15 and so on, clockwise).
 * `between` is set when the course lies between two of them (more than 3 degrees off either):
 * the two to alternate are `direction` and `other`.
 */
export interface Course {
  degrees: number;
  direction: number;
  compass: string;
  between: boolean;
  other: number;
  otherCompass: string;
}
export function course(from: Point, to: Point): Course | null {
  const dx = to.x - from.x,
    dy = to.y - from.y;
  if (!dx && !dy) return null;
  const degrees = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
  const exact = degrees / 22.5,
    direction = Math.round(exact) % 16;
  const off = exact - Math.round(exact); // -0.5 .. 0.5 of a step
  const other = (direction + (off >= 0 ? 1 : 15)) % 16;
  return { degrees, direction, compass: COMPASS[direction], between: Math.abs(off) * 22.5 > 3, other, otherCompass: COMPASS[other] };
}

/**
 * The warning: in hyperspace, the fuel left no longer covers the way home (margin included).
 * Elsewhere the ship is not burning fuel, so the warning waits for hyperspace.
 */
export function homeOutOfReach(
  where: string | null | undefined,
  ship: Point | null,
  fuel: number | null | undefined,
  home: Point,
  rule: FuelRule,
): boolean {
  if (where !== "hyperspace" || !ship || typeof fuel !== "number") return false;
  return fuel < fuelFor(dist(ship, home), rule);
}

// ---- The route and the home point, as events in the playthrough log ----

export type RouteActionBody =
  | { type: "route_added"; x: number; y: number }
  /** `at` is the stop's place in the list when it was removed; x and y say which stop was meant. */
  | { type: "route_removed"; at: number; x: number; y: number }
  | { type: "route_cleared" }
  | { type: "home_set"; x: number; y: number }
  | { type: "home_reset" };
export type RouteAction = RouteActionBody & EventContext;

export const ROUTE_ACTIONS = new Set(["route_added", "route_removed", "route_cleared", "home_set", "home_reset"]);
/** Stops in a route at most: a plan, not a log. */
export const ROUTE_MAX = 12;

export interface RouteStop {
  x: number;
  y: number;
  seq: number;
}
export interface Home {
  x: number;
  y: number;
  source: "player" | "starport" | "default";
}
export interface Route {
  stops: RouteStop[];
  home: Home;
}

/**
 * The route and the home point, from the log. Home is the system of the playthrough's first launch
 * (the starting starport), unless the player chose another; without either, STARTING_SYSTEM.
 * A stop is taken off the route when the ship enters a star system within VISIT_SYSTEM_RADIUS of it
 * after it was added: the plan moves on by itself, and the log still holds the whole story.
 */
export function deriveRoute(events: Iterable<LoggedEvent>): Route {
  let stops: RouteStop[] = [];
  let chosen: Point | null = null,
    starport: Point | null = null;
  let n = 0;
  for (const e of events) {
    n++;
    if (e.type === "launched" && !starport && e.galaxy) starport = e.galaxy;
    else if (e.type === "route_added") {
      if (stops.length < ROUTE_MAX) stops.push({ x: e.x, y: e.y, seq: e.seq ?? n });
    } else if (e.type === "route_removed") {
      // Two pages open on the same playthrough may both remove: only the stop that was meant goes.
      const i = stops[e.at] && stops[e.at].x === e.x && stops[e.at].y === e.y ? e.at : stops.findIndex((s) => s.x === e.x && s.y === e.y);
      if (i >= 0) stops.splice(i, 1);
    } else if (e.type === "route_cleared") stops = [];
    else if (e.type === "home_set") chosen = { x: e.x, y: e.y };
    else if (e.type === "home_reset") chosen = null;
    else if (e.type === "entered_system" && e.system) {
      const sys = e.system;
      stops = stops.filter((s) => dist(s, sys) > VISIT_SYSTEM_RADIUS);
    }
  }
  const home: Home = chosen
    ? { ...chosen, source: "player" }
    : starport
      ? { ...starport, source: "starport" }
      : { ...STARTING_SYSTEM, source: "default" };
  return { stops: stops.map((s) => ({ ...s })), home };
}

/** Whole map coordinates inside the galaxy, from a number or a string of digits; null otherwise. */
export function mapPoint(x: unknown, y: unknown): Point | null {
  const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN);
  const px = num(x),
    py = num(y);
  if (!Number.isInteger(px) || !Number.isInteger(py) || px < 0 || py < 0 || px > GALAXY_MAX_X || py > GALAXY_MAX_Y) return null;
  return { x: px, y: py };
}
