// Might and Magic II's companion panels: the automap of the current 16 by 16 area and the party.
// Pure (no Node, no browser), so the page, the host and a later window or second screen all use
// the same code.
//
// Measured on the running game, buttons only:
// - Position: x is the byte $FFF3A4 (east adds 1), y the byte $FFF3A6 (north adds 1), the facing
//   letter (N, E, S, W) the byte $FFF3B4, the area the byte $FFF3A2 (0 is Middlegate, 11 the sector
// outside it). places.ts names them.
// - Outdoors (the 20 sectors) the square byte is not walls but the ground's picture: $00 grass,
//   $1x road (with a signpost, town or castle on it), $21 and $22 trees, $43 open ground with a few
//   trees (walked onto at C2
//   8,3), $64 dense forest (walking into C2 7,14 the game says "Impassable!"), $8A water (seen,
//   not walked into). Other kinds (mountains, desert, snow) were not met in sectors C1, C2, B2.
// - Calendar: the era is the word $FFFEA4 (9 for the 900s); the day is the word at
//   $FFFE7C + 2 * era (1 at the start, 3 after eight rests, as the screen showed) and the year the
//   word at $FFFE90 + 2 * era (900, as the screen showed; the ten words start as 0, 100 ... 900).
// - Walls: one byte per square at $FFF422 + y*16 + x, two bits per side: west from bit 0, then
//   south, east, north. 0 open, 1 wall, 2 door (drawn as a door, walked through), 3 a wall drawn
//   with a torch (the game answers "Solid!").
// - The game's own Auto-Map record: a table from $FFF642 with 32 bytes for each of the 60 areas,
//   in the order of their numbers, the sectors among them (marked at ROM $FB5A, drawn at $28F9C, $780
//   bytes in an inn's save). Two bytes per row from y 0, the highest bit first by x. A square is marked
//   with the first step or turn on it, and only while a member has the Cartographer skill.
// - The title's demonstration walks a party of eight in Middlegate, all with place 0 in the party
//   (+$0F), where a real party's are 0, 1, 2 and so on.
// - Party records: $86 bytes each from $FFCE3C (the offsets are below). The condition is the
//   byte +$2B: 0 good, $40 once hit points reached 0 in a fight (unconscious), $81 after further
//   blows (dead; the name turns grey). $44 was also seen on a member at 0 hit points. The other
//   bits are named by the first game's public layout and were not seen here.

import { isSector, placeName } from "./places.ts";
import { u16 as word } from "../shared/bytes.ts";

export const SIZE = 16;
const AREA = 0xf3a2;
const X = 0xf3a4;
const Y = 0xf3a6;
const FACING = 0xf3b4;
const WALLS = 0xf422;
const GAME_SEEN = 0xf642;
/** Bytes and areas of the game's Auto-Map table. */
const ROW_BYTES = 32;
const ROWS = 60;

export const PARTY = 0xce3c;
export const RECORD_BYTES = 0x86;
const MAX_MEMBERS = 8;
/** Offsets in a party record. */
const NAME_LENGTH = 0x00;
const NAME = 0x01;
// +$0F is the member's place in the party (0 to 7), not the class: the two agree only for the starting
// party, made in class order. The class is +$14 (the game's own roster gives Knight 0 for Sir Hyron,
// Barbarian 7 for Thund R., Sorcerer 4 for Aeriel and Mr. Wizard, as the public lists do).
const CLASS = 0x14;
/** The town whose inn the member waits at when not in the party: the area number plus 1 (1 Middlegate ... 5 Sandsobar). */
const INN = 0x10;
const LEVEL = 0x25;
const AGE = 0x26;
const FOOD = 0x2a;
const CONDITION = 0x2b;
const WORN = 0x2d; // six item numbers, 0 is none (a knife equipped moved from +$3F to here)
const PACK = 0x3f; // six item numbers in the backpack
const SLOTS = 6;
// The two skills are the two halves of one byte, the first learned in the low half; 0 is none.
// The game's own code reads +$55 by halves ($E190 counts a skill, $5840 draws the sheet, the skill
// remover at $24F40 clears it), and buying Cartographer for a member who had it made $33.
const SKILLS = 0x55;
// The spells known: 48 bits from +$56, highest bit first, in the order of the game's own list of
// spell names (text block $395: the sorcerer's 48, or the cleric's 48 for a cleric or paladin).
// A starting sorcerer lacks exactly the three level-1 spells Middlegate's guild sells; the game's
// own roster gives every hireling caster all 48 ($FF in all six bytes).
const SPELLS = 0x56;
const SPELL_BYTES = 6;
const SP = 0x5c; // word
const SP_MAX = 0x5e; // word
// Gems: a word. Seen in the game's own roster: ten for each level of a caster hireling (30 at
// level 3, 210 at level 21), none for the others or for the starting party.
const GEMS = 0x60;
const HP = 0x62; // word
const HP_MAX = 0x64; // word
const GOLD = 0x6a; // long
// Read by the game's own price routines (ROM $18E14 training, $1B304 and $1B278 the temple; prices.ts).
const ALIGN_BORN = 0x12; // the alignment the temple's Restore Alignment copies into +$6E ($1AF86); the price is asked when the two differ
const ALIGN = 0x6e; // the alignment now
const NO_FEE = 0x0e; // when not 0 the training routine charges nothing (what it means is not decoded)
const PRICE_FACTOR = 0x75; // when not 0 the temple's prices are multiplied by it (what it is is not decoded)

