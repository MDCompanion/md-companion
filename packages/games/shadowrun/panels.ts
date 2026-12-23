// Shadowrun's panels: the party's status and the area map, from work-RAM snapshots and the ROM.
// Pure.
//
// Measured, starting from the public Action Replay list (almarsguides.com) and reading the code
// that draws each field. The character screens take the record through the pointer at $FFFC04,
// which holds $FF0100 for the player character. In the record: +$4C physical health and +$9C mental
// health, 0 to 10 (the screen draws the number before a fixed "0%", $11314); +$4E rounds in the
// weapon and +$4F clips (both seen: 11 and 10 on the game's own panel and clips screen, and a shot
// took 11 to 10); +$5B the name (10 characters, padded with spaces); +$77 to +$7C body, quickness,
// strength, charisma, intelligence, willpower; +$7E essence and +$8E its tenths (5 and 9 drawn as
// 5.9, $D1DC); +$7F magic; +$8D karma ($DA30; the public list's word at $FF018C writes the
// negotiation skill at +$8C as well). Nuyen is the long at $FFFBFE (the Pocket Secretary draws it,
// $C424). Each was checked against the game's own screens; karma and nuyen also after the debug
// menu changed them (houserules.ts).

import type { Readout } from "./screen.ts";
import { fieldGuide, type FieldGuide } from "./fieldguide.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { Explored, cellRuns, viewCells } from "../shared/explored.ts";
import { KIND_DOOR_FIRST, SAMPLES, areaCells, areaPicture, areaRects, areaStamp, markKind } from "./areamap.ts";
import { districtName, placeName } from "./names.ts";
import { CARRYING, NO_RUN, RunLog, readRun, runView, taxiView } from "./runs.ts";
import type { LogView, RunView, TaxiView } from "./runs.ts";
import { NO_NOTEBOOK, Notebook } from "./notebook.ts";
import type { NotebookView } from "./notebook.ts";
import { FIELD_WIDTH, SCREEN_HEIGHT, areaLoaded, areaNumber, camera } from "./map.ts";
import { NO_SHOPS, shopAt, shopsView } from "./shops.ts";
import type { ShopsView } from "./shops.ts";
import { NO_RUNNERS, runnersView } from "./runners.ts";
import type { RunnersView } from "./runners.ts";
import { GoalTracker, NO_GOALS } from "./goals.ts";
import type { GoalsView } from "./goals.ts";
import { RECORD_COUNT } from "./objects.ts";

export const RECORD = 0x0100;
export const PHYSICAL = 0x4c;
export const ROUNDS = 0x4e;
export const CLIPS = 0x4f;
export const NAME = 0x5b;
export const NAME_BYTES = 10;
export const ATTRIBUTES = 0x77;
export const ESSENCE = 0x7e;
export const MAGIC = 0x7f;
export const KARMA = 0x8d;
export const ESSENCE_TENTHS = 0x8e;
export const MENTAL = 0x9c;
export const NUYEN = 0xfbfe;

/** The six attributes in the record's order, as the game's attribute screen names them. */
export const ATTRIBUTE_NAMES = ["Body", "Quickness", "Strength", "Charisma", "Intelligence", "Willpower"];

export interface StatusView {
  name: string;
  /** Physical and mental health, 0 to 10 (10 is 100%). */
  physical: number;
  mental: number;
  /** Essence in tenths (59 is 5.9). */
  essenceTenths: number;
  karma: number;
  nuyen: number;
  rounds: number;
  clips: number;
  magic: number;
  /** Body, quickness, strength, charisma, intelligence, willpower. */
  attributes: number[];
}

/** Character name: up to 13 space-padded (centred) ASCII bytes ended by $FF at +$65. */
export const FULL_NAME = 0x58;
export const FULL_NAME_BYTES = 13;

/** Read the full character name from record `base` (+$58, 13 bytes ended by $FF). */
export function readRunnerName(ram: Uint8Array, base: number): string {
  let name = "";
  for (let i = 0; i < FULL_NAME_BYTES; i++) {
    const b = ram[base + FULL_NAME + i];
    if (b === 0xff) break;
    if (b < 0x20 || b > 0x7e) return "";
    name += String.fromCharCode(b);
  }
  return name.trim();
}

