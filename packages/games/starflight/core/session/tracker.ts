// Event detector. Feeds on RAM snapshots and hook events, remembers the previous state, and reports
// what happened in between. Pure logic: no I/O, no clocks.
//
// Discontinuities (savestate load, reset, a different campaign) are detected first, and no
// other event is derived across one, so a reload can never fabricate a "trade" or a "jump".

import { followsCall } from "../memory/byteorder.ts";
import { hash32 } from "./leads.ts";
import type { HookEvent } from "../memory/source.ts";
import { decodeGameState, decodeStoryState, planetMinerals, type GameState, type LocationClass, type StoryState } from "../ram/decode.ts";
import { FUEL_ELEMENT, mapOf, STORY_FLAGS, type PlaceMark, type RevisionMap, type StoryFlag, type TextSource } from "../ram/map-rev01.ts";
import { findStarTable } from "../rom/stars.ts";
import {
  findFont,
  parseReadouts,
  readoutShown,
  parseSurfacePosition,
  PLANE_BYTES,
  readScreenText,
  TEXT_PLANES,
  type Font,
  type SurfacePosition,
} from "../screen/text.ts";

export interface EventContext {
  frame: number;
  /** Stardate text and hour count at the time of the event, when a game is in progress. */
  stardate: string | null;
  hoursElapsed: number | null;
  /** Last known galaxy position (kept through encounters, where the game hides it). */
  galaxy: { x: number; y: number } | null;
  screen: string | null;
  /**
   * The ship's fuel and balance at the time, when known, so that a recap can say how
   * they changed across a session. Optional: not every log carries them.
   */
  fuel?: number | null;
  money?: number | null;
}

export type GameEventBody =
  // It also says how ship and crew stand on the far side of the jump, when a game is in progress. Also
  // the game's own story state, when it can be read then.
  | {
      type: "state_discontinuity";
      reason: "time_went_back" | "time_jumped" | "campaign_changed" | "returned_to_title" | "first_snapshot" | "state_restored";
      ship?: ShipSummary;
      crew?: CrewSummary;
      story?: StorySummary;
    }
  // The story state, numbers only, where no discontinuity could carry it: the first
  // snapshot after one at which the stores could be read (for example a game loaded from the title).
  | { type: "story_state"; story: StorySummary }
  // An item word changed: item 0-16, states 0-4. Never across a jump in time.
  | { type: "item_changed"; item: number; from: number; to: number }
  // Mark "a" (bit 15) or "b" (bit 14) of a place word became set. Never across a jump.
  | { type: "place_marked"; place: number; mark: PlaceMark }
  // One of the three single flags changed. Never across a jump.
  | { type: "story_flag"; flag: StoryFlag; value: number }
  // The fuel element rose in the hold or the vehicle while on a planet's surface. Rises only.
  | { type: "cargo_changed"; element: number; where: "hold" | "vehicle"; from: number; to: number }
  | { type: "launched" }
  | { type: "docked" }
  | { type: "jumped"; from: { x: number; y: number } | null } // left a star system for hyperspace
  | { type: "entered_system"; system: { x: number; y: number } | null }
  // What a star system holds, from its object table, once per system and again only if it differs:
  // the star's position and each planet's record number and position, nothing else. The
  // game's own system screen shows all of them as soon as the system is entered.
  | {
      type: "system_seen";
      system: { x: number; y: number };
      star: { x: number; y: number };
      planets: { index: number; x: number; y: number }[];
    }
  // `place`: the game's place number of the planet (`$FFBA46`), in a game only.
  | { type: "landed"; planet: PlanetRef | null; site: { x: number; y: number } | null; place?: number }
  | { type: "lifted_off" }
  | { type: "orbited"; planet: PlanetRef }
  | { type: "left_orbit"; planet: PlanetRef }
  // One line of a scan result the game displayed while in orbit, e.g. label + one listed value.
  | { type: "readout"; id: string; planet: PlanetRef; label: string; value: string }
  // A scanned planet's place number (`$47CC` index) and four elements (`$9580`), once per planet.
  | { type: "minerals"; id: string; planet: PlanetRef; place: number; elements: number[] }
  // The game's own map of a planet was shown (landing-site screen) and a picture of it was saved.
  | { type: "planet_map"; planet: PlanetRef; file: string }
  | { type: "encounter_start" }
  | { type: "encounter_end" }
  | { type: "balance_changed"; delta: number; balance: number }
  // Both carry a small summary of the new state (counts and classes only, no names),
  // so that what the ship and crew have reached can be read from the log alone. A log may lack it.
  | { type: "crew_changed"; crew?: CrewSummary }
  | { type: "ship_changed"; ship?: ShipSummary }
  | {
      type: "text_line";
      /** Stable identity: "rom:<address>" for text read from the cartridge, else "ram:<hash>". */
      id: string;
      /** Address of the first line of the message this line belongs to. */
      message: number;
      source: TextSource;
      text: string;
    };

