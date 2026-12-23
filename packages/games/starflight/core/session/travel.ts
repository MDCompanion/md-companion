// Travel log: every star system the playthrough has been in, and in each its planets with
// what the player has done there (orbited, scanned, landed). Pure: a function of the log alone.
//
// This file runs in the page too, so that the System view numbers planets with the same rule as the
// list: no `node:` module and no package may be imported here (test/core-pure.test.ts).
//
// Spoiler rule: a planet the player has not orbited is known only by its existence and position,
// which the game's own system screen shows as soon as the system is entered (`system_seen`).

/** One object of a system's table: its record number (0 is the star) and position in fine units. */
export interface SystemObject {
  index: number;
  x: number;
  y: number;
}

/** The fields of a logged event this derivation reads. Every other field is ignored. */
export interface TravelInput {
  type: string;
  seq?: number;
  stardate?: string | null;
  hoursElapsed?: number | null;
  galaxy?: { x: number; y: number } | null;
  system?: { x: number; y: number } | null;
  star?: { x: number; y: number };
  planets?: SystemObject[];
  planet?: { key: string; system: { x: number; y: number }; x: number; y: number; index?: number } | null;
  site?: { x: number; y: number } | null;
  id?: string;
  label?: string;
  value?: unknown;
  place?: number;
  elements?: number[];
}

export type PlanetState = "unvisited" | "orbited" | "scanned" | "landed";

export interface TravelPlanet {
  /** The planet's key in the log; for a planet not yet orbited, the key it will get. */
  key: string;
  /** Record number in the system's table, when known. */
  index: number | null;
  /** 1 = nearest the star, counting outward; null when the system's full list is not in the log yet. */
  number: number | null;
  x: number;
  y: number;
  state: PlanetState;
  orbits: number;
  firstOrbit: string | null;
  lastOrbit: string | null;
  /** Scan results as the game displayed them: label -> values listed under it. */
  readouts: Record<string, string[]>;
  /** Recorded at its scan: the planet's place number (for its live richness) and four elements (numbers in the hold's order). */
  minerals?: { place: number; elements: number[] };
  landings: number;
  /** The last landing site in planet-map cells (128 by 64), when the log has it. */
  lastLanding: { x: number; y: number; stardate: string | null } | null;
}

export interface TravelSystem {
  key: string;
  x: number;
  y: number;
  /** Colour class from the ROM's star table, as the galaxy map draws it; null if no star is there. */
  starClass: number | null;
  /** Arrivals: entered from hyperspace, or launched from a starport into it. */
  visits: number;
  firstStardate: string | null;
  lastStardate: string | null;
  /** Position in the log of the last thing that happened here, for "most recent first". */
  lastSeq: number;
  /** True once the log holds the system's own list of planets; false when the log lacks it. */
  listed: boolean;
  planets: TravelPlanet[];
  /** Planets orbited, scanned or landed on. */
  visited: number;
  /** Planets known: the listed ones, or for an unlisted system the ones visited. */
  known: number;
}

export interface TravelLog {
  systems: TravelSystem[];
  totals: { systems: number; planetsVisited: number; planetsKnown: number };
}

/** Positions are matched loosely, as the tracker matches them (SessionTracker.PLANET_MATCH_RADIUS). */
const MATCH = 250;

/**
 * Numbers a system's planets the way a player counts them: outward from the star, 1 to n.
 * The order is by distance from the star (record 0), then by record number for equal distances.
 * It does not depend on where a planet stands on its orbit, so it stays the same if planets move.
 */
export function numberPlanets(
  star: { x: number; y: number } | null,
  planets: SystemObject[],
): (SystemObject & { number: number; distance: number | null })[] {
  const d = (p: SystemObject) => (star ? Math.hypot(p.x - star.x, p.y - star.y) : null);
  return planets
    .filter((p) => p.index > 0)
    .map((p) => ({ ...p, distance: d(p) }))
    .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0) || a.index - b.index)
    .map((p, i) => ({ ...p, number: i + 1 }));
}

/** The same numbering from a whole table as RAM holds it (record 0 the star). */
export function numberSystemObjects(objects: SystemObject[]): Map<number, number> {
  const star = objects.find((o) => o.index === 0) ?? null;
  return new Map(numberPlanets(star, objects).map((p) => [p.index, p.number]));
}

