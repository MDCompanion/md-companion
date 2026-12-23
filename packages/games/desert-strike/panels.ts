// The Strike games' status panel: fuel, armour, lives, load and campaign from one work-RAM
// snapshot, and a small map of the level with the helicopter's place on it and, where the game's
// object records are known (Desert Strike, objects.ts), marks for mission targets, enemies,
// pickups, people, the landing zone and buildings, with a key that is also the list of missions.
// Pure. Jungle Strike gives its own addresses (StatusFacts).
//
// Desert Strike's words (the public Action Replay list, almarsguides, cited; confirmed here
// against the game's own status screen, which showed fuel 100, armour 600, load 0, lives 3, and
// in the code: fuel is taken from $FF10AA at $689C, a life from $FF10B6 at $6AA4, armour set at
// $FF1040 at $49CE, load counted at $FF10B2 at $DCA2, the campaign stored at $FF109A at $3AB2).

import type { GameStyleView } from "../shared/gamestyle.ts";
import { artKey, buildLevelArt } from "./artlevel.ts";
import { fixedBases, LevelCache, levelColours, signedWord } from "./level.ts";
import type { StrikeFacts } from "./level.ts";
import { entryOf, missionOf, readMapList, readStructures, readThings, revealedMissions } from "./objects.ts";
import type { MapEntry, ObjectFacts } from "./objects.ts";
import {
  lowLevels,
  readArmour,
  readEntryPage,
  readMissionStates,
  readOrder,
  readScore,
  readWeapons,
  structureEntry,
  thingEntry,
} from "./pause.ts";
import type { LowFigure } from "./pause.ts";
import { u16 as word } from "../shared/bytes.ts";

export interface StatusFacts {
  fuel: number;
  armour: number;
  lives: number;
  load: number;
  campaign: number;
  /** Words of work RAM that are all zero before the first game starts (no status then). */
  started: number;
  /** Where the ROM lists the campaigns by name (campaignName), for a game that names them. */
  campaignNames?: number;
}

export interface StatusView {
  on: boolean;
  fuel: number;
  armour: number;
  lives: number;
  load: number;
  /** Counted from 1, as the game names them. */
  campaign: number;
  /** The campaign's name as the game lists it, where its facts say where (StatusFacts.campaignNames). */
  campaignName?: string;
  /** Rounds left, and the score the game's pause screen would show now (pause.ts); absent where the game's facts do not give them or no flight is on. */
  guns?: number;
  hydras?: number;
  hellfires?: number;
  score?: number;
  /** The figures the game's pause screen would draw in its caution (1) or warning (2) colour now (pause.ts lowLevels); absent while none is low. */
  low?: Partial<Record<LowFigure, 1 | 2>>;
}

export interface LevelView {
  on: boolean;
  campaign: number;
  /** Size of the small map in squares of 8 by 8 cells. */
  width: number;
  height: number;
  /** One character a square: 0 nothing, 1 all sea, 2 sea and land (coast), 3 all land. Sea is a word-format cell in palette line 0. */
  squares: string;
  /**
   * Where the level's own tiles and palette give each square's colour (Jungle Strike): three hex
   * digits a square (red, green, blue), "000" for nothing. Drawn instead of the four classes above.
   */
  colours?: string;
  /**
   * The helicopter: x and y of the ground point under it in tenths of a square (as the marks), and
   * the way it faces as an angle on the map in whole degrees, 0 east and 90 south. Null when the
   * game has no helicopter in flight.
   */
  at: { x: number; y: number; angle: number } | null;
  /**
   * What the map marks, for a game whose object records are known (objects.ts): one line of the
   * key each, in the order the key shows them. Absent otherwise.
   */
  legend?: LegendLine[];
  /**
   * One mark each: the key's line, x and y in tenths of a square, 1 when it is gone (destroyed or
   * taken), and for a building that is a target of a mission not yet revealed (LegendLine.hidden),
   * the Buildings line to draw it as while such missions are hidden.
   */
  marks?: Mark[];
  /** The order the game's Status page always gives, in the game's words (go back once the missions are done). */
  order?: string;
  /** The level as a picture in the game's art, once made and handed to the host (StrikeOptions.art): its key and size, and world pixels a picture pixel. */
  art?: ArtInfo;
}

