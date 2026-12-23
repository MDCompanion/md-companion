// Where each way out of a map leads, and the first step of the way to another map. Pure.
//
// Every map has a header in the cartridge with two lists of ways out: the first is used on a way-in
// tile, the second anywhere else (a town's edge). The layout is the public disassembly's
// (squidfeatures/ps4disasm, ps4.asm: FieldMapPtrs, GameMode_LoadFieldMap, DoMapTransitionData,
// XYRangeJmpTbl), and the header reading here ends at the same two addresses the game keeps at $EC34
// and $EC38 for the map in play (checked on saved positions of a town, a field and a dungeon).
// One way out is ten bytes: x and y in 16-pixel blocks, the shape of the spot, the map it leads to,
// and where the party arrives. The lists are read from the player's own cartridge, never copied here.

import { u16, u32 } from "../shared/bytes.ts";
import { unpackKosinski } from "../shared/kosinski.ts";
import { storyFlag } from "./goals.ts";
import { COLLISION, isClosed, reachable } from "./panels.ts";
import { tablesFit } from "./romdata.ts";

const MAPS = 0x100000;
export const MAP_COUNT = 0x1b0;

export interface Door {
  /** The spot's middle in pixels of the map, measured at the party's feet (a block below the place the game tests). An edge has only one of the two. */
  x: number | null;
  y: number | null;
  /** Which edge of the map it is, when it is one. */
  edge: "" | "left" | "right" | "top" | "bottom";
  /** The spot in 16-pixel blocks (a whole row or column for an edge). */
  blocks: { x: number; y: number; w: number; h: number };
  to: number;
  /** The block the party arrives on there. */
  arrive: { x: number; y: number };
}

/** The spot's size in blocks for each shape; the four edges and the odd ones are not boxes. */
const BOXES: Record<number, [number, number]> = {
  1: [4, 4],
  2: [2, 2],
  3: [1, 1],
  9: [2, 1],
  10: [1, 6],
  11: [4, 2],
  12: [1, 2],
  13: [6, 1],
  14: [4, 1],
};
const EDGES: Record<number, Door["edge"]> = { 4: "left", 5: "right", 6: "top", 7: "bottom" };
/** What a map's header says: the packed layout and chunks, the size in chunks, and the two lists of ways out. */
export interface MapHeader {
  /** Columns and rows of the foreground's layout, then of the background's. */
  sizes: [number, number, number, number];
  /** The layer that carries the walls. */
  wallsOnBack: boolean;
  /** The packed chunk definitions, unpacked one after the other. */
  chunks: number[];
  first: number;
  second: number;
  /** The packed layout of the layer that carries the walls; 0 on an open field, whose layout is in bands. */
  walls: number;
}

/** The header of map `map`, or null when it does not read. */
export function mapHeader(rom: Uint8Array, map: number): MapHeader | null {
  if (map < 0 || map >= MAP_COUNT) return null;
  let at = u32(rom, MAPS + map * 4);
  if (at < MAPS || at + 64 > rom.length || at & 1) return null;
  at += 2;
  const end = rom.length - 32;
  while (u16(rom, at) < 0x8000 && at < end) at += 6;
  at += 2;
  // Tile blocks: a word and an address, or $FFFE, a word and an address; any other negative word ends them.
  for (; at < end; ) {
    const w = u16(rom, at);
    if (w === 0xfffe) at += 8;
    else if (w >= 0x8000) break;
    else at += 6;
  }
  at += 2;
  while (u16(rom, at) !== 0xffff && at < end) at += 6;
  at += 2;
  const sizes = [rom[at]! + 1, rom[at + 1]! + 1, rom[at + 2]! + 1, rom[at + 3]! + 1] as MapHeader["sizes"];
  const wallsOnBack = rom[at + 4] !== 0;
  at += 6;
  for (let layer = 0; layer < 2; layer++) at += rom[at + 1] === 0 ? 10 : 2;
  const chunks: number[] = [];
  for (; u16(rom, at) !== 0xffff && at < end; at += 4) chunks.push(u32(rom, at));
  at += 2;
  while (rom[at] !== 0xff && at < end) at++;
  const first = at + 1;
  for (at = first; u16(rom, at) !== 0xffff && at < end; ) at += 2;
  const second = (at += 2);
  // The second list, the people, the chests and the moving tiles; then the two packed layouts, front and back.
  for (let list = 0; list < 4; list++) {
    while (u16(rom, at) !== 0xffff && at < end) at += 2;
    at += 2;
  }
  if (at >= end) return null;
  return { sizes, wallsOnBack, chunks, first, second, walls: map < 2 ? 0 : u32(rom, at + (wallsOnBack ? 4 : 0)) };
}

