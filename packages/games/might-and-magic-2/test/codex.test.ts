// Might and Magic II's codex: off by default and absent when off; the three sections
// (and skills and towns) list entries; a search matches in either letter case; each reveal setting
// hides what it should; the second screen's pages hold whole lines. Invented names and figures
// only; with a ROM in the library and a saved position (skipped without them) the counts are read from
// the real tables.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { GAMES } from "../../index.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { clipOf, pagesOf, rowsOf } from "../../starflight/companion/pages.ts";
import { Bestiary, bestiaryView } from "../foes.ts";
import type { Foe, Item, Tables } from "../foes.ts";
import { CODEX_OFF, CODEX_SECTIONS, codexOn, codexSection, codexView } from "../codex.ts";
import type { CodexAsk, CodexSources } from "../codex.ts";
import { PARTY, RECORD_BYTES, partyView } from "../panels.ts";
import { spellBookView } from "../spells.ts";
import type { SpellLevel } from "../spells.ts";
import { Companion, ORIGINAL, settingsFrom } from "../views.ts";
import { townView } from "../town.ts";
import type { NotesLevel } from "../places.ts";
import { localPath } from "../../shared/localdata.ts";

const foe = (index: number, name: string): Foe => ({
  index,
  name,
  hp: 10,
  ac: 3,
  speed: 5,
  xp: 100,
  attacks: 1,
  damage: 4,
  resists: [],
  magic: 0,
  touch: "",
  special: "",
  specialChance: 0,
  undead: false,
  missile: false,
  advances: false,
  regenerates: false,
  friends: false,
  gold: 0,
  gems: false,
  itemLevel: 0,
});
const thing = (index: number, name: string, power = 0): Item => ({
  index,
  name,
  kind: index === 0 ? "other" : "weapon",
  barred: 0,
  power,
  bonus: "",
  value: 5 * index,
});
const tables: Tables = {
  foes: ["Zork", "Ancient DRAKE", "Dragon", "Bat"].map((n, i) => foe(i, n)),
  items: ["", "Rusty Blade", "Long STICK", "Fine Blade"].map((n, i) => thing(i, n, i * 3)),
};
const SPELL_NAMES = Array.from({ length: 96 }, (_, i) => `Invented ${i}`);

/** A made-up record of one member: a level-1 sorcerer who knows two spells, wearing item 1 and carrying item 2. */
function memberRam(): Uint8Array {
  const r = new Uint8Array(0x10000);
  const name = "Tester";
  r[PARTY] = name.length;
  for (let i = 0; i < name.length; i++) r[PARTY + 1 + i] = name.charCodeAt(i);
  r[PARTY + 0x14] = 4;
  r[PARTY + 0x25] = 1;
  r[PARTY + 0x56] = 0xc0; // spells 0 and 1
  r[PARTY + 0x2d] = 1;
  r[PARTY + 0x3f] = 2;
  r[PARTY + 0x5d] = 5;
  r[PARTY + 0x63] = 10;
  r[PARTY + 0x65] = 10;
  r[PARTY + RECORD_BYTES] = 0;
  return r;
}

interface Levels {
  foes?: "off" | "seen" | "full";
  compare?: boolean;
  spells?: SpellLevel;
  notes?: NotesLevel;
  met?: number[];
  visited?: number[];
}
function sources(l: Levels = {}): CodexSources {
  const party = partyView(memberRam());
  const bestiary = new Bestiary();
  for (const k of l.met ?? []) bestiary.met.set(k, { fights: 2, most: 3, areas: [11] });
  const near = () => false;
  return {
    tables,
    spellNames: SPELL_NAMES,
    party,
    bestiary: bestiaryView(tables, bestiary, l.foes ?? "off"),
    book: spellBookView(SPELL_NAMES, party, null, l.spells ?? "off"),
    spellLevel: l.spells ?? "off",
    compare: l.compare ?? false,
    town: townView(0, false, null, l.notes ?? "off", near, null, tables, party, l.compare ?? false),
    notes: l.notes ?? "off",
    visited: (a) => (l.visited ?? []).includes(a),
    near,
  };
}
const ask = (section: CodexAsk["section"], query = "", entry = -1): CodexAsk => ({ on: true, section, query, entry });

