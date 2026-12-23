// The battle under way: every enemy with what the game never shows of it, what each member is set to
// do, and what the command under the cursor would do. Pure; reads only.
//
// Addresses are the public disassembly's (squidfeatures/ps4disasm, ps4.constants.asm), and the
// menu's were followed in a saved battle by pressing its buttons: $4106 counts the members whose
// command is in (the party slot now asked), $4108 says which list is open, $410A holds four bytes a
// member (1 attack, 2 technique, 3 skill, 4 item, 5 defence; its number; its target), and from $41A0 each
// list keeps its own cursor, one word a party slot.

import { s16, u16 } from "../shared/bytes.ts";
import { abilityWords, damage, ELEMENTS, healing, isDamage, isHealing, onFoes, type Amount } from "./abilities.ts";
import { partyOf, RECORD, RECORD_BYTES } from "./bot/read.ts";
import { letter, memberName } from "./panels.ts";
import { itemAt, itemName, skillAt, skillName, techAt, techName, titled, type Ability } from "./romdata.ts";
import { ATTACK_AT, ATTRIBUTE_AT, combosOf, DEFENCE_AT, itemWords, MAGIC_DEFENCE_AT, WORN_AT, type ComboLine } from "./sheets.ts";
import { ENEMY_ID_AT, factOf, strikesWith } from "./discovery.ts";

const ASKED = 0x4106;
const LIST_OPEN = 0x4108;
const ACTOR = 0x4142;
const COMMANDS = 0x410a;
const TECH_LIST = 0x412e;
const SKILL_LIST = 0x4142;
const ITEM_LIST = 0x4152;
const TOP_CURSOR = 0x41a0;
const ROW_CURSOR = 0x41a2;
const FOE_CURSOR = 0x41ac;
const TECH_CURSOR = 0x41ae;
const SKILL_CURSOR = 0x41ba;
const ITEM_CURSOR = 0x41c4;
const FIRST_STRIKE = 0xee45;
const VEHICLE = 0xf43c;
const ORDER = 0xefb0;
const FIGHTERS = 0x4400;
const FIGHTER_BYTES = 0x40;
const PARTY_SLOTS = 5;
const FOE_SLOTS = 4;
const STATS_AT = 0x06;
const PLACE_X = 0x0c;
const STATUS_AT = 0x16;
const ELEMENTS_AT = 0x30;
const EXP_AT = 0x60;
const MESETA_AT = 0x62;

/** The lists $4108 names. */
const LIST = { top: 2, row: 5, techs: 8, foe: 0x0c, ally: 0x0d, skills: 0x11, items: 0x17 };

/** The elements a member's attacks can have; the rest only mark what can destroy an enemy outright. */
const ATTACKING = [1, 2, 3, 4, 5, 6, 7, 13];

export interface FoeView {
  name: string;
  hp: number;
  hpMax: number;
  /**
   * How each element an attack can have hurts it, once the party has landed that element on this kind
   * of enemy: 0 not at all, 1 less, 2 as usual, 3 more, 4 much more; null while not yet found out.
   */
  elements: { element: string; level: number | null }[];
  attack: number;
  /** Conditions put on it, as short words. */
  conditions: string[];
  /** Its place in the round under way (1 first), while a round is fought. */
  turn?: number;
  /** True for the enemy under the cursor. */
  aimed?: boolean;
  /** What the command under the cursor does to it, once its element is known for this enemy. */
  hit?: Amount & { immune: boolean };
  /** The command under the cursor would hurt it, but how much is not known until its element has been tried here. */
  untried?: boolean;
}
export interface FighterView {
  id: number;
  name: string;
  hp: number;
  hpMax: number;
  tp: number;
  tpMax: number;
  down: boolean;
  conditions: string[];
  /** The command given, as one or two words. */
  command: string;
  /** True for the member the menu is asking now. */
  asked: boolean;
  turn?: number;
  /** Battle changes to its figures: "Attack +12". */
  changes: string[];
}
export interface BattleView {
  foes: FoeView[];
  party: FighterView[];
  /** The command under the cursor: whose, what, what it does, and the elements it strikes with. */
  choice?: { who: string; title: string; text: string; cost?: string; enough: boolean; strikes?: string[] };
  combos: ComboLine[];
  /** For winning: experience for each member standing, and meseta. */
  reward: { exp: number; meseta: number };
  /** While a round is fought: who acts now (a member with what they do, or an enemy). */
  acting?: { name: string; command: string; foe: boolean; id?: number; turn?: number };
  /** Which side acts alone in the first round, when one does. */
  first?: "party" | "foes";
  fighting: boolean;
}

