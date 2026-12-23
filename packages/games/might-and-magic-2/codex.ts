// Might and Magic II's codex: one place to browse and search the reference data the
// other panels already read: foes, items, spells, skills and towns. Pure (no Node, no browser).
// Nothing here is new data: the foe, item and spell names come out of the player's own ROM at run
// time (foes.ts, spells.ts), the figures from the readers the bestiary, the item compare and the
// spell book already use, and the skills and towns from places.ts.
//
// The codex never shows more than the setting that already governs each kind of entry:
// - Foes: Foe details (Off hides the section, Seen the kinds met, Full every kind).
// - Items: Item compare (Off hides the section; On shows what the compare can be asked about:
//   what the party wears or carries, and the blacksmith's lists on the town board). Items have no
//   record of "seen"; the setting is on or off.
// - Spells: Spell book (Off hides the section, Known the spells a member knows, Where sold also the
//   ones the spell book lists as not known yet, and where each is sold). Spells have no record of
//   "seen" either.
// - Skills: the skills check's own rule (a skill the world asks for, or one a member holds); where
//   a skill is taught follows Place notes (Hints or Full), as it does there.
// - Towns: Place notes (Off hides the section; Seen the towns the party has been in and the
//   services it stood next to; Hints and Full every town, as the town board does).
//
// The setting "Codex" is Off (the original game) unless asked for: Off, the codex has no view at all.

import { placeName } from "./places.ts";
import type { NotesLevel } from "./places.ts";
import { WORLD_SKILLS } from "./places.ts";
import type { BestiaryView, GearView, Tables } from "./foes.ts";
import { gearView } from "./foes.ts";
import type { MemberView } from "./panels.ts";
import { CLERIC, SORCERER, casterOf, numberInLevel, spCost } from "./spells.ts";
import type { SpellBookView, SpellLevel, SpellRule } from "./spells.ts";
import { townView } from "./town.ts";
import type { TownView } from "./town.ts";

export type CodexSection = "foes" | "items" | "spells" | "skills" | "towns";
export const CODEX_SECTIONS: { value: CodexSection; label: string }[] = [
  { value: "foes", label: "Foes" },
  { value: "items", label: "Items" },
  { value: "spells", label: "Spells" },
  { value: "skills", label: "Skills" },
  { value: "towns", label: "Towns" },
];
export function codexSection(text: unknown): CodexSection {
  return CODEX_SECTIONS.some((s) => s.value === text) ? (text as CodexSection) : "foes";
}

/** The setting "Codex": off (the original game: no codex anywhere) or on. */
export const codexOn = (value: unknown): boolean => value === true || value === "on";

/** What the player has asked of the codex: the section, the words in a name, and the entry opened (-1 for none). */
export interface CodexAsk {
  on: boolean;
  section: CodexSection;
  query: string;
  entry: number;
}

export interface CodexEntry {
  /** The entry's number in its section: a foe's or an item's number, a spell's place in the 96 (the sorcerer's 48 then the cleric's), a skill's number, a town's area. */
  id: number;
  name: string;
  /** A few words under the name. */
  note: string;
}

export interface CodexDetail {
  id: number;
  title: string;
  lines: string[];
}

export interface CodexTab {
  value: CodexSection;
  label: string;
  /** Entries the setting lets the codex show (before a search); 0 when hidden. */
  count: number;
}

export interface CodexView {
  /** False when the setting is off: the codex then has nothing to draw. */
  on: boolean;
  section: CodexSection;
  query: string;
  tabs: CodexTab[];
  /** Why the section shows nothing (a setting that hides it), or "". */
  hidden: string;
  /** Entries the setting lets the codex show in this section, before the search. */
  total: number;
  /** The entries whose name holds the words searched for, in any letter case. */
  entries: CodexEntry[];
  detail: CodexDetail | null;
  /** A line for an empty list that is not hidden: nothing met, nothing found. */
  empty: string;
}

