// Might and Magic II: the spell book. Pure (no Node, no browser).
//
// - Which spells a member knows: 48 bits from +$56 of the party record (panels.ts, spellBits).
// - The spells' names: read from the player's own ROM at run time (text block $395: 96 names, the
//   sorcerer's 48 then the cleric's 48, by level). Nothing of the game's text is kept here.
// - Costs, when each may be cast, and where the unknown ones are sold: the public spell list
//   (dungeoncrawl-classics.com, MM2 spells database, written for the PC game), as numbers and
//   our own short words. No cost table was found in the ROM (a stride search for the gem costs
//   found none), so these are the PC figures.
// - The level needed: spell level N at character level 2N - 1 for a cleric or sorcerer, and
//   2N + 5 (levels 1 to 7 only) for a paladin or archer, as every row of the public list agrees.
// - Where the map bans Teleport, Etherealize or Surface: the public map list (places.ts, bansOf).

import { isSector } from "./places.ts";
import { textBlock } from "./foes.ts";

const BLOCK_SPELL_NAMES = 0x395;

/** When a spell may be cast: in a fight only, out of one only, or either. */
export type When = "fight" | "peace" | "any";
/** Where: outdoors only (the 20 sectors), indoors only, or anywhere. */
export type Where = "out" | "in" | "any";

export interface SpellRule {
  /** 0 to 47 in the class's list (the bit number), the level 1 to 9. */
  level: number;
  /** Spell points: a fixed number, or so many for each level of the caster ("lv"), or `fixed` plus one a foe ("foes"). */
  sp: number;
  per?: "lv" | "foes" | "bonus";
  gems: number;
  when: When;
  where: Where;
  /** Which of the map's bans applies (places.ts, bansOf). */
  ban?: "teleport" | "etherealize" | "surface";
  /** Where it is sold or found, in our own words (shown with "Where sold"). */
  sold: string;
}

const r = (
  level: number,
  sp: number | [number, "lv" | "foes" | "bonus"],
  gems: number,
  when: When,
  where: Where,
  sold: string,
  ban?: SpellRule["ban"],
): SpellRule => ({
  level,
  sp: typeof sp === "number" ? sp : sp[0],
  ...(typeof sp === "number" ? {} : { per: sp[1] }),
  gems,
  when,
  where,
  sold,
  ...(ban ? { ban } : {}),
});
const lv = (n: number): [number, "lv"] => [n, "lv"];