const stats = (ram: Uint8Array, fighter: number): number => u16(ram, FIGHTERS + fighter * FIGHTER_BYTES + STATS_AT);

function conditions(status: number): string[] {
  return [status & 1 ? "Poison" : "", status & 2 ? "Held" : "", status & 0x28 ? "Asleep" : "", status & 0x10 ? "Sealed" : ""].filter(
    Boolean,
  );
}

/** How a fighter's attribute numbers (Ability.against, and a skill's source) read from its record. */
function figure(ram: Uint8Array, base: number, attribute: number): number {
  switch (attribute & 0x7f) {
    case 1:
      return ram[base + ATTRIBUTE_AT.strength]!;
    case 2:
      return ram[base + ATTRIBUTE_AT.mental]!;
    case 3:
      return ram[base + ATTRIBUTE_AT.agility]!;
    case 4:
      return ram[base + ATTRIBUTE_AT.dexterity]!;
    case 5:
      return u16(ram, base + ATTACK_AT);
    case 6:
      return u16(ram, base + DEFENCE_AT);
    case 7:
      return u16(ram, base + MAGIC_DEFENCE_AT);
    default:
      return 0;
  }
}
/** How an element hurts a fighter: 0 not at all, 1 less, 2 as usual, 3 more, 4 much more (two bytes an element: its own, and the battle's). */
const weakness = (ram: Uint8Array, base: number, element: number): number => ram[base + ELEMENTS_AT + (element - 1) * 2 + 1]!;

/** What an ability (or, with none, a plain attack) does to the enemy whose record is at `foe`. */
export function hits(rom: Uint8Array, ram: Uint8Array, member: number, foe: number, a: Ability | null, source: number): FoeView["hit"] {
  const elements = strikesWith(rom, ram, member, a);
  const weak = Math.max(...elements.map((e) => weakness(ram, foe, e)));
  const attack = figure(ram, member, a ? source : 5);
  return { ...damage(attack, a?.power ?? 0, weak, figure(ram, foe, a ? a.against : 6)), immune: weak === 0 };
}

interface Picked {
  title: string;
  text: string;
  cost?: string;
  enough: boolean;
  /** The ability itself, null for a plain attack, undefined for neither. */
  ability?: Ability | null;
  source: number;
}

