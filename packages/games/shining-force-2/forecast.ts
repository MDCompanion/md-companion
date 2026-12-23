// What the battle panel works out beyond what is on screen, read from work RAM and the ROM: the
// moving unit's range, the land effect of every square, the squares the enemies can strike, and
// what an attack, a spell or an item would do. Pure. The rules are the game's own, as the public
// disassembly SF2DISASM names them (CalculateDamage, InflictDamage, DetermineDodge,
// DetermineDoubleAndCounter, CalculateSpellDamage, AdjustSpellPower, GetLandEffectSetting,
// BuildMovementArrays, GetAttackRange).

import { u16 } from "../shared/bytes.ts";
import type { Battle, BattleUnit } from "./decode.ts";
import { ENEMY_BIT, GRID_SIZE, MAP, RECORD, RECORD_SIZE } from "./memory-map.ts";
import { FIRST_PROMOTED, critical, itemInfo, resistance, spellInfo, tablesFit } from "./romdata.ts";

/** ROM: per move type (13), 16 terrain types: the land effect setting in the upper four bits (0, 1, 2 for 0%, 15%, 30%), the move cost below; $FF blocked. */
const LAND_TABLE = 0xd824;
const MOVE_TYPES = 13;
/** Record byte: the current prowess (critical in the low four bits, double attack in bits 4-5, counter in bits 6-7). */
const PROWESS = 0x1f;
/** Record word: the current resistances, two bits to an element. */
const RESIST = 0x1c;
const FLYING = 5,
  HOVERING = 6;
const ARCHERS = [4, 8, 9, 10];
/** Enemies with rules of their own, by type. */
const BURST_ROCK = 32,
  KRAKEN_ARM = 59,
  KRAKEN_HEAD = 87,
  TAROS = 88;
/** Burst Rock, Zeon's guards, the Kraken's head, Taros and the Prism Flowers never strike back. */
const NO_COUNTER_ENEMIES = [BURST_ROCK, 38, KRAKEN_HEAD, TAROS, 93];
/** A class that shoots with bare hands. */
const BRASS_GUNNER = 22;
/** Spells whose power is shared out among their targets. */
const SHARED_SPELLS = [29, 30, 31, 32];
/** One chance in this many of a critical hit, by spell (the rest 1 in 32; 0 none). */
const SPELL_CRITICAL: Record<number, number> = { 13: 8, 28: 8, 32: 8, 39: 8, 40: 8, 43: 8, 17: 16, 31: 16, 41: 16, 19: 0 };

/** The game's terrain names, by type (SF2DISASM's land effect table). */
export const TERRAIN_NAMES = ["Low sky", "Plains", "Path", "Grass", "Forest", "Hills", "Desert", "High sky", "Water"];

export interface Forecast {
  /** A weapon, a spell, or an item used. */
  kind: "attack" | "spell" | "item";
  attacker: number;
  target: number;
  /** The spell (number and level) or item used. */
  what: { index: number; level: number } | null;
  /** Damage, lowest to highest roll; null when it does none. */
  hit: [number, number] | null;
  /** Hit points given back; null when none. */
  heal: number | null;
  /** The strike back (half damage); null when the target cannot: out of its reach, asleep, or sure to fall. */
  back: [number, number] | null;
  /** One chance in this many (0: never): a second attack, a strike back, a dodge, a critical hit and what it adds in percent. */
  double: number;
  counter: number;
  dodge: number;
  critical: { one: number; more: number } | null;
}

const recordAt = (c: number) => (c & ENEMY_BIT ? MAP.enemies.addr : MAP.allies.addr) + (c & 0x1f) * RECORD_SIZE;
const moveTypeOf = (ram: Uint8Array, c: number) => ram[recordAt(c) + RECORD.moveType] >> 4;

/** The terrain type of a battle square (area squares), or -1 for none. */
function terrain(ram: Uint8Array, x: number, y: number): number {
  const t = ram[MAP.terrain.addr + y * GRID_SIZE + x];
  return t === 0xff ? -1 : t & 15;
}

/** The terrain type of every square of the area, row by row; -2 where there is no ground. */
export function terrainGrid(ram: Uint8Array, width: number, height: number): number[] {
  const out: number[] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const t = x < GRID_SIZE && y < GRID_SIZE ? terrain(ram, x, y) : -1;
      out.push(t < 0 ? -2 : t);
    }
  return out;
}