/** The sorcerer's 48, in the game's order (the ROM's list of names agrees with the public list's order). */
export const SORCERER: SpellRule[] = [
  r(1, 1, 0, "any", "any", "Middlegate mage guild (7,14), 10 gold"),
  r(1, 1, 0, "peace", "any", "known from the start or found"),
  r(1, lv(1), 1, "fight", "any", "Middlegate mage guild (7,14), 1000 gold"),
  r(1, 1, 0, "fight", "any", "known from the start or found"),
  r(1, 1, 0, "peace", "any", "known from the start or found"),
  r(1, 1, 0, "peace", "any", "known from the start or found"),
  r(1, 1, 0, "fight", "any", "Middlegate mage guild (7,14), 50 gold"),
  r(2, lv(2), 0, "peace", "out", "a reward from the wizard Nordon in Middlegate (10,2)"),
  r(2, 2, 0, "fight", "any", "not sold"),
  r(2, 2, 1, "fight", "any", "Middlegate mage guild (7,14), 100 gold"),
  r(2, 2, 0, "peace", "any", "not sold"),
  r(2, 2, 0, "peace", "any", "not sold"),
  r(2, 2, 1, "peace", "any", "found in Corak's Cave (Lloyd waits at 7,11)"),
  r(2, lv(1), 2, "any", "any", "Sandsobar mage guild (6,7), 400 gold"),
  r(3, lv(1), 2, "fight", "any", "Sandsobar mage guild (6,7), 200 gold"),
  r(3, 3, 0, "peace", "out", "not sold"),
  r(3, 3, 0, "fight", "any", "not sold"),
  r(3, lv(1), 2, "fight", "any", "Sandsobar mage guild (6,7), 1000 gold"),
  r(3, 3, 2, "fight", "any", "not sold"),
  r(3, lv(3), 2, "peace", "in", "Sandsobar, 7,4, 100 gold"),
  r(4, lv(1), 3, "fight", "any", "Sandsobar mage guild (6,7), 500 gold"),
  r(4, 4, 3, "fight", "any", "Tundara mage guild (14,13), 600 gold"),
  r(4, lv(1), 3, "fight", "any", "Tundara mage guild (14,13), 2000 gold"),
  r(4, 4, 0, "peace", "any", "not sold"),
  r(4, 4, 0, "fight", "any", "not sold"),
  r(4, 4, 3, "fight", "any", "not sold"),
  r(5, 5, 5, "fight", "any", "Tundara mage guild (14,13), 3000 gold"),
  r(5, 5, 5, "fight", "any", "found in sector C1 (1,8)"),
  r(5, lv(2), 5, "fight", "out", "Tundara mage guild (14,13), 3000 gold"),
  r(5, 5, 0, "peace", "any", "not sold"),
  r(5, 5, 0, "peace", "any", "not sold", "teleport"),
  r(6, 6, 6, "fight", "any", "Vulcania mage guild, 5000 gold"),
  r(6, 6, 6, "fight", "any", "not sold"),
  r(6, lv(2), 6, "fight", "any", "Vulcania mage guild, 5000 gold"),
  r(6, 6, 6, "peace", "any", "not sold"),
  r(6, lv(2), 6, "fight", "any", "Vulcania mage guild, 5000 gold"),
  r(7, lv(3), 7, "fight", "any", "found in sector A2 (15,11)"),
  r(7, 7, 100, "peace", "any", "Vulcania mage guild, 25000 gold"),
  r(7, 7, 7, "peace", "any", "not sold", "etherealize"),
  r(7, 7, 7, "fight", "any", "not sold"),
  r(8, lv(3), 8, "fight", "any", "not sold"),
  r(8, lv(3), 8, "fight", "any", "Atlantium mage guild, 50000 gold"),
  r(8, [8, "foes"], 8, "fight", "out", "Atlantium mage guild, 50000 gold"),
  r(8, 8, 8, "fight", "any", "not sold"),
  r(9, 10, 10, "fight", "any", "Atlantium mage guild, 100000 gold"),
  r(9, lv(3), 10, "fight", "any", "Atlantium mage guild, 100000 gold"),
  r(9, [10, "foes"], 20, "fight", "out", "found in sector D1 (5,6), on one day of the year only"),
  r(9, [50, "bonus"], 50, "peace", "any", "found in Gemmaker's Cave (3,3)"),
];

