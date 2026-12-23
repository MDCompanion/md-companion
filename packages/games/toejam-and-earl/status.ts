// ToeJam & Earl (Sega Genesis, US revision 00): player status, ship pieces and presents readers. Pure.

import { u16 } from "../shared/bytes.ts";
import { RAM } from "./level.ts";

/** Number of inventory slots per player. */
export const PRESENT_SLOTS = 16;
/** Number of regular discoverable present kinds (IDs 0..25). */
export const PRESENT_DISCOVERABLE = 26;
/** Present ID for the mystery box (always unknown; never identified). */
export const PRESENT_MYSTERY = 26;
/** Present ID for the starting sneakers (already identified at game start). */
export const PRESENT_STARTER = 27;
/** Sentinel byte marking an empty inventory slot. */
export const PRESENT_EMPTY = 0xff;
/** Total spaceship pieces to recover. */
export const SHIP_TOTAL = 10;
/** Highest rank index (0..8, displayed as Rank 1..9). */
export const MAX_RANK = 8;

/**
 * Cumulative points required to reach the next rank (from ROM $00B878).
 * Index is the current rank (0..8); null at max rank (8).
 */
export const RANK_NEXT_POINTS: readonly (number | null)[] = [40, 100, 180, 280, 400, 540, 700, 880, null];

/** The ranks' names in order, as the status bar spells them (the ROM's list at $0A9FAA). */
export const RANK_NAMES: readonly string[] = ["Wiener", "Dufus", "Poindexter", "Peanut", "Dude", "Bro", "Homey", "Rapmaster", "Funklord"];

/** Work-RAM addresses (offsets from $FF0000) for status, ship pieces and presents (US rev 00). */
export const STATUS_RAM = {
  p1Lives: RAM.p1Active, // $FFA248 i8 (>=0 active, <0 inactive)
  p2Lives: RAM.p2Active, // $FFA249 i8
  p1Bucks: 0xa24a, // u8
  p2Bucks: 0xa24b, // u8
  p1Points: 0xa24c, // u16
  p2Points: 0xa24e, // u16
  p1Rank: 0xa250, // u8 (0..8 when active)
  p2Rank: 0xa251, // u8
  p1Health: 0xa252, // i8
  p2Health: 0xa253, // i8
  p1Level: RAM.p1Level, // $FFA2A6 i8
  p2Level: RAM.p2Level, // $FFA326 i8
  presentTable: 0xda8a, // 28 x 2 bytes: +0 wrapper style, +1 identified flag
  p1Presents: 0xdac2, // 16 u8 slots
  p2Presents: 0xdad2, // 16 u8 slots
  activePresent: 0xde50, // 2 i8 (worn/active present ID per player, -1 if none)
  shipPieces: 0xe212, // 10 u8 (0 = found, 1..25 = level holding missing piece)
} as const;

/** Plain names for every present kind (IDs 0..27). ID 12 changes between 1P and 2P play. */
const PRESENT_NAMES: readonly string[] = [
  "Flying wings", // 0
  "Bouncing shoes", // 1
  "Swim tube", // 2
  "Tomato pack", // 3
  "Slingshot", // 4
  "Rocket skates", // 5
  "Rose bushes", // 6
  "Fast sneakers", // 7
  "Secret doorway", // 8
  "Snack", // 9
  "Soda", // 10
  "Rank up", // 11
  "Meet partner", // 12 (2-player; "Jump back up" in 1-player)
  "Storm cloud", // 13
  "Ice cream", // 14
  "Dummy decoy", // 15
  "Lose a life", // 16
  "Extra life", // 17
  "Shuffle wraps", // 18
  "Phone", // 19
  "Extra buck", // 20
  "Money burst", // 21
  "Tomato storm", // 22
  "Wake enemies", // 23
  "Sleep book", // 24
  "Stereo box", // 25
  "Mystery box", // 26
  "Starter sneakers", // 27
];

