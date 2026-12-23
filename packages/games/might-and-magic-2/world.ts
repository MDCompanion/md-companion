// Might and Magic II: the world map of the 20 outdoor sectors, the skills check, what's here, and the
// calendar with its age warnings. Pure (no Node, no browser): the page, the host and a later window or
// second screen use the same code, and `drawWorld` makes the picture as plain RGBA so that Node can
// write it to a file too.

import { type Automap, SIZE, areaOf, calendarOf, onMap, partySkills, partyView } from "./panels.ts";
import type { AutomapMode, Side } from "./panels.ts";
import { PLACE_NOTES, SECTOR_GRID, WORLD_COLS, WORLD_ROWS, WORLD_SKILLS, isSector, placeName, placeNotes, sectorAt } from "./places.ts";
import type { HereLine, NoteMark, NotesLevel } from "./places.ts";

export interface WorldSector {
  area: number;
  label: string;
  col: number;
  row: number;
  /** 256 numbers, row by row from y 0: the ground byte, or -1 for a square not on the map yet. */
  cells: number[];
}

export interface WorldMark {
  area: number;
  x: number;
  y: number;
  mark: NoteMark;
  text: string;
}

export interface WorldView {
  /** False when there is nothing to draw; `why` says so in a few words. */
  on: boolean;
  why: string;
  /** The 20 sectors, north-west first. */
  sectors: WorldSector[];
  /** The party's sector and square. Indoors: the square of the way in, when our notes have one; else null. */
  party: { area: number; x: number; y: number; facing: Side | null } | null;
  /** Where the party is, in words ("Sector C2" or "Middlegate, in sector C2"). */
  where: string;
  /** Ways into towns, castles and caves the party has stood on or next to (every one at Full). */
  marks: WorldMark[];
}

/** The way into a town, castle or cave from its sector, from the notes: the first mark that names it. */
function wayInto(area: number): { area: number; x: number; y: number } | null {
  const name = placeName(area);
  for (const n of PLACE_NOTES) {
    if (n.x === undefined || n.y === undefined || !n.mark || !isSector(n.area)) continue;
    if (n.what.includes(name)) return { area: n.area, x: n.x, y: n.y };
  }
  return null;
}

/**
 * The world map: each sector from the squares the Automap setting lets the map show (outdoors
 * the companion's own record of squares stood on, and the game's).
 */
export function worldView(automap: Automap, mode: AutomapMode, level: NotesLevel): WorldView {
  const off = (why: string): WorldView => ({ on: false, why, sectors: [], party: null, where: "", marks: [] });
  const ram = automap.latest();
  if (!ram || !onMap(ram)) return off("Start a game to see this.");
  if (mode === "off") return off("The world map is off (the Automap setting)");
  if (mode === "with" && !partySkills(ram).some((m) => m.skills.includes(3)))
    return off("Nobody in the party has the Cartographer skill. The Automap setting can show the map anyway.");
  const sectors: WorldSector[] = [];
  for (let row = 0; row < WORLD_ROWS; row++) {
    for (let col = 0; col < WORLD_COLS; col++) {
      const area = SECTOR_GRID[row][col];
      const seen = automap.seen(area, mode);
      const walls = automap.areas.get(area)?.walls ?? "";
      const cells: number[] = [];
      for (let i = 0; i < SIZE * SIZE; i++) cells.push(seen[i] === "1" ? parseInt(walls.slice(i * 2, i * 2 + 2), 16) : -1);
      sectors.push({ area, label: "ABCDE"[col] + String(row + 1), col, row, cells });
    }
  }
  const area = areaOf(ram);
  let party: WorldView["party"] = null;
  let where = placeName(area);
  if (isSector(area)) {
    party = { area, x: ram[0xf3a4], y: ram[0xf3a6], facing: String.fromCharCode(ram[0xf3b4]) as Side };
  } else {
    const way = wayInto(area);
    if (way) {
      party = { ...way, facing: null };
      where += `, in sector ${sectorAt(way.area)!.label}`;
    }
  }
  const marks: WorldMark[] = [];
  for (const n of PLACE_NOTES) {
    if (!n.mark || n.x === undefined || n.y === undefined || !isSector(n.area)) continue;
    if (level === "full" || automap.near(n.area, n.x, n.y)) marks.push({ area: n.area, x: n.x, y: n.y, mark: n.mark, text: n.what });
  }
  return { on: true, why: "", sectors, party, where, marks };
}

