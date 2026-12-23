// The panels' model (panels.ts) replaying invented logged events, and the live battle.

import { test } from "node:test";
import assert from "node:assert/strict";
import { condition } from "../decode.ts";
import type { Battle, BattleUnit, Member } from "../decode.ts";
import { encodeSquares } from "../seen.ts";
import { PanelModel, liveBattle } from "../panels.ts";
import type { LoggedEventLike } from "../panels.ts";

const NO_NAMES = { item: {}, class: {}, spell: {}, ally: {}, enemy: {} };

function mem(
  index: number,
  v: { cls?: number; level?: number; hp?: number; items?: number[]; spells?: number[]; name?: string } = {},
): Member {
  return {
    index,
    name: v.name ?? "Aaa",
    class: v.cls ?? 0,
    level: v.level ?? 1,
    hp: v.hp ?? 10,
    hpMax: 10,
    mp: 0,
    mpMax: 0,
    attack: 5,
    defence: 5,
    agility: 5,
    move: 5,
    base: { attack: 5, defence: 5, agility: 5, move: 5 },
    items: (v.items ?? []).map((i) => ({ index: i, equipped: false, broken: false })),
    spells: (v.spells ?? []).map((s) => ({ index: s, level: 1 })),
    condition: condition(0),
    experience: 0,
    kills: 0,
    defeats: 0,
    active: true,
  };
}

let seq = 0;
const ev = (type: string, fields: Record<string, unknown> = {}): LoggedEventLike => ({
  type,
  seq: ++seq,
  frame: seq * 10,
  map: 2,
  battle: null,
  scene: "",
  session: "s1",
  at: `2026-01-01T00:00:${String(seq % 60).padStart(2, "0")}.000Z`,
  ...fields,
});
const replay = (events: LoggedEventLike[]) => {
  const m = new PanelModel("tagA");
  for (const e of events) m.apply(e);
  return m;
};

test("the roster: a full record replaces everyone, a partial one updates, 'left' removes", () => {
  const m = replay([
    ev("member_joined", { member: 0 }),
    ev("party_update", { full: true, members: [mem(0), mem(1), mem(2)], left: [] }),
    ev("party_update", { full: false, members: [mem(1, { hp: 4 })], left: [2] }),
  ]);
  let v = m.view(NO_NAMES);
  assert.deepEqual(
    v.roster.map((r) => [r.index, r.hp]),
    [
      [0, 10],
      [1, 4],
    ],
  );
  m.apply(ev("party_update", { full: true, members: [mem(1)], left: [] }));
  v = m.view(NO_NAMES);
  assert.deepEqual(
    v.roster.map((r) => r.index),
    [1],
    "a full record replaces the roster",
  );
  assert.equal(v.roster[0].joinedAt, "2026-01-01T00:00:02.000Z", "joined when first recorded");
  assert.equal(m.skipped, 0);
});

test("growth: the same level twice is one gain; a spell learned and a class change come from the next record", () => {
  const m = replay([
    ev("party_update", { full: true, members: [mem(0, { cls: 3, level: 1, spells: [4] })], left: [] }),
    ev("level_gained", { member: 0, level: 2, gains: { hp: 2, mp: 1, attack: 1, defence: 0, agility: 3 } }),
    ev("level_gained", { member: 0, level: 2, gains: { hp: 9, mp: 9, attack: 9, defence: 9, agility: 9 } }),
    ev("party_update", { full: false, members: [mem(0, { cls: 9, level: 2, spells: [4, 6] })], left: [] }),
    ev("level_gained", { member: 0, level: 3, gains: {} }),
    ev("party_update", { full: false, members: [mem(0, { cls: 9, level: 3, spells: [4, 6] })], left: [] }),
  ]);
  const v = m.view(NO_NAMES);
  const ups = v.growth[0];
  assert.equal(ups.length, 2);
  assert.deepEqual(ups[0].gains, { hp: 2, mp: 1, attack: 1, defence: 0, agility: 3 });
  assert.equal(ups[0].spellLearned, 6);
  assert.equal(ups[0].classFrom, 3);
  assert.equal(ups[1].level, 3);
  assert.equal(ups[1].spellLearned, null);
  assert.equal(ups[1].classFrom, null);
  assert.deepEqual(ups[1].gains, { hp: 0, mp: 0, attack: 0, defence: 0, agility: 0 });
  assert.deepEqual(v.roster[0].classes, [3, 9]);
});

