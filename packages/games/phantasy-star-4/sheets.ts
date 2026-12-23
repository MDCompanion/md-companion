// Each member's whole sheet and the party's bag, from one work-RAM snapshot and the player's own
// cartridge. Pure; reads only. Offsets in a member's record are the public disassembly's
// (squidfeatures/ps4disasm, ps4.constants.asm): the battle figures behind each attribute, the four
// worn items at +$4C, sixteen technique numbers at +$52, eight skill numbers at +$62 and their
// uses left and in all from +$6A.

import { u16, u32 } from "../shared/bytes.ts";
import { abilityWords, ELEMENTS, healing, isHealing } from "./abilities.ts";
import { partyOf, RECORD, RECORD_BYTES } from "./bot/read.ts";
import { partyView, type MemberView, type NextLevel } from "./panels.ts";
import { figures } from "./shop.ts";
import {
  comboAt,
  comboNeeds,
  IS_SKILL,
  itemAt,
  itemName,
  lessonsOf,
  skillAt,
  skillName,
  techAt,
  techName,
  titled,
  type Ability,
  type ItemData,
} from "./romdata.ts";

export const PROFESSION_AT = 0x06;
/** The four attributes in play: what was trained, what is worn and what a battle has changed, together. */
export const ATTRIBUTE_AT = { strength: 0x1a, mental: 0x1d, agility: 0x20, dexterity: 0x23 };
export const ATTACK_AT = 0x26;
export const DEFENCE_AT = 0x2a;
export const MAGIC_DEFENCE_AT = 0x2e;
export const WORN_AT = 0x4c;
export const TECHS_AT = 0x52;
export const SKILLS_AT = 0x62;
export const USES_AT = 0x6a;
export const BAG = 0xf410;
export const BAG_SIZE = 40;
export const MESETA = 0xf438;
const ANDROID = 5;

const PROFESSIONS = ["Hunter", "Scholar", "Wizard", "Motavian", "Numan", "Android", "Priest", "Esper"];

export interface AbilityLine {
  name: string;
  text: string;
  /** Technique points it costs (a technique). */
  cost?: number;
  /** Uses left and in all (a skill). */
  uses?: [number, number];
  /** False when it cannot be paid for now. */
  enough: boolean;
  /** Bit 0: in battle, bit 1: outside it. */
  where: number;
}
export interface WornLine {
  slot: string;
  name: string;
  text: string;
}
export interface MemberSheet extends MemberView {
  id: number;
  job: string;
  strength: number;
  mental: number;
  agility: number;
  dexterity: number;
  attack: number;
  defence: number;
  magic: number;
  worn: WornLine[];
  techs: AbilityLine[];
  skills: AbilityLine[];
  /** The next things learnt, soonest first. */
  learns: { level: number; name: string; skill: boolean }[];
}

/** An item's use and gear figures in plain words. */
export function itemWords(item: ItemData, id = 0, androids = false, guide = true): string {
  const signed = (n: number) => (n < 0 ? `-${-n}` : `+${n}`);
  if (item.kind >= 1 && item.kind <= 7) {
    const names = ["Strength", "Mental", "Agility", "Dexterity", "Attack", "Defence", "Magic defence"];
    const parts = names.flatMap((n, i) => (item.bonuses[i] ? [`${n} ${signed(item.bonuses[i]!)}`] : []));
    if (item.kind <= 4 && item.element > 1) parts.push(ELEMENTS[item.element] ?? "");
    if (item.kind === 2 || item.kind === 4) parts.push("hits all");
    if (item.kind === 3 || item.kind === 4) parts.push("two hands");
    const use = item.use.effect ? abilityWords(item.use) : "";
    return [parts.filter(Boolean).join(", "), use && `Used in battle: ${use.charAt(0).toLowerCase()}${use.slice(1)}`]
      .filter(Boolean)
      .join(". ");
  }
  if (KEY_WORDS[id]) return guide || id === 144 || id >= 150 ? KEY_WORDS[id]! : "";
  const text = abilityWords(item.use, androids);
  return isHealing(item.use) ? text.replace("Heals", `Heals ${item.use.power * 2} HP`) : text;
}
/** What the story's and the guild's things are for, in our own words; their records say nothing of it. */
const KEY_WORDS: Record<number, string> = {
  140: "",
  141: "Turns stone back to life: for Zema",
  142: "Burns the trees round Garuberk Tower",
  143: "Shows where Rykros is",
  144: "Revives one android with full HP",
  145: "Brings Rocky the dog home (guild job)",
  146: "Penguin food",
  147: "Cures the sick student (guild job)",
  150: "Drives over sand",
  151: "Breaks through ice",
  152: "Crosses water",
};

function worn(rom: Uint8Array, ram: Uint8Array, base: number): WornLine[] {
  const slots = ["Right hand", "Left hand", "Head", "Body"];
  const ids = Array.from(ram.subarray(base + WORN_AT, base + WORN_AT + 4));
  const both = ids[0] ? [3, 4].includes(itemAt(rom, ids[0]).kind) : false;
  return slots.flatMap((slot, i) => {
    if (i === 1 && both && !ids[1]) return [];
    const id = ids[i]!;
    return [
      { slot: i === 0 && both ? "Both hands" : slot, name: id ? itemName(rom, id) : "", text: id ? itemWords(itemAt(rom, id), id) : "" },
    ];
  });
}