function landByte(rom: Uint8Array, moveType: number, t: number): number {
  return moveType < MOVE_TYPES && t >= 0 ? rom[LAND_TABLE + moveType * 16 + t] : 0xff;
}

/** Land effect in percent for a move type on a terrain type, or -1 where it cannot stand. */
export function landPercent(rom: Uint8Array, moveType: number, t: number): number {
  const b = landByte(rom, moveType, t);
  return b === 0xff ? -1 : ([0, 15, 30][b >> 4] ?? 30);
}

/** Per square of the area (row by row): the land effect for this combatant's move type, -1 where it cannot stand. */
export function landGrid(ram: Uint8Array, rom: Uint8Array, c: number, width: number, height: number): number[] {
  const mt = moveTypeOf(ram, c);
  const out: number[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out.push(landPercent(rom, mt, terrain(ram, x, y)));
  return out;
}

/** Per square of the area: 1 where the unit being moved can go (the move cost grid the game paints its range from). */
export function reachGrid(ram: Uint8Array, width: number, height: number): number[] {
  const out: number[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out.push(ram[MAP.moveCost.addr + y * GRID_SIZE + x] === 0xff ? 0 : 1);
  return out;
}

/** The nearest and farthest square a combatant's attack reaches. */
export function attackReach(rom: Uint8Array, u: Pick<BattleUnit, "side" | "kind" | "items">): [number, number] {
  for (const i of u.items) {
    if (!i.equipped) continue;
    const info = itemInfo(rom, i.index);
    if (info?.kind === "weapon") return info.reach;
  }
  if (u.side === "ally") return [1, u.kind === BRASS_GUNNER ? 2 : 1];
  return [1, u.kind === KRAKEN_ARM ? 2 : u.kind === KRAKEN_HEAD ? 3 : 1];
}

/** What it costs a unit to walk to each square of the 48 x 48 grid in half steps, 255 where it cannot: the other side blocks the way, its own does not. */
export function walkCosts(ram: Uint8Array, rom: Uint8Array, u: BattleUnit, units: readonly BattleUnit[]): Uint8Array {
  const cost = new Uint8Array(GRID_SIZE * GRID_SIZE).fill(255);
  const blocked = new Set(units.filter((o) => o.side !== u.side && o.hp > 0).map((o) => o.y * GRID_SIZE + o.x));
  const budget = u.move * 2;
  const mt = moveTypeOf(ram, u.combatant);
  // A bucket of squares for each cost, cheapest first.
  const buckets: number[][] = Array.from({ length: budget + 1 }, () => []);
  cost[u.y * GRID_SIZE + u.x] = 0;
  buckets[0].push(u.y * GRID_SIZE + u.x);
  for (let spent = 0; spent <= budget; spent++)
    for (const s of buckets[spent]) {
      if (cost[s] !== spent) continue;
      const x = s % GRID_SIZE,
        y = (s / GRID_SIZE) | 0;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx,
          ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= GRID_SIZE || ny >= GRID_SIZE) continue;
        const n = ny * GRID_SIZE + nx;
        const b = landByte(rom, mt, terrain(ram, nx, ny));
        const total = spent + (b & 15);
        if (b === 0xff || blocked.has(n) || total > budget || total >= cost[n]) continue;
        cost[n] = total;
        buckets[total].push(n);
      }
    }
  return cost;
}

/** Per square of the area: 1 where some enemy could walk up and strike this turn. */
export function dangerGrid(ram: Uint8Array, rom: Uint8Array, b: Pick<Battle, "units" | "area">): number[] {
  const { width, height } = b.area;
  const out: number[] = new Array(width * height).fill(0);
  for (const u of b.units) {
    if (u.side !== "enemy" || u.hp <= 0 || u.condition.asleep || u.condition.stunned) continue;
    const cost = walkCosts(ram, rom, u, b.units);
    const [near, far] = attackReach(rom, u);
    const taken = new Set(b.units.filter((o) => o !== u && o.hp > 0).map((o) => o.y * GRID_SIZE + o.x));
    for (let s = 0; s < cost.length; s++) {
      // It may walk past its own side, but not stop there.
      if (cost[s] === 255 || taken.has(s)) continue;
      const x = s % GRID_SIZE,
        y = (s / GRID_SIZE) | 0;
      for (let dy = -far; dy <= far; dy++)
        for (let dx = -far; dx <= far; dx++) {
          const d = Math.abs(dx) + Math.abs(dy);
          if (d < near || d > far || x + dx < 0 || y + dy < 0 || x + dx >= width || y + dy >= height) continue;
          out[(y + dy) * width + x + dx] = 1;
        }
    }
  }
  return out;
}

