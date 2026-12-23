// What Phantasy Star IV's second-screen panels show beyond the shared views: the goal in
// full and the door to take for it, the ways out of the map with short names, the party with their
// portraits, and the battle (battle.ts). Pure; reads the ROM and work RAM only.

import { u16, u32 } from "../shared/bytes.ts";
import { battleOf, type BattleView } from "./battle.ts";
import { inBattle, leaderX, leaderY, MAP, partyOf, RECORD, RECORD_BYTES } from "./bot/read.ts";
import { areasOf, doorsOf, isThere, mapHeader, wayToGoal, type Door } from "./doors.ts";
import { goalsBefore, GOALS, talkEntry, talkTable } from "./goals.ts";
import { mapName } from "./mapnames.ts";
import { FEET, memberName, type NextLevel } from "./panels.ts";
import { journalOf, questsOf, type JournalEntry, type QuestView } from "./quests.ts";
import type { Guidance } from "./guidance.ts";
import { FACE, portraitColours, portraitTiles, tablesFit, titled } from "./romdata.ts";
import { bagOf, combosOf, sheetsOf, type BagView, type ComboLine, type MemberSheet } from "./sheets.ts";

const BLOCK = 16;

export interface DoorLabel {
  /** Where the label goes, in pixels of the map. */
  x: number;
  y: number;
  label: string;
  /** The way to take for the goal. */
  goal?: boolean;
}

export interface Fighter {
  id: number;
  name: string;
  hp: number;
  hpMax: number;
  tp: number;
  tpMax: number;
  down: boolean;
}

export interface PS4More {
  /** The goal in full, when the ROM's Talk table is known. */
  goal?: string;
  /** The steps of the story before this one, the latest first. */
  before: string[];
  /** The ways out of the map the party is on (only while walking a map with its art). */
  doors: DoorLabel[];
  party: Fighter[];
  /** In battle: the battle (battle.ts). */
  battle: BattleView | null;
  /** Outside battle: the fourteen combinations. */
  combos: ComboLine[];
  /** Each member's whole sheet, the bag, and the Hunters' Guild's jobs. */
  sheets: MemberSheet[];
  bag: BagView;
  quests: QuestView[];
  journal?: JournalEntry[];
  /** Portraits of the members named in `party` and the battle, by member id: 48 x 48 colour numbers as hex digits. */
  portraits: Record<number, string>;
  /** The portraits' sixteen colours. */
  colours: string[];
}

/**
 * A door's short name, from our own names of the maps (mapnames.ts): the part after the town's name
 * ("Piata Inn" from Piata: "Inn"), "Items" and "Weapons" for the shops, "Exit" for the field or a
 * place whose name the map's own begins with (back up a floor). Plain houses get none.
 */
export function doorLabel(here: number, to: number): string | null {
  if (to <= 2) return "Exit";
  const own = mapName(here) ?? "";
  const there = mapName(to) ?? "";
  if (!there) return null;
  const ownWords = own.split(" ");
  const words = there.split(" ");
  // Back the way the place's name came from: the town, or a building from its cellar.
  if (
    own.startsWith(there) ||
    (ownWords.includes(words[words.length - 1]!) && words.includes(ownWords[0]!) && words.length > 1 && !FLOOR.test(there))
  )
    return "Exit";
  // A floor: its own short name.
  const floor = there.match(FLOOR);
  if (floor && there.startsWith(own.replace(FLOOR, "").trim())) return floor[0];
  while (words.length > 1 && ownWords.includes(words[0]!)) words.shift();
  const rest = words.join(" ");
  if (/^House\b/.test(rest) || /\bHouse( \d+)?$/.test(rest) || rest === own) return null;
  if (rest === "Item Shop") return "Items";
  if (rest === "Weapon Shop") return "Weapons";
  return rest;
}
/** A floor's name at the end of a map's: "B1", "2F". */
const FLOOR = /\b(B\d|\dF)$/;