/** What the cursor is on for party slot `slot`, read from whichever list is open. */
function picked(rom: Uint8Array, ram: Uint8Array, slot: number, base: number, guide: boolean): Picked | null {
  const list = u16(ram, LIST_OPEN) & 0xff;
  const at = (cursor: number) => u16(ram, cursor + slot * 2);
  const order = COMMANDS + slot * 4;
  const tech = (id: number): Picked | null => {
    if (!id || id > 40) return null;
    const a = techAt(rom, id);
    return {
      title: techName(rom, id),
      text: abilityWords(a),
      cost: `${a.cost} TP`,
      enough: u16(ram, base + 0x12) >= a.cost,
      ability: a,
      source: 2,
    };
  };
  const skill = (id: number, uses: number): Picked | null => {
    if (!id || id > 54) return null;
    const a = skillAt(rom, id);
    return { title: skillName(rom, id), text: abilityWords(a), cost: `${uses} left`, enough: uses > 0, ability: a, source: a.cost };
  };
  const item = (id: number): Picked | null => {
    if (!id || id > 160) return null;
    const it = itemAt(rom, id);
    const gear = it.kind >= 1 && it.kind <= 7;
    if (!it.use.effect)
      return {
        title: itemName(rom, id),
        text: gear ? "Nothing happens if it is used" : itemWords(it, id, false, guide),
        enough: true,
        source: 0,
      };
    return { title: itemName(rom, id), text: gear ? abilityWords(it.use) : itemWords(it, id, false, guide), enough: true, source: 0 };
  };
  const attack: Picked = { title: "Attack", text: "", enough: true, ability: null, source: 5 };
  if (list === LIST.row) {
    const row = at(ROW_CURSOR);
    if (row === 0) return attack;
    return (
      [
        null,
        { title: "Techniques", text: "They cost TP.", enough: true, source: 0 },
        { title: "Skills", text: "Each has a set number of uses. An inn fills them up.", enough: true, source: 0 },
        { title: "Items", text: "Use something from the bag, or a worn piece that has a power.", enough: true, source: 0 },
        { title: "Defend", text: "Takes less damage this round.", enough: true, source: 0 },
      ][row] ?? null
    );
  }
  if (list === LIST.techs) return tech(ram[TECH_LIST + at(TECH_CURSOR)]! & 0x7f);
  if (list === LIST.skills) {
    const n = SKILL_LIST + at(SKILL_CURSOR) * 2;
    return skill(ram[n]!, ram[n + 1]!);
  }
  if (list === LIST.items) return item(ram[ITEM_LIST + at(ITEM_CURSOR)]!);
  if (list === LIST.foe || list === LIST.ally) {
    const kind = ram[order]!;
    const id = ram[order + 1]!;
    if (kind === 1) return attack;
    if (kind === 2) return tech(id);
    if (kind === 3) {
      const i = Array.from(ram.subarray(base + 0x62, base + 0x6a)).indexOf(id);
      return skill(id, i < 0 ? 0 : ram[base + 0x6a + i * 2]!);
    }
    if (kind === 4) return item(id);
  }
  return null;
}

/** The five places on the game's picture, left to right, as party slots. */
const ON_SCREEN = [3, 1, 0, 2, 4];

/**
 * The battle's view. `known` says which facts the player has found out (discovery.ts: an element
 * tried on a kind of enemy); with none given nothing is known. `scale` is the Battle rewards tweak in
 * use (1 for the original's).
 */