const read = new WeakMap<Uint8Array, Map<number, Door[]>>();
/** Every way out of map `map`, in the cartridge's order. */
export function doorsOf(rom: Uint8Array, map: number): Door[] {
  let maps = read.get(rom);
  if (!maps) read.set(rom, (maps = new Map()));
  const known = maps.get(map);
  if (known) return known;
  const out: Door[] = [];
  const header = tablesFit(rom) ? mapHeader(rom, map) : null;
  for (const start of header ? [header.first, header.second] : []) {
    for (let at = start; u16(rom, at) !== 0xffff && out.length < 64; at += 10) {
      const shape = u16(rom, at + 2);
      const x = rom[at]!;
      const y = rom[at + 1]! + 1;
      const edge = EDGES[shape] ?? "";
      const [w, h] = BOXES[shape] ?? [1, 1];
      const upright = edge === "left" || edge === "right";
      // The academy keeps its makers' test ways to other planets, behind its walls.
      if (map === 19 && [0, 1, 2, 256].includes(u16(rom, at + 4))) continue;
      out.push({
        x: edge && !upright ? null : (x + (edge ? 0 : w / 2)) * 16,
        y: upright ? null : (y + (edge ? 0 : h / 2)) * 16,
        edge,
        blocks: edge ? (upright ? { x, y: 0, w: 1, h: 256 } : { x: 0, y, w: 256, h: 1 }) : { x, y, w, h },
        to: u16(rom, at + 4),
        arrive: { x: rom[at + 6]!, y: rom[at + 7]! + 1 },
      });
    }
  }
  maps.set(map, out);
  return out;
}

/** The walkable areas of a map as the cartridge has it: each block's area number (0 a wall), or null when it has none to read. */
export function areasOf(rom: Uint8Array, map: number): { width: number; height: number; area: Uint16Array } | null {
  const header = mapHeader(rom, map);
  if (!header?.walls) return null;
  const layout = unpackKosinski(rom, header.walls);
  if (!layout) return null;
  const chunks = new Uint8Array(0x2000);
  let at = 0;
  for (const from of header.chunks) {
    const part = unpackKosinski(rom, from);
    if (!part || at + part.length > chunks.length) return null;
    chunks.set(part, at);
    at += part.length;
  }
  const [columns, rows] = header.wallsOnBack ? [header.sizes[2], header.sizes[3]] : [header.sizes[0], header.sizes[1]];
  const width = columns * 2;
  const height = rows * 2;
  const closed = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const chunk = (layout[(y >> 1) * columns + (x >> 1)] ?? 0) * 32 + (y & 1) * 16 + (x & 1) * 4;
      const bit = (o: number) => (u16(chunks, chunk + o) & COLLISION ? 1 : 0);
      closed[y * width + x] = isClosed(bit(0) | (bit(2) << 1) | (bit(8) << 2) | (bit(10) << 3)) ? 1 : 0;
    }
  const area = new Uint16Array(width * height);
  let areas = 0;
  for (let i = 0; i < area.length; i++) {
    if (closed[i] || area[i]) continue;
    areas++;
    const reach = reachable(closed, width, height, i % width, Math.floor(i / width))!;
    for (let j = 0; j < area.length; j++) if (reach[j]) area[j] = areas;
  }
  return { width, height, area };
}

const areas = new WeakMap<Uint8Array, Map<number, ReturnType<typeof areasOf>>>();
function areasKept(rom: Uint8Array, map: number): ReturnType<typeof areasOf> {
  let maps = areas.get(rom);
  if (!maps) areas.set(rom, (maps = new Map()));
  if (!maps.has(map)) maps.set(map, areasOf(rom, map));
  return maps.get(map)!;
}

// Story flags (the disassembly's EventFlag names) that change where a way leads, or put it there at all.
const ZIO_BEATEN = 0x65;
const DEZOLIS_SAVED = 0x9e;
const REUNION = 0xda;
const DARK_FORCE_3 = 0xc6;
/** Entrances the open field only has once the story has put them there (its RefreshMapLayout). */
const APPEARS: Record<number, number> = { 183: 0x43, 191: 0x66, 212: 0x82, 256: REUNION };

/** The map a way out leads to now: the game swaps a few maps for others as the story goes on (its Adjust...Map routines). */
function leadsTo(ram: Uint8Array, from: number, door: Door): { to: number; arrive: Door["arrive"] } {
  const { to, arrive } = door;
  if (to === 130 && from === 0 && storyFlag(ram, ZIO_BEATEN)) return { to: 215, arrive: { x: 32, y: 35 } };
  if (to === 352 && from === 1 && storyFlag(ram, DEZOLIS_SAVED)) return { to: 357, arrive: { x: 30, y: 35 } };
  if (to === 29 && storyFlag(ram, REUNION)) return { to: 30, arrive };
  if (to === 333 && storyFlag(ram, DARK_FORCE_3)) return { to: 335, arrive };
  if (to === 333 && storyFlag(ram, DEZOLIS_SAVED)) return { to: 334, arrive };
  return { to, arrive };
}

/** True when the way is there to use now. */
export const isThere = (ram: Uint8Array, door: Door): boolean => !(door.to in APPEARS) || storyFlag(ram, APPEARS[door.to]!);