/** Where a door's label goes: its spot, or for a whole edge the middle of the floor along that edge. */
function doorPlace(door: Door, plan: ReturnType<typeof areasOf>, width: number, height: number): { x: number; y: number } {
  const clampX = (x: number) => Math.max(BLOCK, Math.min(width - BLOCK, x));
  const clampY = (y: number) => Math.max(BLOCK, Math.min(height - BLOCK, y));
  if (!door.edge) {
    const x = door.x ?? (door.blocks.x + door.blocks.w / 2) * BLOCK;
    const y = door.y ?? (door.blocks.y + door.blocks.h / 2) * BLOCK;
    return { x: clampX(x), y: clampY(y) };
  }
  const across = door.edge === "top" || door.edge === "bottom";
  let line = across ? (door.edge === "top" ? 0 : Math.floor(height / BLOCK) - 1) : door.edge === "left" ? 0 : Math.floor(width / BLOCK) - 1;
  if (plan) line = Math.max(0, Math.min((across ? plan.height : plan.width) - 1, line));
  let best = { from: 0, length: 0 };
  if (plan) {
    const count = across ? plan.width : plan.height;
    let from = -1;
    for (let i = 0; i <= count; i++) {
      const floor = i < count && plan.area[across ? line * plan.width + i : i * plan.width + line]! > 0;
      if (floor && from < 0) from = i;
      if (!floor && from >= 0) {
        if (i - from > best.length) best = { from, length: i - from };
        from = -1;
      }
    }
  }
  const mid = best.length ? (best.from + best.length / 2) * BLOCK : (across ? width : height) / 2;
  const edgeAt = (line + 0.5) * BLOCK;
  return across ? { x: clampX(mid), y: clampY(edgeAt) } : { x: clampX(edgeAt), y: clampY(mid) };
}

/** The labelled ways out of `map` (width x height pixels), one label a place, and the one to take for the goal marked. */
export function doorLabels(rom: Uint8Array, ram: Uint8Array, map: number, width: number, height: number, goal: number | null): DoorLabel[] {
  const doors = doorsOf(rom, map).filter((d) => isThere(ram, d));
  if (!doors.length) return [];
  const plan = areasOf(rom, map);
  const feetY = leaderY(ram) + FEET;
  const way = goal === null ? null : wayToGoal(rom, ram, map, { x: Math.floor(leaderX(ram) / BLOCK), y: Math.floor(feetY / BLOCK) }, goal);
  const out: DoorLabel[] = [];
  const seen = new Set<string>();
  for (const d of doors) {
    const isWay = way !== null && way.to === d.to && way.blocks.x === d.blocks.x && way.blocks.y === d.blocks.y;
    const label = doorLabel(map, d.to);
    if (!label && !isWay) continue;
    const name = label ?? "";
    // One label a place: a second door to the same place is left out unless it is the way to go.
    if (seen.has(`${d.to}`) && !isWay) continue;
    seen.add(`${d.to}`);
    out.push({ ...doorPlace(d, plan, width, height), label: name, ...(isWay ? { goal: true } : {}) });
  }
  return out;
}

/** Portrait `id + 1` (the members in order) as 48 x 48 colour numbers, row by row, as hex digits; null without one. */
export function portraitDigits(rom: Uint8Array, id: number): string | null {
  const tiles = portraitTiles(rom, id + 1);
  if (!tiles) return null;
  const tilesAcross = FACE / 8;
  let out = "";
  for (let y = 0; y < FACE; y++)
    for (let x = 0; x < FACE; x++) {
      const tile = Math.floor(y / 8) * tilesAcross + Math.floor(x / 8);
      const byte = tiles[tile * 32 + (y % 8) * 4 + ((x % 8) >> 1)]!;
      out += ((x & 1 ? byte & 15 : byte >> 4) & 15).toString(16);
    }
  return out;
}

