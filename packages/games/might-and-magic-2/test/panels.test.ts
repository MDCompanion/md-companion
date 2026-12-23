// Might and Magic II: the automap marks squares, obeys the Automap setting, keeps notes and finds a
// way through known open sides only; the party is read from made-up records. No ROM is needed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mightAndMagic } from "../../catalogue/games.ts";
import { game } from "../module.ts";
import { Automap, PARTY, RECORD_BYTES, automapMode, hasCartographer, partyView, routeTo, sideOf } from "../panels.ts";

/** A made-up area: a corridor along y 0 from x 0 to x 3, a door north of (3,0), walls elsewhere. */
function ram(x: number, y: number, skill = 0): Uint8Array {
  const r = new Uint8Array(0x10000);
  r[0xf3a4] = x;
  r[0xf3a6] = y;
  r[0xf3b4] = "N".charCodeAt(0);
  const cell = (w: number, s: number, e: number, n: number) => w | (s << 2) | (e << 4) | (n << 6);
  r.fill(cell(1, 1, 1, 1), 0xf422, 0xf422 + 256);
  r[0xf422 + 0] = cell(3, 1, 0, 1);
  r[0xf422 + 1] = cell(0, 1, 0, 1);
  r[0xf422 + 2] = cell(0, 1, 0, 1);
  r[0xf422 + 3] = cell(0, 1, 1, 2);
  r[0xf422 + 16 + 3] = cell(1, 2, 1, 1);
  const name = "Tester";
  r[PARTY] = name.length;
  for (let i = 0; i < name.length; i++) r[PARTY + 1 + i] = name.charCodeAt(i);
  r[PARTY + 0x14] = 3;
  r[PARTY + 0x25] = 2;
  r[PARTY + 0x26] = 18;
  r[PARTY + 0x55] = skill;
  r[PARTY + 0x5d] = 7;
  r[PARTY + 0x5f] = 9;
  r[PARTY + 0x63] = 11;
  r[PARTY + 0x65] = 12;
  r[PARTY + 0x6d] = 200;
  r[PARTY + RECORD_BYTES] = 0;
  return r;
}

test("the module is the catalogue line", () => {
  assert.equal(game.id, mightAndMagic.id);
  assert.equal(game.title, mightAndMagic.title);
});

test("the party is read from its records", () => {
  assert.deepEqual(partyView(ram(0, 0, 3)), [
    {
      name: "Tester",
      job: "Cleric",
      level: 2,
      hp: 11,
      hpMax: 12,
      sp: 7,
      spMax: 9,
      age: 18,
      food: 0,
      gold: 200,
      skills: ["Cartographer"],
      condition: "Good",
      jobNumber: 3,
      gems: 0,
      spells: [],
      inn: -1,
      worn: [],
      pack: [],
      conditionByte: 0,
      alignment: 0,
      alignmentBorn: 0,
      noFee: 0,
      priceFactor: 0,
    },
  ]);
  assert.equal(hasCartographer(ram(0, 0)), false);
  assert.equal(hasCartographer(ram(0, 0, 3)), true);
});

test("the Automap setting: as the original by default, always, or off", () => {
  assert.equal(automapMode(null), "with");
  const map = new Automap();
  map.observe(ram(0, 0));
  map.observe(ram(1, 0));
  assert.equal(map.view("with").on, false, "no Cartographer, no map, as the original game");
  assert.equal(map.view("off").on, false);
  const always = map.view("always");
  assert.equal(always.on, true);
  assert.deepEqual(always.cells.map((c) => c >= 0).slice(0, 4), [true, true, false, false]);
  assert.deepEqual(always.party, { x: 1, y: 0, facing: "N" });
  // With a Cartographer the map is the game's own record ($FFF642), not every square stood on.
  const withSkill = ram(2, 0, 3);
  withSkill[0xf642] = 0x20;
  map.observe(withSkill);
  const original = map.view("with");
  assert.equal(original.on, true);
  assert.deepEqual(original.cells.map((c) => c >= 0).slice(0, 4), [false, false, true, false]);
});

test("the record and its notes come back after saving", () => {
  const map = new Automap();
  map.observe(ram(0, 0));
  map.note(0, 3, 0, "  door  north ");
  assert.equal(map.changed, true);
  const again = new Automap();
  again.load(JSON.parse(JSON.stringify(map.save())));
  again.observe(ram(0, 0));
  assert.deepEqual(again.view("always").notes, [{ x: 3, y: 0, text: "door north" }]);
  again.note(0, 3, 0, "");
  assert.deepEqual(again.view("always").notes, []);
});

test("the way to a square goes through known open sides and doors only", () => {
  const map = new Automap();
  for (const x of [0, 1, 2, 3]) map.observe(ram(x, 0));
  const cells = map.view("always").cells;
  assert.equal(sideOf(cells[0], "W"), 3);
  assert.deepEqual(
    routeTo(cells, { x: 0, y: 0 }, { x: 3, y: 1 }),
    [
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 1 },
    ],
    "through the door into a square not yet stood on",
  );
  assert.equal(routeTo(cells, { x: 0, y: 0 }, { x: 5, y: 5 }), null, "walls all round");
  const fewer = new Automap();
  fewer.observe(ram(0, 0));
  assert.equal(routeTo(fewer.view("always").cells, { x: 0, y: 0 }, { x: 3, y: 0 }), null, "not through squares off the map");
});