/** The area a block of a map belongs to, looking a block round it for floor; 0 when nothing says. */
function areaAt(plan: NonNullable<ReturnType<typeof areasOf>>, x: number, y: number): number {
  for (const [dx, dy] of [
    [0, 0],
    [0, 1],
    [1, 0],
    [-1, 0],
    [0, -1],
  ] as const) {
    const bx = x + dx;
    const by = y + dy;
    const area = bx >= 0 && by >= 0 && bx < plan.width && by < plan.height ? plan.area[by * plan.width + bx]! : 0;
    if (area) return area;
  }
  return 0;
}

function touches(plan: NonNullable<ReturnType<typeof areasOf>>, door: Door, area: number): boolean {
  const { x, y, w, h } = door.blocks;
  for (let by = y; by < Math.min(y + h, plan.height); by++)
    for (let bx = x; bx < Math.min(x + w, plan.width); bx++) if (plan.area[by * plan.width + bx] === area) return true;
  return false;
}

/**
 * The way out of map `map` that starts the shortest way to any of `targets`, through as few maps as
 * can be: null when the party is there already or no way is known. `block` is the party's block; a
 * dungeon floor whose parts are not joined counts as separate places. `walls` says whose walls are
 * asked: every map's, only this one's, or none (a lift or a floor the story opens is no walkable way).
 */
export function firstDoor(
  rom: Uint8Array,
  ram: Uint8Array,
  map: number,
  block: { x: number; y: number },
  targets: readonly number[],
  walls: "all" | "here" | "none" = "all",
): Door | null {
  if (targets.includes(map)) return null;
  const queue: { map: number; x: number; y: number; first: Door | null }[] = [{ map, ...block, first: null }];
  const seen = new Set<string>();
  for (let at = 0; at < queue.length && at < 2000; at++) {
    const here = queue[at]!;
    const plan = here.map > 1 && (walls === "all" || (walls === "here" && at === 0)) ? areasKept(rom, here.map) : null;
    const area = plan ? areaAt(plan, here.x, here.y) : 0;
    // With walls left out a map is one place: the way never comes back to where it began.
    const key = `${here.map}:${walls === "all" ? area : 0}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const door of doorsOf(rom, here.map)) {
      if (!isThere(ram, door) || (plan && area && !touches(plan, door, area))) continue;
      const first = here.first ?? door;
      const { to, arrive } = leadsTo(ram, here.map, door);
      if (targets.includes(to)) return first;
      queue.push({ map: to, ...arrive, first });
    }
  }
  return null;
}

/** The open field a map belongs to (0 Motavia, 1 Dezolis, 2 Rykros), or -1 when no way leads out to one. */
export function fieldOf(rom: Uint8Array, map: number): number {
  const queue = [map];
  for (let at = 0; at < queue.length; at++) {
    if (queue[at]! <= 2) return queue[at]!;
    for (const door of doorsOf(rom, queue[at]!)) if (!queue.includes(door.to)) queue.push(door.to);
  }
  return -1;
}

/** Where each planet's ship stands. */
const SPACEPORTS = [191, 212];

/**
 * The map (or maps) each goal of goals.ts is reached in, entry by entry: the maps whose event lists
 * in the cartridge hold the event that ends that step of the story.
 */
const GOAL_MAPS: readonly (readonly number[])[] = [
  [19],
  [20],
  [23],
  [23],
  [20],
  [43],
  [64],
  [65],
  [74],
  [36],
  [172],
  [139],
  [185],
  [185],
  [142],
  [145],
  [145],
  [211],
  [211],
  [397],
  [],
  [288],
  [351],
  [408],
  [409],
  [409],
  [366],
  [366],
  [354],
  [212],
  [388],
  [391],
  [409],
  [415],
  [357],
  [154],
  [154],
  [154],
  [153],
  [],
  [246, 251],
  [366],
  [350],
  [212],
  [264],
  [264],
  [264],
  [264],
  [264],
  [264],
  [254],
];
/** The two towers' guardians: each tower counts only until its own is beaten, then the third place is Le Roof's. */
const TOWERS: readonly { map: number; beaten: number }[] = [
  { map: 246, beaten: 0xe5 },
  { map: 251, beaten: 0xe6 },
];
const LE_ROOF = 240;

/** The maps goal `goal` is reached in now; none when the story has no one place for it. */
export function goalMaps(ram: Uint8Array, goal: number): readonly number[] {
  if (goal !== 40) return GOAL_MAPS[goal] ?? [];
  const left = TOWERS.filter((t) => !storyFlag(ram, t.beaten)).map((t) => t.map);
  return left.length ? left : [LE_ROOF];
}

/** The way out of this map to take for the goal: towards its place, or to the ship when that is on another planet. */
export function wayToGoal(rom: Uint8Array, ram: Uint8Array, map: number, block: { x: number; y: number }, goal: number): Door | null {
  const targets = goalMaps(ram, goal);
  if (!targets.length || targets.includes(map) || !tablesFit(rom)) return null;
  for (const walls of ["all", "here", "none"] as const) {
    const way = firstDoor(rom, ram, map, block, targets, walls);
    if (way) return way;
  }
  const port = SPACEPORTS[fieldOf(rom, map)];
  return port === undefined || fieldOf(rom, targets[0]!) === fieldOf(rom, map) ? null : firstDoor(rom, ram, map, block, [port]);
}