/** Skill numbers as the game keeps them, in the order of the game's own list of skill names (text block $37F, checked on the ROM). */
export const SKILLS_BY_NUMBER = [
  "",
  "Arms Master",
  "Athlete",
  "Cartographer",
  "Crusader",
  "Diplomat",
  "Gambler",
  "Gladiator",
  "Hero",
  "Linguist",
  "Merchant",
  "Mountaineer",
  "Navigator",
  "Pathfinder",
  "Pickpocket",
  "Soldier",
];

/** The skill numbers held in a record's skill byte: the low half (learned first), then the high half. */
export function skillsIn(byte: number): number[] {
  return [byte & 15, byte >> 4].filter((s) => s > 0);
}
export const CARTOGRAPHER = 3;
const PLACE_IN_PARTY = 0x0f;

/** True while the title's demonstration walks its own party. */
export function isDemo(ram: Uint8Array): boolean {
  for (let i = 0; i < MAX_MEMBERS; i++) {
    const member = PARTY + i * RECORD_BYTES;
    if (!ram[member + NAME_LENGTH] || ram[member + PLACE_IN_PARTY]) return false;
  }
  return true;
}

/** The class numbers of the party the game starts with, in its order. */
const CLASSES = ["Knight", "Paladin", "Archer", "Cleric", "Sorcerer", "Robber", "Ninja", "Barbarian"];

export type Side = "N" | "E" | "S" | "W";
export const SIDES: Side[] = ["N", "E", "S", "W"];
const SHIFT: Record<Side, number> = { W: 0, S: 2, E: 4, N: 6 };
const STEP: Record<Side, [number, number]> = { N: [0, 1], E: [1, 0], S: [0, -1], W: [-1, 0] };

/** What a side of a square is: 0 open, 1 wall, 2 door, 3 wall with a torch. */
export function sideOf(cell: number, side: Side): number {
  return (cell >> SHIFT[side]) & 3;
}

/** Whether the party can walk through a side: open or a door. */
export function passable(cell: number, side: Side): boolean {
  const v = sideOf(cell, side);
  return v === 0 || v === 2;
}

/** The area the party is in: the game's own number (places.ts). */
export function areaOf(ram: Uint8Array): number {
  return ram[AREA];
}

/** Whether a kind of ground can be walked on by a party with no outdoor skill or spell: not dense forest ($6x) or water ($8x). */
export function walkableGround(cell: number): boolean {
  const kind = cell >> 4;
  return kind !== 6 && kind !== 8;
}

/** The skill numbers each member holds, for the skills check. */
export function partySkills(ram: Uint8Array): { name: string; skills: number[] }[] {
  const out: { name: string; skills: number[] }[] = [];
  for (let i = 0; i < MAX_MEMBERS; i++) {
    const base = PARTY + i * RECORD_BYTES;
    const length = ram[base + NAME_LENGTH];
    if (length < 1 || length > 14) break;
    let name = "";
    for (let k = 0; k < length; k++) name += String.fromCharCode(ram[base + NAME + k]);
    out.push({ name: name.trim(), skills: skillsIn(ram[base + SKILLS]) });
  }
  return out;
}

const ERA = 0xfea4;
const DAYS = 0xfe7c;
const YEARS = 0xfe90;

/** The day and year the status box shows, or null when the era word is not one of the ten. */
export function calendarOf(ram: Uint8Array): { day: number; year: number } | null {
  const era = word(ram, ERA);
  if (era > 9) return null;
  const day = word(ram, DAYS + era * 2);
  const year = word(ram, YEARS + era * 2);
  if (day < 1 || day > 366 || year > 9999) return null;
  return { day, year };
}

