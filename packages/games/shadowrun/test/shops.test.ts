// The shops (shops.ts), the danger line (panels.ts, dangerView) and their drawing helpers
// (companion/shopsdraw.ts, draw.ts labelName): first from made-up memory; then, with a ROM in
// the library, the shops' tables as the game keeps them. Skipped without the ROM. The expectations
// are counts, kinds and the formula, not the game's text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { MENTAL, NAME, PHYSICAL, RECORD, dangerView, low, partyViews } from "../panels.ts";
import { SHOP_COUNT, SHOP_PLACES, itemList, negotiationOff, shopAt, shopList, shopsView } from "../shops.ts";
import { districtName, placeName } from "../names.ts";
import { dangerText, shopLine, shopPick } from "../companion/shopsdraw.ts";
import { labelName } from "../companion/draw.ts";
import { shadowrunRom, startAt, stateFile } from "../bot/run.ts";
import { AreaTracker } from "../panels.ts";
import type { MapMark } from "../panels.ts";

/** The in-use flags of a record (objects.ts, +$10). */
const IN_USE_AT = 0x10;

function ram(physical: number, mental: number, others = 0): Uint8Array {
  const r = new Uint8Array(0x10000);
  r.set(
    [..."RUNNER    "].map((c) => c.charCodeAt(0)),
    RECORD + NAME,
  );
  r[RECORD + PHYSICAL] = physical;
  r[RECORD + MENTAL] = mental;
  for (let n = 0; n < others; n++) r[RECORD + (5 + n) * 0x100 + IN_USE_AT] = 1;
  return r;
}

test("danger line: on under a third of either health, with the others in the area counted", () => {
  assert.equal(low(3), true);
  assert.equal(low(4), false);
  assert.equal(dangerView(ram(10, 10, 2)).on, false);
  const v = dangerView(ram(3, 10, 2));
  assert.equal(v.on, true);
  assert.equal(v.others, 2);
  assert.deepEqual(v.members, [{ name: "RUNNER", physical: 3, mental: 10 }]);
  assert.equal(dangerView(ram(9, 2)).on, true);
  assert.equal(dangerText(v), "RUNNER 30% / 100%; 2 others in the area");
  // No one in the party (before a game): off.
  assert.equal(dangerView(new Uint8Array(0x10000)).on, false);
  // A hired runner low turns it on too.
  const r = ram(10, 10);
  r.set(
    [..."SIDEKICK  "].map((c) => c.charCodeAt(0)),
    RECORD + 0x100 + NAME,
  );
  r[RECORD + 0x100 + IN_USE_AT] = 1;
  r[RECORD + 0x100 + PHYSICAL] = 1;
  r[RECORD + 0x100 + MENTAL] = 10;
  assert.equal(partyViews(r).length, 2);
  assert.equal(dangerView(r).on, true);
});

test("shops: a list entry's price is the item's own, or in tenths of it; a clip's is its third byte", () => {
  const rom = new Uint8Array(0xe0000);
  // Item 4 costs 500, item 13 (a grenade) 180.
  rom.set([0x01, 0xf4], 0xd4540 + 4 * 0x30 + 0x22);
  rom.set([0x00, 0xb4], 0xd4540 + 13 * 0x30 + 0x22);
  rom.set([4, 0, 11, 13, 6, 20, 0x45, 0, 40, 4, 0, 0, 0xff], 0xd0000);
  const items = itemList(rom, 0xd0000, false);
  assert.deepEqual(
    items.map((i) => [i.price, i.note]),
    [
      [550, ""],
      [360, "6 to a box"],
      [40, "each"],
      [500, ""],
    ],
  );
  assert.deepEqual(shopLine({ name: "A gun", price: 1500, note: "" }), { name: "A gun", price: "¥1,500" });
  assert.deepEqual(shopLine({ name: "Attack", price: 0, note: "" }), { name: "Attack", price: "" });
  // Negotiation: 1/32 off a point above the threshold (2), up to 10 points.
  assert.equal(negotiationOff(rom, 2), 0);
  assert.equal(negotiationOff(rom, 6), 4 / 32);
  assert.equal(negotiationOff(rom, 30), 10 / 32);
  // No tables: no shops.
  assert.deepEqual(shopList(rom), []);
  assert.equal(shopsView(rom, ram(10, 10), 2).on, false);
  assert.equal(labelName({ x: 0, y: 0, kind: "door", name: "A Shop", shop: "Gun shop" }), "¥ A Shop");
  assert.equal(labelName({ x: 0, y: 0, kind: "door", name: "A Bar" }), "A Bar");
});

const rom = shadowrunRom();

test("shops in the ROM: 12, each behind the way in of its own name, with stock and prices", { skip: !rom && "no Shadowrun ROM" }, () => {
  const shops = shopList(rom!);
  assert.equal(shops.length, SHOP_COUNT);
  for (const s of shops) {
    // The place table names the shop's way in with the shop's name ("Dr. Bob's" is "Dr. Bob's ..." there).
    assert.ok(placeName(rom!, s.district, s.place).startsWith(s.name), `${s.name} at ${s.district}:${s.place}`);
    assert.ok(districtName(rom!, s.district));
    assert.ok(s.sections.length > 0, s.name);
    for (const sec of s.sections) for (const i of sec.items) assert.ok(i.name && /^[ -~]+$/.test(i.name), `${s.name}: ${i.name}`);
    assert.equal(shopAt(rom!, s.district, s.place), s);
  }
  const kinds = SHOP_PLACES.map((p) => p.kinds.join("+"));
  assert.deepEqual(kinds, [
    "guns",
    "guns",
    "guns+decks",
    "magic",
    "magic",
    "magic",
    "decks",
    "cyberware",
    "cyberware",
    "cyberware",
    "cyberware",
    "cyberware",
  ]);
  // Every gun, kit, armour, cyberdeck and cyberware line has a price; every gun shop sells clips.
  for (const s of shops)
    for (const sec of s.sections)
      if (!sec.title.startsWith("Programs")) for (const i of sec.items) assert.ok(i.price > 0, `${s.name}: ${i.name}`);
  for (const n of [0, 1, 2]) assert.ok(shops[n].sections.find((x) => x.title === "Kit")!.items.some((i) => i.name === "Gun clips"));
  // Cyberware: eight in every cyberware shop.
  for (const n of [7, 8, 9, 10, 11]) assert.equal(shops[n].sections[0].items.length, 8);
  // The view picks the district's first shop.
  const v = shopsView(rom!, ram(10, 10), 2);
  assert.equal(v.districts.length, 7);
  assert.equal(shops[shopPick(v, -1)].district, 2);
  assert.equal(shopPick(v, 6), 6);
});

const o2 = stateFile("sr_o2.state");

test("the map's ways in carry their shop: Redmond Barrens has a gun shop and a cyberware shop", {
  skip: (!rom || !o2) && "no ROM or no saved position sr_o2",
}, () => {
  const m = startAt(rom!, o2!);
  for (let i = 0; i < 30; i++) m.runFrame();
  const tracker = new AreaTracker(rom!);
  tracker.observe(m.ram);
  const shops = (tracker as unknown as { marks: MapMark[] }).marks.filter((k) => k.shop).map((k) => k.shop);
  assert.deepEqual(shops.sort(), ["Cyberware", "Gun shop"]);
});
