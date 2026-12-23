// Might and Magic II: the text-block unpacker, the foe and item table readers, the fight read from
// work RAM, the foe card at its three levels, the bestiary and the item compare, on a made-up ROM
// (invented names and figures; no game data). With a ROM in the library (found by library.ts, skipped
// without it) the tables are read and a few figures the public foe list gives are checked.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findGames } from "../../library.ts";
import {
  Bestiary,
  FOE_BYTES,
  FOE_TABLE,
  ITEM_BYTES,
  ITEM_TABLE,
  battleOf,
  battleView,
  bestiaryView,
  compareItem,
  compareOn,
  foeLevel,
  gearView,
  itemKind,
  readTables,
  textBlock,
  unpack,
} from "../foes.ts";
import { PARTY, conditionOf, partyView } from "../panels.ts";

const found = findGames().find((g) => g.known.game.id === "might-and-magic-2");

/** A text block as the game stores it, packed with literals only (every flag byte $FF). */
function block(id: number, strings: string[]): number[] {
  const raw: number[] = [];
  for (const s of strings) raw.push(s.length, ...Array.from(s, (c) => c.charCodeAt(0)));
  const packed: number[] = [];
  for (let i = 0; i < raw.length; i += 8) packed.push(0xff, ...raw.slice(i, i + 8));
  const long = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  const out = [strings.length >> 8, strings.length & 255, id >> 8, id & 255, ...long(packed.length), ...long(raw.length), ...packed];
  if (out.length & 1) out.push(0);
  return out;
}

/** A made-up ROM: 256 foes "Foe N" and 256 items "Thing N", with a few records set by hand. */
function madeUp(): Uint8Array {
  const rom = new Uint8Array(0x90000);
  for (let i = 0; i < 256; i++) {
    const name = `Foe ${i}`.padEnd(14);
    for (let k = 0; k < 14; k++) rom[FOE_TABLE + i * FOE_BYTES + k] = name.charCodeAt(k) | 0x80;
  }
  // Foe 7: 12 hit points; 250 experience; a little gold and gems; special 2 in 6 of 7 turns;
  // touch 1, undead; calls friends; 3 attacks; armour class 4, advances; damage 60, fire; speed 9, cold; poison, magic 20%.
  rom.set([0x0b, 0x38, 0x0c, 0xc2, 0x81, 0x80, 0x02, 0x00, 0x43, 0x65, 0x88, 0x42], FOE_TABLE + 7 * FOE_BYTES + 14);
  // Foe 9: 5000 hit points (50 times 100), 30 million experience.
  rom.set([0xb1, 0xfd], FOE_TABLE + 9 * FOE_BYTES + 14);
  // Items: 3 a weapon of damage 4, 5 a weapon of damage 9 barred to the fourth class with Luck +15 and price 150,
  // 70 a two-handed weapon of damage 12, 116 a shield of 2, 130 armour of 5, 200 another thing.
  rom.set([0x00, 0x00, 0x00, 0x04, 0x04, 0x00], ITEM_TABLE + 3 * ITEM_BYTES);
  rom.set([0x10, 0x5f, 0x00, 0x2f, 0x09, 0x00], ITEM_TABLE + 5 * ITEM_BYTES);
  rom.set([0x00, 0x00, 0x00, 0x00, 0x0c, 0x00], ITEM_TABLE + 70 * ITEM_BYTES);
  rom.set([0x00, 0x00, 0x00, 0x00, 0x02, 0x00], ITEM_TABLE + 116 * ITEM_BYTES);
  rom.set([0x00, 0x00, 0x00, 0x00, 0x05, 0x00], ITEM_TABLE + 130 * ITEM_BYTES);
  let at = 0x80000;
  const put = (bytes: number[]) => {
    rom.set(bytes, at);
    at += bytes.length;
  };
  put(
    block(
      0x3ee,
      Array.from({ length: 256 }, (_, i) => `Thing ${i}`),
    ),
  );
  put(
    block(
      0x38a,
      Array.from({ length: 30 }, (_, i) => `touch ${i}`),
    ),
  );
  put(
    block(
      0x38b,
      Array.from({ length: 32 }, (_, i) => `special ${i}`),
    ),
  );
  put(block(0x393, ["Might", "Wits", "Charm", "Speed", "Aim", "Luck", "s6", "s7", "s8", "s9", "s10", "s11", "s12", "s13", "s14", "s15"]));
  return rom;
}