/**
 * The condition byte in words. Seen on the running game: 0, $40 (hit points 0), $44, $81 (dead).
 * The other bits follow the first game's public layout (pc-mm-doc) and were not checked.
 */
export function conditionOf(byte: number): string {
  if (byte === 0) return "Good";
  if (byte & 0x80) return ["Dead", "Dead", "Stone", "Eradicated"][byte & 3];
  const names = ["Asleep", "Blinded", "Silenced", "Diseased", "Poisoned", "Paralysed", "Unconscious"];
  const out: string[] = [];
  for (let bit = 6; bit >= 0; bit--) if (byte & (1 << bit)) out.push(names[bit]);
  return out.join(", ");
}

export interface MemberView {
  name: string;
  /** The class name, or "" when the number is not one we know. */
  job: string;
  level: number;
  hp: number;
  hpMax: number;
  sp: number;
  spMax: number;
  age: number;
  food: number;
  gold: number;
  skills: string[];
  /** "Good", or what ails the member. */
  condition: string;
  /** The class as the game numbers it (0 Knight to 7 Barbarian). */
  jobNumber: number;
  gems: number;
  /** The spells known, 0 to 47 in the game's order for the member's class (spells.ts). */
  spells: number[];
  /** The town whose inn the member waits at (its area number), or -1. */
  inn: number;
  /** The numbers of the items worn and carried (the ROM's item table names them; foes.ts). */
  worn: number[];
  pack: number[];
  /** The condition byte as the game keeps it (0 good), which the temple's price depends on. */
  conditionByte: number;
  /** The two alignment bytes (+$6E now, +$12 what the temple restores it to) and the two other bytes the price routines test (prices.ts). */
  alignment: number;
  alignmentBorn: number;
  noFee: number;
  priceFactor: number;
}

/** The party from one work-RAM snapshot: records are read until one has no name. */
export function partyView(ram: Uint8Array): MemberView[] {
  const out: MemberView[] = [];
  for (let i = 0; i < MAX_MEMBERS; i++) {
    const base = PARTY + i * RECORD_BYTES;
    const length = ram[base + NAME_LENGTH];
    if (length < 1 || length > 14) break;
    let name = "";
    for (let k = 0; k < length; k++) {
      const b = ram[base + NAME + k];
      if (b < 32 || b > 126) return out;
      name += String.fromCharCode(b);
    }
    const skills = skillsIn(ram[base + SKILLS]).map((s) => SKILLS_BY_NUMBER[s]);
    out.push({
      name: name.trim(),
      job: CLASSES[ram[base + CLASS]] ?? "",
      level: ram[base + LEVEL],
      hp: word(ram, base + HP),
      hpMax: word(ram, base + HP_MAX),
      sp: word(ram, base + SP),
      spMax: word(ram, base + SP_MAX),
      age: ram[base + AGE],
      food: ram[base + FOOD],
      gold: ((word(ram, base + GOLD) << 16) | word(ram, base + GOLD + 2)) >>> 0,
      skills,
      condition: conditionOf(ram[base + CONDITION]),
      jobNumber: ram[base + CLASS],
      gems: word(ram, base + GEMS),
      spells: spellBits(ram.subarray(base + SPELLS, base + SPELLS + SPELL_BYTES)),
      inn: ram[base + INN] >= 1 && ram[base + INN] <= 5 ? ram[base + INN] - 1 : -1,
      worn: Array.from(ram.subarray(base + WORN, base + WORN + SLOTS)).filter((n) => n > 0),
      pack: Array.from(ram.subarray(base + PACK, base + PACK + SLOTS)).filter((n) => n > 0),
      conditionByte: ram[base + CONDITION],
      alignment: ram[base + ALIGN],
      alignmentBorn: ram[base + ALIGN_BORN],
      noFee: ram[base + NO_FEE],
      priceFactor: ram[base + PRICE_FACTOR],
    });
  }
  return out;
}

/** The numbers of the bits set in six bytes, highest bit of the first byte as 0. */
export function spellBits(bytes: Uint8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i < bytes.length * 8; i++) if (bytes[i >> 3] & (0x80 >> (i & 7))) out.push(i);
  return out;
}

/** True when a member of the party has the Cartographer skill. */
export function hasCartographer(ram: Uint8Array): boolean {
  return partySkills(ram).some((m) => m.skills.includes(CARTOGRAPHER));
}

/** True while the party is on a map: a facing letter and a map that is not empty. */
export function onMap(ram: Uint8Array): boolean {
  if (!"NESW".includes(String.fromCharCode(ram[FACING]))) return false;
  if (ram[X] >= SIZE || ram[Y] >= SIZE) return false;
  for (let i = 0; i < SIZE * SIZE; i++) if (ram[WALLS + i]) return true;
  return false;
}