test("battles: attempts are numbered, one left open is interrupted by the next, results are kept", () => {
  const m = replay([
    ev("map_entered", { map: 20 }),
    ev("battle_started", { battleIndex: 4, map: 20 }),
    ev("battle_started", { battleIndex: 4, map: 20 }),
    ev("money_changed", { delta: 30, money: 130 }),
    ev("level_gained", { member: 1, level: 5, gains: {} }),
    ev("battle_round", { battleIndex: 4, round: 2 }),
    ev("battle_round", { battleIndex: 4, round: 1 }),
    ev("text_line", { battle: 4, text: "Zzz", kind: "battle" }),
    ev("battle_ended", { battleIndex: 4, result: "won" }),
    ev("battle_started", { battleIndex: 5, map: 21 }),
    ev("battle_ended", { battleIndex: 5, result: "strange" }),
    ev("battle_ended", { battleIndex: 6, result: "lost" }),
  ]);
  const v = m.view(NO_NAMES);
  assert.deepEqual(
    v.battles.map((b) => [b.attempt, b.battleIndex, b.result]),
    [
      [1, 4, "interrupted"],
      [2, 4, "won"],
      [3, 5, "unknown"],
      [4, 6, "lost"],
    ],
  );
  const b = v.battles[1];
  assert.equal(b.moneyDelta, 30);
  assert.deepEqual(b.levelUps, [{ member: 1, level: 5 }]);
  assert.equal(b.rounds, 2, "the highest round");
  assert.equal(b.lines.length, 1);
  assert.ok(b.endedAt);
  assert.equal(v.battles[3].startedAt, null, "an end without a start");
  assert.equal(m.openBattle, null);
  assert.deepEqual(v.maps.find((r) => r.map === 20)!.battles, [4]);
  assert.equal(v.money, 130);
});

test("a battle's record keeps every turn and fall", () => {
  const m = replay([
    ev("battle_started", { battleIndex: 4, map: 20 }),
    ev("enemy_seen", { battleIndex: 4, combatant: 0x81, kind: 12, x: 1, y: 1 }),
    ev("enemy_seen", { battleIndex: 4, combatant: 0x81, kind: 12, x: 2, y: 2 }), // the same one again
    ev("battle_round", { battleIndex: 4, round: 1 }),
    ev("battle_turn", { battleIndex: 4, round: 1, combatant: 0 }),
    ev("battle_turn", { battleIndex: 4, round: 1, combatant: 0x81 }),
    ev("battle_turn", { battleIndex: 4, round: 1, combatant: 0x82 }),
    ev("unit_fell", { battleIndex: 4, combatant: 0x82, side: "enemy", kind: 13 }),
    ev("unit_fell", { battleIndex: 4, combatant: 0x81, side: "enemy", kind: 12 }),
    ev("unit_fell", { battleIndex: 4, combatant: 1, side: "ally", kind: 2 }),
  ]);
  const b = m.view(NO_NAMES).battles[0];
  assert.deepEqual(b.enemiesSeen, [{ combatant: 0x81, kind: 12 }]);
  assert.deepEqual(
    b.turns.map((t) => t.combatant),
    [0, 0x81, 0x82],
  );
  assert.deepEqual(
    b.fell.map((f) => [f.combatant, f.side, f.round]),
    [
      [0x82, "enemy", 1],
      [0x81, "enemy", 1],
      [1, "ally", 1],
    ],
  );
});

test("squares seen accumulate per map with their bounds", () => {
  const sq = (x: number, y: number) => y * 64 + x;
  const m = replay([
    ev("map_seen", { map: 7, squares: encodeSquares([sq(3, 4), sq(4, 4)]), count: 2, position: { x: 3.5, y: 4 } }),
    ev("map_seen", { map: 7, squares: encodeSquares([sq(4, 4), sq(10, 1)]), count: 2, position: null }),
    ev("map_seen", { map: 8, squares: "", count: 0, position: null }),
  ]);
  const v = m.view(NO_NAMES);
  const r = v.maps.find((x) => x.map === 7)!;
  assert.equal(r.squares, 3);
  assert.deepEqual(r.bounds, { x0: 3, y0: 1, x1: 10, y1: 4 });
  assert.equal(r.seen, encodeSquares([sq(3, 4), sq(4, 4), sq(10, 1)]));
  assert.deepEqual(r.lastPosition, { x: 3.5, y: 4 }, "a later event without a place keeps the last one");
  assert.equal(r.visits, 1);
  assert.equal(m.seenGrid(7)![sq(10, 1)], 1);
  const empty = v.maps.find((x) => x.map === 8)!;
  assert.equal(empty.squares, 0);
  assert.equal(empty.bounds, null);
});