/** Work RAM with a party of one (class 3, wearing item 3, carrying item 5) and a fight. */
function ram(kinds: number[], hp: number[] | null): Uint8Array {
  const r = new Uint8Array(0x10000);
  r[PARTY] = 3;
  r.set([0x41, 0x6e, 0x6e], PARTY + 1);
  r[PARTY + 0x14] = 3;
  r[PARTY + 0x2d] = 3;
  r[PARTY + 0x3f] = 5;
  r[0xfe4a] = kinds.length;
  r.set(kinds, 0xfdc2);
  if (hp) {
    r[0xfe40] = 2;
    hp.forEach((h, i) => {
      r[0xff8e + i * 2] = h >> 8;
      r[0xff8e + i * 2 + 1] = h & 255;
    });
  }
  return r;
}

test("the unpacker copies literals and takes runs from its ring", () => {
  // "abc", then a run of 6 from the ring's start ($FEE): abcabc.
  const data = new Uint8Array([0x07, 0x61, 0x62, 0x63, 0xee, 0xf3]);
  assert.equal(String.fromCharCode(...unpack(data, 0, data.length, 9)!), "abcabcabc");
  assert.equal(unpack(data, 0, 3, 9), null, "data that runs out gives nothing");
});

test("a text block is found by its header", () => {
  const rom = madeUp();
  assert.deepEqual(textBlock(rom, 0x393, 16)!.slice(0, 2), ["Might", "Wits"]);
  assert.equal(textBlock(rom, 0x3ee, 256)![255], "Thing 255");
  assert.equal(textBlock(rom, 0x111, 4), null);
  assert.equal(readTables(new Uint8Array(0x90000)), null, "a ROM without the blocks gives no tables");
});

test("a foe's packed record is read", () => {
  const t = readTables(madeUp())!;
  const f = t.foes[7];
  assert.deepEqual(
    { name: f.name, hp: f.hp, xp: f.xp, ac: f.ac, damage: f.damage, speed: f.speed, attacks: f.attacks, magic: f.magic },
    { name: "Foe 7", hp: 12, xp: 250, ac: 4, damage: 60, speed: 9, attacks: 3, magic: 20 },
  );
  assert.deepEqual(f.resists, ["Fire", "Cold", "Poison"]);
  assert.deepEqual([f.touch, f.special, f.specialChance], ["touch 0", "special 2", 86]);
  assert.deepEqual(
    [f.undead, f.missile, f.advances, f.regenerates, f.friends, f.gold, f.gems, f.itemLevel],
    [true, false, true, false, true, 1, true, 0],
  );
  assert.deepEqual([t.foes[9].hp, t.foes[9].xp], [5000, 30000000]);
});

test("an item's record is read and its kind follows the table's runs", () => {
  const t = readTables(madeUp())!;
  assert.deepEqual(t.items[5], { index: 5, name: "Thing 5", kind: "weapon", barred: 0x10, power: 9, bonus: "Luck +15", value: 150 });
  assert.deepEqual(
    [itemKind(65), itemKind(66), itemKind(92), itemKind(111), itemKind(115), itemKind(127), itemKind(155), itemKind(160)],
    ["weapon", "two-handed weapon", "missile weapon", "other", "shield", "armour", "helm", "other"],
  );
});

test("the fight is read from work RAM: none, the meeting, the fight", () => {
  assert.deepEqual(battleOf(ram([], null)), { state: "none", foes: [] });
  assert.deepEqual(battleOf(ram([7, 7], null)), {
    state: "meeting",
    foes: [
      { kind: 7, hp: -1 },
      { kind: 7, hp: -1 },
    ],
  });
  assert.deepEqual(battleOf(ram([7, 9], [10, 4000])), {
    state: "fight",
    foes: [
      { kind: 7, hp: 10 },
      { kind: 9, hp: 4000 },
    ],
  });
  // After a lost fight the count stays and the kinds are wiped.
  const lost = ram([0, 0], null);
  assert.equal(battleOf(lost).state, "none");
});

test("Foe details: off by default, Seen tells only of kinds fought before, Full gives the table and hit points", () => {
  assert.equal(foeLevel(null), "off");
  const t = readTables(madeUp())!;
  const b = new Bestiary();
  const first = ram([7, 7, 9], [12, 3, 5000]);
  b.observe(first, 11);
  assert.equal(battleView(first, t, b, "off").on, false);
  const seen = battleView(first, t, b, "seen");
  assert.deepEqual(
    seen.cards.map((c) => [c.name, c.count, c.hp.length, c.lines.length]),
    [
      ["Foe 7", 2, 0, 1],
      ["Foe 9", 1, 0, 1],
    ],
  );
  const full = battleView(first, t, b, "full");
  assert.deepEqual(full.cards[0].hp, [12, 3]);
  assert.ok(full.cards[0].lines.some((l) => l.includes("special 2")) && full.cards[0].lines[0].includes("12"));
  // The fight ends; the next one with the same kind is no longer a first meeting.
  b.observe(ram([], null), 11);
  const second = ram([7], [12]);
  b.observe(second, 0);
  assert.ok(battleView(second, t, b, "seen").cards[0].lines.length > 1);
  assert.deepEqual(b.met.get(7), { fights: 2, most: 2, areas: [11, 0] });
  assert.equal(battleView(second, null, b, "full").on, false, "no tables, no card");
});