/** The setting "Automap": as the original game (only with a Cartographer), always, or off. */
export type AutomapMode = "with" | "always" | "off";
export const AUTOMAP_MODES: { value: AutomapMode; label: string }[] = [
  { value: "with", label: "With Cartographer" },
  { value: "always", label: "Always" },
  { value: "off", label: "Off" },
];
export function automapMode(text: string | null | undefined): AutomapMode {
  return text === "always" || text === "off" ? text : "with";
}

export interface SquareNote {
  x: number;
  y: number;
  text: string;
}

export interface AutomapView {
  /** False when there is nothing to draw; `why` says so in a few words. */
  on: boolean;
  why: string;
  area: number;
  title: string;
  /** 256 numbers, row by row from y 0: the square's wall byte, or -1 for a square not yet stood on. */
  cells: number[];
  party: { x: number; y: number; facing: Side } | null;
  cartographer: boolean;
  notes: SquareNote[];
  /** True in one of the 20 sectors: the cells are kinds of ground, not walls. */
  outdoor: boolean;
}

/** What is kept of one area: the squares stood on, the ones the game's own Auto-Map holds, their walls, and notes. */
export interface AreaRecord {
  /** 256 characters, "1" where the party has stood (kept by the companion from the first step). */
  stood: string;
  /** 256 characters, "1" where the game's own Auto-Map record had the square. */
  game: string;
  /** 256 wall bytes as 512 hex digits, as last seen; "00" where never seen. */
  walls: string;
  notes: SquareNote[];
}

const BLANK = "0".repeat(SIZE * SIZE);
const setAt = (s: string, i: number) => (s[i] === "1" ? s : s.slice(0, i) + "1" + s.slice(i + 1));

export function areaTitle(area: number): string {
  return placeName(area);
}

/** The companion's record of every area, fed with work-RAM snapshots. `changed` is set when it has something new to save. */
export class Automap {
  readonly areas = new Map<number, AreaRecord>();
  changed = false;
  private ram: Uint8Array | null = null;

  /** Takes back a record made by `save`. Anything that is not the right shape is left out. */
  load(saved: unknown): void {
    if (!saved || typeof saved !== "object") return;
    for (const [key, value] of Object.entries(saved as Record<string, AreaRecord>)) {
      let area = Number(key);
      // A record may hold the area as a word: 2816 is area 11.
      if (Number.isInteger(area) && area > 255 && (area & 0xff) === 0) area >>= 8;
      if (!Number.isInteger(area) || !value || typeof value.stood !== "string" || value.stood.length !== BLANK.length) continue;
      this.areas.set(area, {
        stood: value.stood,
        game: typeof value.game === "string" && value.game.length === BLANK.length ? value.game : BLANK,
        walls: typeof value.walls === "string" && value.walls.length === BLANK.length * 2 ? value.walls : "00".repeat(BLANK.length),
        notes: Array.isArray(value.notes)
          ? value.notes.filter((n) => n && Number.isInteger(n.x) && Number.isInteger(n.y) && typeof n.text === "string")
          : [],
      });
    }
  }

  save(): Record<string, AreaRecord> {
    return Object.fromEntries(this.areas);
  }

  private record(area: number): AreaRecord {
    let r = this.areas.get(area);
    if (!r) {
      r = { stood: BLANK, game: BLANK, walls: "00".repeat(BLANK.length), notes: [] };
      this.areas.set(area, r);
    }
    return r;
  }

  /** One snapshot of work RAM: marks the party's square and copies the game's own record. */
  observe(ram: Uint8Array): void {
    // Nobody plays the demonstration: as with no game.
    this.ram = isDemo(ram) ? null : ram;
    if (!this.ram || !onMap(ram)) return;
    const area = areaOf(ram);
    const r = this.record(area);
    const before = r.stood + r.game;
    r.stood = setAt(r.stood, ram[Y] * SIZE + ram[X]);
    for (let y = 0; y < SIZE && area < ROWS; y++) {
      const row = word(ram, GAME_SEEN + area * ROW_BYTES + y * 2);
      for (let x = 0; x < SIZE; x++) if (row & (0x8000 >> x)) r.game = setAt(r.game, y * SIZE + x);
    }
    let walls = "";
    for (let i = 0; i < SIZE * SIZE; i++) walls += ram[WALLS + i].toString(16).padStart(2, "0");
    if (r.stood + r.game !== before || walls !== r.walls) this.changed = true;
    r.walls = walls;
  }