export interface ArtInfo {
  key: string;
  width: number;
  height: number;
  scale: number;
}

export type Mark = [number, number, number, number] | [number, number, number, number, number];

/** How a line of the key is drawn: a mission's targets, an enemy, the three pickups, people to rescue, the landing zone, a building. */
export type MarkType = "goal" | "enemy" | "fuel" | "ammo" | "armour" | "people" | "landing" | "structure";

export interface LegendLine {
  /** The game's own name for it (its map list in the ROM, put in plain case), or ours for the two the list leaves out. */
  name: string;
  type: MarkType;
  /** 1 and up when it is one of the campaign's missions. */
  mission: number;
  /** How many the level holds, and how many are left. 0 and 0 for a mission whose targets the records do not name. */
  total: number;
  left: number;
  /** A mission whose targets are to be kept, not destroyed (ObjectFacts.protect): never done. */
  protect?: boolean;
  /**
   * A mission the game's own map screen has not revealed yet (objects.ts revealedMissions): left
   * out of the lists, and its marks with it, unless the player chose "Show all missions" (PC page
   * only).
   */
  hidden?: boolean;
  /** A mission's state in the game's own word from its Status page ("ACTIVE", "DESTROYED", "LOST", "FOUND"...); "" for one the page counts. */
  state?: string;
  /** The game's own test: the mission's word is 0 or more. */
  done?: boolean;
  /** For a mission the Status page counts ("10 JAIL BREAKS"): how many so far, and of how many. */
  count?: [number, number];
  /** What the game's Mission page says of it (pause.ts readEntryPage), as the ROM holds it. */
  title?: string;
  armour?: number;
  notes?: string[];
  brief?: string;
  /** The armour left of each of its targets still standing, where the records hold them. */
  targets?: number[];
}

/** What both hosts give for a Strike game: the Node host at /companion/panels, the page host on the panel channel. */
export interface StrikeViews {
  status: StatusView;
  map: LevelView;
  /**
   * The player's choice "Show all missions" (PC page only): off by default, when the panels list
   * only the missions the game has revealed (LegendLine.hidden), as the original does.
   */
  allMissions: boolean;
  /** The kinds of mark the player has hidden with the key (markKey), and the map's look: the game's art (the default) or the flat one. */
  hidden: string[];
  simple: boolean;
  /** The game's own look, once read (shared/gamestyle.ts): only where the game has style facts. */
  gameStyle?: GameStyleView | null;
  /** How many sets of pause-screen pictures have been kept (companion/pausepanels.ts); absent before the first. */
  pauseShots?: number;
  /** The Mission page's central frame as the hidden console last drew it: a packed picture (pauseshots.ts packPicture) in base64. */
  missionShot?: string;
}

export interface StrikeOptions {
  allMissions?: () => boolean;
  hidden?: () => string[];
  simple?: () => boolean;
  /** Takes the level's picture (artlevel.ts) each time it is made: the host keeps it where its panels can read it. Without it no picture is made. */
  art?: (key: string, bytes: Uint8Array, ms: number) => void;
  /** The clock in milliseconds (a picture is made again at most every ART_EVERY_MS). */
  now?: () => number;
}

/** Marks hidden until the player shows them with the key: the buildings, which are most of the marks. */
export const DEFAULT_HIDDEN = ["structure"];

/** The name a kind of mark is hidden under: its type, and for an enemy its name too (each enemy kind is shown or hidden by itself). */
export function markKey(line: LegendLine): string {
  return line.type === "enemy" ? `enemy:${line.name}` : line.type;
}

export const LEVEL_OFF: LevelView = { on: false, campaign: 0, width: 0, height: 0, squares: "", at: null };

/**
 * A fresh observer of work-RAM snapshots for a Strike game: the status, and the level map while a
 * game is on (dropped once no flight is on or the frame goes backwards). Without a ROM the map
 * stays off. The Node host (host.ts) and the page host (companion/pagepanels.ts) both use this.
 */