/** The party's records: the player character's and two hired runners', $100 bytes each. */
export const PARTY_RECORDS = 3;
export const RECORD_BYTES = 0x100;
export const RECORD_FLAGS = 0x10;
export const RECORD_IN_USE = 0x01;

/** True when object record `n` (0 player, 1..2 hired runners, 3..15 others) has its in-use flag set (+$10 bit 0). */
export function recordInUse(ram: Uint8Array, n: number): boolean {
  return (ram[RECORD + n * RECORD_BYTES + RECORD_FLAGS] & RECORD_IN_USE) !== 0;
}

/**
 * The character in party record `member` (0 the player character, 1 and 2 hired runners) from one
 * work-RAM snapshot, or null when the record holds no name (before a game is under way, or an
 * empty place in the party).
 */
export function statusView(ram: Uint8Array, member = 0): StatusView | null {
  const base = RECORD + member * RECORD_BYTES;
  let name = "";
  for (let k = 0; k < NAME_BYTES; k++) {
    const b = ram[base + NAME + k];
    if (b < 32 || b > 126) return null;
    name += String.fromCharCode(b);
  }
  name = name.trim();
  if (!name) return null;
  // A hired runner's name can fill all 13 bytes from +$58 (the 10 at +$5B would cut its start); the player's, Joshua, fits both.
  if (member > 0) name = readRunnerName(ram, base) || name;
  return {
    name,
    physical: ram[base + PHYSICAL],
    mental: ram[base + MENTAL],
    essenceTenths: ram[base + ESSENCE] * 10 + ram[base + ESSENCE_TENTHS],
    karma: ram[base + KARMA],
    nuyen: ((ram[NUYEN] << 24) | (ram[NUYEN + 1] << 16) | (ram[NUYEN + 2] << 8) | ram[NUYEN + 3]) >>> 0,
    rounds: ram[base + ROUNDS],
    clips: ram[base + CLIPS],
    magic: ram[base + MAGIC],
    attributes: Array.from(ram.subarray(base + ATTRIBUTES, base + ATTRIBUTES + 6)),
  };
}

/**
 * Everyone in the party: the player character, then each hired runner whose record is in use
 * (bit 0 of +$10) and holds a name. The game's character screens read every member through one
 * pointer ($FFFC04), using the same record layout for all three slots ($FF0100, $FF0200, $FF0300).
 */
export function partyViews(ram: Uint8Array): StatusView[] {
  const out: StatusView[] = [];
  for (let n = 0; n < PARTY_RECORDS; n++) {
    if (n > 0 && !recordInUse(ram, n)) continue;
    const v = statusView(ram, n);
    if (v) out.push(v);
    else if (n === 0) break;
  }
  return out;
}

// The area map: the current area as a small picture (areamap.ts), filled in only where the
// console's own picture has been (the same rule as the wide view's fog: the 272 pixels left of
// the party panel), with the party's place and the ways in and terminals already seen.

/** A mark on the map, in area pixels. */
export interface MapMark {
  x: number;
  y: number;
  kind: "door" | "terminal";
  /** The place behind a way in, as the game names it (names.ts); "" when it has none. */
  name: string;
  /** The way in to go to next for the run in hand (runs.ts): shown even where not yet seen. */
  goal?: boolean;
  /** What the shop behind a way in is ("Gun shop", "Talismonger"; shops.ts); absent for any other place. */
  shop?: string;
}

/** A straight-line bearing to a known door. This never marks an unseen cell,
 * nor does it imply the street between the two points is clear. */
export interface Bearing {
  name: string;
  direction: string;
  octant: number;
  run: boolean;
}
export function bearing(me: { x: number; y: number }, mark: MapMark): Bearing {
  const x = mark.x - me.x,
    y = mark.y - me.y;
  const octant = (Math.round((Math.atan2(x, -y) * 4) / Math.PI) + 8) % 8;
  const near = Math.abs(x) <= 16 && y <= 0 && y >= -48;
  const direction = near ? "Walk up" : ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"][octant];
  return {
    name: mark.name || (mark.kind === "terminal" ? "Blue terminal" : "Entrance"),
    direction,
    octant: near ? 0 : octant,
    run: !!mark.goal,
  };
}