export type GameEvent = GameEventBody & EventContext;

/** How the ship is fitted: whether it has a name, and the classes and counts the ship panel shows. */
export interface ShipSummary {
  named: boolean;
  engine: number;
  shield: number;
  armor: number;
  weapon: number;
  pods: number;
}
/**
 * The crew in numbers: members, stations filled, and `trained` when this change raised a
 * skill of a member who was already aboard (same slot and name before and after).
 */
export interface CrewSummary {
  count: number;
  assigned: number;
  trained: boolean;
}

/**
 * The game's own story state in numbers: the 17 item words, the places
 * carrying mark "a" or "b", and the three single flags. Nothing here names anything.
 */
export interface StorySummary {
  items: number[];
  a: number[];
  b: number[];
  flags: Record<StoryFlag, number>;
}

export function storySummary(s: StoryState): StorySummary {
  return { items: [...s.items], a: [...s.a], b: [...s.b], flags: { ...s.flags } };
}

export function shipSummary(s: GameState): ShipSummary | undefined {
  const sh = s.ship;
  return sh
    ? {
        named: sh.name.trim() !== "",
        engine: sh.engineClass,
        shield: sh.shieldClass,
        armor: sh.armorClass,
        weapon: sh.weaponId,
        pods: sh.cargoPods,
      }
    : undefined;
}
export function crewSummary(s: GameState, before?: GameState | null): CrewSummary {
  let trained = false;
  if (before) {
    for (const c of s.crew) {
      const was = before.crew.find((p) => p.slot === c.slot && p.name === c.name);
      if (was && Object.keys(c.skills).some((k) => c.skills[k as keyof typeof c.skills] > was.skills[k as keyof typeof c.skills]))
        trained = true;
    }
  }
  return { count: s.crew.length, assigned: s.crew.filter((c) => c.station !== null).length, trained };
}

/**
 * Identifies a planet by where it is: the star system's galaxy coordinates plus the position the
 * ship is held at while orbiting it.
 */
export interface PlanetRef {
  system: { x: number; y: number };
  x: number;
  y: number;
  key: string;
  /** Position in the system's object table (1 = first planet), when the table could be read. */
  index?: number;
}

export interface TrackedState extends GameState {
  /** Galaxy position that survives encounters and menus. */
  lastGalaxy: { x: number; y: number } | null;
  /** Campaign key: which playthrough this is. Empty before a game starts. */
  campaign: string;
  /** True when the key rests on a savestate tag, false when it is only the captain's name. */
  campaignTagged: boolean;
  /** The planet being orbited, or null. */
  planet: PlanetRef | null;
  /** Text on screen right now, 28 rows, read from video memory. Null if the transport cannot supply it. */
  screenText: string[] | null;
  /**
   * Latitude and longitude from the HUD box, while choosing a landing site or on the surface.
   * While choosing, it is the cursor; on the surface, it is the ship or the terrain vehicle.
   */
  surface: SurfacePosition | null;
  /** The planet the ship is orbiting or has landed on. Kept through the landing. */
  lastPlanet: PlanetRef | null;
}