test("the codex is off unless asked: no settings on, no view, the same panel list as before", () => {
  assert.equal(ORIGINAL.codex, false);
  assert.equal(settingsFrom({}).codex, false);
  assert.equal(settingsFrom({ codex: "yes" }).codex, false);
  assert.equal(settingsFrom({ codex: "on" }).codex, true);
  assert.equal(codexOn(null), false);
  assert.equal(codexView({ ...ask("foes"), on: false }, sources({ foes: "full" })), CODEX_OFF);
  assert.equal(CODEX_OFF.on, false);
  const c = new Companion(null, {}, () => 0);
  c.observe(memberRam());
  assert.equal(c.views(ORIGINAL).codex.on, false, "off: nothing to draw");
  const panels = GAMES.find((g) => g.game.id === "might-and-magic-2")!.pagePanels!.panels;
  assert.deepEqual(
    panels.map((p) => p.id),
    ["map", "world", "fight", "place", "party"],
    "off or on, the second screen's panel list is the one it always had",
  );
  // The PC page has the codex's section hidden until the setting is on.
  const html = readFileSync(join(import.meta.dirname, "../companion/index.html"), "utf8");
  assert.match(html, /<section class="panel" id="panel-codex" hidden>/);
  assert.equal(codexSection("nonsense"), "foes");
});

test("the three sections (and skills and towns) list entries once their settings allow", () => {
  const all = sources({ foes: "full", compare: true, spells: "where", notes: "full" });
  const v = codexView(ask("foes"), all);
  assert.deepEqual(
    v.tabs.map((t) => t.value),
    CODEX_SECTIONS.map((s) => s.value),
  );
  assert.deepEqual(
    v.entries.map((e) => e.name),
    ["Ancient DRAKE", "Bat", "Dragon", "Zork"],
    "sorted by name",
  );
  assert.deepEqual(
    codexView(ask("items"), all).entries.map((e) => e.name),
    ["Long STICK", "Rusty Blade"],
    "what the member wears and carries",
  );
  const spells = codexView(ask("spells"), all);
  assert.ok(spells.entries.length >= 2 && spells.entries[0].name === "Invented 0");
  assert.ok(codexView(ask("skills"), all).entries.length > 0);
  assert.equal(codexView(ask("towns"), all).entries.length, 5);
});

test("a search matches names in any letter case, in the section shown", () => {
  const all = sources({ foes: "full" });
  assert.deepEqual(
    codexView(ask("foes", "DRA"), all).entries.map((e) => e.name),
    ["Ancient DRAKE", "Dragon"],
  );
  assert.deepEqual(
    codexView(ask("foes", "dra"), all).entries.map((e) => e.name),
    ["Ancient DRAKE", "Dragon"],
  );
  assert.deepEqual(
    codexView(ask("foes", "bAt"), all).entries.map((e) => e.name),
    ["Bat"],
  );
  const none = codexView(ask("foes", "xyzzy"), all);
  assert.equal(none.entries.length, 0);
  assert.equal(none.total, 4, "the count before the search is kept");
  assert.match(none.empty, /xyzzy/);
});

test("Foe details: Off hides the section and says so; Seen shows only the kinds met; Full all", () => {
  const off = codexView(ask("foes", "", 1), sources({ foes: "off", met: [1] }));
  assert.match(off.hidden, /Foe details/);
  assert.equal(off.entries.length + off.total, 0);
  assert.equal(off.detail, null, "an entry cannot be opened behind a hidden section");
  const seen = codexView(ask("foes", "", 1), sources({ foes: "seen", met: [1, 3] }));
  assert.deepEqual(
    seen.entries.map((e) => e.name),
    ["Ancient DRAKE", "Bat"],
  );
  assert.match(seen.detail!.lines.at(-1)!, /Met in 2 fights, up to 3 at once/);
  assert.equal(codexView(ask("foes", "", 0), sources({ foes: "seen", met: [1] })).detail, null, "a kind not met cannot be opened on Seen");
  assert.equal(codexView(ask("foes"), sources({ foes: "full" })).entries.length, 4);
  assert.match(codexView(ask("foes"), sources({ foes: "seen" })).empty, /No foe met yet/);
});

test("Item compare: Off hides the items; On shows what the compare can be asked about, with the member's line", () => {
  assert.match(codexView(ask("items"), sources({ compare: false })).hidden, /Item compare/);
  const on = codexView(ask("items", "", 2), sources({ compare: true }));
  assert.deepEqual(
    on.entries.map((e) => [e.name, e.note]),
    [
      ["Long STICK", "carried by Tester"],
      ["Rusty Blade", "worn by Tester"],
    ],
  );
  assert.equal(on.detail!.title, "Long STICK");
  assert.ok(
    on.detail!.lines.some((l) => l.startsWith("Tester: ")),
    "the compare's line for the member",
  );
  assert.equal(
    codexView(ask("items", "", 3), sources({ compare: true })).detail,
    null,
    "an item the compare cannot be asked about stays closed",
  );
});