/** Two random takes of 0 to damage/8, never below 1. */
const rolls = (d: number): [number, number] => [Math.max(1, d - 2 * (d >> 3)), Math.max(1, d)];

/** A plain attack's damage, lowest to highest roll; `counter` for a strike back (half). */
export function damage(ram: Uint8Array, rom: Uint8Array, from: number, to: number, counter = false): [number, number] {
  const a = recordAt(from),
    b = recordAt(to);
  let d = Math.max(1, ram[a + RECORD.attack] - ram[b + RECORD.defence]);
  const mt = moveTypeOf(ram, to);
  // The target's own land effect: 0% keeps 256/256, 15% 230/256, anything else (30%) 205/256.
  const le = landByte(rom, mt, terrain(ram, ram[b + RECORD.x], ram[b + RECORD.y])) >> 4;
  d = (d * (le === 0 ? 256 : le === 1 ? 230 : 205)) >> 8;
  if ((mt === FLYING || mt === HOVERING) && ARCHERS.includes(moveTypeOf(ram, from))) d += d >> 2;
  if (counter) d >>= 1;
  return rolls(d);
}

const chance = (setting: number) => [32, 16, 8, 4][setting & 3];
const apart = (a: BattleUnit, b: BattleUnit) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** What `from` attacking `to` would do, from where they stand (the strike back also from the nearest square the attack reaches, when they are not yet in reach). */
export function forecast(ram: Uint8Array, rom: Uint8Array, from: BattleUnit, to: BattleUnit): Forecast {
  const prowess = (c: number) => ram[recordAt(c) + PROWESS];
  const airborne = [FLYING, HOVERING].includes(moveTypeOf(ram, to.combatant)) && !ARCHERS.includes(moveTypeOf(ram, from.combatant));
  const hit = damage(ram, rom, from.combatant, to.combatant);
  // A Burst Rock takes no chance off the damage.
  if (to.side === "enemy" && to.kind === BURST_ROCK) hit[0] = hit[1];
  const mine = attackReach(rom, from),
    theirs = attackReach(rom, to);
  const d = apart(from, to);
  const at = d >= mine[0] && d <= mine[1] ? [d] : [mine[0], mine[1]];
  const strikes =
    hit[0] < to.hp &&
    !to.condition.asleep &&
    !to.condition.stunned &&
    at.some((n) => n >= theirs[0] && n <= theirs[1]) &&
    !(to.side === "enemy" && NO_COUNTER_ENEMIES.includes(to.kind));
  return {
    kind: "attack",
    attacker: from.combatant,
    target: to.combatant,
    what: null,
    hit,
    heal: null,
    back: strikes ? damage(ram, rom, to.combatant, from.combatant, true) : null,
    double: chance(prowess(from.combatant) >> 4),
    counter: strikes ? chance(prowess(to.combatant) >> 6) : 0,
    dodge: from.condition.confused ? 2 : airborne ? 8 : 32,
    critical: tablesFit(rom) ? critical(rom, prowess(from.combatant)) : null,
  };
}