/**
 * Which playthrough a state belongs to.
 * With a tag from the emulator's savestates: "<tag>-<captain>". The captain's name is part of the
 * key so that an old, untagged savestate loaded under another playthrough's tag still separates.
 * Without a tag: the captain's name alone. Empty until the captain has been named, so name entry
 * never creates a log.
 */
export function campaignKey(s: GameState, tag = ""): string {
  const captain = s.ship && s.ship.captain ? s.ship.captain : "";
  if (!captain) return "";
  return tag ? `${tag}-${captain}` : captain;
}

export class SessionTracker {
  private rom: Uint8Array | undefined;
  /** The addresses of this ROM's revision (revision 01's when there is no ROM). */
  private readonly map: RevisionMap;
  private prev: TrackedState | null = null;
  private lastGalaxy: { x: number; y: number } | null = null;
  private room: string | null = null;
  private lastWrapNext = -1;
  private messageStart = 0;
  private frame = 0;
  private font: Font | null = null;
  private planes: (Uint8Array | null)[] = TEXT_PLANES.map(() => null);
  private planesChangedAt = -1;
  private planesReadAt = -1;
  private screenText: string[] | null = null;
  /** The reading whose readouts have been reported. */
  private readoutsFrom: string[] | null = null;
  private surface: SurfacePosition | null = null;
  private planet: PlanetRef | null = null;
  private known: PlanetRef[] = [];
  private campaignTag = "";
  /** Set by a "jump" event: the next snapshot is a discontinuity. */
  private jumpReported = false;
  /** Pieces of text printed this frame, by screen row: a status report is drawn as several pieces. */
  private printRows = new Map<number, { col: number; text: string }[]>();
  private printFrame = -1;
  private lastPlanet: PlanetRef | null = null;
  /** The story state last read, the base for differences; null until a summary has been logged. */
  private storyPrev: StoryState | null = null;
  /** A summary is owed: the first snapshot, or a jump in time, came where the stores could not be read. */
  private storyDue = true;
  /** While a summary is owed outside a discontinuity: the last reading, which the next must equal. */
  private storyCandidate: string | null = null;

  static readonly MAX_HOURS_PER_SNAPSHOT = 2;
  /** Frames the ship must sit at one position, with the orbit flag set, before it counts as an orbit. */
  static readonly ORBIT_SETTLE_FRAMES = 60;
  private stillAt: { x: number; y: number } | null = null;
  private stillSince = 0;

  /** Frames a system's object table must stay the same before it is recorded. */
  static readonly SYSTEM_SETTLE_FRAMES = 30;
  /** System key -> the table last reported for it, so a system is recorded once unless it differs. */
  private systemsReported = new Map<string, string>();
  private systemCandidate: { key: string; sig: string; since: number } | null = null;

  /** Tell the tracker which system tables the playthrough's log holds, in place of another log's. */
  addKnownSystems(
    seen: { system: { x: number; y: number }; star: { x: number; y: number }; planets: { index: number; x: number; y: number }[] }[],
  ): void {
    this.systemsReported.clear();
    for (const s of seen) this.systemsReported.set(`${s.system.x},${s.system.y}`, JSON.stringify([s.star, s.planets]));
  }

  /** Capture happens anywhere within a short distance of a planet, so positions are matched loosely. */
  static readonly PLANET_MATCH_RADIUS = 250;

  /** Tell the tracker about planets already in the campaign log, so it reuses their identities. */
  addKnownPlanets(refs: PlanetRef[]): void {
    for (const r of refs) if (!this.known.some((k) => k.key === r.key)) this.known.push(r);
  }