/** The goal's Talk entry for this ROM and work RAM; null when the table is not known. */
export function goalEntry(rom: Uint8Array | null, ram: Uint8Array): number | null {
  const table = talkTable(rom);
  return rom && table >= 0 ? talkEntry(ram, rom, table) : null;
}

/**
 * Reads what the Battle rewards Tweak multiplies experience and meseta by in the running ROM: 1 when
 * it is off; null when the hook is there but calls none of the three addresses below (then no
 * reward is shown). The hook calls the Tweak's code at $303C; its address says which
 * (houserules.ts).
 */
export function rewardScale(rom: Uint8Array): number | null {
  if (rom.length < 0x3042 || u16(rom, 0x303c) !== 0x4eb9) return 1;
  const home = u32(rom, 0x303e);
  return home === 0x2fff40 ? 2 : home === 0x2fff60 ? 1.5 : home === 0x2fff90 ? 3 : null;
}

/** The labelled ways out of the map the party is on: sized from its art, or from its header when there is none yet. */
function doorsHere(rom: Uint8Array, ram: Uint8Array, art: { width: number; height: number } | null, entry: number | null): DoorLabel[] {
  const map = u16(ram, MAP);
  const sizes = art ? null : mapHeader(rom, map)?.sizes;
  const width = art ? art.width : (sizes?.[0] ?? 0) << 5;
  const height = art ? art.height : (sizes?.[1] ?? 0) << 5;
  return width > 0 && height > 0 ? doorLabels(rom, ram, map, width, height, entry) : [];
}

/**
 * Everything Phantasy Star IV's own panels need, for this moment. `known` is what the party has found out
 * (discovery.ts).
 */
export function moreOf(
  rom: Uint8Array | null,
  ram: Uint8Array,
  known: (fact: number) => boolean,
  scale: number | null,
  art: { width: number; height: number } | null,
  cache: Map<number, string | null>,
  next: NextLevel | null = null,
  options: Guidance = { guidance: "full", quests: "full", abilities: "all" },
): PS4More | null {
  if (!tablesFit(rom)) return null;
  const guide = options.guidance === "full";
  const entry = options.guidance === "off" ? null : goalEntry(rom, ram);
  const battle = inBattle(ram) ? battleOf(rom, ram, known, scale ?? 1, guide) : null;
  if (battle && scale === null) battle.reward = { exp: -1, meseta: -1 };
  const ids = partyOf(ram);
  const party = ids.map((id): Fighter => {
    const base = RECORD + id * RECORD_BYTES;
    const hp = u16(ram, base + 0x0e);
    return {
      id,
      name: titled(memberName(ram, id)),
      hp: hp > 0x7fff ? 0 : hp,
      hpMax: u16(ram, base + 0x10),
      tp: u16(ram, base + 0x12),
      tpMax: u16(ram, base + 0x14),
      down: hp === 0 || hp > 0x7fff || (ram[base + 0x16]! & 0x44) !== 0,
    };
  });
  const portraits: Record<number, string> = {};
  for (const id of ids) {
    if (!cache.has(id)) cache.set(id, portraitDigits(rom, id));
    const p = cache.get(id);
    if (p) portraits[id] = p;
  }
  const all = options.abilities === "all";
  const combos = options.abilities === "learned" ? [] : (battle?.combos ?? combosOf(rom, ram)).filter((c) => all || c.ready);
  if (battle) battle.combos = combos;
  const sheets = sheetsOf(rom, ram, next);
  if (!all) for (const member of sheets) member.learns = [];
  return {
    ...(entry !== null && GOALS[entry] ? { goal: GOALS[entry] } : {}),
    before: !guide || entry === null ? [] : goalsBefore(entry),
    doors: !guide || battle ? [] : doorsHere(rom, ram, art, entry),
    party,
    battle,
    combos,
    sheets,
    bag: bagOf(rom, ram, guide),
    quests: options.quests === "full" ? questsOf(rom, ram) : [],
    journal: options.quests === "journal" ? journalOf(rom, ram) : [],
    portraits,
    colours: portraitColours(rom),
  };
}