/** The colour of a kind of ground, as R, G, B. */
export function groundColour(cell: number): [number, number, number] {
  switch (cell >> 4) {
    case 0:
      return [0x5a, 0x9a, 0x4e]; // grass
    case 1:
      return [0xc2, 0xa8, 0x6c]; // road, and what stands on it
    case 2:
      return [0x35, 0x78, 0x40]; // trees
    case 4:
      return [0x7d, 0xa8, 0x55]; // open ground with a few trees
    case 6:
      return [0x1c, 0x4a, 0x2a]; // dense forest
    case 8:
      return [0x33, 0x66, 0xb8]; // water
    default:
      return [0x8c, 0x86, 0x7c]; // a kind not met yet
  }
}

const MARK_COLOUR: Record<NoteMark, [number, number, number]> = {
  town: [0xff, 0xe0, 0x66],
  castle: [0xe0, 0x6f, 0xb0],
  cave: [0xf0, 0x90, 0x40],
};
// A 3 by 5 letter for each sector label, one bit per pixel, top row first.
const GLYPHS: Record<string, number[]> = {
  A: [0b010, 0b101, 0b111, 0b101, 0b101],
  B: [0b110, 0b101, 0b110, 0b101, 0b110],
  C: [0b011, 0b100, 0b100, 0b100, 0b011],
  D: [0b110, 0b101, 0b101, 0b101, 0b110],
  E: [0b111, 0b100, 0b110, 0b100, 0b111],
  "1": [0b010, 0b110, 0b010, 0b010, 0b111],
  "2": [0b110, 0b001, 0b010, 0b100, 0b111],
  "3": [0b110, 0b001, 0b010, 0b001, 0b110],
  "4": [0b101, 0b101, 0b111, 0b001, 0b001],
};

/** Where a square of a sector is in the picture: its left and top in pixels. y 0 is a sector's bottom row. */
export function worldPixel(col: number, row: number, x: number, y: number, scale: number): { left: number; top: number } {
  return { left: (col * SIZE + x) * scale, top: (row * SIZE + (SIZE - 1 - y)) * scale };
}

/**
 * The world map as a picture: 80 by 64 squares of `scale` pixels, north up, A1 top left. Squares
 * not on the map are dark; each sector has a thin border and its label; the party is a white
 * square in a red ring; ways in are coloured dots (town yellow, castle pink, cave orange).
 */
export function drawWorld(v: WorldView, scale = 8): { width: number; height: number; rgba: Uint8Array } {
  const width = WORLD_COLS * SIZE * scale;
  const height = WORLD_ROWS * SIZE * scale;
  const rgba = new Uint8Array(width * height * 4);
  const put = (px: number, py: number, c: [number, number, number]) => {
    if (px < 0 || py < 0 || px >= width || py >= height) return;
    const i = (py * width + px) * 4;
    rgba[i] = c[0];
    rgba[i + 1] = c[1];
    rgba[i + 2] = c[2];
    rgba[i + 3] = 255;
  };
  const box = (left: number, top: number, w: number, h: number, c: [number, number, number]) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(left + x, top + y, c);
  };
  box(0, 0, width, height, [0x0e, 0x11, 0x18]);
  for (const s of v.sectors) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const cell = s.cells[y * SIZE + x];
        if (cell < 0) continue;
        const p = worldPixel(s.col, s.row, x, y, scale);
        box(p.left, p.top, scale, scale, groundColour(cell));
      }
    }
  }
  // Sector borders and labels, drawn over the ground so that they are always readable.
  const line: [number, number, number] = [0x3a, 0x42, 0x58];
  for (let col = 0; col <= WORLD_COLS; col++) box(Math.min(width - 1, col * SIZE * scale), 0, 1, height, line);
  for (let row = 0; row <= WORLD_ROWS; row++) box(0, Math.min(height - 1, row * SIZE * scale), width, 1, line);
  const dot = Math.max(1, Math.floor(scale / 4));
  for (let row = 0; row < WORLD_ROWS; row++) {
    for (let col = 0; col < WORLD_COLS; col++) {
      const label = "ABCDE"[col] + String(row + 1);
      for (let k = 0; k < 2; k++) {
        const g = GLYPHS[label[k]];
        for (let gy = 0; gy < 5; gy++)
          for (let gx = 0; gx < 3; gx++)
            if (g[gy] & (4 >> gx))
              box(col * SIZE * scale + 3 + (k * 4 + gx) * dot, row * SIZE * scale + 3 + gy * dot, dot, dot, [0x9a, 0xa4, 0xbc]);
      }
    }
  }
  for (const m of v.marks) {
    const at = sectorAt(m.area);
    if (!at) continue;
    const p = worldPixel(at.col, at.row, m.x, m.y, scale);
    box(p.left - 1, p.top - 1, scale + 2, scale + 2, [0x10, 0x10, 0x10]);
    box(p.left, p.top, scale, scale, MARK_COLOUR[m.mark]);
  }
  if (v.party) {
    const at = sectorAt(v.party.area);
    if (at) {
      const p = worldPixel(at.col, at.row, v.party.x, v.party.y, scale);
      const ring = scale;
      box(p.left - ring, p.top - ring, scale + ring * 2, 2, [0xff, 0x40, 0x40]);
      box(p.left - ring, p.top + scale + ring - 2, scale + ring * 2, 2, [0xff, 0x40, 0x40]);
      box(p.left - ring, p.top - ring, 2, scale + ring * 2, [0xff, 0x40, 0x40]);
      box(p.left + scale + ring - 2, p.top - ring, 2, scale + ring * 2, [0xff, 0x40, 0x40]);
      box(p.left + 1, p.top + 1, scale - 2, scale - 2, [0xff, 0xff, 0xff]);
    }
  }
  return { width, height, rgba };
}