test("labels for maps, speakers and the playthrough; an empty label clears", () => {
  const m = replay([
    ev("label_set", { what: "map", index: 4, label: "Aaa" }),
    ev("label_set", { what: "speaker", index: 9, label: "Bbb" }),
    ev("label_set", { what: "map", index: 5, label: "Ccc" }),
    ev("label_set", { what: "map", index: 5, label: "" }),
    ev("label_set", { what: "playthrough", label: "Ddd" }),
    ev("label_set", { what: "speaker", index: 2, label: "x".repeat(100) }),
  ]);
  let v = m.view(NO_NAMES);
  assert.deepEqual(v.labels.map, { 4: "Aaa" });
  assert.equal(v.labels.speaker[9], "Bbb");
  assert.equal(v.labels.speaker[2].length, 80);
  assert.equal(v.label, "Ddd");
  m.apply(ev("label_set", { what: "playthrough", label: "" }));
  v = m.view(NO_NAMES);
  assert.equal(v.label, "tagA", "back to the playthrough's own name");
  m.apply(ev("label_set", { what: "nonsense", index: 1, label: "Eee" }));
  assert.equal(m.skipped, 0, "an unknown label kind is ignored");
});

test("malformed events are counted and never thrown", () => {
  const m = new PanelModel("tagA");
  const bad: unknown[] = [
    null,
    undefined,
    ev("party_update", { full: false, members: [{ index: -1 }] }),
    ev("party_update", { full: false, members: [null] }),
    ev("party_update", { full: false, members: [{ index: 40 }] }),
    ev("member_joined", {}),
    ev("member_joined", { member: 99 }),
    ev("level_gained", { level: 2 }),
    ev("label_set", { what: "map", label: "Aaa" }),
  ];
  for (const e of bad) assert.doesNotThrow(() => m.apply(e as LoggedEventLike));
  assert.equal(m.skipped, bad.length);
  // Odd but readable events are taken.
  for (const e of [
    ev("map_seen", { map: 3, squares: 42 }),
    ev("battle_ended", {}),
    ev("mystery"),
    ev("shop_seen", { items: "no" }),
    ev("storage_update", { items: [1, -1, 300, 2.5, "x", 2] }),
  ])
    assert.doesNotThrow(() => m.apply(e));
  assert.equal(m.skipped, bad.length);
  const v = m.view(NO_NAMES);
  assert.deepEqual(v.storage, { items: [1, 2] });
  assert.deepEqual(v.roster, []);
});

test("names are allowed only for indexes the records hold", () => {
  const m = replay([
    ev("member_joined", { member: 3 }),
    ev("party_update", { full: true, members: [mem(0, { cls: 5, items: [10, 11], spells: [7] })], left: [] }),
    ev("storage_update", { items: [20] }),
    ev("shop_seen", { shop: 1, items: [30, 31] }),
    // An enemy's kind only from enemy_seen in the open battle.
    ev("battle_started", { battleIndex: 2, map: 9 }),
    ev("unit_fell", { battleIndex: 2, combatant: 0x84, side: "enemy", kind: 41 }),
    ev("battle_turn", { battleIndex: 2, round: 1, combatant: 0x85 }),
    ev("enemy_seen", { battleIndex: 2, combatant: 0x80, kind: 40, x: 0, y: 0 }),
    ev("battle_ended", { battleIndex: 2, result: "won" }),
    ev("enemy_seen", { battleIndex: 2, combatant: 0x81, kind: -3, x: 0, y: 0 }), // not a kind
    ev("enemy_seen", { battleIndex: 2, combatant: 0x82, kind: 1.5, x: 0, y: 0 }), // not a kind
  ]);
  const sorted = (s: Set<number>) => [...s].sort((a, b) => a - b);
  assert.deepEqual(sorted(m.held.ally), [0, 3]);
  assert.deepEqual(sorted(m.held.class), [5]);
  assert.deepEqual(sorted(m.held.spell), [7]);
  assert.deepEqual(sorted(m.held.item), [10, 11, 20, 30, 31]);
  assert.deepEqual(sorted(m.held.enemy), [40]);
});

