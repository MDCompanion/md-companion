// What a technique, a skill, an item or a combination attack does, in our own plain words, and what it would do in
// the battle under way. Pure.
//
// The meaning of each effect and target number, and the sums, are the game's own code as the public
// disassembly names it (squidfeatures/ps4disasm, ps4.asm: AbilityEffectsOffs, AbilityRangeOffs and
// the damage routine). An attack gives ((R + 8) x attack / 64 + attack + 2 x power) x the target's
// weakness / 4 - its defence, between 1 and 999, where R is the sum of sixteen random numbers from 0
// to 7. Healing gives half of ((R + 8) x mental / 64 + mental + 2 x power).

import type { Ability } from "./romdata.ts";

/** Elements 1 to 14, as short words; 16 is the weapon's own. */
export const ELEMENTS = [
  "",
  "force",
  "energy",
  "fire",
  "gravity",
  "ice",
  "holy",
  "lightning",
  "holy word",
  "death blow",
  "life",
  "mind",
  "machine",
  "Efess",
  "destruction",
];
export const WEAPONS_OWN = 16;

const WHO = ["", "one enemy", "all enemies", "self", "one ally", "all allies", "one android", "all androids", "one ally", "all allies"];

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** What it does and to whom: "Fire damage, one enemy". `androids`: say which ones pass androids by (a party with one). */
export function abilityWords(a: Ability, androids = false): string {
  const who = `${WHO[a.target] ?? ""}${androids && (a.target === 4 || a.target === 5) ? " but androids" : ""}`;
  const to = who ? `, ${who}` : "";
  switch (a.effect) {
    case 1:
      return `${a.element === WEAPONS_OWN ? "Weapon" : capital(ELEMENTS[a.element] ?? "")} damage${to}`;
    case 2:
      return `May destroy ${a.element === 10 ? who.replace("enem", "living enem") : a.element === 12 ? who.replace(/enem(y|ies)/, (e) => (e === "enemy" ? "machine" : "machines")) : who}`;
    case 3:
      return `Lowers attack${to}`;
    case 4:
      return `Lowers defence${to}`;
    case 6:
      return `Slows${to}`;
    case 7:
      return `May stop ${who} from acting`;
    case 8:
      return `May seal techniques${to}`;
    case 9:
      return `Raises attack${to}`;
    case 10:
      return `Raises defence${to}`;
    case 11:
      return `Raises magic defence${to}`;
    case 12:
      return `Raises speed${to}`;
    case 13:
      return `Guards against ${ELEMENTS[a.power - 6] ?? "an element"}${to}`;
    case 14:
      return `Wakes sleepers${to}`;
    case 15:
      return `Restores TP${to}`;
    case 18:
      return `Heals${to}`;
    case 19:
      return `Cures poison${to}`;
    case 20:
      return `Cures paralysis${to}`;
    case 21:
      return `Revives${to}`;
    case 22:
      return `Revives with full HP${to}`;
    case 23:
      return `Revives and heals${to}`;
    case 25:
      return "Back to a town you have visited";
    case 26:
      return "Straight out of the dungeon";
    case 38:
      return `Raises aim${to}`;
    case 39:
      return `Undoes raised and lowered figures${to}`;
    default:
      return "";
  }
}

export const isDamage = (a: Ability): boolean => a.effect === 1;
export const isHealing = (a: Ability): boolean => a.effect === 18;
export const onFoes = (a: Ability): boolean => a.target === 1 || a.target === 2;

/** A range of results and the middle one. */
export interface Amount {
  low: number;
  middle: number;
  high: number;
}

const ROLLS = { low: 0, middle: 56, high: 112 };
const spread = (f: (roll: number) => number): Amount => ({ low: f(ROLLS.low), middle: f(ROLLS.middle), high: f(ROLLS.high) });

/** What an attack of this strength and power does to a target with this weakness (0 immune, 2 ordinary, 4 very weak) and defence. */
export const damage = (attack: number, power: number, weakness: number, defence: number): Amount =>
  spread((roll) => Math.min(999, Math.max(1, ((((((roll + 8) * attack) >> 6) + attack + 2 * power) * weakness) >> 2) - defence)));

/** Hit points a healer with this mental figure gives back. */
export const healing = (mental: number, power: number): Amount =>
  spread((roll) => Math.min(999, (((roll + 8) * mental) >> 6) + mental + 2 * power) >> 1);