  /**
   * After a companion restart while the ship is already landed, nothing in RAM says which planet
   * this is. The host supplies the planet from the campaign log (the last one orbited).
   */
  restoreLastPlanet(ref: PlanetRef): void {
    if (!this.lastPlanet) this.lastPlanet = ref;
  }

  private planetAt(
    system: { x: number; y: number },
    x: number,
    y: number,
    objects: { index: number; x: number; y: number }[] = [],
  ): PlanetRef {
    // Best: the planet's place in the system's own table, which does not depend on where the ship stopped.
    let near: { index: number; x: number; y: number } | null = null;
    for (const o of objects)
      if (
        o.index > 0 &&
        Math.hypot(o.x - x, o.y - y) <= SessionTracker.PLANET_MATCH_RADIUS &&
        (!near || Math.hypot(o.x - x, o.y - y) < Math.hypot(near.x - x, near.y - y))
      )
        near = o;
    if (near) {
      const key = `${system.x},${system.y}:p${near.index}`;
      const have = this.known.find((k) => k.key === key);
      if (have) return have;
      // A planet logged by position before the table was known keeps its old identity.
      const old = this.known.find(
        (k) =>
          k.index === undefined &&
          k.system.x === system.x &&
          k.system.y === system.y &&
          Math.hypot(k.x - near!.x, k.y - near!.y) <= SessionTracker.PLANET_MATCH_RADIUS,
      );
      if (old) return old;
      const ref: PlanetRef = { system, x: near.x, y: near.y, key, index: near.index };
      this.known.push(ref);
      return ref;
    }
    const hit = this.known.find(
      (k) => k.system.x === system.x && k.system.y === system.y && Math.hypot(k.x - x, k.y - y) <= SessionTracker.PLANET_MATCH_RADIUS,
    );
    if (hit) return hit;
    const ref: PlanetRef = { system, x, y, key: `${system.x},${system.y}:${x},${y}` };
    this.known.push(ref);
    return ref;
  }

  /** Frames the screen must stay unchanged before it is read, so half-typed text is never recorded. */
  static readonly SCREEN_SETTLE_FRAMES = 24;

  /** Positions of the ROM's stars ("x,y"), when the ROM is known: a system is recorded only at a star. */
  private starAt: Set<string> | null = null;

  constructor(rom?: Uint8Array) {
    this.rom = rom;
    this.map = mapOf(rom);
    this.font = rom ? findFont(rom) : null;
    const stars = rom ? findStarTable(rom) : null;
    if (stars) this.starAt = new Set(stars.stars.map((s) => `${s.x},${s.y}`));
  }

  get state(): TrackedState | null {
    return this.prev;
  }

  private context(s: GameState | null): EventContext {
    return {
      frame: this.frame,
      stardate: s?.stardate?.text ?? null,
      hoursElapsed: s?.stardate?.hoursElapsed ?? null,
      galaxy: this.lastGalaxy,
      screen: s?.location.screen ?? null,
      fuel: s?.ship?.fuel ?? null,
      money: s?.ship?.balance ?? null,
    };
  }

