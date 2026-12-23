// The battle panel's parts on invented data: what part of the field shows, the turn numbers, and a forecast's words.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Forecast } from "../forecast.ts";
import {
  actionBox,
  boxView,
  chances,
  foesLeft,
  groundWords,
  outcome,
  pastBattle,
  turnsUntil,
  unitOn,
} from "../companion/panels/battleview.ts";
import { forecastCard, panel, unitCard } from "../companion/panels/battle.ts";
import { battle, context, member, unit } from "./fixtures.ts";

const hit: Forecast = {
  kind: "attack",
  attacker: 1,
  target: 0x80,
  what: null,
  hit: [3, 4],
  heal: null,
  back: [1, 2],
  double: 32,
  counter: 8,
  dodge: 0,
  critical: { one: 16, more: 25 },
};

test("turn numbers: 0 moving now, then 1, 2 ...; the fallen and those who have gone are left out", () => {
  assert.deepEqual([...turnsUntil(battle())], [[1, 0], [0x80, 1]]); // biome-ignore format: pairs
  assert.deepEqual([...turnsUntil(battle({ turn: null }))], [[1, 1], [0x80, 2]]); // biome-ignore format: pairs
  assert.equal(turnsUntil(battle({ orderKnown: false })).size, 0);
  assert.equal(foesLeft(battle()), 1);
});

test("the field shows the living with a square to spare, and keeps still while they stay inside", () => {
  const b = battle();
  const box = actionBox(b);
  assert.deepEqual(box, { x: 3, y: 5, w: 4, h: 5 });
  // The part that can be walked to belongs in it.
  const reach = new Array(120).fill(0);
  reach[2 * 12 + 10] = 1;
  assert.deepEqual(actionBox(battle({ reach })), { x: 3, y: 1, w: 9, h: 9 });
  // A step inside what shows moves nothing.
  const stepped = battle({
    units: [unit({ x: 4, y: 8 }), unit({ combatant: 1, x: 4, y: 7 }), unit({ combatant: 0x80, side: "enemy", x: 5, y: 6 })],
  });
  assert.equal(actionBox(stepped, box), box);
  const v = boxView(box, b.area, 400, 300, 10);
  assert.ok(Math.abs(v.z - 300 / (5 * 24)) < 1e-9, "the tighter side decides");
  assert.ok(v.ty + b.area.height * 24 * v.z >= 300 - 1e-6, "never past the field's edge");
});

test("a tap finds the living unit on a square", () => {
  assert.equal(unitOn(battle(), 5, 6)?.combatant, 0x80);
  assert.equal(unitOn(battle(), 7, 5), null, "a fallen one is not there");
});

test("what a hit leaves, the chances and the ground, in words", () => {
  assert.deepEqual(outcome([3, 4], 10), { words: "6-7", left: 6, falls: "no" });
  assert.deepEqual(outcome([3, 4], 4), { words: "0-1", left: 0, falls: "maybe" });
  assert.deepEqual(outcome([4, 4], 4), { words: "Falls", left: 0, falls: "sure" });
  assert.deepEqual(chances(hit), [["CRITICAL", "1/16"], ["TWICE", "1/32"]]); // biome-ignore format: pairs
  const land = new Array(120).fill(30);
  assert.equal(groundWords(battle({ land }), 0, 0), "Plains: -30% damage");
  assert.equal(groundWords(battle({ land: land.fill(0) }), 0, 0), "Plains: no cover");
  assert.equal(groundWords(battle({ terrain: [] }), 0, 0), "");
});

test("the cards: who is to act, and what the attack would do", () => {
  const b = battle();
  const ctx = context(
    {
      roster: [member(), member({ index: 1, name: "DEF" })],
      names: { item: {}, class: {}, spell: {}, ally: {}, enemy: { 7: "HUGE RAT" } },
    },
    { battle: b },
  );
  assert.match(unitCard(ctx, b, b.units[1], true), /Def/);
  const card = forecastCard(ctx, b, hit);
  assert.match(card, /Huge Rat/);
  assert.match(card, /3-4/);
  assert.match(card, /Hits back 1\/8: 1-2/);
  assert.match(forecastCard(ctx, b, { ...hit, back: null }), /Cannot hit back/);
  assert.match(forecastCard(ctx, b, { ...hit, hit: [9, 9] }), /Falls/);
  assert.match(
    forecastCard(ctx, b, { ...hit, kind: "spell", what: { index: 0, level: 1 }, target: 1, hit: null, heal: 6, back: null }),
    /Heals 6/,
  );
  assert.equal(forecastCard(ctx, b, { ...hit, target: 0x99 }), "", "a target not on the field");
});

test("a battle fought before, in two short lines", () => {
  const rec = {
    attempt: 1,
    battleIndex: 1,
    map: 9,
    startedAt: null,
    endedAt: null,
    result: "won" as const,
    rounds: 1,
    turns: [],
    fell: [{ combatant: 2, side: "ally" as const, kind: 2, round: 1 }, { combatant: 0x81, side: "enemy" as const, kind: 7, round: 2 }], // biome-ignore format: pairs
    enemiesSeen: [],
    levelUps: [],
    lines: [],
    moneyDelta: 30,
  };
  const p = pastBattle(rec);
  assert.equal(p.result, "Won");
  assert.equal(p.more, "1 round, 1 foe beaten, 1 of yours fell, 30 gold");
  assert.equal(pastBattle({ ...rec, result: "interrupted" }).result, "Not finished");
});

test("the panel's shape and its tab's count", () => {
  assert.equal(panel.id, "battle");
  assert.equal(panel.count!(context({}, { battle: battle() })), "1");
  assert.equal(panel.count!(context()), "");
});