export interface AreaMapView {
  /** False before a game is under way, and while no area is in memory. */
  on: boolean;
  area: number;
  /**
   * The area's name: the district for a district's street, the place for a building walked into
   * from one (the way in the player character was last beside), else "" (names.ts).
   */
  name: string;
  /** The area's size in cells of 8 x 8 pixels. */
  width: number;
  height: number;
  /** How many cells in turn are not seen, seen, not seen and so on, row after row: base 36, joined by ",". */
  seen: string;
  /** How many cells are seen. */
  seenCount: number;
  /** The player character's place in area pixels, then each hired runner's. */
  party: { x: number; y: number }[];
  /** Ways in and terminals whose place has been seen. */
  marks: MapMark[];
  /** The whole area's colours: `samples` a side for each cell, two characters each (areamap.ts, pictureBytes). */
  picture: string;
  samples: number;
  /** Changes when the picture does. */
  stamp: string;
}

export interface PanelViews {
  destination?: Bearing;
  guide?: FieldGuide;
  display?: Readout;
  /** The player character's own status. */
  status: StatusView | null;
  party: StatusView[];
  map: AreaMapView;
  /** The run on offer or taken (runs.ts). */
  run: RunView;
  taxi: TaxiView;
  log: LogView;
  /** The contacts held and where each joined (notebook.ts). */
  notebook: NotebookView;
  /** Every shop and what it sells (shops.ts). */
  shops: ShopsView;
  /** Hired runners in party slots 1 and 2 (runners.ts). */
  runners: RunnersView;
  /** Story and side goals (goals.ts). */
  goals: GoalsView;
  /** The party's health when someone is low, and the others in the area. */
  danger: DangerView;
  /** The running game's window look (gamestyle.ts), when read. */
  gameStyle?: GameStyleView | null;
}

/** The danger line: shown when anyone in the party is under a third of either health. */
export interface DangerView {
  on: boolean;
  members: { name: string; physical: number; mental: number }[];
  /** Records in use in the area besides the party's three (enemies and passers-by alike: the records do not say which). */
  others: number;
}

export const NO_DANGER: DangerView = { on: false, members: [], others: 0 };

/** Under a third of 10 (the game's full health): 3 or less. Pure. */
export function low(health: number): boolean {
  return health * 3 < 10;
}

/** The danger line's view from one snapshot: on when a party member's physical or mental health is under a third. */
export function dangerView(ram: Uint8Array, party: StatusView[] = partyViews(ram)): DangerView {
  if (ram.length < 0x10000 || !party.length) return NO_DANGER;
  let others = 0;
  for (let n = PARTY_RECORDS; n < RECORD_COUNT; n++) if (recordInUse(ram, n)) others++;
  const on = party.some((m) => low(m.physical) || low(m.mental));
  return { on, members: party.map(({ name, physical, mental }) => ({ name, physical, mental })), others };
}

const NO_MAP: AreaMapView = {
  on: false,
  area: -1,
  name: "",
  width: 0,
  height: 0,
  seen: "",
  seenCount: 0,
  party: [],
  marks: [],
  picture: "",
  samples: SAMPLES,
  stamp: "",
};

/** The cells of one area as runs, not seen first (the kept record's own form, shared/explored.ts). */
export const seenRuns = cellRuns;

/** The reverse of seenRuns: one byte a cell, 1 where seen. Anything that does not fit leaves the rest unseen. */
export function seenCells(runs: string, count: number): Uint8Array {
  const out = new Uint8Array(count);
  let at = 0;
  let value = 0;
  for (const part of runs.split(",")) {
    const n = parseInt(part, 36);
    if (!(n >= 0) || at + n > count) break;
    if (value) out.fill(1, at, at + n);
    at += n;
    value ^= 1;
  }
  return out;
}

/** Pixels (across plus down) from a way in's middle within which the party is taken to be going in. */
const DOOR_NEAR = 48;

/**
 * Follows the game from one snapshot to the next: marks what the console's picture shows of the
 * current area and gives the map's view. `rom` is the cartridge; `kept` what `record()` gave in
 * an earlier session.
 */