/** The cleric's 48 (also the paladin's), in the game's order. */
export const CLERIC: SpellRule[] = [
  r(1, 1, 0, "fight", "any", "Middlegate temple (7,7), 10 gold"),
  r(1, 1, 0, "any", "any", "Middlegate temple (7,7), 10 gold"),
  r(1, 1, 0, "fight", "any", "known from the start or found"),
  r(1, 1, 0, "any", "any", "known from the start or found"),
  r(1, 1, 0, "peace", "any", "known from the start or found"),
  r(1, lv(1), 1, "any", "any", "Middlegate temple (7,7), 1000 gold"),
  r(1, 1, 0, "fight", "any", "known from the start or found"),
  r(2, 2, 0, "any", "any", "not sold"),
  r(2, 2, 1, "fight", "any", "Sandsobar temple (6,11), 250 gold"),
  r(2, 2, 0, "peace", "out", "the old druid in sector C3 (1,9)"),
  r(2, 2, 0, "fight", "any", "not sold"),
  r(2, 2, 1, "any", "any", "Sandsobar temple (6,11), 300 gold"),
  r(2, 2, 0, "fight", "any", "not sold"),
  r(2, 2, 1, "fight", "any", "Sandsobar temple (6,11), 200 gold"),
  r(3, 3, 2, "fight", "any", "Tundara temple (11,13), 400 gold"),
  r(3, 3, 2, "peace", "any", "not sold"),
  r(3, 3, 0, "any", "any", "not sold"),
  r(3, 3, 0, "fight", "any", "not sold"),
  r(3, 3, 0, "peace", "any", "Tundara temple (11,13), 100 gold"),
  r(3, 3, 2, "peace", "out", "a man by the river in sector C2 (11,1), 50 gold"),
  r(4, 4, 3, "fight", "any", "not sold"),
  r(4, 4, 3, "peace", "out", "found in sector A1 (8,8)"),
  r(4, 4, 0, "any", "any", "not sold"),
  r(4, 4, 3, "peace", "any", "Tundara temple (11,13), 500 gold"),
  r(4, 4, 0, "peace", "any", "not sold", "surface"),
  r(4, 4, 3, "fight", "any", "Vulcania temple (11,8), 2000 gold"),
  r(5, 5, 5, "fight", "any", "found in sector A1 (1,14)"),
  r(5, 5, 5, "fight", "any", "not sold"),
  r(5, 5, 5, "fight", "any", "found in sector B4 (8,1)"),
  r(5, 5, 5, "fight", "any", "not sold"),
  r(5, 5, 5, "any", "any", "Vulcania temple (11,8), 3000 gold"),
  r(6, 6, 6, "peace", "out", "found in sector E4 (8,8)"),
  r(6, 6, 6, "peace", "any", "not sold"),
  r(6, 6, 6, "any", "any", "not sold"),
  r(6, 6, 6, "fight", "any", "found in sector A4 (1,1)"),
  r(6, 6, 6, "peace", "out", "found in sector A4 (8,8)"),
  r(7, 7, 7, "fight", "any", "found in sector E4 (14,1)"),
  r(7, 7, 7, "fight", "any", "Vulcania temple (11,8), 10000 gold"),
  r(7, 7, 7, "fight", "out", "not sold"),
  r(7, 7, 7, "any", "any", "not sold"),
  r(8, 8, 8, "fight", "any", "found in sector E1 (14,14)"),
  r(8, 8, 8, "peace", "out", "found in sector E1 (8,8)"),
  r(8, 8, 8, "fight", "any", "Atlantium temple (4,7), 20000 gold"),
  r(8, 8, 8, "peace", "any", "not sold"),
  r(9, 10, 20, "fight", "any", "the elder druid in Druid's Cave (15,14)"),
  r(9, 10, 10, "fight", "any", "found in sector C1 (5,5), facing south"),
  r(9, 10, 10, "peace", "any", "Atlantium temple (4,7), 50000 gold"),
  r(9, 10, 50, "peace", "any", "Atlantium temple (4,7), 100000 gold"),
];

/** Which list a class casts from, and the level it needs for spell level N. Null for a class that casts nothing. */
export function casterOf(job: number): { list: "sorcerer" | "cleric"; needs(level: number): number | null } | null {
  // 0 Knight, 1 Paladin, 2 Archer, 3 Cleric, 4 Sorcerer, 5 Robber, 6 Ninja, 7 Barbarian.
  if (job === 3) return { list: "cleric", needs: (n) => 2 * n - 1 };
  if (job === 4) return { list: "sorcerer", needs: (n) => 2 * n - 1 };
  if (job === 1) return { list: "cleric", needs: (n) => (n <= 7 ? 2 * n + 5 : null) };
  if (job === 2) return { list: "sorcerer", needs: (n) => (n <= 7 ? 2 * n + 5 : null) };
  return null;
}