export interface PresentEntry {
  /** Present kind ID (0..27) when identified, or null while unknown so the panel never leaks it. */
  id: number | null;
  /** Wrapper style number (1..26) for an unopened regular kind, or null for known/mystery. */
  wrap: number | null;
  /** Plain name when identified, or "?????" when still unknown. */
  name: string;
  /** True when this present kind has been identified. */
  known: boolean;
  /** True for the mystery box (always unknown). */
  mystery: boolean;
  /** Number of copies held by this player. */
  count: number;
}

export interface PlayerPresents {
  player: 1 | 2;
  slotsUsed: number;
  slotsMax: number;
  items: PresentEntry[];
}

export interface PresentsView {
  /** Number of regular present kinds (0..25) identified so far this run. */
  knownKinds: number;
  /** Total regular discoverable present kinds (26). */
  totalKinds: number;
  /** Active players' present inventories. */
  players: PlayerPresents[];
}

export interface PlayerStatus {
  player: 1 | 2;
  level: number;
  lives: number;
  health: number;
  maxHealth: number;
  /** Human-readable rank number (1..9). */
  rank: number;
  rankName: string;
  points: number;
  nextRankPoints: number | null;
  bucks: number;
  /** Plain name of the currently active/worn present, or null if none. */
  activePresent: string | null;
  /** True when a missing spaceship piece sits on this player's current level. */
  pieceOnLevel: boolean;
}

export interface StatusView {
  shipFound: number;
  shipTotal: number;
  /** The level holding each missing piece, lowest first (a level may hold more than one). */
  pieceLevels: number[];
  players: PlayerStatus[];
}

function i8(ram: Uint8Array, addr: number): number {
  return (ram[addr] << 24) >> 24;
}

/** Plain name for a present ID (0..27). ID 12 acts as a jump-back in 1P and a partner warp in 2P. */
export function presentName(id: number, otherPlayerActive: boolean): string {
  if (id === 12) return otherPlayerActive ? "Meet partner" : "Jump back up";
  return PRESENT_NAMES[id] ?? `Present #${id}`;
}

/** Maximum health bar length for player `0` (P1) or `1` (P2) at rank index `0..8` (ROM $00AECC..$00AEFE). */
export function maxHealthFor(playerIndex: 0 | 1, rankIndex: number): number {
  const base = playerIndex === 0 ? 23 : 31;
  const clamped = Math.max(0, Math.min(MAX_RANK, rankIndex));
  return base + clamped * 4;
}

/** True when present kind `id` (`0..27`) is marked identified in work RAM; never for the mystery box. */
export function isPresentKnown(ram: Uint8Array, id: number): boolean {
  if (id < 0 || id > PRESENT_STARTER) return false;
  if (id === PRESENT_MYSTERY) return false;
  return ram[STATUS_RAM.presentTable + id * 2 + 1] !== 0;
}

/** Count of regular discoverable present kinds (`0..25`) identified so far this run. */
export function knownKindCount(ram: Uint8Array): number {
  let count = 0;
  for (let id = 0; id < PRESENT_DISCOVERABLE; id++) {
    if (ram[STATUS_RAM.presentTable + id * 2 + 1] !== 0) count++;
  }
  return count;
}