test("Spell book: Off hides; Known shows what a member knows; Where sold adds the others and where they are sold", () => {
  assert.match(codexView(ask("spells"), sources({ spells: "off" })).hidden, /spell book/i);
  const known = codexView(ask("spells", "", 0), sources({ spells: "known" }));
  assert.deepEqual(
    known.entries.map((e) => e.id),
    [0, 1],
  );
  assert.ok(known.detail!.lines.includes("Known by: Tester."));
  assert.ok(!known.detail!.lines.some((l) => l.startsWith("Where: ")), "where sold is for the Where sold setting");
  const where = codexView(ask("spells", "", 2), sources({ spells: "where" }));
  assert.ok(where.entries.length > 2);
  assert.ok(where.detail!.lines.includes("Nobody in the party knows it."));
  assert.ok(where.detail!.lines.some((l) => l.startsWith("Where: ")));
  assert.equal(codexView(ask("spells", "", 2), sources({ spells: "known" })).detail, null);
});

test("Place notes: Off hides the towns; Seen the towns been in; skills show where taught only at Hints or Full", () => {
  assert.match(codexView(ask("towns"), sources({ notes: "off" })).hidden, /Place notes/);
  assert.deepEqual(
    codexView(ask("towns"), sources({ notes: "seen", visited: [0] })).entries.map((e) => e.id),
    [0],
  );
  assert.equal(codexView(ask("towns"), sources({ notes: "hints" })).entries.length, 5);
  const skill = (n: NotesLevel) => codexView(ask("skills", "", 3), sources({ notes: n })).detail!.lines.join(" ");
  assert.doesNotMatch(skill("seen"), /Taught: /);
  assert.match(skill("full"), /Taught: /);
});

test("the second screen's pages hold whole lines: no page begins or ends inside a row", () => {
  // Entries of 10 units and lines of 6.4, at 4 pixels a unit, in a list that is not a whole number
  // of rows high.
  const rows: { top: number; bottom: number }[] = [];
  let y = 0;
  for (let i = 0; i < 60; i++) {
    const h = i % 3 === 0 ? 40 : 25.6;
    rows.push({ top: y, bottom: y + h });
    y += h + 2;
  }
  const spans = rowsOf(rows);
  const h = 333;
  const { starts } = pagesOf(spans, 0, h);
  assert.ok(starts.length > 2);
  for (const top of starts) {
    assert.ok(
      spans.some((r) => Math.abs(r.top - top) < 0.5),
      "a page starts at the top of a row",
    );
    const shown = top + h - clipOf(spans, top, h);
    const cut = spans.find((r) => r.top < shown - 0.5 && r.bottom > shown + 0.5);
    assert.equal(cut, undefined, "no row is cut at the bottom of a page");
  }
});

const found = findGames().find((g) => g.known.game.id === "might-and-magic-2");
const STATES = process.env.MM2_STATES ?? localPath("states/might-and-magic-2");
const state = (name: string) => (existsSync(join(STATES, name)) ? join(STATES, name) : null);
const rom = found ? new Uint8Array(readFileSync(found.path)) : null;
const skip = rom && state("middlegate-cartographer.state") ? false : "no ROM or no saved state";

test("from the ROM and a saved position: the codex's entries at Seen and at Full", { skip }, () => {
  const m = new Genesis(rom!, { render: false, sound: false, cartridge: readCartridge(rom!, game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(state("middlegate-cartographer.state")!))) as MachineState);
  for (let f = 0; f < 5; f++) m.runFrame();
  const c = new Companion(rom, {}, () => 0);
  c.observe(m.ram.slice());
  const counts = (o: Record<string, unknown>) =>
    Object.fromEntries(c.views(settingsFrom({ ...o, codex: "on" })).codex.tabs.map((t) => [t.value, t.count]));
  const full = counts({ foes: "full", compare: "on", spells: "where", notes: "full" });
  assert.equal(full.foes, 256);
  assert.equal(full.towns, 5);
  assert.ok(full.items > 6 && full.spells >= 10 && full.skills === 8);
  const seen = counts({ foes: "seen", compare: "on", spells: "known", notes: "seen" });
  assert.equal(seen.foes, 0, "no fight yet in this position");
  assert.ok(seen.spells > 0 && seen.spells < full.spells);
  assert.ok(seen.towns <= 1);
  // Names come from the ROM, in any letter case: the game's own foe named in a public list at index 24.
  const v = c.views(settingsFrom({ foes: "full", codex: "on", codexQuery: "CONJ", codexEntry: 24 }));
  assert.deepEqual(
    v.codex.entries.map((e) => e.id),
    [24],
  );
  assert.equal(v.codex.detail?.title, v.codex.entries[0].name);
  assert.ok(v.codex.detail!.lines.length >= 4);
  assert.equal(c.views(ORIGINAL).codex.on, false);
});