/** The highest spell level a member of this class and level may cast (0 for none). */
export function highestLevel(job: number, level: number): number {
  const c = casterOf(job);
  if (!c) return 0;
  let best = 0;
  for (let n = 1; n <= 9; n++) {
    const need = c.needs(n);
    if (need !== null && level >= need) best = n;
  }
  return best;
}

/** A spell's cost in spell points at a caster's level, in words when it depends on the fight. */
export function spCost(rule: SpellRule, level: number): { points: number; text: string } {
  if (rule.per === "lv") return { points: rule.sp * level, text: String(rule.sp * level) };
  if (rule.per === "foes") return { points: rule.sp, text: `${rule.sp} + 1 a foe` };
  if (rule.per === "bonus") return { points: rule.sp, text: `${rule.sp} a point of bonus` };
  return { points: rule.sp, text: String(rule.sp) };
}

/** The setting "Spell book": off (as the original game), the spells known, or those and where the rest are sold. */
export type SpellLevel = "off" | "known" | "where";
export const SPELL_LEVELS: { value: SpellLevel; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "known", label: "Known" },
  { value: "where", label: "Where sold" },
];
export function spellLevel(text: string | null | undefined): SpellLevel {
  return text === "known" || text === "where" ? text : "off";
}

/** The names of the 96 spells from the ROM, sorcerer's then cleric's, or null for a ROM without them. */
export function spellNames(rom: Uint8Array): string[] | null {
  const names = textBlock(rom, BLOCK_SPELL_NAMES, 96);
  // The game shortens long names with a full stop or a slash; they are shown as the game has them.
  return names;
}

/** Where the party is, for "usable here". */
export interface Here {
  area: number;
  fighting: boolean;
  /** The map's bans (places.ts, bansOf). */
  bans: { teleport: boolean; etherealize: boolean; surface: boolean };
}

export interface SpellLine {
  /** 1 to 9, and the number within the level (as the game's Cast menu counts). */
  level: number;
  number: number;
  name: string;
  cost: string;
  gems: number;
  /** True when it may be cast here and now (setting aside spell points and gems). */
  usable: boolean;
  /** Why not, or when it may be cast, in a few words. */
  note: string;
  /** False when the caster's level is too low for it. */
  levelOk: boolean;
  /** True when the caster has the spell points and gems for it now. */
  afford: boolean;
}

export interface CasterView {
  name: string;
  /** Which of the two lists the member casts from. */
  list: "sorcerer" | "cleric";
  job: string;
  level: number;
  sp: number;
  spMax: number;
  gems: number;
  /** The highest spell level the member's level allows (0: none yet). */
  highest: number;
  /** The level at which the member's class casts its first spell. */
  first: number;
  known: SpellLine[];
  /** With "Where sold": the spells not known up to one level above what the member may cast now, and where each is sold or found. */
  unknown: { level: number; number: number; name: string; sold: string }[];
}

export interface SpellBookView {
  on: boolean;
  why: string;
  level: SpellLevel;
  casters: CasterView[];
}

/** The number of each spell within its level (1 to 7), from its place in the list of 48. */
export function numberInLevel(list: SpellRule[], i: number): number {
  let n = 0;
  for (let k = 0; k <= i; k++) if (list[k].level === list[i].level) n++;
  return n;
}

/** Why a spell cannot be cast here, or "" when it can. */
export function notHere(rule: SpellRule, here: Here | null): string {
  if (!here) return "";
  if (rule.when === "fight" && !here.fighting) return "only in a fight";
  if (rule.when === "peace" && here.fighting) return "not in a fight";
  const outdoor = isSector(here.area);
  if (rule.where === "out" && !outdoor) return "only outdoors";
  if (rule.where === "in" && outdoor) return "only indoors";
  if (rule.ban && here.bans[rule.ban]) return "this place forbids it";
  return "";
}

