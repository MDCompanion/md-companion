// Might and Magic II: the spells that suit a foe (spells.ts) and their place on the foe card.
// With a ROM in the library (skipped without it) each spell named in the table is checked
// against the ROM's own list of names.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findGames } from "../../library.ts";
import { EFFECTS, suitLines, spellNames, verdict } from "../spells.ts";
import { Bestiary, battleView } from "../foes.ts";
import type { Foe, Tables } from "../foes.ts";

const found = findGames().find((g) => g.known.game.id === "might-and-magic-2");
const foe = (over: Partial<Foe> = {}) => ({ index: 7, name: "Troll", resists: [], magic: 0, undead: false, ...over }) as Foe;
const sorcerer = (spells: number[], over = {}) => ({ name: "Mage", jobNumber: 4, level: 15, sp: 50, spells, ...over });
// Sorcerer places: 3 Flame Arrow, 6 Sleep, 20 Cold Beam. Cleric places: 6 Turn Undead.

test("an element suits a foe that does not resist it and is named as resisted by one that does", () => {
  assert.equal(verdict({ kind: "element", element: "Fire" }, foe()), "suits");
  assert.equal(verdict({ kind: "element", element: "Fire" }, foe({ resists: ["Fire"] })), "resisted");
  assert.equal(verdict({ kind: "sleep" }, foe({ resists: ["Sleep"] })), "resisted");
  assert.equal(verdict({ kind: "undead" }, foe()), "", "Turn Undead has nothing to do with a living foe");
  assert.equal(verdict({ kind: "undead" }, foe({ undead: true })), "suits");
});

test("the lines name each spell once with who casts it, and the foe's own magic resistance", () => {
  const names = Array.from({ length: 96 }, (_, i) => `Spell ${i}`);
  const party = [sorcerer([3, 20]), sorcerer([3], { name: "Bo" })];
  const lines = suitLines(names, party, foe({ resists: ["Cold"], magic: 30 }));
  assert.deepEqual(lines, [
    "Spells that suit it: Spell 3 (Mage, Bo). It turns 30% of spells aside.",
    "Spells it resists: Spell 20 (Mage).",
  ]);
});

test("a spell the caster's level forbids, an unknown one and a member short of points are handled", () => {
  assert.deepEqual(suitLines(null, [sorcerer([22], { level: 1 })], foe()), [], "Fireball is above a level 1 caster's reach");
  assert.deepEqual(suitLines(null, [sorcerer([22], { level: 15 })], foe()), ["Spells that suit it: Fireball (Mage)."]);
  assert.deepEqual(suitLines(null, [sorcerer([])], foe()), []);
  assert.deepEqual(suitLines(null, [sorcerer([3], { sp: 0 })], foe()), ["Spells that suit it: Flame Arrow (Mage, short of points)."]);
  assert.deepEqual(suitLines(null, [{ ...sorcerer([3]), jobNumber: 0 }], foe()), [], "a Knight casts nothing");
});

test("a cleric's Turn Undead is named only against the undead", () => {
  const cleric = { name: "Cleo", jobNumber: 3, level: 15, sp: 50, spells: [6] };
  assert.deepEqual(suitLines(null, [cleric], foe()), []);
  assert.deepEqual(suitLines(null, [cleric], foe({ undead: true })), ["Spells that suit it: Turn Undead (Cleo)."]);
});

test("the battle card adds the lines only for a foe the companion tells about", () => {
  const tables = { foes: Array.from({ length: 256 }, (_, i) => foe({ index: i })), items: [] } as unknown as Tables;
  const ram = new Uint8Array(0x10000);
  // The fight record (foes.ts): the fight joined, one foe left, its kind 7.
  ram[0xfe40] = 2;
  ram[0xfe4a] = 1;
  ram[0xfdc2] = 7;
  const full = battleView(ram, tables, new Bestiary(), "full", () => ["Spells that suit it: X."]);
  assert.equal(full.cards.length, 1);
  assert.ok(full.cards[0].lines.includes("Spells that suit it: X."));
  const seen = battleView(ram, tables, new Bestiary(), "seen", () => ["Spells that suit it: X."]);
  assert.ok(!seen.cards[0].lines.some((l) => l.startsWith("Spells")), "a first meeting shows nothing of the foe");
});

test("a ROM in the library has each named spell at the place the table says", {
  skip: found ? false : "no Might and Magic ROM found",
}, () => {
  const names = spellNames(new Uint8Array(readFileSync(found!.path)));
  assert.ok(names);
  for (const e of EFFECTS) assert.equal(names[(e.list === "sorcerer" ? 0 : 48) + e.at], e.name, `${e.list} ${e.at}`);
});