test("an item event without an item allows no name", () => {
  const m = replay([ev("item_gained", { member: 0 }), ev("item_lost", { member: 0, item: -2 }), ev("item_gained", { member: 0, item: 3 })]);
  assert.deepEqual([...m.held.item], [3]);
});

test("an enemy sighting without a kind allows no name", () => {
  const m = replay([ev("battle_started", { battleIndex: 2, map: 9 }), ev("enemy_seen", { battleIndex: 2, combatant: 0x80 })]);
  assert.deepEqual([...m.held.enemy], []);
});

test("a battle's details with no battle of that index open open one; an open one of another index is interrupted", () => {
  for (const type of ["enemy_seen", "battle_round", "battle_turn", "unit_fell"]) {
    const fields = { battleIndex: 7, combatant: 0x80, kind: 5, round: 0, side: "enemy", x: 0, y: 0, map: 30 };
    // The log begins in the middle of a battle.
    let m = replay([ev(type, fields)]);
    let b = m.view(NO_NAMES).battles;
    assert.deepEqual(
      b.map((r) => [r.attempt, r.battleIndex, r.result, r.map]),
      [[1, 7, "in progress", 30]],
      type,
    );
    assert.equal(m.openBattle!.battleIndex, 7);
    // Another battle was open.
    m = replay([ev("battle_started", { battleIndex: 4, map: 20 }), ev(type, fields)]);
    b = m.view(NO_NAMES).battles;
    assert.deepEqual(
      b.map((r) => [r.attempt, r.battleIndex, r.result]),
      [
        [1, 4, "interrupted"],
        [2, 7, "in progress"],
      ],
      type,
    );
    // The same battle open: no new record.
    m = replay([ev("battle_started", { battleIndex: 7, map: 30 }), ev(type, fields)]);
    assert.equal(m.view(NO_NAMES).battles.length, 1, type);
    // A battle that has ended: the details open a new attempt.
    m = replay([
      ev("battle_started", { battleIndex: 7, map: 30 }),
      ev("battle_ended", { battleIndex: 7, result: "won" }),
      ev(type, fields),
    ]);
    assert.deepEqual(
      m.view(NO_NAMES).battles.map((r) => [r.attempt, r.result]),
      [
        [1, "won"],
        [2, "in progress"],
      ],
      type,
    );
  }
  // A malformed battle index opens nothing.
  const m = replay([ev("battle_turn", { battleIndex: "x", round: 1, combatant: 0 })]);
  assert.deepEqual(m.view(NO_NAMES).battles, []);
  // Recorded on the battle it opened.
  const n = replay([
    ev("enemy_seen", { battleIndex: 7, combatant: 0x80, kind: 5 }),
    ev("battle_turn", { battleIndex: 7, round: 0, combatant: 0x80 }),
  ]);
  assert.deepEqual(n.openBattle!.enemiesSeen, [{ combatant: 0x80, kind: 5 }]);
  assert.deepEqual(n.openBattle!.turns, [{ round: 0, combatant: 0x80 }]);
  // A state loaded outside the battle closes it: later money is not booked to it; one loaded inside it keeps it open.
  const j = replay([
    ev("battle_started", { battleIndex: 5, battle: 5 }),
    ev("state_jump", { battle: null }),
    ev("money_changed", { money: 100, delta: -200 }),
  ]);
  assert.deepEqual(
    j.view(NO_NAMES).battles.map((r) => [r.result, r.moneyDelta]),
    [["interrupted", 0]],
  );
  const k = replay([ev("battle_started", { battleIndex: 5, battle: 5 }), ev("state_jump", { battle: 5 })]);
  assert.equal(k.openBattle!.battleIndex, 5);
  assert.deepEqual([...n.held.enemy], [5]);
});

function unit(combatant: number, v: { kind?: number; x?: number; y?: number; hp?: number; onScreen?: boolean } = {}): BattleUnit {
  return {
    combatant,
    side: combatant & 0x80 ? "enemy" : "ally",
    kind: v.kind ?? 1,
    x: v.x ?? 0,
    y: v.y ?? 0,
    hp: v.hp ?? 10,
    hpMax: 10,
    mp: 0,
    mpMax: 0,
    level: 1,
    attack: 5,
    defence: 5,
    agility: 5,
    move: 5,
    items: [],
    spells: [],
    condition: condition(0),
    entity: null,
    onScreen: v.onScreen ?? true,
  };
}