export function strikeViews(
  rom: Uint8Array | null,
  status: StatusFacts,
  level: StrikeFacts,
  options: StrikeOptions | (() => boolean) = {},
): (ram: Uint8Array, frame?: number) => StrikeViews {
  const o: StrikeOptions = typeof options === "function" ? { allMissions: options } : options;
  const book = rom && rom.length ? new LevelBook(rom, level, o) : null;
  let map = LEVEL_OFF;
  let lastFrame = -1;
  return (ram, frame) => {
    const back = frame !== undefined && lastFrame >= 0 && frame < lastFrame;
    if (frame !== undefined) lastFrame = frame;
    const now = statusView(ram, status, rom && rom.length ? { rom, level } : undefined);
    if (back || !now.on) {
      map = LEVEL_OFF;
      book?.reset();
    }
    if (now.on && book) map = book.observe(ram, frame, now.lives);
    return {
      status: now,
      map,
      allMissions: o.allMissions?.() ?? false,
      hidden: o.hidden?.() ?? DEFAULT_HIDDEN,
      simple: o.simple?.() ?? false,
    };
  };
}

/** A level's picture is made again (a building fell) no sooner than this after the last, in milliseconds. */
export const ART_EVERY_MS = 2000;

/** Snapshot frames further apart than this (or going back) are a jump in time: a loaded position. */
const JUMP_FRAMES = 600;

/**
 * Where the player's choices are kept: "Show all missions" in the Node host's companion folder (PC
 * page), the kinds hidden and the map's look in the page host's storage.
 */
export const SETTINGS_NAME = "settings.json";

/** The choice as kept: off unless it was turned on. */
export function keptAllMissions(kept: unknown): boolean {
  return (kept as { allMissions?: unknown } | null | undefined)?.allMissions === true;
}

/** The hidden kinds of mark as kept: the default (buildings hidden) unless the player changed it. */
export function keptHidden(kept: unknown): string[] {
  const h = (kept as { hidden?: unknown } | null | undefined)?.hidden;
  return Array.isArray(h) ? h.filter((x): x is string => typeof x === "string").slice(0, 40) : [...DEFAULT_HIDDEN];
}

/** The map's look as kept: the game's art unless the player chose the flat map. */
export function keptSimple(kept: unknown): boolean {
  return (kept as { simple?: unknown } | null | undefined)?.simple === true;
}

/**
 * `armour` here ($FF1040) is the armour a helicopter starts with, not what is left: the armour
 * left is in the helicopter's object (pause.ts readArmour), read whenever a flight is on. This
 * word is shown only before the first flight.
 */
export const DESERT_STATUS: StatusFacts = {
  fuel: 0x10aa,
  armour: 0x1040,
  lives: 0x10b6,
  load: 0x10b2,
  campaign: 0x109a,
  started: 0x10aa,
  campaignNames: 0x0fff20,
};

/**
 * The name the game gives campaign `n` (from 1) in its list of campaigns at `at` in the ROM, in
 * plain case (plainName). Each entry is $00 $1A $06, the campaign's digit in
 * ASCII, $00 $02 $07 $08, the name in ASCII capitals, then $00 $FF (Desert Strike: $0FFF20).
 * Undefined where the ROM does not hold such a list there.
 */
export function campaignName(rom: Uint8Array, at: number, n: number): string | undefined {
  for (let entry = 0; entry < 8 && at + 8 < rom.length; entry++) {
    if (rom[at] !== 0 || rom[at + 1] !== 0x1a || rom[at + 2] !== 0x06) return undefined;
    let end = at + 8;
    while (end < rom.length && rom[end] >= 0x20 && rom[end] < 0x7f) end++;
    if (rom[at + 3] === 0x30 + n) {
      const name = String.fromCharCode(...rom.subarray(at + 8, end)).trim();
      return name ? plainName(name) : undefined;
    }
    at = end + 2;
  }
  return undefined;
}