  /** Writes, replaces or (with empty text) removes the note on a square. */
  note(area: number, x: number, y: number, text: string): void {
    if (!(x >= 0 && y >= 0 && x < SIZE && y < SIZE)) return;
    const r = this.record(area);
    r.notes = r.notes.filter((n) => n.x !== x || n.y !== y);
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 80);
    if (clean) r.notes.push({ x, y, text: clean });
    this.changed = true;
  }

  /** The automap of the area the party is in, as the setting asks for it. */
  view(mode: AutomapMode): AutomapView {
    const ram = this.ram;
    const off = (why: string, cartographer = false): AutomapView => ({
      on: false,
      why,
      area: -1,
      title: "",
      cells: [],
      party: null,
      cartographer,
      notes: [],
      outdoor: false,
    });
    if (!ram || !onMap(ram)) return off("Start a game to see this.");
    const cartographer = hasCartographer(ram);
    if (mode === "off") return off("The automap is off (the Automap setting)", cartographer);
    if (mode === "with" && !cartographer)
      return off("Nobody in the party has the Cartographer skill. The Automap setting can show the map anyway.", false);
    const area = areaOf(ram);
    const r = this.record(area);
    const seen = this.seen(area, mode);
    const cells: number[] = [];
    for (let i = 0; i < SIZE * SIZE; i++) cells.push(seen[i] === "1" ? parseInt(r.walls.slice(i * 2, i * 2 + 2), 16) : -1);
    return {
      on: true,
      why: "",
      area,
      title: areaTitle(area),
      cells,
      party: { x: ram[X], y: ram[Y], facing: String.fromCharCode(ram[FACING]) as Side },
      cartographer,
      notes: r.notes.slice(),
      outdoor: isSector(area),
    };
  }

  /**
   * 256 characters, "1" for each square of an area that the setting lets the map show. Always:
   * every square stood on, with or without the skill. With Cartographer: the game's own record;
   * outdoors the squares stood on as well.
   */
  seen(area: number, mode: AutomapMode): string {
    const r = this.areas.get(area);
    if (!r || mode === "off") return BLANK;
    if (mode === "with" && !isSector(area)) return r.game;
    return r.stood.replace(/./g, (c, i) => (c === "1" || r.game[i] === "1" ? "1" : "0"));
  }

  /** True when the party has stood on a square of an area or on one beside it. */
  near(area: number, x: number, y: number): boolean {
    const r = this.areas.get(area);
    if (!r) return false;
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < SIZE && ny < SIZE && r.stood[ny * SIZE + nx] === "1") return true;
    }
    return false;
  }

  /** The latest snapshot, for the views built beside the automap (world.ts). */
  latest(): Uint8Array | null {
    return this.ram;
  }
}

/**
 * The shortest way from one square to another through sides known to be open or doors: every
 * square left must be one already on the map, and so must every square entered, except the
 * target itself. Outdoors (`outdoor`) the cells are kinds of ground and a square is closed by
 * what it is. Returns the squares after the first, in order, or null when no way is known.
 * `avoid` holds squares (y * 16 + x) the way must not pass through; the target may be one.
 * Advice only: nothing here presses a button (walk.ts turns a way into presses).
 */
export function routeTo(
  cells: number[],
  from: { x: number; y: number },
  to: { x: number; y: number },
  outdoor = false,
  avoid?: ReadonlySet<number>,
): { x: number; y: number }[] | null {
  if (cells.length !== SIZE * SIZE) return null;
  const start = from.y * SIZE + from.x;
  const goal = to.y * SIZE + to.x;
  if (!(start >= 0 && start < cells.length && goal >= 0 && goal < cells.length) || cells[start] < 0) return null;
  const prev = new Int16Array(cells.length).fill(-1);
  prev[start] = start;
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const at = queue[head];
    if (at === goal) {
      const path: { x: number; y: number }[] = [];
      for (let k = at; k !== start; k = prev[k]) path.unshift({ x: k % SIZE, y: Math.floor(k / SIZE) });
      return path;
    }
    for (const side of SIDES) {
      if (!outdoor && !passable(cells[at], side)) continue;
      const x = (at % SIZE) + STEP[side][0];
      const y = Math.floor(at / SIZE) + STEP[side][1];
      if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) continue;
      const next = y * SIZE + x;
      if (prev[next] >= 0 || (cells[next] < 0 && next !== goal)) continue;
      if (avoid && next !== goal && avoid.has(next)) continue;
      // Outdoors there are no walls: a square is closed by its ground (dense forest, water).
      if (outdoor && cells[next] >= 0 && !walkableGround(cells[next])) continue;
      prev[next] = at;
      queue.push(next);
    }
  }
  return null;
}