function battle(units: BattleUnit[], order: number[], place: number | null): Battle {
  return {
    index: 3,
    area: { x: 10, y: 20, width: 3, height: 2 },
    units,
    order,
    turn: place === null ? null : { place, combatant: order[place], side: order[place] & 0x80 ? "enemy" : "ally" },
    cursor: { x: 11, y: 21 },
  };
}

const more = { terrain: [0, 1, 2, 3, 4, 5], reachOf: (): [number, number] => [1, 1], spriteOf: (u: BattleUnit) => 60 + u.kind };

test("live: every unit on the field with its figures, and the round's order with who has gone or fallen", () => {
  const b = battle(
    [unit(0, { x: 1, y: 1, kind: 4 }), unit(1, { hp: 0 }), unit(0x80, { x: 2, y: 1, hp: 3, kind: 20, onScreen: false })],
    [0, 0x80, 1, 0x82],
    1,
  );
  const live = liveBattle(b, 6, [0, 0x80, 1, 0x82], 2, "enemy acting", { ...more, leader: 0x80 });
  assert.deepEqual(
    live.units.map((u) => [u.combatant, u.x, u.y, u.hp, u.sprite, u.attackReach[1]]),
    [
      [0, 1, 1, 10, 64, 1],
      [1, 0, 0, 0, 61, 1],
      [0x80, 2, 1, 3, 80, 1],
    ],
  );
  assert.deepEqual(
    live.order.map((o) => [o.combatant, o.side, o.kind, o.done, o.fallen]),
    [
      [0, "ally", 4, true, false],
      [0x80, "enemy", 20, false, false],
      [1, "ally", 1, false, true],
      [0x82, "enemy", 0, false, true],
    ],
  );
  assert.deepEqual([live.turn, live.orderKnown, live.round, live.map, live.leader, live.acting], [0x80, true, 2, 6, 0x80, "enemy acting"]);
  assert.deepEqual(live.cursor, { x: 11, y: 21 });
  assert.deepEqual(live.terrain, more.terrain);
});

test("live: no order before the game builds it", () => {
  const before = liveBattle(battle([unit(0)], [], null), 6, null, 0, "", more);
  assert.equal(before.orderKnown, false);
  assert.deepEqual(before.order, []);
  assert.equal(before.turn, null);
});

test("squares an older log counted from a battlefield's corner are moved to their place on the map", () => {
  const sq = (x: number, y: number) => y * 64 + x;
  const m = new PanelModel("", undefined, (n) => (n === 4 ? { x: 10, y: 20 } : null));
  m.apply(ev("map_seen", { map: 7, battle: 4, squares: encodeSquares([sq(1, 2)]), count: 1, position: null }));
  m.apply(ev("map_seen", { map: 7, battle: 4, squares: encodeSquares([sq(3, 3)]), count: 1, position: null, placed: true }));
  assert.equal(m.view(NO_NAMES).maps[0].seen, encodeSquares([sq(3, 3), sq(11, 22)]));
});

test("loading the game's own save takes the maps back to what was seen when it was saved", () => {
  const sq = (x: number, y: number) => y * 64 + x;
  const seen = (map: number, list: number[]) => ev("map_seen", { map, squares: encodeSquares(list), count: list.length, position: null });
  const m = replay([
    seen(3, [sq(1, 1)]),
    ev("game_saved", { slot: 0 }),
    seen(3, [sq(2, 1), sq(9, 9)]),
    seen(4, [sq(5, 5)]),
    ev("game_loaded", { slot: 1 }), // a slot never saved here: nothing changes
  ]);
  assert.equal(m.view(NO_NAMES).maps.find((x) => x.map === 3)!.squares, 3);
  m.apply(ev("game_loaded", { slot: 0 }));
  const v = m.view(NO_NAMES);
  assert.deepEqual(
    v.maps.map((x) => [x.map, x.squares, x.seen]),
    [
      [3, 1, encodeSquares([sq(1, 1)])],
      [4, 0, ""],
    ],
  );
  assert.equal(v.maps.find((x) => x.map === 3)!.bounds!.x1, 1);
});