  /** Call for every RAM snapshot, in order. */
  onSnapshot(frame: number, ram: Uint8Array): { state: TrackedState; events: GameEvent[] } {
    this.frame = frame;
    const raw = decodeGameState(ram, this.rom, this.map);
    const prev = this.prev;
    const campaign = campaignKey(raw, this.campaignTag);
    const out: GameEventBody[] = [];

    let broke: GameEventBody | null = null;
    if (!prev) broke = { type: "state_discontinuity", reason: "first_snapshot" };
    else if (prev.campaign && campaign && prev.campaign !== campaign) broke = { type: "state_discontinuity", reason: "campaign_changed" };
    else if (prev.location.class !== "title" && raw.location.class === "title")
      broke = { type: "state_discontinuity", reason: "returned_to_title" };
    // The source said outright that time jumped (a state was loaded, or the player rewound).
    else if (this.jumpReported) broke = { type: "state_discontinuity", reason: "state_restored" };
    else if (prev.stardate && raw.stardate && raw.stardate.hoursElapsed < prev.stardate.hoursElapsed)
      broke = { type: "state_discontinuity", reason: "time_went_back" };
    // Game time cannot advance by hours between two snapshots a few frames apart: a later savestate was loaded.
    else if (
      prev.stardate &&
      raw.stardate &&
      raw.stardate.hoursElapsed - prev.stardate.hoursElapsed > SessionTracker.MAX_HOURS_PER_SNAPSHOT
    )
      broke = { type: "state_discontinuity", reason: "time_jumped" };

    this.jumpReported = false;
    if (broke) {
      // The remembered place, room and screen text belong to the old timeline.
      this.lastGalaxy = null;
      this.lastWrapNext = -1;
      this.room = null;
      this.planet = null;
      this.lastPlanet = null;
      this.surface = null;
      this.screenText = null;
      // The planes are kept: the page sends them again after a jump, often in this same delivery, before this snapshot.
      this.stillAt = null;
    }
    // A starport room is identified by the layout it drew most recently.
    if (raw.location.screen === "starport.room" && this.room) raw.location.screen = this.room;
    // Forget the room once the player is back in the corridor or has left the starport.
    if (raw.location.class !== "starport" || raw.location.screen === "starport.corridor") this.room = null;
    if (raw.location.galaxy) this.lastGalaxy = raw.location.galaxy;

    // The game's own story state: read only in a game and only while the places table agrees with its
    // mirror; otherwise this snapshot is skipped for it. Across a jump in time no differences are logged,
    // only a summary. Before the captain is named there is no playthrough log to hold it, so nothing is
    // read then either.
    const story = campaign ? decodeStoryState(ram, this.map) : "title";
    if (broke) {
      this.storyPrev = null;
      this.storyDue = true;
      this.storyCandidate = null;
    }
    const storyOut: GameEventBody[] = [];
    if (typeof story !== "string") {
      if (this.storyDue) {
        const sum = storySummary(story);
        if (broke?.type === "state_discontinuity") {
          broke.story = sum;
          this.storyDue = false;
        } else {
          // Away from a discontinuity (a game loaded from the title, say) the stores are taken only
          // once two readings in a row agree: a load copies them over several frames.
          const sig = JSON.stringify(sum);
          if (sig === this.storyCandidate) {
            storyOut.push({ type: "story_state", story: sum });
            this.storyDue = false;
            this.storyCandidate = null;
          } else this.storyCandidate = sig;
        }
        if (!this.storyDue) this.storyPrev = story;
      } else if (this.storyPrev) {
        const was = this.storyPrev;
        story.items.forEach((v, n) => {
          if (v !== was.items[n]) storyOut.push({ type: "item_changed", item: n, from: was.items[n], to: v });
        });
        for (const mark of ["a", "b"] as const) {
          const had = new Set(was[mark]);
          for (const p of story[mark]) if (!had.has(p)) storyOut.push({ type: "place_marked", place: p, mark });
        }
        for (const f of STORY_FLAGS)
          if (story.flags[f] !== was.flags[f]) storyOut.push({ type: "story_flag", flag: f, value: story.flags[f] });
        // The fuel element rising on a surface (into the vehicle, then into the hold on going aboard).
        // Rises only: in flight it falls all the time, and that is never logged.
        if (prev && prev.location.class === "surface" && raw.location.class === "surface") {
          for (const where of ["hold", "vehicle"] as const) {
            if (story.fuel[where] > was.fuel[where])
              storyOut.push({ type: "cargo_changed", element: FUEL_ELEMENT, where, from: was.fuel[where], to: story.fuel[where] });
          }
        }
        this.storyPrev = story;
      }
    } else if (story === "title" && !broke) {
      // Out of a game (the title) the stores mean nothing: whatever comes next starts with a summary.
      this.storyPrev = null;
      this.storyDue = true;
      this.storyCandidate = null;
    }

    if (broke) {
      if (broke.type === "state_discontinuity" && raw.ship) {
        broke.ship = shipSummary(raw);
        broke.crew = crewSummary(raw);
      }
      out.push(broke);
    } else if (prev) {
      const a: LocationClass = prev.location.class,
        b: LocationClass = raw.location.class;
      if (a === "starport" && b === "system") out.push({ type: "launched" });
      if (a === "system" && b === "starport") out.push({ type: "docked" });
      if (a === "system" && b === "hyperspace") out.push({ type: "jumped", from: prev.location.galaxy });
      if (a === "hyperspace" && b === "system") out.push({ type: "entered_system", system: raw.location.galaxy });
      if (a === "system" && b === "surface") {
        // The place landed on is written when the landing starts, so it is right just now.
        const landed = this.map.fields.placeLanded.addr & 0xffff;
        const place = (ram[landed] << 8) | ram[landed + 1];
        out.push({ type: "landed", planet: this.lastPlanet, site: raw.location.landingSite, place });
      }
      if (a === "surface" && b === "system") out.push({ type: "lifted_off" });
      if (this.planet && !raw.location.inOrbit && raw.location.class !== "surface") {
        out.push({ type: "left_orbit", planet: this.planet });
      }
      const wasEnc = prev.location.screen === "encounter",
        isEnc = raw.location.screen === "encounter";
      if (!wasEnc && isEnc) out.push({ type: "encounter_start" });
      if (wasEnc && !isEnc) out.push({ type: "encounter_end" });
      if (prev.ship && raw.ship) {
        if (prev.ship.balance !== raw.ship.balance)
          out.push({ type: "balance_changed", delta: raw.ship.balance - prev.ship.balance, balance: raw.ship.balance });
        const { balance: _b1, fuel: _f1, ...shipA } = prev.ship;
        const { balance: _b2, fuel: _f2, ...shipB } = raw.ship;
        if (JSON.stringify(shipA) !== JSON.stringify(shipB)) out.push({ type: "ship_changed", ship: shipSummary(raw) });
      }
      if (JSON.stringify(prev.crew) !== JSON.stringify(raw.crew)) out.push({ type: "crew_changed", crew: crewSummary(raw, prev) });
    }
    out.push(...storyOut);

    // Orbit: the ship's in-system position is pinned to the planet's, which identifies the planet.
    // The orbit flag alone is not enough: the launch sequence sets it while the ship is still flying
    // in. An orbit counts once the ship has sat at one non-zero position for a second.
    const at = raw.location.inSystem,
      sys = raw.location.galaxy;
    if (!at || !this.stillAt || this.stillAt.x !== at.x || this.stillAt.y !== at.y) {
      this.stillAt = at;
      this.stillSince = frame;
    }
    const settled =
      raw.location.inOrbit && at && sys && at.x > 0 && sys.x > 0 && frame - this.stillSince >= SessionTracker.ORBIT_SETTLE_FRAMES;
    if (settled && at && sys) {
      const moved =
        this.planet &&
        (this.planet.system.x !== sys.x ||
          this.planet.system.y !== sys.y ||
          Math.hypot(this.planet.x - at.x, this.planet.y - at.y) > SessionTracker.PLANET_MATCH_RADIUS);
      if (this.planet && moved) {
        if (!broke) out.push({ type: "left_orbit", planet: this.planet });
        this.planet = null;
      }
      if (!this.planet) {
        this.planet = this.planetAt(sys, at.x, at.y, raw.location.systemObjects);
        this.lastPlanet = this.planet;
        out.push({ type: "orbited", planet: this.planet });
      }
    }
    if (!raw.location.inOrbit && raw.location.class !== "surface") this.planet = null;

    // What the system holds: once the table has read the same for half a second. The system's
    // position must be a star's: just after a launch the position can still hold an old value.
    if (broke?.type === "state_discontinuity" && (broke.reason === "campaign_changed" || broke.reason === "returned_to_title"))
      this.systemsReported.clear();
    const objs = raw.location.systemObjects;
    if (
      broke ||
      raw.location.class !== "system" ||
      !sys ||
      !objs.length ||
      objs[0].index !== 0 ||
      (this.starAt && !this.starAt.has(`${sys.x},${sys.y}`))
    )
      this.systemCandidate = null;
    else {
      const key = `${sys.x},${sys.y}`,
        planets = objs.slice(1),
        sig = JSON.stringify([{ x: objs[0].x, y: objs[0].y }, planets]);
      if (!this.systemCandidate || this.systemCandidate.key !== key || this.systemCandidate.sig !== sig)
        this.systemCandidate = { key, sig, since: frame };
      else if (frame - this.systemCandidate.since >= SessionTracker.SYSTEM_SETTLE_FRAMES && this.systemsReported.get(key) !== sig) {
        this.systemsReported.set(key, sig);
        out.push({
          type: "system_seen",
          system: { x: sys.x, y: sys.y },
          star: { x: objs[0].x, y: objs[0].y },
          planets: planets.map((p) => ({ index: p.index, x: p.x, y: p.y })),
        });
      }
    }

    // Screen text: read once the picture has stopped changing.
    if (
      this.font &&
      this.planesChangedAt >= 0 &&
      this.planesReadAt < this.planesChangedAt &&
      frame - this.planesChangedAt >= SessionTracker.SCREEN_SETTLE_FRAMES
    ) {
      this.planesReadAt = frame;
      this.screenText = readScreenText(this.planes, raw.text.fontBase, this.font).map((r) => r.trimEnd());
      this.surface = parseSurfacePosition(this.screenText);
    }
    // What the readout on the screen says of the planet, once for each reading: also when the planet
    // is known only after the text (a save made with the Science officer's window open).
    if (this.planet && this.screenText && this.screenText !== this.readoutsFrom) {
      this.readoutsFrom = this.screenText;
      const readouts = parseReadouts(this.screenText);
      const found =
        (readouts.length || readoutShown(this.screenText)) && this.rom && this.planet.index !== undefined
          ? planetMinerals(ram, this.rom, this.planet.index, this.map)
          : null;
      if (found) out.push({ type: "minerals", id: `${this.planet.key}|minerals`, planet: this.planet, ...found });
      for (const r of readouts) {
        for (const value of r.values) {
          // A readout already in the playthrough's log is refused there (by its id).
          const id = `${this.planet.key}|${r.label}|${value}`;
          out.push({ type: "readout", id, planet: this.planet, label: r.label, value });
        }
      }
    }

    const onPlanet = raw.location.class === "surface" || (raw.location.class === "system" && raw.location.inOrbit);
    if (!onPlanet) this.surface = null;
    if (raw.location.class !== "surface" && raw.location.class !== "system") this.lastPlanet = null;
    const state: TrackedState = {
      ...raw,
      lastGalaxy: this.lastGalaxy,
      campaign,
      campaignTagged: this.campaignTag !== "",
      planet: this.planet,
      screenText: this.screenText,
      surface: onPlanet ? this.surface : null,
      lastPlanet: this.lastPlanet,
    };
    this.prev = state;
    const ctx = this.context(state);
    const reports = frame !== this.printFrame ? this.flushPrints() : [];
    return { state, events: [...out.map((e) => ({ ...e, ...ctx })), ...reports] };
  }