/**
 * The spell book: for each member who casts, the spells known with their cost at the member's
 * level and whether each may be cast here and now; with "Where sold", the ones not known that the
 * member's class casts and where each is sold or found.
 */
export function spellBookView(
  names: string[] | null,
  party: { name: string; job: string; jobNumber: number; level: number; sp: number; spMax: number; gems: number; spells: number[] }[],
  here: Here | null,
  level: SpellLevel,
): SpellBookView {
  if (level === "off")
    return { on: false, why: "The spell book is off, as in the original game (the Spell book setting).", level, casters: [] };
  const casters: CasterView[] = [];
  for (const m of party) {
    const c = casterOf(m.jobNumber);
    if (!c) continue;
    const list = c.list === "sorcerer" ? SORCERER : CLERIC;
    const offset = c.list === "sorcerer" ? 0 : 48;
    const highest = highestLevel(m.jobNumber, m.level);
    const nameOf = (i: number) => names?.[offset + i] ?? `Spell ${list[i].level}-${numberInLevel(list, i)}`;
    const known: SpellLine[] = [];
    for (const i of m.spells) {
      const rule = list[i];
      if (!rule) continue;
      const cost = spCost(rule, m.level);
      const levelOk = rule.level <= highest;
      const why = levelOk ? notHere(rule, here) : `needs level ${c.needs(rule.level) ?? "?"}`;
      const afford = m.sp >= cost.points && m.gems >= rule.gems;
      known.push({
        level: rule.level,
        number: numberInLevel(list, i),
        name: nameOf(i),
        cost: cost.text,
        gems: rule.gems,
        usable: levelOk && why === "",
        note:
          why ||
          (rule.when === "fight" ? "fight" : rule.when === "peace" ? "out of a fight" : "any time") +
            (rule.where === "out" ? ", outdoors" : rule.where === "in" ? ", indoors" : ""),
        levelOk,
        afford,
      });
    }
    const unknown =
      level === "where"
        ? list
            .map((rule, i) => ({ rule, i }))
            // Up to one level above what the member may cast now, so the list stays short.
            .filter(({ i, rule }) => !m.spells.includes(i) && c.needs(rule.level) !== null && rule.level <= Math.max(highest, 1) + 1)
            .map(({ rule, i }) => ({ level: rule.level, number: numberInLevel(list, i), name: nameOf(i), sold: rule.sold }))
        : [];
    casters.push({
      name: m.name,
      list: c.list,
      job: m.job,
      level: m.level,
      sp: m.sp,
      spMax: m.spMax,
      gems: m.gems,
      highest,
      first: c.needs(1) ?? 1,
      known,
      unknown,
    });
  }
  return { on: true, why: casters.length ? "" : "Nobody in the party casts spells.", level, casters };
}

/** What a spell does to a foe, as far as its name says so: damage of one kind, sleep, or harm to the undead. */
export type Effect = { kind: "element"; element: "Fire" | "Electricity" | "Acid" | "Cold" } | { kind: "sleep" } | { kind: "undead" };

/**
 * The spells whose names say what they do to a foe, by place in the class's list of 48 (the names
 * are the ROM's, text block $395; the test reads them from the ROM and checks each place). The
 * five kinds a foe's table record can resist are Fire, Electricity, Acid, Cold and Sleep (foes.ts).
 * Spells whose name does not say (Energy Blast, Super Shock, Disrupt, Implosion and the rest) are
 * left out: the Genesis ROM holds no spell descriptions to read them from.
 */