export function statusView(ram: Uint8Array, facts: StatusFacts, more?: { rom: Uint8Array; level: StrikeFacts }): StatusView {
  const on = word(ram, facts.started) !== 0 || word(ram, facts.lives) !== 0;
  const armour = facts.armour >= 0 ? word(ram, facts.armour) : 0;
  const view: StatusView = {
    on,
    fuel: word(ram, facts.fuel),
    armour,
    lives: word(ram, facts.lives),
    load: word(ram, facts.load),
    campaign: word(ram, facts.campaign) + 1,
  };
  const name = on && more && facts.campaignNames !== undefined ? campaignName(more.rom, facts.campaignNames, view.campaign) : undefined;
  if (name) view.campaignName = name;
  if (!on || !more?.level.pause) return view;
  const left = readArmour(ram, more.level);
  if (left >= 0) view.armour = left;
  const weapons = readWeapons(ram, more.level);
  if (weapons) Object.assign(view, weapons);
  const score = readScore(ram, more.rom, more.level);
  if (weapons && score >= 0) view.score = score;
  const low = weapons ? lowLevels(more.rom, more.level, { ...weapons, fuel: view.fuel, armour: view.armour }) : {};
  if (Object.keys(low).length) view.low = low;
  return view;
}

/** A long of 16.16 fixed point as a number. */
const fixed = (ram: Uint8Array, at: number) => signedWord(ram, at) + word(ram, at + 2) / 65536;

/**
 * The helicopter from its position record (StrikeFacts.helicopter): the ground point under it in
 * world pixels, its height, and its facing as a part of a full turn (0 up to 1; 0 east, 0.25
 * south). Null where the game's facts name no record or no helicopter is in flight.
 */
export function readHelicopter(
  ram: Uint8Array,
  facts: StrikeFacts,
  wrapped = false,
): { x: number; y: number; height: number; facing: number } | null {
  const f = facts.helicopter;
  if (!f) return null;
  const object = ((word(ram, f.pointer) << 16) | word(ram, f.pointer + 2)) >>> 0;
  if (object >>> 16 !== 0xff || (object & 0xffff) + f.record + 4 > ram.length) return null;
  const at = (object & 0xffff) + f.record;
  const record = ((word(ram, at) << 16) | word(ram, at + 2)) >>> 0;
  const r = record & 0xffff;
  if (record >>> 16 !== 0xff || r + 16 > ram.length) return null;
  const turns = fixed(ram, r + 12) / f.turn;
  let x = fixed(ram, r);
  let y = fixed(ram, r + 4);
  const state = f.parked ? word(ram, f.parked.stateAt) : -1;
  // `wrapped`: the scroll has wrapped since take-off (the caller watches the timer), so the record is in place again.
  if (f.parked && (state === f.parked.state || (state === f.parked.sailing && !wrapped))) {
    const left = word(ram, f.parked.timer);
    if (left > 0 && left <= f.parked.period) {
      const step = f.parked.period - left;
      x += step * f.parked.dx;
      y += step * f.parked.dy;
    }
  }
  return { x, y, height: fixed(ram, r + 8), facing: turns - Math.floor(turns) };
}

/**
 * A facing (a part of a full turn) as an angle on the map, in whole degrees from 0 to 359, 0 east
 * and 90 south. The level is drawn slanted, the ground half as high as it is wide (the helicopter
 * covers half as many pixels a frame north or south as east or west), so a facing half way between
 * east and south points 27 degrees below east, not 45.
 */
export function mapAngle(facing: number): number {
  const a = facing * Math.PI * 2;
  const degrees = Math.round((Math.atan2(Math.sin(a) / 2, Math.cos(a)) * 180) / Math.PI);
  return (degrees + 360) % 360;
}

/** How a line of the game's map list is marked: by the kind numbers the game gives its pickups, people and landing zones. */
function typeOf(e: MapEntry, kinds: ObjectFacts["kinds"]): MarkType {
  if (e.mission > 0) return "goal";
  if (kinds.ammo.includes(e.kind)) return "ammo";
  if (kinds.fuel.includes(e.kind)) return "fuel";
  if (kinds.armour.includes(e.kind)) return "armour";
  if (kinds.people.includes(e.kind)) return "people";
  if (kinds.landing.includes(e.kind)) return "landing";
  return "enemy";
}