export class AreaTracker {
  readonly explored: Explored;
  readonly rom: Uint8Array;
  private stamp = -1;
  private picture = { width: 0, height: 0, text: "" };
  private marks: (MapMark & { cellX: number; cellY: number; n: number; shop?: string })[] = [];
  /** The last district street seen, the way in the player character was last nearest there, and the area entered from it. */
  private street = -1;
  private nearestDoor = "";
  private inside = { area: -1, name: "" };

  constructor(rom: Uint8Array, kept?: string | null) {
    this.rom = rom;
    this.explored = Explored.decode(kept);
  }

  /** What to keep until the next session: cell numbers only (shared/explored.ts). */
  record(): string {
    return this.explored.encode();
  }

  /** The player asked to start the map again. */
  forget(): void {
    this.explored.clear();
  }

  /** The current job takes priority. For the opening, point to the fixer,
   * the motel once the rent is in hand, then the closest terminal. */
  destination(map: AreaMapView, goal: string, money: number, working: boolean): Bearing | undefined {
    const me = map.party[0];
    if (!map.on || !me) return;
    const active = map.marks.find((m) => m.goal);
    if (active) return bearing(me, active);
    if (working || map.area !== 2) return;
    if (goal === "start-03") {
      const gap = (m: MapMark) => Math.abs(m.x - me.x) + Math.abs(m.y - me.y);
      const nearest = this.marks.filter((m) => m.kind === "terminal").sort((a, b) => gap(a) - gap(b))[0];
      if (nearest) return bearing(me, nearest);
    }
    if (goal !== "start-01" && goal !== "start-02") return;
    const door = this.marks.find((m) => m.n === (goal === "start-02" && money >= 250 ? 2 : 4));
    if (door) return bearing(me, door);
  }

  observe(ram: Uint8Array): AreaMapView {
    if (ram.length < 0x10000 || !statusView(ram) || !areaLoaded(ram, this.rom.length)) {
      // The title, a death or a load: the next area is not entered from the last street.
      this.street = -1;
      this.nearestDoor = "";
      this.inside = { area: -1, name: "" };
      return NO_MAP;
    }
    const { width, height } = areaCells(ram);
    if (width === 0) return NO_MAP;
    const area = areaNumber(ram);
    const cam = camera(ram);
    const shown = viewCells(cam.x, cam.y, width, height, FIELD_WIDTH, SCREEN_HEIGHT);
    if (shown) this.explored.mark(area, width, height, shown);
    const stamp = areaStamp(ram);
    if (stamp !== this.stamp) {
      this.stamp = stamp;
      this.picture = areaPicture(this.rom, ram);
      this.marks = [];
      for (const r of areaRects(this.rom, ram)) {
        const kind = markKind(r.kind);
        if (!kind) continue;
        const x = (r.left + r.right + 1) >> 1;
        const y = (r.top + r.bottom + 1) >> 1;
        const place = kind === "door" && r.kind >= KIND_DOOR_FIRST ? placeName(this.rom, area, r.kind - KIND_DOOR_FIRST) : "";
        const n = kind === "door" && r.kind >= KIND_DOOR_FIRST ? r.kind - KIND_DOOR_FIRST : -1;
        const shop = n >= 0 ? shopAt(this.rom, area, n) : null;
        this.marks.push({ x, y, kind, name: place, cellX: x >> 3, cellY: y >> 3, n, ...(shop ? { shop: shop.what } : {}) });
      }
    }
    // Names: a district's street is named by the district; a building by the way in the player
    // character was nearest on the street just before.
    let name = districtName(this.rom, area);
    const me = { x: ((ram[RECORD] << 8) | ram[RECORD + 1]) >> 4, y: ((ram[RECORD + 4] << 8) | ram[RECORD + 5]) >> 4 };
    if (name) {
      this.street = area;
      // Only a way in close by: a saved state or a rewind from far along the street names nothing.
      let best = DOOR_NEAR;
      this.nearestDoor = "";
      for (const m of this.marks) {
        const d = Math.abs(m.x - me.x) + Math.abs(m.y - me.y);
        if (m.kind === "door" && d < best) {
          best = d;
          this.nearestDoor = m.name;
        }
      }
      this.inside = { area: -1, name: "" };
    } else if (this.inside.area === area) name = this.inside.name;
    else if (this.street >= 0) {
      this.inside = { area, name: this.nearestDoor };
      name = this.nearestDoor;
      this.street = -1;
    }
    const grid = this.explored.grid(area);
    const run = readRun(ram);
    const goal = run
      ? ram[CARRYING] === 1
        ? { district: run.toDistrict, place: run.toPlace }
        : { district: run.fromDistrict, place: run.fromPlace }
      : null;
    const party: { x: number; y: number }[] = [];
    for (let n = 0; n < PARTY_RECORDS; n++) {
      const at = RECORD + n * RECORD_BYTES;
      if (n > 0 && (!recordInUse(ram, n) || !statusView(ram, n))) continue;
      party.push({ x: ((ram[at] << 8) | ram[at + 1]) >> 4, y: ((ram[at + 4] << 8) | ram[at + 5]) >> 4 });
    }
    return {
      on: true,
      area,
      name,
      width,
      height,
      seen: grid && grid.width === width && grid.height === height ? seenRuns(grid.cells) : String((width * height).toString(36)),
      seenCount: grid?.count ?? 0,
      party,
      marks: this.marks
        .map((m) => ({ ...m, goal: !!goal && goal.district === area && m.n === goal.place }))
        .filter((m) => m.goal || this.explored.has(area, m.cellX, m.cellY))
        .map(({ x, y, kind, name, goal, shop }) => ({ x, y, kind, name, ...(goal ? { goal } : {}), ...(shop ? { shop } : {}) })),
      picture: this.picture.width === width * SAMPLES && this.picture.height === height * SAMPLES ? this.picture.text : "",
      samples: SAMPLES,
      stamp: `${area}:${stamp.toString(16)}`,
    };
  }
}

