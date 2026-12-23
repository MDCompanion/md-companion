// What the player has found out of each kind of enemy: which elements have been tried on it. An
// enemy's weak and strong points stay hidden on the second screen until the party has landed an
// attack of that element on that kind of enemy; from then on the result is known. A miss teaches
// nothing.
//
// The facts live in the wide view's explored record (shared/explored.ts, `learn`), so they belong to
// the line of play like the map's fog: a saved state carries its own, a rewind forgets what came after
// it, and the game's own save slot keeps a snapshot. The wide view learns them (it sees every frame
// and every jump in time); the page gets them as a "ps4_known" event from the companion's watch.
//
// Addresses are the public disassembly's (squidfeatures/ps4disasm, ps4.constants.asm): the fighter
// acting $4142 (1-5 the party, 6-9 the enemies), its command $4146 (kind) and $4147 (number), and a
// hit byte a fighter from $4150 ($FF: not aimed at, or missed).

import { s16, u16 } from "../shared/bytes.ts";
import type { Explored } from "../shared/explored.ts";
import { isDamage, WEAPONS_OWN } from "./abilities.ts";
import { inBattle } from "./bot/read.ts";
import { itemAt, skillAt, techAt, type Ability } from "./romdata.ts";
import { WORN_AT } from "./sheets.ts";

const ACTOR = 0x4142;
const COMMAND = 0x4146;
const HIT_FLAGS = 0x4150;
/** How many members have their command in; 5 while the round is fought. */
const ASKED = 0x4106;
const FIGHTERS = 0x4400;
const FIGHTER_BYTES = 0x40;
const STATS_AT = 0x06;
const HP_AT = 0x0e;
/** An enemy's own number in its battle record, a word (the disassembly's Battle_FillEnemyStats writes it). */
export const ENEMY_ID_AT = 0x68;
const PARTY_SLOTS = 5;
const FOE_SLOTS = 4;

/** One fact: element `element` (1-15) has been tried on enemy kind `enemy`. */
export const factOf = (enemy: number, element: number): number => enemy * 16 + element;

/** The worn weapons' elements (a member's or enemy's record at `base`); bare hands are plain force. */
export function weaponElements(rom: Uint8Array, ram: Uint8Array, base: number): number[] {
  const out: number[] = [];
  for (const id of ram.subarray(base + WORN_AT, base + WORN_AT + 2)) {
    if (!id) continue;
    const item = itemAt(rom, id);
    if (item.kind >= 1 && item.kind <= 4) out.push(item.element || 1);
  }
  return out.length ? out : [1];
}

/** The elements an ability (null: a plain attack) strikes with, for the member whose record is at `base`. */
export function strikesWith(rom: Uint8Array, ram: Uint8Array, base: number, a: Ability | null): number[] {
  return !a || a.element === WEAPONS_OWN ? weaponElements(rom, ram, base) : [a.element];
}

/** The command of the fighter acting now, when it is a member's and does damage: its elements (one only). */
function actingElement(rom: Uint8Array, ram: Uint8Array): number {
  const actor = u16(ram, ACTOR);
  if (actor < 1 || actor > PARTY_SLOTS) return 0;
  const base = u16(ram, FIGHTERS + (actor - 1) * FIGHTER_BYTES + STATS_AT);
  if (base < 0xf500 || base >= 0xfb00) return 0;
  const kind = ram[COMMAND]!;
  const id = ram[COMMAND + 1]!;
  let a: Ability | null | undefined;
  if (kind === 1) a = null;
  else if (kind === 2 && id >= 1 && id <= 40) a = techAt(rom, id);
  else if (kind === 3 && id >= 1 && id <= 54) a = skillAt(rom, id);
  else if (kind === 4 && id >= 1 && id <= 160) a = itemAt(rom, id).use;
  if (a === undefined || (a !== null && !isDamage(a))) return 0;
  // Two weapons of different elements: the result shows only the stronger of the two, so neither is learnt.
  const elements = [...new Set(strikesWith(rom, ram, base, a))];
  return elements.length === 1 && elements[0]! >= 1 && elements[0]! < 16 ? elements[0]! : 0;
}

/**
 * Follows a battle frame by frame and calls `learn` with a fact whenever a member's attack lands on
 * an enemy: the enemy's HP drops while the member acts, or its hit byte turns from a miss to a hit
 * (an attack it shrugs off still lands). The hit bytes share memory with the menu's item list, so
 * they count only from the second frame of the round on. After a jump in time nothing is learnt
 * until a frame has been seen, so what an earlier moment left in memory teaches nothing.
 */
export class HitWatch {
  private hp: number[] = [];
  private flags = "";
  private fighting = false;

  step(rom: Uint8Array, ram: Uint8Array, jumped: boolean, learn: (fact: number) => void): void {
    const was = this.hp;
    const flagsWere = this.flags;
    const fightingWas = this.fighting;
    this.hp = [];
    this.flags = "";
    this.fighting = false;
    if (!inBattle(ram)) return;
    this.fighting = u16(ram, ASKED) >= PARTY_SLOTS;
    const flags = Array.from(ram.subarray(HIT_FLAGS + PARTY_SLOTS, HIT_FLAGS + PARTY_SLOTS + FOE_SLOTS)).join();
    for (let n = 0; n < FOE_SLOTS; n++) {
      const s = u16(ram, FIGHTERS + (PARTY_SLOTS + n) * FIGHTER_BYTES + STATS_AT);
      this.hp[n] = s >= 0x4200 && s < 0x4400 && u16(ram, FIGHTERS + (PARTY_SLOTS + n) * FIGHTER_BYTES) ? s16(ram, s + HP_AT) : NaN;
    }
    this.flags = flags;
    if (jumped || !was.length) return;
    const element = actingElement(rom, ram);
    if (!element) return;
    for (let n = 0; n < FOE_SLOTS; n++) {
      const hp = this.hp[n]!;
      if (Number.isNaN(hp)) continue;
      const flag = ram[HIT_FLAGS + PARTY_SLOTS + n]!;
      const dropped = was[n] !== undefined && hp < was[n]!;
      const newlyHit = fightingWas && this.fighting && flags !== flagsWere && flag !== 0xff;
      if (!dropped && !newlyHit) continue;
      if (flag === 0xff && !dropped) continue;
      const s = u16(ram, FIGHTERS + (PARTY_SLOTS + n) * FIGHTER_BYTES + STATS_AT);
      learn(factOf(u16(ram, s + ENEMY_ID_AT), element));
    }
  }
}

/** Who knows what, per machine: the wide view registers its record so the companion's watch can send it on. */
const records = new WeakMap<object, () => Explored>();
export function shareKnowledge(machine: object, record: () => Explored): void {
  records.set(machine, record);
}
export function knowledgeOf(machine: object): Explored | null {
  const get = records.get(machine);
  return get ? get() : null;
}

/** The facts as an event field, and back. */
export const factsField = (facts: readonly number[]): string => facts.map((f) => f.toString(36)).join(",");
export function factsFrom(text: string | undefined): Set<number> {
  const out = new Set<number>();
  for (const f of (text ?? "").split(",")) if (/^[0-9a-z]+$/.test(f)) out.add(parseInt(f, 36));
  return out;
}