interface PlanetAcc {
  key: string;
  index: number | null;
  x: number;
  y: number;
  orbits: number;
  firstOrbit: string | null;
  lastOrbit: string | null;
  readouts: Record<string, string[]>;
  readoutIds: Set<string>;
  minerals: { place: number; elements: number[] } | null;
  landings: number;
  lastLanding: { x: number; y: number; stardate: string | null } | null;
}
interface SystemAcc {
  key: string;
  x: number;
  y: number;
  visits: number;
  firstStardate: string | null;
  lastStardate: string | null;
  lastSeq: number;
  star: { x: number; y: number } | null;
  list: SystemObject[] | null;
  planets: Map<string, PlanetAcc>;
}

const sysKey = (p: { x: number; y: number }) => `${p.x},${p.y}`;

/**
 * Builds the travel log from the playthrough's events, in log order.
 *
 * Nothing is counted twice across a jump in time (a saved state loaded, a rewind, a restart of the
 * companion): an arrival, orbit or landing logged again at the same game hour after a discontinuity
 * is the same one replayed, and an orbit the tracker reports straight after a discontinuity, of a
 * planet already orbited, is the old orbit resumed. Scan results are kept once per label and value.
 */
export function deriveTravelLog(
  events: readonly TravelInput[],
  stars: readonly { x: number; y: number; starClass: number }[] = [],
): TravelLog {
  const systems = new Map<string, SystemAcc>();
  let epoch = 0,
    sinceBreak = false,
    current: string | null = null;
  const seenIn = new Map<string, number>();
  // True when this happening was already logged in another stretch of the timeline at the same game hour.
  const replayed = (what: string, e: TravelInput): boolean => {
    if (typeof e.hoursElapsed !== "number") return false;
    const k = `${what}@${e.hoursElapsed}`,
      ep = seenIn.get(k);
    if (ep !== undefined && ep !== epoch) return true;
    seenIn.set(k, epoch);
    return false;
  };
  const system = (p: { x: number; y: number }): SystemAcc => {
    const k = sysKey(p);
    let s = systems.get(k);
    if (!s) {
      s = {
        key: k,
        x: p.x,
        y: p.y,
        visits: 0,
        firstStardate: null,
        lastStardate: null,
        lastSeq: -1,
        star: null,
        list: null,
        planets: new Map(),
      };
      systems.set(k, s);
    }
    return s;
  };
  const touch = (s: SystemAcc, e: TravelInput, n: number) => {
    if (e.stardate) {
      s.firstStardate ??= e.stardate;
      s.lastStardate = e.stardate;
    }
    s.lastSeq = Math.max(s.lastSeq, e.seq ?? n);
  };
  const planet = (s: SystemAcc, ref: NonNullable<TravelInput["planet"]>): PlanetAcc => {
    let p = s.planets.get(ref.key);
    if (!p) {
      const m = /:p(\d+)$/.exec(ref.key);
      const index = typeof ref.index === "number" ? ref.index : m ? Number(m[1]) : null;
      p = {
        key: ref.key,
        index,
        x: ref.x,
        y: ref.y,
        orbits: 0,
        firstOrbit: null,
        lastOrbit: null,
        readouts: {},
        readoutIds: new Set(),
        minerals: null,
        landings: 0,
        lastLanding: null,
      };
      s.planets.set(ref.key, p);
    }
    return p;
  };

  events.forEach((e, n) => {
    switch (e.type) {
      case "state_discontinuity":
        // The system the ship was last known to be in is kept: a companion restart at the starport,
        // then a launch, is not a new arrival.
        epoch++;
        sinceBreak = true;
        return;
      case "jumped":
        sinceBreak = false;
        current = null;
        return;
      case "docked":
      case "lifted_off":
      case "left_orbit":
        sinceBreak = false;
        return;
      case "entered_system":
      case "launched": {
        sinceBreak = false;
        const at = (e.type === "entered_system" ? e.system : null) ?? e.galaxy;
        if (!at) return;
        const s = system(at);
        touch(s, e, n);
        // A launch from the starport is an arrival only if the log did not already have the ship here.
        const arrival = e.type === "entered_system" || current !== s.key;
        current = s.key;
        if (arrival && !replayed(`${e.type}|${s.key}`, e)) s.visits++;
        return;
      }
      case "system_seen": {
        if (!e.system || !e.planets) return;
        const s = system(e.system);
        touch(s, e, n);
        s.star = e.star ?? null;
        s.list = e.planets.filter((p) => p.index > 0);
        current = s.key;
        return;
      }
      case "orbited": {
        const resumed = sinceBreak;
        sinceBreak = false;
        if (!e.planet) return;
        const s = system(e.planet.system),
          p = planet(s, e.planet);
        touch(s, e, n);
        current = s.key;
        if ((resumed && p.orbits > 0) || replayed(`orbit|${p.key}`, e)) return;
        p.orbits++;
        p.firstOrbit ??= e.stardate ?? null;
        p.lastOrbit = e.stardate ?? p.lastOrbit;
        return;
      }
      case "readout": {
        if (!e.planet || !e.label || typeof e.value !== "string") return;
        const s = system(e.planet.system),
          p = planet(s, e.planet);
        const id = e.id ?? `${p.key}|${e.label}|${e.value}`;
        if (p.readoutIds.has(id)) return;
        p.readoutIds.add(id);
        (p.readouts[e.label] ??= []).push(e.value);
        return;
      }
      case "minerals": {
        if (!e.planet || typeof e.place !== "number" || !Array.isArray(e.elements)) return;
        planet(system(e.planet.system), e.planet).minerals ??= { place: e.place, elements: e.elements };
        return;
      }
      case "landed": {
        sinceBreak = false;
        if (!e.planet) return;
        const s = system(e.planet.system),
          p = planet(s, e.planet);
        touch(s, e, n);
        if (replayed(`land|${p.key}|${e.site ? e.site.x + "," + e.site.y : ""}`, e)) return;
        p.landings++;
        if (e.site) p.lastLanding = { x: e.site.x, y: e.site.y, stardate: e.stardate ?? null };
        return;
      }
    }
  });

  const out: TravelSystem[] = [];
  for (const s of systems.values()) {
    const accs = [...s.planets.values()];
    const planets: TravelPlanet[] = [];
    const used = new Set<PlanetAcc>();
    const fromAcc = (
      p: PlanetAcc | undefined,
      base: { key: string; index: number | null; number: number | null; x: number; y: number },
    ): TravelPlanet => {
      if (p) used.add(p);
      const scanned = !!p && (!!p.minerals || Object.keys(p.readouts).length > 0);
      const state: PlanetState = !p
        ? "unvisited"
        : p.landings > 0
          ? "landed"
          : scanned
            ? "scanned"
            : p.orbits > 0
              ? "orbited"
              : "unvisited";
      return {
        key: p ? p.key : base.key,
        index: base.index ?? p?.index ?? null,
        number: base.number,
        x: base.x,
        y: base.y,
        state,
        orbits: p?.orbits ?? 0,
        firstOrbit: p?.firstOrbit ?? null,
        lastOrbit: p?.lastOrbit ?? null,
        readouts: p ? p.readouts : {},
        minerals: p?.minerals ?? undefined,
        landings: p?.landings ?? 0,
        lastLanding: p?.lastLanding ?? null,
      };
    };
    if (s.list) {
      for (const o of numberPlanets(s.star, s.list)) {
        const key = `${s.key}:p${o.index}`;
        // The planet's own key first; else one logged by position before the table was read.
        let acc = s.planets.get(key);
        if (!acc) {
          let best: PlanetAcc | undefined,
            bd = MATCH;
          for (const a of accs) {
            if (used.has(a) || (a.index !== null && a.index !== o.index)) continue;
            const d = Math.hypot(a.x - o.x, a.y - o.y);
            if (d <= bd) {
              bd = d;
              best = a;
            }
          }
          acc = best;
        }
        planets.push(fromAcc(acc, { key, index: o.index, number: o.number, x: o.x, y: o.y }));
      }
    }
    // Planets in the log that the list does not hold (or no list yet): kept, unnumbered.
    for (const a of accs.filter((a) => !used.has(a)).sort((a, b) => (a.index ?? 99) - (b.index ?? 99) || a.x - b.x || a.y - b.y)) {
      planets.push(fromAcc(a, { key: a.key, index: a.index, number: null, x: a.x, y: a.y }));
    }
    const star = stars.find((t) => t.x === s.x && t.y === s.y);
    const visited = planets.filter((p) => p.state !== "unvisited").length;
    out.push({
      key: s.key,
      x: s.x,
      y: s.y,
      starClass: star ? star.starClass : null,
      visits: s.visits,
      firstStardate: s.firstStardate,
      lastStardate: s.lastStardate,
      lastSeq: s.lastSeq,
      listed: s.list !== null,
      planets,
      visited,
      known: planets.length,
    });
  }
  out.sort((a, b) => b.lastSeq - a.lastSeq);
  return {
    systems: out,
    totals: {
      systems: out.length,
      planetsVisited: out.reduce((n, s) => n + s.visited, 0),
      planetsKnown: out.reduce((n, s) => n + s.known, 0),
    },
  };
}