export const CODEX_OFF: CodexView = {
  on: false,
  section: "foes",
  query: "",
  tabs: [],
  hidden: "",
  total: 0,
  entries: [],
  detail: null,
  empty: "",
};

/** What the codex reads from the rest of the companion. */
export interface CodexSources {
  tables: Tables | null;
  spellNames: string[] | null;
  party: MemberView[];
  bestiary: BestiaryView;
  /** The spell book's own view at the Spell book setting. */
  book: SpellBookView;
  spellLevel: SpellLevel;
  compare: boolean;
  town: TownView;
  notes: NotesLevel;
  visited(area: number): boolean;
  near(area: number, x: number, y: number): boolean;
}

interface Section {
  hidden: string;
  entries: CodexEntry[];
  empty: string;
  detail(id: number): CodexDetail | null;
}

const byName = (a: CodexEntry, b: CodexEntry) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.id - b.id;

function foes(src: CodexSources): Section {
  const b = src.bestiary;
  if (!b.on) return { hidden: b.why.replace(/\.$/, "") + " (the Foe details setting).", entries: [], empty: "", detail: () => null };
  const entries = b.cards
    .map((c) => ({ id: c.kind, name: c.name, note: c.fights ? `met in ${c.fights} ${c.fights === 1 ? "fight" : "fights"}` : "not met" }))
    .sort(byName);
  return {
    hidden: "",
    entries,
    empty: "No foe met yet. The Foe details setting can show every kind.",
    detail(id) {
      const c = b.cards.find((k) => k.kind === id);
      if (!c) return null;
      const lines = [...c.lines];
      lines.push(
        c.fights
          ? `Met in ${c.fights} ${c.fights === 1 ? "fight" : "fights"}, up to ${c.most} at once` +
              (c.areas.length ? `, in ${c.areas.map(placeName).join(", ")}.` : ".")
          : "Not met yet.",
      );
      return { id, title: c.name, lines };
    },
  };
}

/** The items the compare can be asked about: worn or carried by a member, or on the town board's blacksmith lists. */
function items(src: CodexSources): Section {
  if (!src.compare)
    return {
      hidden:
        "Hidden by the Item compare setting (Off, as in the original game). Items have no record of what the party has seen: with it on the codex shows what the party wears or carries and the blacksmith's lists.",
      entries: [],
      empty: "",
      detail: () => null,
    };
  if (!src.tables) return { hidden: "The item table could not be read from this ROM.", entries: [], empty: "", detail: () => null };
  const t = src.tables;
  const where = new Map<number, string>();
  for (const m of src.party) {
    for (const i of m.worn) if (!where.has(i)) where.set(i, `worn by ${m.name}`);
    for (const i of m.pack) if (!where.has(i)) where.set(i, `carried by ${m.name}`);
  }
  for (const l of src.town.shop?.lists ?? [])
    for (const it of l.items) if (!where.has(it.index)) where.set(it.index, `${l.title}, ${src.town.title}`);
  const entries = [...where]
    .filter(([i]) => t.items[i])
    .map(([id, note]) => ({ id, name: t.items[id].name, note }))
    .sort(byName);
  return {
    hidden: "",
    entries,
    empty: "Nothing worn or carried yet, and no blacksmith's list on show.",
    detail(id) {
      if (!where.has(id)) return null;
      const g: GearView = gearView(t, src.party, true, id);
      const p = g.picked;
      if (!p) return null;
      const lines = [p.summary, `Where: ${where.get(id)}.`];
      if (p.lines.length === 0) lines.push("No party to compare with.");
      for (const l of p.lines) lines.push(`${l.name}: ${l.text || "cannot use it"}`);
      return { id, title: p.name, lines };
    },
  };
}