export interface SkillLine {
  name: string;
  /** How many members have it, and who. */
  have: number;
  who: string[];
  /** How many the party needs before it works (0: it only helps its owner). */
  need: number;
  /** True when the party has as many as it needs. */
  ok: boolean;
  matters: string;
  /** Where it is taught; "" unless the Place notes setting is Hints or Full. */
  taught: string;
}

/** What the party has and lacks against the skills the world asks for; the owner-only skills come last. */
export function skillsCheck(ram: Uint8Array, level: NotesLevel = "off"): SkillLine[] {
  const members = partySkills(ram);
  return WORLD_SKILLS.map((s) => {
    const who = members.filter((m) => m.skills.includes(s.number)).map((m) => m.name);
    return {
      name: s.name,
      have: who.length,
      who,
      need: s.need,
      ok: who.length >= Math.max(1, s.need),
      matters: s.matters,
      taught: level === "hints" || level === "full" ? s.taught : "",
    };
  });
}

export interface HereView {
  level: NotesLevel;
  area: number;
  title: string;
  lines: HereLine[];
}

/** The place notes for the area the party is in, at the reveal level the setting asks for. */
export function hereView(automap: Automap, level: NotesLevel): HereView {
  const ram = automap.latest();
  if (!ram || !onMap(ram) || level === "off") return { level, area: -1, title: "", lines: [] };
  const area = areaOf(ram);
  return { level, area, title: placeName(area), lines: placeNotes(area, level, (x, y) => automap.near(area, x, y)) };
}

/** From the public PC manual (not measured here): natural death becomes possible when resting past about 80. */
export const AGE_WARN = 70;
export const AGE_DANGER = 80;

export interface CalendarView {
  /** "Day 3, year 900", or "" when the calendar cannot be read. */
  text: string;
  day: number;
  year: number;
  /** One line per member who is old, oldest first. */
  warnings: string[];
}

export function calendarView(ram: Uint8Array): CalendarView {
  const c = calendarOf(ram);
  const warnings = partyView(ram)
    .filter((m) => m.age >= AGE_WARN)
    .sort((a, b) => b.age - a.age)
    .map((m) =>
      m.age >= AGE_DANGER
        ? `${m.name} is ${m.age}: a rest can now end in death from old age.`
        : `${m.name} is ${m.age}: old age (about ${AGE_DANGER}) is ${AGE_DANGER - m.age} years off.`,
    );
  return c ? { text: `Day ${c.day}, year ${c.year}`, day: c.day, year: c.year, warnings } : { text: "", day: 0, year: 0, warnings };
}