export function battleOf(
  rom: Uint8Array,
  ram: Uint8Array,
  known: (fact: number) => boolean = () => false,
  scale = 1,
  guide = true,
): BattleView {
  const ids = partyOf(ram);
  const asked = u16(ram, ASKED);
  const list = u16(ram, LIST_OPEN) & 0xff;
  // After a round the slot stays at 5 while the next round's menu is open.
  const fighting = asked >= PARTY_SLOTS && list !== LIST.top;
  const choosing = !fighting && list !== LIST.top && asked < ids.length;
  const order: number[] = [];
  if (fighting) for (let i = 0; i < 9 && u16(ram, ORDER + i * 4); i++) order.push(u16(ram, ORDER + i * 4) - 1);
  const turnOf = (fighter: number) => (order.includes(fighter) ? { turn: order.indexOf(fighter) + 1 } : {});

  const me = choosing ? RECORD + ids[asked]! * RECORD_BYTES : 0;
  const pick = choosing ? picked(rom, ram, asked, me, guide) : null;
  // Forecasts only where they were checked against the running game: plain attacks and techniques
  // (damage and healing). Skills and items get their words but no number.
  const checked = pick && (pick.ability === null || pick.source === 2);
  const hurts = checked && (pick.ability === null || (pick.ability && isDamage(pick.ability) && onFoes(pick.ability)));
  const blocks = (a: Ability | null | undefined) => a && onFoes(a) && !isDamage(a);

  const foes: (FoeView & { x: number })[] = [];
  let exp = 0;
  let meseta = 0;
  for (let n = 0; n < FOE_SLOTS; n++) {
    const fighter = FIGHTERS + (PARTY_SLOTS + n) * FIGHTER_BYTES;
    const s = stats(ram, PARTY_SLOTS + n);
    // A beaten enemy's fighter is emptied but still points at its record, which counts for the reward.
    if (s < 0x4200 || s >= 0x4400) continue;
    exp += u16(ram, s + EXP_AT);
    meseta += u16(ram, s + MESETA_AT);
    if (!u16(ram, fighter)) continue;
    let name = "";
    for (let i = 0; i < 12 && ram[s + i] !== 0xff && ram[s + i] !== 0xfe; i++) name += letter(ram[s + i]!);
    const level = (e: number) => weakness(ram, s, e);
    const kind = u16(ram, s + ENEMY_ID_AT);
    const knows = (e: number) => known(factOf(kind, e));
    const aimed = choosing && list === LIST.foe && u16(ram, FOE_CURSOR) === n;
    // The forecast uses the enemy's real weakness, so it is given only once every element of the command is known here.
    const tried = hurts && strikesWith(rom, ram, me, pick!.ability ?? null).every(knows);
    const immune = blocks(pick?.ability) && knows(pick!.ability!.element) && level(pick!.ability!.element) === 0;
    foes.push({
      x: s16(ram, fighter + PLACE_X),
      name: titled(name.trim()) || `Enemy ${foes.length + 1}`,
      hp: Math.max(0, s16(ram, s + 0x0e)),
      hpMax: u16(ram, s + 0x10),
      elements: ATTACKING.map((e) => ({ element: ELEMENTS[e]!, level: knows(e) ? level(e) : null })),
      attack: u16(ram, s + ATTACK_AT),
      conditions: conditions(ram[s + STATUS_AT]!),
      ...turnOf(PARTY_SLOTS + n),
      ...(aimed ? { aimed } : {}),
      ...(tried ? { hit: hits(rom, ram, me, s, pick!.ability ?? null, pick!.source) } : hurts ? { untried: true } : {}),
      ...(immune ? { hit: { low: 0, middle: 0, high: 0, immune: true } } : {}),
    });
  }
  foes.sort((a, b) => a.x - b.x);

  let standing = 0;
  const party = ON_SCREEN.filter((slot) => slot < ids.length).map((slot): FighterView => {
    const id = ids[slot]!;
    const base = RECORD + id * RECORD_BYTES;
    const status = ram[base + STATUS_AT]!;
    const down = u16(ram, base + 0x0e) === 0 || (status & 0x44) !== 0;
    if (!down) standing++;
    const given = fighting || (asked < PARTY_SLOTS && slot < asked) ? commandOf(rom, ram, slot) : "";
    const changes = [
      ["Strength", ATTRIBUTE_AT.strength, 1],
      ["Mental", ATTRIBUTE_AT.mental, 1],
      ["Speed", ATTRIBUTE_AT.agility, 1],
      ["Aim", ATTRIBUTE_AT.dexterity, 1],
      ["Attack", ATTACK_AT, 2],
      ["Defence", DEFENCE_AT, 2],
      ["Magic def.", MAGIC_DEFENCE_AT, 2],
    ] as const;
    return {
      id,
      name: titled(memberName(ram, id)),
      hp: s16(ram, base + 0x0e) < 0 ? 0 : u16(ram, base + 0x0e),
      hpMax: u16(ram, base + 0x10),
      tp: u16(ram, base + 0x12),
      tpMax: u16(ram, base + 0x14),
      down,
      conditions: conditions(status),
      command: down ? "" : given,
      asked: choosing && slot === asked,
      ...turnOf(slot),
      changes: changes.flatMap(([label, at, size]) => {
        const now = size === 1 ? ram[base + at]! : u16(ram, base + at);
        const usual = size === 1 ? ram[base + at - 1]! : u16(ram, base + at - 2);
        return usual && now !== usual ? [`${label} ${now > usual ? "+" : "-"}${Math.abs(now - usual)}`] : [];
      }),
    };
  });

  const each = Math.floor(Math.floor((u16(ram, VEHICLE) ? exp >> 1 : exp) * scale) / Math.max(1, standing));
  let choice: BattleView["choice"];
  if (pick) {
    let text = pick.text;
    const heal = checked && pick.ability && isHealing(pick.ability) && pick.ability.power;
    if (heal) text = text.replace("Heals", `Heals about ${healing(figure(ram, me, 2), pick.ability!.power).middle} HP`);
    if (pick.ability === null) {
      const worn = ram[me + WORN_AT] ? itemAt(rom, ram[me + WORN_AT]!) : null;
      text = worn && (worn.kind === 2 || worn.kind === 4) ? "Weapon damage, all enemies" : "Weapon damage, one enemy";
    }
    choice = {
      who: titled(memberName(ram, ids[asked]!)),
      title: pick.title,
      text,
      ...(pick.cost ? { cost: pick.cost } : {}),
      enough: pick.enough,
      ...(hurts ? { strikes: [...new Set(strikesWith(rom, ram, me, pick.ability ?? null))].map((e) => ELEMENTS[e]!) } : {}),
    };
  } else if (!fighting && list === LIST.top && u16(ram, TOP_CURSOR) === 2) {
    choice = { who: "", title: "Run", text: "Try to get away. It can fail, and the enemies then act first.", enough: true };
  }
  // The fighter acting now ($4142: 1 to 5 the party's places, 6 to 9 the enemies').
  let acting: BattleView["acting"];
  const actor = fighting ? u16(ram, ACTOR) : 0;
  if (actor >= 1 && actor <= PARTY_SLOTS && actor - 1 < ids.length) {
    const id = ids[actor - 1]!;
    acting = { name: titled(memberName(ram, id)), command: commandOf(rom, ram, actor - 1), foe: false, id, ...turnOf(actor - 1) };
  } else if (actor > PARTY_SLOTS && actor <= PARTY_SLOTS + FOE_SLOTS) {
    const s = stats(ram, actor - 1);
    let name = "";
    for (let i = 0; s >= 0x4200 && s < 0x4400 && i < 12 && ram[s + i] !== 0xff && ram[s + i] !== 0xfe; i++) name += letter(ram[s + i]!);
    if (name.trim()) acting = { name: titled(name.trim()), command: "", foe: true, ...turnOf(actor - 1) };
  }
  return {
    foes: foes.map(({ x: _, ...foe }) => foe),
    ...(acting ? { acting } : {}),
    party,
    ...(choice ? { choice } : {}),
    combos: combosOf(rom, ram),
    reward: {
      exp: each,
      meseta: Math.floor(meseta * scale),
    },
    ...(ram[FIRST_STRIKE] === 1 ? { first: "party" as const } : ram[FIRST_STRIKE]! > 1 ? { first: "foes" as const } : {}),
    fighting,
  };
}

function commandOf(rom: Uint8Array, ram: Uint8Array, slot: number): string {
  const kind = ram[COMMANDS + slot * 4]!;
  const id = ram[COMMANDS + slot * 4 + 1]!;
  if (kind === 1) return "Attack";
  if (kind === 2) return id && id <= 40 ? techName(rom, id) : "Technique";
  if (kind === 3) return id && id <= 54 ? skillName(rom, id) : "Skill";
  if (kind === 4) return id && id <= 160 ? itemName(rom, id) : "Item";
  return kind === 5 ? "Defend" : "";
}