/** The place of a spell in the 96 (the sorcerer's 48, then the cleric's 48) for a level and number within the level. */
function codeOf(list: "sorcerer" | "cleric", level: number, number: number): number {
  const rules = list === "sorcerer" ? SORCERER : CLERIC;
  const i = rules.findIndex((r, k) => r.level === level && numberInLevel(rules, k) === number);
  return i < 0 ? -1 : i + (list === "sorcerer" ? 0 : 48);
}

function spells(src: CodexSources): Section {
  const book = src.book;
  if (!book.on) return { hidden: book.why.replace(/\.$/, "") + ".", entries: [], empty: "", detail: () => null };
  // Exactly the spells the spell book lists at this setting: those known, and with "Where sold" the ones it lists as not known yet.
  const shown = new Map<number, { knownBy: string[]; sold: string }>();
  const take = (code: number, who: string | null, sold: string) => {
    if (code < 0) return;
    const e = shown.get(code) ?? { knownBy: [], sold: "" };
    if (who) e.knownBy.push(who);
    if (sold && !e.sold) e.sold = sold;
    shown.set(code, e);
  };
  for (const c of book.casters) {
    for (const k of c.known) take(codeOf(c.list, k.level, k.number), c.name, "");
    for (const u of c.unknown) take(codeOf(c.list, u.level, u.number), null, u.sold);
  }
  const nameOf = (code: number) => src.spellNames?.[code] ?? `Spell ${code < 48 ? "S" : "C"}${(code % 48) + 1}`;
  const ruleOf = (code: number): { rule: SpellRule; list: "sorcerer" | "cleric"; i: number } => {
    const list = code < 48 ? "sorcerer" : "cleric";
    const i = code % 48;
    return { rule: (list === "sorcerer" ? SORCERER : CLERIC)[i], list, i };
  };
  const entries = [...shown.keys()]
    .sort((a, b) => a - b)
    .map((code) => {
      const { rule, list, i } = ruleOf(code);
      return {
        id: code,
        name: nameOf(code),
        note: `${list === "sorcerer" ? "Sorcerer" : "Cleric"} ${rule.level}-${numberInLevel(list === "sorcerer" ? SORCERER : CLERIC, i)}`,
      };
    });
  return {
    hidden: "",
    entries,
    empty: book.casters.length ? "" : "Nobody in the party casts spells yet.",
    detail(id) {
      const s = shown.get(id);
      if (!s) return null;
      const { rule, list, i } = ruleOf(id);
      const rules = list === "sorcerer" ? SORCERER : CLERIC;
      const jobs = list === "sorcerer" ? [4, 2] : [3, 1];
      const needs = jobs.map((j) => ({ j, level: casterOf(j)!.needs(rule.level) }));
      const cost =
        rule.per === "lv"
          ? `${rule.sp} spell ${rule.sp === 1 ? "point" : "points"} a level of the caster`
          : `${spCost(rule, 1).text} spell ${rule.sp === 1 && !rule.per ? "point" : "points"}`;
      const when = rule.when === "fight" ? "in a fight only" : rule.when === "peace" ? "out of a fight only" : "in or out of a fight";
      const where = rule.where === "out" ? ", outdoors only" : rule.where === "in" ? ", indoors only" : "";
      const lines = [
        `${list === "sorcerer" ? "Sorcerer's" : "Cleric's"} spell ${rule.level}-${numberInLevel(rules, i)} (${list === "sorcerer" ? "sorcerers and archers" : "clerics and paladins"} cast it).`,
        `Costs ${cost}` + (rule.gems ? ` and ${rule.gems} gems.` : "."),
        `Cast ${when}${where}.`,
        `Needs level ${needs[0].level} for a ${list === "sorcerer" ? "sorcerer" : "cleric"}` +
          (needs[1].level !== null
            ? `, ${needs[1].level} for ${list === "sorcerer" ? "an archer" : "a paladin"}.`
            : "; the other class never casts it."),
      ];
      if (rule.ban) lines.push(`Some places forbid it (${rule.ban}).`);
      lines.push(s.knownBy.length ? `Known by: ${s.knownBy.join(", ")}.` : "Nobody in the party knows it.");
      if (src.spellLevel === "where" && s.sold) lines.push(`Where: ${s.sold}.`);
      return { id, title: nameOf(id), lines };
    },
  };
}

