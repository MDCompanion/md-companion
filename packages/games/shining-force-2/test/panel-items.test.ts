// What items do and whom they suit, on invented items.

import { test } from "node:test";
import assert from "node:assert/strict";
import { canEquip, changeWords, equipChange, itemWords, sellPrice, spellWords } from "../companion/panels/gear.ts";
import { counted, fits, panel } from "../companion/panels/items.ts";
import type { SpellInfo } from "../romdata.ts";
import { context, item, member } from "./fixtures.ts";

const spell = (over: Partial<SpellInfo> = {}): SpellInfo => ({
  cost: 3,
  kind: "attack",
  friends: false,
  reach: [1, 2],
  radius: 0,
  power: 8,
  ...over,
});
const sword = item({ kind: "weapon", attack: 6, reach: [1, 1], classes: 1 << 2 });
const spear = item({ kind: "weapon", attack: 9, reach: [1, 2], classes: (1 << 2) | (1 << 3) });
const herb = item({ use: { spell: 0, level: 1 } });
const facts = {
  items: { 1: sword, 2: spear, 3: herb, 4: item({ kind: "ring", defence: 3, move: -1, cursed: true }) },
  spells: { "0:1": spell({ kind: "heal", power: 10, reach: [0, 1] }) },
};
const roster = [
  member({ index: 0, class: 2, items: [{ index: 1, equipped: true, broken: false }] }),
  member({ index: 1, class: 3 }),
  member({ index: 2, class: 5 }),
];
const view = { ...context().view, roster, facts };

test("what a spell and an item do, in words", () => {
  assert.equal(spellWords(spell({ radius: 1 })), "Power 8, range 1-2, area 1");
  assert.equal(spellWords(spell({ kind: "heal", power: 255, reach: [0, 1] })), "Heals all");
  assert.equal(spellWords(spell({ kind: "support", reach: [0, 3] })), "Range 0-3");
  const words = (n: number) => itemWords(view, n, () => "Egress");
  assert.deepEqual(words(1), ["ATT +6"], "a reach of one square goes without saying");
  assert.deepEqual(words(2), ["ATT +9", "Range 1-2"]);
  assert.deepEqual(words(3), ["Heals 10"]);
  assert.deepEqual(words(4), ["DEF +3", "MOV -1", "Cursed"]);
  assert.deepEqual(words(99), [], "nothing is made up for an item not read");
});

test("who may equip it, and what it changes against what they wear", () => {
  assert.equal(canEquip(spear, 3), true);
  assert.equal(canEquip(spear, 5), false);
  assert.equal(changeWords(equipChange(view, roster[0], 2)!), "ATT +3");
  assert.equal(changeWords(equipChange(view, roster[0], 1)!), "Equipped");
  assert.equal(equipChange(view, roster[2], 2), null);
  assert.deepEqual(
    fits(view, 2).map((f) => [f.m.index, f.words]),
    [
      [1, "ATT +9"],
      [0, "ATT +3"],
    ],
    "the most gained first",
  );
});

test("a shop pays three quarters; the Caravan's items are counted, the rest before rings before weapons", () => {
  assert.equal(sellPrice(item({ price: 70 })), 52);
  assert.deepEqual(counted(view, [1, 3, 4, 3]), [
    { index: 3, n: 2 },
    { index: 4, n: 1 },
    { index: 1, n: 1 },
  ]);
  assert.equal(panel.id, "items");
});