/** Initialisms the lists hold, kept in capitals when a name is put in plain case. */
const INITIALISMS = /^(AAA|VDA|ZSU|ATV|M48|U\.N\.|HQ|MLRS|(MIA|POW|DL)'?S?)$/;

/**
 * The list's capitals in plain case, which is narrower on a small screen: "RADAR SITES" becomes
 * "Radar sites"; initialisms (AAA, VDA) and names already in mixed case stay.
 */
export function plainName(name: string): string {
  if (/[a-z]/.test(name)) return name;
  // Letters spaced out ("H A R V") are one initialism.
  if (/^([A-Z0-9] )+[A-Z0-9]$/.test(name)) return name.replace(/ /g, "");
  // A word with a digit (F-15, C4, M1) is a name too.
  const words = name.split(" ").map((w) => (INITIALISMS.test(w) ? w.replace(/'S$/, "'s") : /\d/.test(w) ? w : w.toLowerCase()));
  return words.join(" ").replace(/^[a-z]/, (c) => c.toUpperCase());
}

/** The level as squares of 8 by 8 cells: sea, land, or both (coast). */
export class LevelBook {
  private readonly levels: LevelCache;
  private readonly made = new Map<string, LevelView>();
  private readonly facts: StrikeFacts;
  private readonly rom: Uint8Array;
  private readonly lists = new Map<number, MapEntry[]>();
  /**
   * Things seen so far, by record, in the campaign in play: where a game clears a thing's record
   * once it is gone (Jungle Strike), it is still marked, as gone. Emptied when the campaign changes,
   * on a jump in time and on a new game.
   */
  private readonly seen = new Map<number, { line: number | "armour" | "people"; x: number; y: number }>();
  private seenCampaign = -1;
  private lastFrame = -1;
  private lastLives = -1;
  /** The take-off scroll's timer as last read, and whether it has wrapped since the ship began to sail (readHelicopter). */
  private lastTimer = 0x10000;
  private wrapped = false;
  private readonly options: StrikeOptions;
  private art: ArtInfo | null = null;
  private artAt = -Infinity;
  private readonly pages = new Map<number, ReturnType<typeof readEntryPage>>();
  constructor(rom: Uint8Array, facts: StrikeFacts, options: StrikeOptions = {}) {
    this.facts = facts;
    this.rom = rom;
    this.options = options;
    this.levels = new LevelCache(rom, facts);
  }

  /**
   * The level's picture in the game's art: made when the campaign changes and again when what
   * stands does (a building destroyed), at most every ART_EVERY_MS, and handed to the host.
   */
  private picture(ram: Uint8Array, campaign: number): ArtInfo | undefined {
    const give = this.options.art;
    const objects = this.facts.objects;
    if (!give || !objects) return undefined;
    const structures = readStructures(ram, this.rom, objects);
    if (!structures.length) return this.art && this.art.key.startsWith(`${campaign}:`) ? this.art : undefined;
    const key = artKey(campaign, structures);
    if (this.art?.key === key) return this.art;
    const now = (this.options.now ?? Date.now)();
    const fresh = !this.art || !this.art.key.startsWith(`${campaign}:`);
    if (!fresh && now - this.artAt < ART_EVERY_MS) return this.art ?? undefined;
    const made = buildLevelArt(this.rom, this.facts, campaign, ram, structures, this.options.now ?? Date.now);
    if (!made) return fresh ? undefined : (this.art ?? undefined);
    this.artAt = now;
    this.art = { key: made.key, width: made.width, height: made.height, scale: made.scale };
    give(made.key, made.bytes, made.ms);
    return this.art;
  }

  /** Drops the per-flight memory (things seen and last frame/lives) after a reset or power cycle. */
  reset(): void {
    this.seen.clear();
    this.lastFrame = -1;
    this.lastLives = -1;
  }

  /** `frame`, when the host has it, and the lives: a jump in time or a new game forgets the things seen. */
  observe(ram: Uint8Array, frame?: number, lives = -1): LevelView {
    const jumped = frame !== undefined && this.lastFrame >= 0 && (frame < this.lastFrame || frame - this.lastFrame > JUMP_FRAMES);
    if (jumped || (this.lastLives === 0 && lives > 0)) this.seen.clear();
    if (frame !== undefined) this.lastFrame = frame;
    this.lastLives = lives;
    const campaign = word(ram, this.facts.campaign);
    const base = this.squares(campaign, ram);
    if (!base.on) return base;
    // The helicopter's own ground point, not the picture's middle: the camera runs up to two squares
    // ahead of the helicopter the way it faces.
    const p = this.facts.helicopter?.parked;
    if (p) {
      // Sailing away: the timer going up again is the wrap.
      const sailing = word(ram, p.stateAt) === p.sailing;
      const timer = word(ram, p.timer);
      this.wrapped = sailing && (this.wrapped || timer > this.lastTimer);
      this.lastTimer = timer;
    }
    const h = readHelicopter(ram, this.facts, this.wrapped);
    const inside = h !== null && h.x >= 0 && h.y >= 0 && h.x < base.width * 64 && h.y < base.height * 64;
    const view: LevelView = {
      ...base,
      at: inside ? { x: Math.round((h.x / 64) * 10), y: Math.round((h.y / 64) * 10), angle: mapAngle(h.facing) } : null,
    };
    if (this.facts.objects) this.mark(view, ram, campaign);
    const order = readOrder(this.rom, this.facts);
    if (order) view.order = order;
    const art = this.picture(ram, campaign);
    if (art) view.art = art;
    return view;
  }

  private mark(view: LevelView, ram: Uint8Array, campaign: number): void {
    const facts = this.facts.objects!;
    if (!this.lists.has(campaign)) this.lists.set(campaign, readMapList(this.rom, facts, campaign));
    const list = this.lists.get(campaign)!;
    const things = readThings(ram, this.rom, facts);
    const structures = readStructures(ram, this.rom, facts).filter((s) => s.target && s.present);
    if (things.length === 0 && structures.length === 0) return;
    const legend: LegendLine[] = list.map((e) => ({
      name: plainName(e.name),
      type: typeOf(e, facts.kinds),
      mission: e.mission,
      total: 0,
      left: 0,
    }));
    for (const line of legend)
      if (line.mission > 0 && facts.protect?.some(([c, n]) => c === campaign && n === line.mission)) line.protect = true;
    const shown = revealedMissions(ram, list, facts, campaign);
    if (shown) for (const line of legend) if (line.mission > 0 && !shown.has(line.mission)) line.hidden = true;
    const pause = this.facts.pause;
    const states = readMissionStates(ram, this.rom, this.facts);
    legend.forEach((line, i) => {
      const state = line.mission > 0 ? states[line.mission - 1] : undefined;
      if (state) {
        line.state = state.state;
        line.done = state.done;
        if (state.count >= 0) line.count = [state.count, state.total];
      }
      const at = list[i].page;
      if (!this.pages.has(at)) this.pages.set(at, readEntryPage(this.rom, at));
      const page = this.pages.get(at);
      if (page) {
        if (page.title) line.title = page.title;
        if (page.armour >= 0) line.armour = page.armour;
        if (page.notes.length) line.notes = page.notes;
        if (page.brief) line.brief = page.brief;
      }
    });
    const target = (line: number, armour: number, gone: boolean) => {
      if (legend[line].mission > 0 && !gone) (legend[line].targets ??= []).push(armour);
    };
    const marks: Mark[] = [];
    const place = (line: number, x: number, y: number, gone: boolean, alt = -1) => {
      legend[line].total++;
      if (!gone) legend[line].left++;
      const mark: Mark = [line, Math.round((x / 64) * 10), Math.round((y / 64) * 10), gone ? 1 : 0];
      marks.push(alt >= 0 ? [...mark, alt] : mark);
    };
    // Buildings first, so that what stands on or in them is drawn over them.
    if (structures.length) {
      const line = legend.push({ name: "Buildings", type: "structure", mission: 0, total: 0, left: 0 }) - 1;
      for (const s of structures) {
        // A mission's building by the game's own tag (pause.ts), else by its kind number.
        const tagged = pause ? structureEntry(ram, this.rom, facts, pause, list, s) : -1;
        const mission = pause?.tags.first ? tagged : tagged >= 0 ? tagged : missionOf(list, s);
        // A hidden mission's target is still a building on the map, as the game's own map shows it.
        place(mission >= 0 ? mission : line, s.x, s.y, s.destroyed, mission >= 0 && legend[mission].hidden ? line : -1);
        if (mission >= 0) target(mission, s.armour, s.destroyed);
      }
    }
    // The two lines the map list leaves out, added when first needed; a thing seen remembers which by its type.
    const extras: { armour?: number; people?: number } = {};
    const extra = (type: "armour" | "people") =>
      (extras[type] ??=
        legend.push({ name: type === "armour" ? "Armour repair" : "People to rescue", type, mission: 0, total: 0, left: 0 }) - 1);
    if (this.seenCampaign !== campaign) {
      this.seen.clear();
      this.seenCampaign = campaign;
    }
    const now = new Set<number>();
    for (const t of things) {
      // A mission's thing by the game's own tag (pause.ts), else by its kind.
      const tagged = pause ? thingEntry(ram, this.rom, pause, list, t) : -1;
      let line = tagged >= 0 && pause!.tags.first ? tagged : entryOf(list, t);
      let kept: number | "armour" | "people" = line;
      if (line < 0 && facts.kinds.armour.includes(t.kind)) line = extra((kept = "armour"));
      // People to rescue where the game marks them by what the winch does (Jungle Strike); gone once the winch has them.
      const person = line < 0 && t.pickup >= 0 && (facts.peopleTypes ?? []).includes(t.pickup);
      if (person) line = extra((kept = "people"));
      if (line < 0) kept = line = tagged;
      if (line < 0) continue;
      now.add(t.at);
      this.seen.set(t.at, { line: kept, x: t.x, y: t.y });
      // A landing zone has no armour to lose; a person is gone when taken, not when hurt.
      const gone = person ? t.taken : legend[line].type !== "landing" && t.armour <= 0;
      place(line, t.x, t.y, gone);
      target(line, t.armour, gone);
    }
    if (facts.records.thingGaps)
      for (const [at, t] of this.seen) if (!now.has(at)) place(typeof t.line === "number" ? t.line : extra(t.line), t.x, t.y, true);
    view.legend = legend;
    view.marks = marks;
  }

  private squares(campaign: number, ram: Uint8Array): LevelView {
    // Where the level comes from tile sets, the list of sets is part of the key: on a campaign's
    // first frames the list can still be the last campaign's.
    // (Not where the facts give the bases of a campaign's start: the squares need each cell's
    // palette line, which is the same wherever its tile set lies, so the level is read without RAM.)
    const fixed = fixedBases(this.facts);
    const sets = fixed ? undefined : this.facts.sets;
    const key = sets ? `${campaign}:${(ram[sets.list + 1] << 16) | word(ram, sets.list + 2)}` : String(campaign);
    const kept = this.made.get(key);
    if (kept) return kept;
    const level = this.levels.get(campaign, fixed ? undefined : ram);
    if (!level) return { on: false, campaign: campaign + 1, width: 0, height: 0, squares: "", at: null };
    const width = level.width >> 3;
    const height = level.height >> 3;
    const out: string[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let wet = 0;
        let none = 0;
        for (let dy = 0; dy < 8; dy++) {
          for (let dx = 0; dx < 8; dx++) {
            const e = level.cells[(y * 8 + dy) * level.width + x * 8 + dx];
            // Sea is a word-format cell drawn in palette line 0. The word-format pieces hold the
            // shore's land too, in line 1 like the rest of the land, so the format alone would
            // show a band of land up to eight squares wide as sea.
            if (e < 0) none++;
            else if (level.words[(y * 8 + dy) * level.width + x * 8 + dx] && ((e >> 13) & 3) === 0) wet++;
          }
        }
        out.push(none === 64 ? "0" : wet === 64 ? "1" : wet > 0 ? "2" : "3");
      }
    }
    const view: LevelView = { on: true, campaign: campaign + 1, width, height, squares: out.join(""), at: null };
    const coloured = levelColours(this.rom, this.facts, campaign, ram);
    if (coloured && coloured.width === width && coloured.height === height) {
      view.colours = Array.from(coloured.colours, (c) => (c < 0 ? "000" : c.toString(16).padStart(3, "0"))).join("");
    }
    if (this.made.size >= 16) this.made.clear();
    this.made.set(key, view);
    return view;
  }
}