  /**
   * Turns the pieces printed in one frame into lines, and keeps the ones that read as a sentence
   * (two or more words ending in a full stop, exclamation or question mark). Menus, labels and
   * numbers do not qualify, so they never reach the journal.
   */
  private flushPrints(): GameEvent[] {
    const out: GameEvent[] = [];
    const ctx = this.context(this.prev);
    for (const [row, pieces] of this.printRows) {
      pieces.sort((a, b) => a.col - b.col);
      let line = "";
      for (const p of pieces) line = (line + (line && !line.endsWith(" ") ? " " : "") + p.text).replace(/\s+/g, " ");
      line = line.trim();
      if (/^[A-Z0-9][A-Z0-9 ,'-]* [A-Z0-9 ,'-]*[.!?]$/.test(line)) {
        out.push({
          type: "text_line",
          id: `ram:${hash32(`${line}|${ctx.hoursElapsed ?? ""}`)}`,
          message: row,
          source: "report",
          text: line,
          ...ctx,
        });
      }
    }
    this.printRows.clear();
    return out;
  }

  /** Call for every hook event, in order. */
  onHook(ev: HookEvent): GameEvent[] {
    this.frame = ev.frame;
    if (ev.kind === "layout") {
      const room = this.map.layoutCallers[parseInt(ev.fields.caller ?? "", 16)];
      if (room) this.room = room;
      return [];
    }
    if (ev.kind === "campaign") {
      this.campaignTag = ev.fields.id ?? "";
      return [];
    }
    if (ev.kind === "jump") {
      // A state was loaded or the player rewound (the runtime reports it). The next snapshot is then a
      // discontinuity, even when game time hardly moved.
      this.jumpReported = true;
      this.lastWrapNext = -1;
      this.room = null;
      return [];
    }
    if (ev.kind === "print") {
      const done = ev.frame !== this.printFrame ? this.flushPrints() : [];
      this.printFrame = ev.frame;
      const pos = parseInt(ev.fields.pos ?? "", 16);
      let text = "";
      for (const b of ev.data) text += b >= 32 && b < 0x60 ? String.fromCharCode(b) : " ";
      if (Number.isFinite(pos) && text.trim()) {
        const row = (pos & 0xfff) >> 7,
          col = (pos & 0x7f) >> 1;
        const pieces = this.printRows.get(row) ?? [];
        pieces.push({ col, text });
        this.printRows.set(row, pieces);
      }
      return done;
    }
    if (ev.kind === "vram") {
      const i = Number(ev.fields.plane);
      if (i >= 0 && i < this.planes.length && ev.data.length >= PLANE_BYTES) {
        this.planes[i] = ev.data;
        this.planesChangedAt = ev.frame;
        // An earlier save was loaded: the last reading was at a later frame, and would hold off every one until then.
        if (this.planesReadAt >= ev.frame) this.planesReadAt = -1;
      }
      return [];
    }
    if (ev.kind !== "wrap") return [];
    const start = parseInt(ev.fields.start ?? "", 16) >>> 0;
    const next = parseInt(ev.fields.next ?? "", 16) >>> 0;
    if (!Number.isFinite(start)) return [];
    let text = "";
    for (const b of ev.data) text += b >= 32 && b < 0x60 ? String.fromCharCode(b) : " ";
    text = text.trim();

    // Lines of one message follow each other: each starts where the previous one stopped.
    if (start !== this.lastWrapNext) this.messageStart = start;
    this.lastWrapNext = next;
    if (!text) return []; // blank lines carry no content

    // Who asked for the line: the first plausible return address on the stack at entry.
    let source: TextSource = "unknown";
    for (const h of (ev.fields.stack ?? "").split(",")) {
      const v = parseInt(h, 16);
      if (this.map.wrapCallers[v]) {
        source = this.map.wrapCallers[v];
        break;
      }
      if (this.rom && v < this.rom.length && followsCall(this.rom, v)) break; // an unknown caller
    }

    const fromRom = start < 0x400000;
    const ctx = this.context(this.prev);
    const id = fromRom ? `rom:${start.toString(16).padStart(6, "0")}` : `ram:${hash32(`${text}|${ctx.hoursElapsed ?? ""}`)}`;
    return [{ type: "text_line", id, message: this.messageStart, source, text, ...ctx }];
  }
}
