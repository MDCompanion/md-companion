// The force panel's parts on invented members.

import { test } from "node:test";
import assert from "node:assert/strict";
import { gainWords, lineUp, memberCard, memberPage, panel, promotion } from "../companion/panels/party.ts";
import { context, item, member } from "./fixtures.ts";

test("the line-up: fighters first, then those waiting", () => {
  const roster = [member({ index: 0 }), member({ index: 1, active: false }), member({ index: 2 })];
  assert.deepEqual(
    lineUp(roster).map((m) => m.index),
    [0, 2, 1],
  );
  assert.equal(panel.id, "party");
});

test("promotion: how far off, ready, and nothing once promoted", () => {
  assert.deepEqual(promotion({ class: 2, level: 5 }), { words: "Promotes from level 20", ready: false });
  assert.equal(promotion({ class: 2, level: 20 })!.ready, true);
  assert.equal(promotion({ class: 12, level: 3 }), null);
});

test("a level's gains leave out what did not grow", () => {
  const up = {
    level: 3,
    gains: { hp: 2, mp: 0, attack: 1, defence: 0, agility: 0 },
    spellLearned: null,
    classFrom: null,
    at: null,
    battle: null,
  };
  assert.equal(gainWords(up), "HP +2  ATT +1");
});

test("a card: name, figures, the fallen marked; names are escaped", () => {
  const m = member({ index: 3 });
  assert.match(memberCard(context({ roster: [m] }), m), /data-member="3"/);
  assert.match(memberCard(context({ roster: [m] }), m), />Abc</);
  const down = member({ hp: 0 });
  assert.match(memberCard(context({ roster: [down] }), down), /Fallen/);
  const odd = member({ name: "<b>x" });
  assert.doesNotMatch(memberCard(context({ roster: [odd] }), odd), /<b>x/);
});

test("a member's page: what each thing carried does", () => {
  const m = member({ items: [{ index: 9, equipped: true, broken: false }] });
  const view = { ...context().view, roster: [m], facts: { items: { 9: item({ kind: "weapon", attack: 6, reach: [1, 2] }) }, spells: {} } };
  const html = memberPage(context(view), view, m);
  assert.match(html, /ATT \+6/);
  assert.match(html, /Range 1-2/);
  assert.match(html, /42\/100/);
});