/** A healing ability's words with the amount this healer gives. */
function words(a: Ability, mental: number, androids: boolean): string {
  const text = abilityWords(a, androids);
  return isHealing(a) && a.power ? text.replace("Heals", `Heals about ${healing(mental, a.power).middle} HP`) : text;
}

function techLines(rom: Uint8Array, ram: Uint8Array, base: number, tp: number, androids: boolean): AbilityLine[] {
  return Array.from(ram.subarray(base + TECHS_AT, base + TECHS_AT + 16))
    .filter((id) => id > 0 && id <= 40)
    .map((id) => {
      const a = techAt(rom, id);
      return {
        name: techName(rom, id),
        text: words(a, ram[base + ATTRIBUTE_AT.mental]!, androids),
        cost: a.cost,
        enough: tp >= a.cost,
        where: a.where,
      };
    });
}
function skillLines(rom: Uint8Array, ram: Uint8Array, base: number, androids: boolean): AbilityLine[] {
  const out: AbilityLine[] = [];
  for (let i = 0; i < 8; i++) {
    const id = ram[base + SKILLS_AT + i]!;
    if (!id || id > 54) continue;
    const a = skillAt(rom, id);
    const uses: [number, number] = [ram[base + USES_AT + i * 2]!, ram[base + USES_AT + i * 2 + 1]!];
    // Medical Power and Recover heal by the figure their own record names.
    const own = a.cost === 1 ? ATTRIBUTE_AT.strength : ATTRIBUTE_AT.mental;
    out.push({ name: skillName(rom, id), text: words(a, ram[base + own]!, androids), uses, enough: uses[0] > 0, where: a.where });
  }
  return out;
}

/** The party's sheets, in party order. */
export function sheetsOf(rom: Uint8Array, ram: Uint8Array, next: NextLevel | null): MemberSheet[] {
  const ids = partyOf(ram);
  const androids = ids.some((id) => isAndroid(ram, id));
  return partyView(ram, next).map((m, i) => {
    const id = ids[i]!;
    const base = RECORD + id * RECORD_BYTES;
    const lessons = lessonsOf(rom, id).filter((l) => l.level > m.level);
    // Worked out here: the game's own copies are empty or old until a menu or battle fills them.
    const [strength, mental, agility, dexterity, attack, defence, magic] = figures(
      rom,
      ram,
      base,
      Array.from(ram.subarray(base + WORN_AT, base + WORN_AT + 4)),
    ) as [number, number, number, number, number, number, number];
    return {
      ...m,
      id,
      job: PROFESSIONS[u16(ram, base + PROFESSION_AT)] ?? "",
      strength,
      mental,
      agility,
      dexterity,
      attack,
      defence,
      magic,
      worn: worn(rom, ram, base),
      techs: techLines(rom, ram, base, m.tp, androids),
      skills: skillLines(rom, ram, base, androids),
      learns: lessons.slice(0, 2).map((l) => ({
        level: l.level,
        name: l.learns & IS_SKILL ? skillName(rom, l.learns & 127) : techName(rom, l.learns),
        skill: (l.learns & IS_SKILL) !== 0,
      })),
    };
  });
}
export const isAndroid = (ram: Uint8Array, id: number): boolean => u16(ram, RECORD + id * RECORD_BYTES + PROFESSION_AT) === ANDROID;

export type BagGroup = "use" | "gear" | "key";
export interface BagLine {
  id: number;
  name: string;
  count: number;
  text: string;
  group: BagGroup;
  /** Gear: the members of the party, in party order, who can wear it. */
  wearers?: number[];
  /** What a shop pays for one; 0 when none buys it. */
  sells: number;
}
export interface BagView {
  meseta: number;
  used: number;
  size: number;
  lines: BagLine[];
}