/** The panels' views from one snapshot (the standalone page and the Node host share it). */
export function panelViews(
  tracker: AreaTracker,
  ram: Uint8Array,
  log: RunLog = new RunLog(),
  notebook: Notebook = new Notebook(),
  goals: GoalTracker = new GoalTracker(),
  frame?: number,
): PanelViews {
  const status = statusView(ram);
  const map = tracker.observe(ram);
  const rom = tracker.rom;
  const area = map.on ? map.area : -1;
  // A tracker only knows doors the party actually used. A loaded game
  // may have no approach at all, or may follow an unrelated street.
  // Use independently known area IDs for the panel title in those rooms.
  if (area === 13 || area === 19 || area === 52) {
    map.name = placeName(rom, 2, area === 13 ? 4 : area === 19 ? 5 : 8) || (area === 52 ? "Abandoned building" : "");
  }
  const run = status && rom.length ? readRun(ram) : null;
  if (rom.length) log.observe(ram, run, area, map.name, status ? { nuyen: status.nuyen, karma: status.karma } : null, rom);
  if (rom.length && status) notebook.observe(ram, rom, area, map.name, frame);
  const party = partyViews(ram);
  const goalsView = status ? goals.view(ram, (d) => !!tracker.explored.grid(d)) : NO_GOALS;
  return {
    destination: status ? tracker.destination(map, goalsView.current?.id ?? "", status.nuyen, !!run) : undefined,
    status,
    party,
    map,
    guide: status && rom.length ? fieldGuide(rom, ram) : undefined,
    run: run ? runView(rom, ram, run, log.taken, area) : NO_RUN,
    taxi: status && rom.length ? taxiView(rom, area, (d) => !!tracker.explored.grid(d), ram) : { here: -1, waiting: true, stops: [] },
    log: log.view(),
    notebook: status && rom.length ? notebook.view(ram, rom) : NO_NOTEBOOK,
    shops: status && rom.length ? shopsView(rom, ram, map.on && districtName(rom, map.area) ? map.area : -1) : NO_SHOPS,
    runners: status ? runnersView(rom, ram) : NO_RUNNERS,
    goals: goalsView,
    danger: status && map.on ? dangerView(ram, party) : NO_DANGER,
  };
}
