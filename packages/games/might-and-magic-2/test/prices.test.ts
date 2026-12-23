// Might and Magic II: the training and temple prices (prices.ts). The formulas on made-up
// tables; with a ROM in the library (skipped without it) the tables as read and the figures the
// game's own routines gave when run on the machine with set-up memory.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findGames } from "../../library.ts";
import { alignmentPrice, healingPrice, priceView, readPriceTables, trainingPrice } from "../prices.ts";
import type { PriceTables } from "../prices.ts";
import { SERVICES } from "../places.ts";
import { PARTY, partyView } from "../panels.ts";

const found = findGames().find((g) => g.known.game.id === "might-and-magic-2");
const T: PriceTables = { scale: [1, 5, 2, 3, 2], donation: [100, 500, 200, 300, 200] };
const member = (over: Partial<ReturnType<typeof partyView>[number]> = {}) =>
  ({
    name: "Ana",
    level: 1,
    hp: 5,
    hpMax: 5,
    conditionByte: 0,
    alignment: 1,
    alignmentBorn: 1,
    noFee: 0,
    priceFactor: 0,
    ...over,
  }) as ReturnType<typeof partyView>[number];

test("training is the town's multiplier times (level + 1) times 50, free when the fee byte is set", () => {
  assert.equal(trainingPrice(T, 0, member({ level: 1 })), 100);
  assert.equal(trainingPrice(T, 1, member({ level: 5 })), 1500);
  assert.equal(trainingPrice(T, 4, member({ level: 12 })), 1300);
  assert.equal(trainingPrice(T, 4, member({ level: 255 })), 2 * 255 * 50, "the game stops adding one at 255");
  assert.equal(trainingPrice(T, 1, member({ noFee: 1 })), 0);
});

test("healing: 10 for a hurt or ailing member, 100 for $80 or more, 1000 for $FF, none for the well; times the factor and the town", () => {
  assert.equal(healingPrice(T, 2, member({ hp: 3 })), 20);
  assert.equal(healingPrice(T, 2, member()), 0);
  assert.equal(healingPrice(T, 3, member({ conditionByte: 0x40 })), 30);
  assert.equal(healingPrice(T, 1, member({ conditionByte: 0x81 })), 500);
  assert.equal(healingPrice(T, 1, member({ conditionByte: 0xff })), 5000);
  assert.equal(healingPrice(T, 3, member({ conditionByte: 0x81, priceFactor: 2 })), 600);
});

test("alignment costs 100 times the factor and the town only when the two bytes differ", () => {
  assert.equal(alignmentPrice(T, 4, member()), 0);
  assert.equal(alignmentPrice(T, 4, member({ alignment: 2, alignmentBorn: 1 })), 200);
  assert.equal(alignmentPrice(T, 4, member({ alignment: 2, alignmentBorn: 1, priceFactor: 2 })), 400);
});

test("the view says each charge in words, and has none outside the five towns", () => {
  const v = priceView(T, 1, [member({ conditionByte: 0x81 }), member({ name: "Bo", noFee: 1 })]);
  assert.equal(v?.donation, 500);
  assert.deepEqual(v?.lines[0], { name: "Ana", training: "500 gold", healing: "500 gold", alignment: "none needed" });
  assert.deepEqual([v?.lines[1].training, v?.lines[1].healing], ["free", "none needed"]);
  assert.equal(priceView(T, 11, []), null);
  assert.equal(priceView(T, -1, []), null);
});

test("the party view carries the bytes the price routines read", () => {
  const r = new Uint8Array(0x10000);
  r[PARTY] = 1;
  r[PARTY + 1] = 65;
  r[PARTY + 0x0e] = 1;
  r[PARTY + 0x12] = 2;
  r[PARTY + 0x6e] = 3;
  r[PARTY + 0x75] = 4;
  r[PARTY + 0x2b] = 0x81;
  const [m] = partyView(r);
  assert.deepEqual([m.noFee, m.alignmentBorn, m.alignment, m.priceFactor, m.conditionByte], [1, 2, 3, 4, 0x81]);
});

test("a ROM with a zero multiplier gives no tables", () => {
  assert.equal(readPriceTables(new Uint8Array(0xc0000)), null);
  assert.equal(readPriceTables(new Uint8Array(10)), null);
});

test("a ROM in the library gives the tables the routines use, and the donations the town board states", {
  skip: found ? false : "no Might and Magic ROM found",
}, () => {
  const t = readPriceTables(new Uint8Array(readFileSync(found!.path)));
  assert.deepEqual(t, T);
  for (let area = 0; area < 5; area++) {
    const temple = SERVICES.find((s) => s.area === area && s.kind === "temple");
    assert.ok(temple?.what.includes(`a donation of ${t!.donation[area]};`), `town ${area}'s donation agrees with the board`);
  }
});