/** The bag, like things together, in the order they lie in it. */
export function bagOf(rom: Uint8Array, ram: Uint8Array, guide = true): BagView {
  const party = partyOf(ram);
  const androids = party.some((id) => isAndroid(ram, id));
  const counts = new Map<number, number>();
  let used = 0;
  for (const id of ram.subarray(BAG, BAG + BAG_SIZE)) {
    if (!id || id > 160) continue;
    used++;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const lines = [...counts].map(([id, count]): BagLine => {
    const item = itemAt(rom, id);
    const gear = item.kind >= 1 && item.kind <= 7;
    return {
      id,
      name: itemName(rom, id),
      count,
      text: itemWords(item, id, androids, guide),
      group: gear ? "gear" : item.kind >= 9 ? "key" : "use",
      ...(gear ? { wearers: party.filter((m) => (item.wearers >> m) & 1) } : {}),
      sells: item.kind === 9 ? 0 : item.price >>> 1,
    };
  });
  return { meseta: u32(ram, MESETA), used, size: BAG_SIZE, lines };
}

export interface ComboLine {
  name: string;
  text: string;
  /** True when the members can do it with what they have left. */
  ready: boolean;
  /** One way to do it: who uses what, in order. A part nobody knows yet has no `who`. */
  parts: { who: string; id: number; with: string; later?: string }[];
  ordered: boolean;
}

interface Knows {
  id: number;
  name: string;
  /** Everything known, and what of it can be paid for now. */
  known: Set<number>;
  now: Set<number>;
}

/** One member to each part of a way, or null when there are not enough; `can` says what each may use. */
function cast(way: readonly number[], members: readonly Knows[], can: (m: Knows) => Set<number>): Knows[] | null {
  const taken: Knows[] = [];
  const place = (i: number): boolean => {
    if (i === way.length) return true;
    for (const m of members) {
      if (taken.includes(m) || !can(m).has(way[i]!)) continue;
      taken.push(m);
      if (place(i + 1)) return true;
      taken.pop();
    }
    return false;
  };
  return place(0) ? taken : null;
}

/**
 * The combination attacks for this party: those it can do now, then those it knows, then the rest
 * with what is missing.
 */
export function combosOf(rom: Uint8Array, ram: Uint8Array): ComboLine[] {
  const members: Knows[] = partyOf(ram).map((id) => {
    const base = RECORD + id * RECORD_BYTES;
    const status = ram[base + 0x16]!;
    const able = u16(ram, base + 0x0e) > 0 && !(status & 0x6e);
    const tp = u16(ram, base + 0x12);
    const known = new Set<number>();
    const now = new Set<number>();
    for (const t of ram.subarray(base + TECHS_AT, base + TECHS_AT + 16)) {
      if (!t) continue;
      known.add(t);
      if (able && !(status & 0x10) && tp >= techAt(rom, t).cost) now.add(t);
    }
    for (let i = 0; i < 8; i++) {
      const s = ram[base + SKILLS_AT + i]!;
      if (!s) continue;
      known.add(s | IS_SKILL);
      if (able && ram[base + USES_AT + i * 2]! > 0) now.add(s | IS_SKILL);
    }
    return { id, name: titled(partyName(ram, id)), known, now };
  });
  const name = (n: number) => (n & IS_SKILL ? skillName(rom, n & 127) : techName(rom, n));
  const rank = (c: ComboLine) => (c.ready ? 0 : c.parts.every((p) => p.who) ? 1 : 2 + c.parts.filter((p) => !p.who).length);
  return comboNeeds(rom)
    .map((need, i): ComboLine => {
      // The strongest way is listed last.
      const ways = [...need.ways].reverse();
      const ready = ways.map((w) => [w, cast(w, members, (m) => m.now)] as const).find(([, c]) => c);
      const known = ready ?? ways.map((w) => [w, cast(w, members, (m) => m.known)] as const).find(([, c]) => c);
      const [way, who] = known ?? nearest(need.ways, members);
      return {
        name: COMBO_NAMES[i] ?? "",
        text: abilityWords(comboAt(rom, i + 1)),
        ready: !!ready,
        ordered: need.ordered,
        parts: way.map((n, k) => {
          const m = who?.[k];
          return { who: m?.name ?? "", id: m?.id ?? -1, with: name(n), ...(m ? {} : learner(rom, ram, members, n)) };
        }),
      };
    })
    .sort((a, b) => rank(a) - rank(b));
}

const partyName = (ram: Uint8Array, id: number): string => partyView(ram)[partyOf(ram).indexOf(id)]?.name ?? "";

/** The way with the most parts somebody knows, each given to the first who does. */
function nearest(ways: readonly number[][], members: readonly Knows[]): [number[], (Knows | undefined)[]] {
  let best: [number[], (Knows | undefined)[]] = [ways[0] ?? [], []];
  let most = -1;
  for (const way of ways) {
    const taken: (Knows | undefined)[] = [];
    for (const n of way) taken.push(members.find((m) => !taken.includes(m) && m.known.has(n)));
    const count = taken.filter(Boolean).length;
    if (count > most) {
      most = count;
      best = [way, taken];
    }
  }
  return best;
}

/** Who of the party learns it, and at what level. */
function learner(rom: Uint8Array, ram: Uint8Array, members: readonly Knows[], n: number): { later?: string } {
  for (const m of members) {
    const lesson = lessonsOf(rom, m.id).find((l) => l.learns === n);
    if (lesson && lesson.level > u16(ram, RECORD + m.id * RECORD_BYTES + 8)) return { later: `${m.name} at level ${lesson.level}` };
  }
  return {};
}

/** The combination attacks' whole names, in the cartridge's order (its own are cut to ten letters). */
const COMBO_NAMES = [
  "Paladin Blow",
  "Firestorm",
  "Blizzard",
  "Conduct Thunder",
  "Grand Cross",
  "Silent Wave",
  "Shooting Star",
  "Tri-blaster",
  "Holocaust",
  "Black Hole",
  "Circuit Breaker",
  "Purify Light",
  "Lethal Image",
  "Destruction",
];
