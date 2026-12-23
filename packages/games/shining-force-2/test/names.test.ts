// The name tables found by their structure (names.ts), in an invented ROM with invented names.

import { test } from "node:test";
import assert from "node:assert/strict";
import { NAME_KINDS, NameBook, findNameTables, nameBytes, readName } from "../names.ts";

const putLong = (rom: Uint8Array, a: number, v: number) => {
  rom[a] = (v >>> 24) & 0xff;
  rom[a + 1] = (v >>> 16) & 0xff;
  rom[a + 2] = (v >>> 8) & 0xff;
  rom[a + 3] = v & 0xff;
};

/** Writes length-prefixed entries from `at`; returns the address after the last one. */
function putEntries(rom: Uint8Array, at: number, entries: number[][]): number {
  let p = at;
  for (const e of entries) {
    rom[p++] = e.length;
    rom.set(e, p);
    p += e.length;
  }
  return p;
}

const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
/** Invented names: a letter for the table and the index ("Ia5", "Cb1"...). */
const invented = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ascii(`${prefix}${i.toString(36)}`));

const ADDR = { pair: 0x400, triple: 0x800, items: 0x1000, spells: 0x8000 };

function inventedRom(): { rom: Uint8Array; items: number[][] } {
  const rom = new Uint8Array(0x20000);
  const items = invented("Ia", 128);
  items[5] = [...ascii("Ab"), 0x0d, ...ascii("Cd")]; // a line break where a space would be
  items[6] = [...ascii("Ef"), 0x0b, ...ascii("gh")]; // a word split over two lines
  items[7] = [...ascii("Xy"), 0x01, ...ascii("z")]; // another byte outside printable ASCII
  let p = putEntries(rom, ADDR.items, items);
  rom[p++] = 0xff;
  const classes = p;
  p = putEntries(rom, classes, invented("Cb", 32));
  rom[p++] = 0xff;
  putLong(rom, ADDR.pair, ADDR.items);
  putLong(rom, ADDR.pair + 4, classes);

  // Spells, allies and enemies one after the other; only the last run ends with $FF.
  const spells = ADDR.spells;
  p = putEntries(rom, spells, invented("Sc", 44));
  const allies = p;
  p = putEntries(rom, allies, invented("Ad", 30));
  const enemies = p;
  p = putEntries(rom, enemies, invented("Ee", 103));
  rom[p] = 0xff;
  putLong(rom, ADDR.triple, spells);
  putLong(rom, ADDR.triple + 4, allies);
  putLong(rom, ADDR.triple + 8, enemies);
  return { rom, items };
}

test("the tables are found by their structure, entry n being index n", () => {
  const { rom } = inventedRom();
  const t = findNameTables(rom);
  assert.ok(t);
  assert.equal(t.item.entries.length, 128);
  assert.equal(t.class.entries.length, 32);
  assert.equal(t.spell.entries.length, 44);
  assert.equal(t.ally.entries.length, 30);
  assert.equal(t.enemy.entries.length, 103);
  assert.equal(t.item.at, ADDR.items);
  assert.equal(t.spell.at, ADDR.spells);
  assert.equal(readName(rom, t.item, 0), "Ia0");
  assert.equal(readName(rom, t.item, 127), "Ia3j");
  assert.equal(readName(rom, t.class, 31), "Cbv");
  assert.equal(readName(rom, t.spell, 43), "Sc17");
  assert.equal(readName(rom, t.ally, 0), "Ad0");
  assert.equal(readName(rom, t.enemy, 102), "Ee2u");
  assert.equal(readName(rom, t.item, 128), null);
  assert.equal(readName(rom, t.item, -1), null);
  assert.equal(readName(rom, t.item, 1.5), null);
});

test("$0D joins as a space, $0B is dropped, other control bytes are left out", () => {
  const { rom } = inventedRom();
  const t = findNameTables(rom)!;
  assert.equal(readName(rom, t.item, 5), "Ab Cd");
  assert.equal(readName(rom, t.item, 6), "Efgh");
  assert.equal(readName(rom, t.item, 7), "Xyz");
  assert.deepEqual(nameBytes(rom, t.item, 6), [...ascii("Ef"), 0x0b, ...ascii("gh")]);
  assert.equal(readName(rom, t.item, 5, { cr: "_", vt: "-" }), "Ab_Cd");
});

test("a name is given only once its index was allowed, and never out of range", () => {
  const { rom } = inventedRom();
  const book = new NameBook(rom);
  for (const k of NAME_KINDS) assert.equal(book.name(k, 0), null, `${k} 0 before it is allowed`);
  book.allow("item", 5);
  book.allow("enemy", 3);
  book.allow("enemy", 3);
  book.allow("spell", 200); // allowed, but the table has 44 entries
  book.allow("ally", -1); // ignored
  book.allow("ally", 1.5); // ignored
  book.allow("class", 256); // ignored
  assert.equal(book.name("item", 5), "Ab Cd");
  assert.equal(book.name("item", 6), null);
  assert.equal(book.name("enemy", 3), "Ee3");
  assert.equal(book.name("class", 3), null, "allowing an enemy kind does not allow a class of the same index");
  assert.equal(book.name("spell", 200), null);
  assert.ok(book.isAllowed("spell", 200));
  assert.ok(!book.isAllowed("ally", -1));
  assert.deepEqual(book.all(), { item: { 5: "Ab Cd" }, class: {}, spell: {}, ally: {}, enemy: { 3: "Ee3" } });
  assert.deepEqual(book.counts(), { item: 1, class: 0, spell: 1, ally: 0, enemy: 1 });
});

test("a ROM without the structures gives no tables and no names", () => {
  const blank = new Uint8Array(0x20000);
  assert.equal(findNameTables(blank), null);
  for (const rom of [blank, new Uint8Array(0x400), null]) {
    const book = new NameBook(rom);
    for (const k of NAME_KINDS) {
      book.allow(k, 1);
      assert.equal(book.name(k, 1), null);
    }
    assert.deepEqual(book.all(), { item: {}, class: {}, spell: {}, ally: {}, enemy: {} });
    assert.deepEqual(book.counts(), { item: 1, class: 1, spell: 1, ally: 1, enemy: 1 });
  }
});

test("a structure with the wrong number of entries is not taken for the tables", () => {
  const { rom } = inventedRom();
  // The enemies' run made one shorter: its $FF comes one entry early.
  const t = findNameTables(rom)!;
  const last = t.enemy.entries[102];
  rom[last] = 0xff;
  assert.equal(findNameTables(rom), null);
});