test("the bestiary lists the kinds met, or every kind on Full, and comes back after saving", () => {
  const t = readTables(madeUp())!;
  const b = new Bestiary();
  b.observe(ram([7, 9], [12, 5000]), 11);
  assert.equal(b.changed, true);
  const again = new Bestiary();
  again.load(JSON.parse(JSON.stringify(b.save())));
  assert.equal(bestiaryView(t, again, "off").on, false);
  const seen = bestiaryView(t, again, "seen");
  assert.deepEqual(
    seen.cards.map((c) => [c.name, c.fights]),
    [
      ["Foe 7", 1],
      ["Foe 9", 1],
    ],
  );
  assert.deepEqual([seen.metCount, seen.total], [2, 256]);
  assert.equal(bestiaryView(t, again, "full").cards.length, 256);
  // A new wave of the same fight (more foes than before) counts as another fight.
  b.observe(ram([7], [3]), 11);
  b.observe(ram([7, 7, 7], [12, 12, 12]), 11);
  assert.deepEqual(b.met.get(7), { fights: 2, most: 3, areas: [11] });
});

test("an item is compared with what a member wears in the same place", () => {
  const t = readTables(madeUp())!;
  assert.equal(compareOn(null), false);
  assert.deepEqual(compareItem(t, 5, 0, [3]), { can: true, change: 5, text: "better: +5 damage against the Thing 3" });
  assert.equal(compareItem(t, 5, 3, [3]).can, false, "the fourth class is barred");
  assert.equal(compareItem(t, 3, 0, [5]).change, -5);
  assert.equal(compareItem(t, 70, 0, [5]).change, 3, "a two-handed weapon is compared with the weapon in hand");
  assert.equal(compareItem(t, 116, 0, [5, 130]).text, "+2 armour class: nothing worn there");
  assert.equal(compareItem(t, 200, 0, []).change, 0);
  assert.equal(compareItem(t, 3, 0, [3]).text, "wears it");
  const party = partyView(ram([], null));
  assert.deepEqual([party[0].worn, party[0].pack, party[0].jobNumber, party[0].condition], [[3], [5], 3, "Good"]);
  assert.equal(gearView(t, party, false, 5).on, false, "off by default, as the original game");
  const gear = gearView(t, party, true, 5);
  assert.deepEqual(gear.members, [{ name: "Ann", worn: [{ index: 3, name: "Thing 3" }], pack: [{ index: 5, name: "Thing 5" }] }]);
  assert.equal(gear.picked!.lines[0].text, "cannot use it");
  assert.ok(gear.picked!.summary.includes("damage 1 to 9") && gear.picked!.summary.includes("Luck +15"));
});

test("the condition byte in words", () => {
  assert.deepEqual(
    [conditionOf(0), conditionOf(0x40), conditionOf(0x44), conditionOf(0x81)],
    ["Good", "Unconscious", "Unconscious, Silenced", "Dead"],
  );
});

test("a ROM in the library gives both tables, with figures the public foe list gives", {
  skip: found ? false : "no Might and Magic ROM found",
}, () => {
  const t = readTables(new Uint8Array(readFileSync(found!.path)));
  assert.ok(t);
  assert.equal(t.foes.length, 256);
  assert.ok(t.foes.every((f) => f.name.length > 0 && f.hp > 0 && f.xp > 0));
  assert.ok(t.items.slice(1).every((i) => i.name.length > 0));
  // The public list's index 24: 12 hit points, armour class 3, speed 16, 250 experience, 1 to 5.
  const f = t.foes[24];
  assert.deepEqual([f.hp, f.ac, f.speed, f.xp, f.attacks, f.damage, f.specialChance], [12, 3, 16, 250, 1, 5, 86]);
  // Its index 250, the largest figures in the table.
  assert.deepEqual([t.foes[250].hp, t.foes[250].xp, t.foes[250].attacks], [64000, 32000000, 16]);
  // Item 5 is a weapon of 1 to 5 priced 10; item 131 armour of class 6 priced 400 (the public gear list).
  assert.deepEqual(
    [t.items[5].kind, t.items[5].power, t.items[5].value, t.items[131].kind, t.items[131].power, t.items[131].value],
    ["weapon", 5, 10, "armour", 6, 400],
  );
});