export const EFFECTS: { list: "sorcerer" | "cleric"; at: number; name: string; effect: Effect }[] = [
  { list: "sorcerer", at: 3, name: "Flame Arrow", effect: { kind: "element", element: "Fire" } },
  { list: "sorcerer", at: 6, name: "Sleep", effect: { kind: "sleep" } },
  { list: "sorcerer", at: 8, name: "Electric Arrow", effect: { kind: "element", element: "Electricity" } },
  { list: "sorcerer", at: 14, name: "Acid Stream", effect: { kind: "element", element: "Acid" } },
  { list: "sorcerer", at: 17, name: "Lightning Bolt", effect: { kind: "element", element: "Electricity" } },
  { list: "sorcerer", at: 20, name: "Cold Beam", effect: { kind: "element", element: "Cold" } },
  { list: "sorcerer", at: 22, name: "Fireball", effect: { kind: "element", element: "Fire" } },
  { list: "sorcerer", at: 33, name: "Fantas. Freeze", effect: { kind: "element", element: "Cold" } },
  { list: "sorcerer", at: 40, name: "Incinerate", effect: { kind: "element", element: "Fire" } },
  { list: "sorcerer", at: 41, name: "Mega Volts", effect: { kind: "element", element: "Electricity" } },
  { list: "sorcerer", at: 45, name: "Inferno", effect: { kind: "element", element: "Fire" } },
  { list: "cleric", at: 6, name: "Turn Undead", effect: { kind: "undead" } },
  { list: "cleric", at: 14, name: "Cold Ray", effect: { kind: "element", element: "Cold" } },
  { list: "cleric", at: 20, name: "Acid Spray", effect: { kind: "element", element: "Acid" } },
  { list: "cleric", at: 37, name: "Fiery Flail", effect: { kind: "element", element: "Fire" } },
  { list: "cleric", at: 45, name: "Holy Word", effect: { kind: "undead" } },
];

/** The foe facts a spell is weighed against (foes.ts, Foe). */
export interface Target {
  resists: string[];
  magic: number;
  undead: boolean;
}

/** How a spell fares against a foe: "suits", "resisted" (the foe's kind resists it), or "" when it has nothing to do with this foe. */
export function verdict(effect: Effect, foe: Target): "suits" | "resisted" | "" {
  if (effect.kind === "undead") return foe.undead ? "suits" : "";
  const kind = effect.kind === "sleep" ? "Sleep" : effect.element;
  return foe.resists.includes(kind) ? "resisted" : "suits";
}

/**
 * The lines of a foe card about the party's spells: which known fight spells suit this foe and
 * which it shrugs off, with who casts them. Only spells the caster's level allows and that may be
 * cast in a fight are named.
 */
export function suitLines(
  names: string[] | null,
  party: { name: string; jobNumber: number; level: number; sp: number; spells: number[] }[],
  foe: Target,
): string[] {
  const suits = new Map<string, string[]>();
  const resisted = new Map<string, string[]>();
  for (const m of party) {
    const c = casterOf(m.jobNumber);
    if (!c) continue;
    const list = c.list === "sorcerer" ? SORCERER : CLERIC;
    const highest = highestLevel(m.jobNumber, m.level);
    for (const e of EFFECTS) {
      if (e.list !== c.list || !m.spells.includes(e.at)) continue;
      const rule = list[e.at];
      if (!rule || rule.level > highest || rule.when === "peace") continue;
      const v = verdict(e.effect, foe);
      if (!v) continue;
      const spell = names?.[(c.list === "sorcerer" ? 0 : 48) + e.at] ?? e.name;
      const who = m.sp < spCost(rule, m.level).points ? `${m.name}, short of points` : m.name;
      const into = v === "suits" ? suits : resisted;
      into.set(spell, [...(into.get(spell) ?? []), who]);
    }
  }
  const words = (m: Map<string, string[]>) => [...m].map(([spell, who]) => `${spell} (${who.join(", ")})`).join("; ");
  const out: string[] = [];
  if (suits.size) out.push(`Spells that suit it: ${words(suits)}.${foe.magic ? ` It turns ${foe.magic}% of spells aside.` : ""}`);
  if (resisted.size) out.push(`Spells it resists: ${words(resisted)}.`);
  return out;
}