/** What a spell cast (or an item used) by `from` would do to `to`; null when it is not one this file knows. */
export function spellForecast(
  ram: Uint8Array,
  rom: Uint8Array,
  from: BattleUnit,
  to: BattleUnit,
  kind: "spell" | "item",
  what: { index: number; level: number },
  targets = 1,
): Forecast | null {
  const used = kind === "item" ? itemInfo(rom, what.index)?.use : { spell: what.index, level: what.level };
  const s = used ? spellInfo(rom, used.spell, used.level) : null;
  if (!used || !s) return null;
  let power = s.power;
  if (kind === "spell" && from.side === "ally" && from.kind >= FIRST_PROMOTED) power = (power * 5) >> 2;
  if (SHARED_SPELLS.includes(used.spell) && targets > 1) power = Math.floor(power / targets);
  let hit: [number, number] | null = null;
  let crit: Forecast["critical"] = null;
  if (s.kind === "attack") {
    const r = resistance(rom, u16(ram, recordAt(to.combatant) + RESIST), used.spell);
    const quarter = power >> 2;
    hit = rolls(r === 1 ? power - quarter : r === 2 ? power >> 1 : r === 3 ? power + quarter : power);
    const one = SPELL_CRITICAL[used.spell] ?? 32;
    crit = one ? { one, more: 25 } : null;
  }
  const lost = to.hpMax - to.hp;
  return {
    kind,
    attacker: from.combatant,
    target: to.combatant,
    what,
    hit,
    heal: s.kind === "heal" && s.power > 0 ? (s.power === 255 ? lost : Math.min(lost, power)) : null,
    back: null,
    double: 0,
    counter: 0,
    dodge: 0,
    critical: crit,
  };
}

/** Spell or item being aimed, as the game keeps it while the cursor is out: the word at $B630. */
const AIMED = 0xb630;
const CHOSEN_ACTION = 0xb62e;
const TARGET_COUNT = 0xb63e;

export interface BattleExtras {
  reach: number[] | null;
  land: number[] | null;
  danger: number[] | null;
  /** What the action being aimed (or, in an attack's scene, under way) does. */
  forecast: Forecast | null;
  /** While an ally is to act: a plain attack by it on each enemy, by combatant. */
  attacks: Record<number, Forecast> | null;
}

/**
 * The extras of the live battle panel. `acting` is the scene's detail ("moving", "target",
 * "target spell", "target item" ...) or "scene" while an attack's own scene shows; `now` is the
 * memory of this moment when `ram` is the one kept from just before that scene.
 */
export function battleExtras(ram: Uint8Array, rom: Uint8Array, b: Battle, acting: string, now = ram): BattleExtras {
  const { width, height } = b.area;
  const me = b.turn ? b.units.find((u) => u.combatant === b.turn!.combatant) : undefined;
  const none: BattleExtras = { reach: null, land: null, danger: null, forecast: null, attacks: null };
  if (!me) return none;
  const aimed = (): { index: number; level: number } => {
    const w = u16(now, AIMED);
    return { index: w & 63, level: ((w >> 6) & 3) + 1 };
  };
  let fc: Forecast | null = null;
  if (acting === "scene") {
    // $B62E: 0 an attack (and the next word its target), 1 a spell, 2 an item (the target two words on).
    const act = u16(now, CHOSEN_ACTION);
    const target = b.units.find((u) => u.combatant === (u16(now, act === 0 ? AIMED : AIMED + 2) & 0xff));
    if (target && act === 0) fc = forecast(ram, rom, me, target);
    else if (target && act === 1) fc = spellForecast(ram, rom, me, target, "spell", aimed(), u16(now, TARGET_COUNT));
    else if (target && act === 2) fc = spellForecast(ram, rom, me, target, "item", { index: u16(now, AIMED) & 127, level: 1 });
  } else if (acting.startsWith("target")) {
    // The cursor counts in the units' squares, whole ones only while it is still.
    const at = b.cursor && b.units.find((u) => u.x === b.cursor!.x && u.y === b.cursor!.y && u.hp > 0);
    if (at && acting === "target spell") fc = spellForecast(ram, rom, me, at, "spell", aimed());
    else if (at && acting === "target item") fc = spellForecast(ram, rom, me, at, "item", { index: u16(ram, AIMED) & 127, level: 1 });
    else if (at && acting === "target" && at.side !== me.side) fc = forecast(ram, rom, me, at);
  }
  const ally = me.side === "ally" && acting !== "scene";
  return {
    reach: acting === "moving" ? reachGrid(ram, width, height) : null,
    land: landGrid(ram, rom, me.combatant, width, height),
    danger: ally ? dangerGrid(ram, rom, b) : null,
    forecast: fc,
    attacks: ally
      ? Object.fromEntries(b.units.filter((u) => u.side === "enemy" && u.hp > 0).map((u) => [u.combatant, forecast(ram, rom, me, u)]))
      : null,
  };
}