function skills(src: CodexSources): Section {
  const who = (name: string) => src.party.filter((m) => m.skills.includes(name)).map((m) => m.name);
  // As the skills check lists them: a skill the world asks for, or one a member holds.
  const shown = WORLD_SKILLS.filter((s) => s.need > 0 || who(s.name).length > 0);
  const taught = src.notes === "hints" || src.notes === "full";
  const entries = shown
    .map((s) => ({
      id: s.number,
      name: s.name,
      note: s.need > 1 ? `needs ${s.need} in the party` : s.need === 1 ? "needs one in the party" : "helps its owner",
    }))
    .sort(byName);
  return {
    hidden: "",
    entries,
    empty: "",
    detail(id) {
      const s = shown.find((k) => k.number === id);
      if (!s) return null;
      const has = who(s.name);
      const lines = [
        s.matters,
        s.need > 1
          ? `The party needs ${s.need} members with it.`
          : s.need === 1
            ? "The party needs one member with it."
            : "Helps only the member who has it.",
        has.length ? `Has it: ${has.join(", ")}.` : "Nobody in the party has it.",
      ];
      lines.push(taught ? `Taught: ${s.taught}.` : "Where it is taught follows the Place notes setting (Hints or Full).");
      return { id, title: s.name, lines };
    },
  };
}

function towns(src: CodexSources): Section {
  if (src.notes === "off")
    return { hidden: "Hidden by the Place notes setting (Off, as in the original game).", entries: [], empty: "", detail: () => null };
  const all = [0, 1, 2, 3, 4];
  const shown = all.filter((a) => src.notes !== "seen" || src.visited(a));
  const entries = shown.map((a) => ({ id: a, name: placeName(a), note: src.visited(a) ? "visited" : "not visited" }));
  return {
    hidden: "",
    entries,
    empty: "No town visited yet. The Place notes setting can show every town.",
    detail(id) {
      if (!shown.includes(id)) return null;
      const v = townView(id, false, null, src.notes, (x, y) => src.near(id, x, y), null, null, [], false);
      const lines = v.lines.map((l) => (l.x !== undefined && l.y !== undefined ? `${l.x},${l.y}: ` : "") + l.text);
      if (lines.length === 0) lines.push(v.why || "No notes for this town.");
      return { id, title: placeName(id), lines };
    },
  };
}

/** The codex for the settings it is asked with: the section chosen, the entries whose name holds the words searched, and the entry opened. */
export function codexView(ask: CodexAsk, src: CodexSources): CodexView {
  if (!ask.on) return CODEX_OFF;
  const make: Record<CodexSection, (s: CodexSources) => Section> = { foes, items, spells, skills, towns };
  const sections = CODEX_SECTIONS.map((s) => ({ s, sec: make[s.value](src) }));
  const tabs = sections.map(({ s, sec }) => ({ value: s.value, label: s.label, count: sec.entries.length }));
  const chosen = sections.find(({ s }) => s.value === ask.section)!.sec;
  const want = ask.query.toLowerCase();
  const entries = want ? chosen.entries.filter((e) => e.name.toLowerCase().includes(want)) : chosen.entries;
  const detail = ask.entry >= 0 && !chosen.hidden ? chosen.detail(ask.entry) : null;
  const empty = chosen.hidden
    ? ""
    : chosen.entries.length === 0
      ? chosen.empty
      : entries.length === 0
        ? `No name holds "${ask.query}".`
        : "";
  return {
    on: true,
    section: ask.section,
    query: ask.query,
    tabs,
    hidden: chosen.hidden,
    total: chosen.entries.length,
    entries,
    detail,
    empty,
  };
}