function readPlayerPresents(ram: Uint8Array, playerIndex: 0 | 1, otherPlayerActive: boolean): PlayerPresents {
  const base = playerIndex === 0 ? STATUS_RAM.p1Presents : STATUS_RAM.p2Presents;
  const items: PresentEntry[] = [];
  const byKey = new Map<string, PresentEntry>();
  let slotsUsed = 0;

  for (let s = 0; s < PRESENT_SLOTS; s++) {
    const id = ram[base + s];
    if (id === PRESENT_EMPTY || id > PRESENT_STARTER) continue;
    slotsUsed++;

    const mystery = id === PRESENT_MYSTERY;
    const known = !mystery && isPresentKnown(ram, id);
    const wrapRaw = ram[STATUS_RAM.presentTable + id * 2];
    const key = known ? `k:${id}` : mystery ? "m" : `u:${wrapRaw}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count++;
      continue;
    }

    const entry: PresentEntry = known
      ? { id, wrap: null, name: presentName(id, otherPlayerActive), known: true, mystery: false, count: 1 }
      : mystery
        ? { id: null, wrap: null, name: "?????", known: false, mystery: true, count: 1 }
        : { id: null, wrap: wrapRaw + 1, name: "?????", known: false, mystery: false, count: 1 };
    byKey.set(key, entry);
    items.push(entry);
  }

  return { player: playerIndex === 0 ? 1 : 2, slotsUsed, slotsMax: PRESENT_SLOTS, items };
}

/** Reads both active players' held presents and overall identification progress from work RAM. */
export function readPresents(ram: Uint8Array, p1Active: boolean, p2Active: boolean): PresentsView {
  const players: PlayerPresents[] = [];
  if (p1Active) players.push(readPlayerPresents(ram, 0, p2Active));
  if (p2Active) players.push(readPlayerPresents(ram, 1, p1Active));
  return {
    knownKinds: knownKindCount(ram),
    totalKinds: PRESENT_DISCOVERABLE,
    players,
  };
}

function readPlayerStatus(ram: Uint8Array, playerIndex: 0 | 1, otherPlayerActive: boolean, missingLevels: Set<number>): PlayerStatus {
  const lives = i8(ram, playerIndex === 0 ? STATUS_RAM.p1Lives : STATUS_RAM.p2Lives);
  const bucks = ram[playerIndex === 0 ? STATUS_RAM.p1Bucks : STATUS_RAM.p2Bucks];
  const points = u16(ram, playerIndex === 0 ? STATUS_RAM.p1Points : STATUS_RAM.p2Points);
  const rankIdx = Math.max(0, Math.min(MAX_RANK, ram[playerIndex === 0 ? STATUS_RAM.p1Rank : STATUS_RAM.p2Rank]));
  const health = Math.max(0, i8(ram, playerIndex === 0 ? STATUS_RAM.p1Health : STATUS_RAM.p2Health));
  const maxHealth = maxHealthFor(playerIndex, rankIdx);
  const level = i8(ram, playerIndex === 0 ? STATUS_RAM.p1Level : STATUS_RAM.p2Level);
  const activeId = i8(ram, STATUS_RAM.activePresent + playerIndex);
  const activePresent = activeId >= 0 && activeId <= PRESENT_STARTER ? presentName(activeId, otherPlayerActive) : null;
  return {
    player: playerIndex === 0 ? 1 : 2,
    level,
    lives,
    health,
    maxHealth,
    rank: rankIdx + 1,
    rankName: RANK_NAMES[rankIdx] ?? "",
    points,
    nextRankPoints: RANK_NEXT_POINTS[rankIdx] ?? null,
    bucks,
    activePresent,
    pieceOnLevel: level > 0 && missingLevels.has(level),
  };
}

/** Reads active players' lives, health, rank, points, bucks, level and spaceship piece progress. */
export function readStatus(ram: Uint8Array, p1Active: boolean, p2Active: boolean): StatusView {
  let shipFound = 0;
  const missingLevels = new Set<number>();
  const pieceLevels: number[] = [];
  for (let i = 0; i < SHIP_TOTAL; i++) {
    const lvl = ram[STATUS_RAM.shipPieces + i];
    if (lvl === 0) shipFound++;
    else {
      missingLevels.add(lvl);
      pieceLevels.push(lvl);
    }
  }
  pieceLevels.sort((a, b) => a - b);
  const players: PlayerStatus[] = [];
  if (p1Active) players.push(readPlayerStatus(ram, 0, p2Active, missingLevels));
  if (p2Active) players.push(readPlayerStatus(ram, 1, p1Active, missingLevels));
  return { shipFound, shipTotal: SHIP_TOTAL, pieceLevels, players };
}
