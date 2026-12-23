// The tracker's details for the panels (party_update, map_seen, enemy_seen, rounds, turns, falls),
// on invented work-RAM images.

import { test } from "node:test";
import assert from "node:assert/strict";
import { FLAG, MAP, RECORD, RECORD_SIZE } from "../memory-map.ts";
import { decodeSquares } from "../seen.ts";
import { Tracker } from "../tracker.ts";
import type { GameEvent } from "../tracker.ts";
import { blankRam, put16, putRecord, setFlag } from "./images.ts";

const LETTERS = ["", " ", "A", "B"];
const DETAIL_TYPES = new Set(["party_update", "storage_update", "map_seen", "enemy_seen", "battle_round", "battle_turn", "unit_fell"]);
const types = (events: GameEvent[]) => events.map((e) => e.type);
// deno-lint-ignore no-explicit-any
// biome-ignore lint/suspicious/noExplicitAny: the tests read the fields of many event kinds
const only = (events: GameEvent[], type: string): any[] => events.filter((e) => e.type === type);
const scene = (t: Tracker, frame: number, kind: string, detail = "") =>
  t.hook({ frame, kind: "scene", fields: { kind, detail }, data: new Uint8Array(0) });
const ally = (n: number) => MAP.allies.addr + n * RECORD_SIZE;
const enemy = (n: number) => MAP.enemies.addr + n * RECORD_SIZE;
const clearFlag = (ram: Uint8Array, n: number) => {
  ram[MAP.flags.addr + (n >> 3)] &= ~(0x80 >> (n & 7));
};
/** Moves the camera (plane B, the blank image's plane) so its corner is at (x, y) map pixels. */
const camera = (ram: Uint8Array, x: number, y: number) => {
  put16(ram, MAP.viewB.addr, x * 16);
  put16(ram, MAP.viewB.addr + 2, (y - 8) * 16);
};
/** Writes the round's order list and the place in it. */
const order = (ram: Uint8Array, list: number[], place: number) => {
  ram.fill(0xff, MAP.turnOrder.addr, MAP.turnOrder.addr + 128);
  list.forEach((c, i) => {
    ram[MAP.turnOrder.addr + i * 2] = c;
    ram[MAP.turnOrder.addr + i * 2 + 1] = i;
  });
  ram[MAP.turnPosition.addr] = place * 2;
};

function party(): Uint8Array {
  const ram = blankRam();
  ram[MAP.map.addr] = 3;
  putRecord(ram, MAP.allies.addr, 0, { name: "AB", level: 1, hpMax: 12, cls: 1 });
  putRecord(ram, MAP.allies.addr, 1, { name: "C", level: 1, hpMax: 11, cls: 2 });
  setFlag(ram, FLAG.joined);
  setFlag(ram, FLAG.joined + 1);
  return ram;
}

/** A battle (index 1, area at the map's corner): allies 0 and 1 and enemy 0 on screen, enemy 1 far off. */
function battleRam(): Uint8Array {
  const ram = party();
  ram[MAP.map.addr] = 57;
  ram[MAP.battle.addr] = 1;
  ram.set([0, 0, 40, 40], MAP.battleArea.addr);
  ram[ally(0) + RECORD.x] = 2;
  ram[ally(0) + RECORD.y] = 2;
  ram[ally(1) + RECORD.x] = 4;
  ram[ally(1) + RECORD.y] = 2;
  putRecord(ram, MAP.enemies.addr, 0, { hpMax: 5, x: 3, y: 3, type: 7 });
  putRecord(ram, MAP.enemies.addr, 1, { hpMax: 6, x: 30, y: 30, type: 8 });
  return ram;
}

/** A tracker that saw the battle begin (a snapshot outside it, then the battle): its rounds are counted from 1. */
function battleTracker(): { t: Tracker; ram: Uint8Array } {
  const ram = battleRam();
  const t = new Tracker(LETTERS, { details: true });
  const outside = ram.slice();
  outside[MAP.battle.addr] = 0xff;
  t.update(2, outside);
  assert.ok(types(t.update(4, ram.slice())).includes("battle_started"));
  return { t, ram };
}

test("records: all of them after a jump, then only those changed, at most every 600 frames unless something happened", () => {
  const ram = party();
  const t = new Tracker(LETTERS, { details: true });
  let ev = t.update(4, ram.slice());
  assert.deepEqual(types(ev), ["state_jump", "party_update"]);
  assert.equal(ev[1].type === "party_update" && ev[1].full, true);
  assert.deepEqual(
    only(ev, "party_update")[0].members.map((m: { index: number }) => m.index),
    [0, 1],
  );
  assert.deepEqual(only(ev, "party_update")[0].left, []);

  // Member 1's hit points change: nothing worth keeping happened, so it waits.
  put16(ram, ally(1) + RECORD.hp, 7);
  assert.deepEqual(t.update(8, ram.slice()), []);
  assert.deepEqual(t.update(603, ram.slice()), [], "599 frames after the last record");
  ev = t.update(604, ram.slice());
  assert.deepEqual(types(ev), ["party_update"]);
  assert.equal(ev[0].type === "party_update" && ev[0].full, false);
  assert.deepEqual(
    only(ev, "party_update")[0].members.map((m: { index: number; hp: number }) => [m.index, m.hp]),
    [[1, 7]],
  );

  // Member 0 changes, then a map is entered: reported at once, member 0 only.
  put16(ram, ally(0) + RECORD.hp, 3);
  assert.deepEqual(t.update(608, ram.slice()), []);
  ram[MAP.map.addr] = 4;
  ev = t.update(612, ram.slice());
  assert.deepEqual(types(ev), ["map_entered", "party_update"]);
  assert.deepEqual(
    only(ev, "party_update")[0].members.map((m: { index: number }) => m.index),
    [0],
  );

  // A level: at once.
  ram[ally(1) + RECORD.level] = 2;
  ev = t.update(616, ram.slice());
  assert.deepEqual(types(ev), ["level_gained", "party_update"]);
  assert.deepEqual(
    only(ev, "party_update")[0].members.map((m: { index: number }) => m.index),
    [1],
  );

  // An item: at once.
  put16(ram, ally(0) + RECORD.items, 0x0009);
  ev = t.update(620, ram.slice());
  assert.deepEqual(types(ev), ["item_gained", "party_update"]);

  // A member who leaves the party is reported as left, once the wait is over.
  clearFlag(ram, FLAG.joined + 1);
  assert.deepEqual(t.update(624, ram.slice()), []);
  assert.deepEqual(t.update(1219, ram.slice()), []);
  ev = t.update(1220, ram.slice());
  assert.deepEqual(types(ev), ["party_update"]);
  assert.deepEqual(only(ev, "party_update")[0].members, []);
  assert.deepEqual(only(ev, "party_update")[0].left, [1]);
  assert.deepEqual(t.update(1900, ram.slice()), [], "nothing changed: nothing reported");

  // A loaded state: everything again, in full.
  t.hook({ frame: 1920, kind: "jump", fields: {}, data: new Uint8Array(0) });
  ev = t.update(1924, ram.slice());
  assert.deepEqual(types(ev), ["state_jump", "party_update"]);
  assert.equal(ev[1].type === "party_update" && ev[1].full, true);
  assert.deepEqual(
    only(ev, "party_update")[0].members.map((m: { index: number }) => m.index),
    [0],
  );
});

test("a battle's start and end also send the records at once", () => {
  const ram = party();
  const t = new Tracker(LETTERS, { details: true });
  t.update(4, ram.slice());
  put16(ram, ally(0) + RECORD.hp, 5);
  ram[MAP.battle.addr] = 1;
  ram.set([0, 0, 20, 20], MAP.battleArea.addr);
  const ev = t.update(8, ram.slice());
  assert.ok(types(ev).includes("battle_started"));
  assert.deepEqual(
    only(ev, "party_update")[0].members.map((m: { index: number }) => m.index),
    [0],
  );
  put16(ram, ally(1) + RECORD.hp, 5);
  ram[MAP.battle.addr] = 0xff;
  const end = t.update(12, ram.slice());
  assert.ok(types(end).includes("battle_ended"));
  assert.deepEqual(
    only(end, "party_update")[0].members.map((m: { index: number }) => m.index),
    [1],
  );
});

test("a round counts once the same list was seen twice with the place at the start; a half-built list is never reported", () => {
  const { t, ram } = battleTracker();
  // The game builds the list in two steps: first a part of it.
  order(ram, [0x80], 0);
  assert.deepEqual(only(t.update(8, ram.slice()), "battle_round"), []);
  order(ram, [0, 0x80, 0x81, 1], 0);
  assert.deepEqual(only(t.update(12, ram.slice()), "battle_round"), [], "seen once only");
  let ev = t.update(16, ram.slice());
  assert.deepEqual(
    only(ev, "battle_round").map((e) => [e.battleIndex, e.round, e.order]),
    [[1, 1, [0, 0x80, 0x81, 1]]],
  );
  assert.deepEqual(
    only(ev, "battle_turn").map((e) => [e.round, e.combatant]),
    [[1, 0]],
  );
  assert.deepEqual(t.order, [0, 0x80, 0x81, 1]);
  assert.equal(t.round, 1);
  // The same list again is not a new round; the place moving on is a new turn.
  assert.deepEqual(only(t.update(20, ram.slice()), "battle_round"), []);
  order(ram, [0, 0x80, 0x81, 1], 1);
  ev = t.update(24, ram.slice());
  assert.deepEqual(
    types(ev).filter((x) => x.startsWith("battle")),
    ["battle_turn"],
  );
  assert.deepEqual(
    only(ev, "battle_turn").map((e) => [e.round, e.combatant]),
    [[1, 0x80]],
  );
  assert.deepEqual(only(t.update(28, ram.slice()), "battle_turn"), [], "a turn is told once");
  order(ram, [0, 0x80, 0x81, 1], 3);
  assert.deepEqual(
    only(t.update(32, ram.slice()), "battle_turn").map((e) => e.combatant),
    [1],
  );
  // A list seen twice but with the place not at the start is not a round.
  order(ram, [1, 0, 0x81, 0x80], 2);
  t.update(36, ram.slice());
  assert.deepEqual(only(t.update(40, ram.slice()), "battle_round"), []);
  // The next round, built in two steps again.
  order(ram, [1], 0);
  t.update(44, ram.slice());
  order(ram, [1, 0, 0x81, 0x80], 0);
  assert.deepEqual(only(t.update(48, ram.slice()), "battle_round"), []);
  ev = t.update(52, ram.slice());
  assert.deepEqual(
    only(ev, "battle_round").map((e) => [e.round, e.order]),
    [[2, [1, 0, 0x81, 0x80]]],
  );
  assert.deepEqual(
    only(ev, "battle_turn").map((e) => [e.round, e.combatant]),
    [[2, 1]],
  );
});

test("a list counts only if it names each unit on the field once", () => {
  const { t, ram } = battleTracker();
  for (const list of [
    [0, 0x80, 0x82],
    [0, 0, 0x80],
    [0x80, 2],
    [0, 0x80, 0x81, 1, 0x83],
  ]) {
    order(ram, list, 0);
    t.update(8, ram.slice());
    assert.deepEqual(only(t.update(12, ram.slice()), "battle_round"), [], list.join(","));
  }
  // Blank memory before the first round: the same combatant many times.
  ram.fill(0, MAP.turnOrder.addr, MAP.turnOrder.addr + 128);
  ram[MAP.turnPosition.addr] = 0;
  t.update(16, ram.slice());
  assert.deepEqual(only(t.update(20, ram.slice()), "battle_round"), []);
  assert.equal(t.order, null);
  // A real list (each named unit on the field, once) counts.
  order(ram, [0x81, 0, 1], 0);
  t.update(24, ram.slice());
  assert.deepEqual(
    only(t.update(28, ram.slice()), "battle_round").map((e) => e.order),
    [[0x81, 0, 1]],
  );
});

test("after a jump into a battle, a list standing for two snapshots counts at any place, as round 0", () => {
  const ram = battleRam();
  order(ram, [0, 0x80, 0x81, 1], 2);
  const t = new Tracker(LETTERS, { details: true });
  assert.ok(!types(t.update(4, ram.slice())).includes("battle_started"), "the battle's start was not seen");
  let ev = t.update(8, ram.slice());
  assert.deepEqual(
    only(ev, "battle_round").map((e) => [e.round, e.order]),
    [[0, [0, 0x80, 0x81, 1]]],
    "rounds unknown: 0",
  );
  assert.deepEqual(
    only(ev, "battle_turn").map((e) => [e.round, e.combatant]),
    [[0, 0x81]],
  );
  // The next round, still unnumbered.
  order(ram, [1, 0, 0x81, 0x80], 0);
  t.update(12, ram.slice());
  ev = t.update(16, ram.slice());
  assert.deepEqual(
    only(ev, "battle_round").map((e) => e.round),
    [0],
  );
  // Once the list is known, one standing at another place is not a new round.
  order(ram, [0, 1, 0x80, 0x81], 1);
  t.update(20, ram.slice());
  assert.deepEqual(only(t.update(24, ram.slice()), "battle_round"), []);
  // A battle whose start is seen counts from 1.
  ram[MAP.battle.addr] = 0xff;
  t.update(28, ram.slice());
  ram[MAP.battle.addr] = 1;
  order(ram, [0x80, 0, 1, 0x81], 0);
  assert.ok(types(t.update(32, ram.slice())).includes("battle_started"));
  assert.deepEqual(
    only(t.update(36, ram.slice()), "battle_round").map((e) => e.round),
    [1],
  );
});

test("an enemy is seen only on the battle map's screen, inside the camera, once per battle", () => {
  const ram = battleRam();
  const t = new Tracker(LETTERS, { details: true });
  t.update(4, ram.slice());
  // The battle map is not showing: nothing is seen, even on screen.
  scene(t, 5, "battle-scene");
  assert.deepEqual(only(t.update(8, ram.slice()), "enemy_seen"), []);
  scene(t, 9, "transition");
  assert.deepEqual(only(t.update(12, ram.slice()), "enemy_seen"), []);
  scene(t, 13, "battle-map", "moving");
  assert.equal(t.scene, "battle-map (moving)");
  let ev = t.update(16, ram.slice());
  assert.deepEqual(
    only(ev, "enemy_seen").map((e) => [e.battleIndex, e.combatant, e.kind, e.x, e.y]),
    [[1, 0x80, 7, 3, 3]],
    "the far enemy is not seen",
  );
  assert.deepEqual(only(t.update(20, ram.slice()), "enemy_seen"), [], "once per battle");
  assert.ok(!t.enemiesSeen.has(0x81));
  // The camera moves to the far enemy.
  camera(ram, 30 * 24 - 24, 30 * 24 - 24);
  ev = t.update(24, ram.slice());
  assert.deepEqual(
    only(ev, "enemy_seen").map((e) => e.combatant),
    [0x81],
  );
  assert.deepEqual(only(t.update(28, ram.slice()), "enemy_seen"), []);
  // Another battle: seen afresh.
  ram[MAP.battle.addr] = 0xff;
  t.update(32, ram.slice());
  camera(ram, 0, 8);
  ram[MAP.battle.addr] = 2;
  ev = t.update(36, ram.slice());
  assert.ok(types(ev).includes("battle_started"));
  assert.deepEqual(
    only(ev, "enemy_seen").map((e) => [e.battleIndex, e.combatant]),
    [[2, 0x80]],
  );
});

test("a unit falls when its hit points reach 0 or it leaves the field, once", () => {
  const ram = battleRam();
  const t = new Tracker(LETTERS, { details: true });
  t.update(4, ram.slice());
  put16(ram, enemy(0) + RECORD.hp, 0);
  let ev = t.update(8, ram.slice());
  assert.deepEqual(
    only(ev, "unit_fell").map((e) => [e.battleIndex, e.combatant, e.side, e.kind]),
    [[1, 0x80, "enemy", 7]],
  );
  assert.deepEqual(only(t.update(12, ram.slice()), "unit_fell"), []);
  // The fallen one is then taken off the field: not a second fall.
  ram[enemy(0) + RECORD.x] = 0xff;
  assert.deepEqual(only(t.update(16, ram.slice()), "unit_fell"), []);
  // The far enemy (never on screen) leaves the field: it fell (the panels gate unseen ones).
  ram[enemy(1) + RECORD.x] = 0xff;
  ev = t.update(20, ram.slice());
  assert.deepEqual(
    only(ev, "unit_fell").map((e) => [e.combatant, e.side, e.kind]),
    [[0x81, "enemy", 8]],
  );
  // An ally.
  put16(ram, ally(0) + RECORD.hp, 0);
  ev = t.update(24, ram.slice());
  assert.deepEqual(
    only(ev, "unit_fell").map((e) => [e.combatant, e.side, e.kind]),
    [[0, "ally", 1]],
  );
});

test("nothing falls across a jump in time", () => {
  const ram = battleRam();
  const t = new Tracker(LETTERS, { details: true });
  t.update(4, ram.slice());
  t.hook({ frame: 6, kind: "jump", fields: {}, data: new Uint8Array(0) });
  put16(ram, enemy(0) + RECORD.hp, 0);
  ram[enemy(1) + RECORD.x] = 0xff;
  assert.deepEqual(only(t.update(8, ram.slice()), "unit_fell"), []);
  assert.deepEqual(only(t.update(12, ram.slice()), "unit_fell"), [], "already at 0 when the state was loaded");
});

test("squares are reported seen only in the scenes that show the map", () => {
  for (const kind of ["transition", "battle-scene", "title", ""]) {
    const t = new Tracker(LETTERS, { details: true });
    const ram = party();
    t.update(4, ram.slice());
    scene(t, 5, kind);
    assert.deepEqual(only(t.update(200, ram.slice()), "map_seen"), [], kind);
    assert.deepEqual(only(t.update(400, ram.slice()), "map_seen"), [], kind);
    assert.equal(t.seen.count(3), 0, kind);
  }
  // The battle map without a battle does not count either.
  {
    const t = new Tracker(LETTERS, { details: true });
    const ram = party();
    t.update(4, ram.slice());
    scene(t, 5, "battle-map");
    assert.deepEqual(only(t.update(200, ram.slice()), "map_seen"), []);
  }
  for (const kind of ["exploring", "conversation", "menu", "battle-map"]) {
    const t = new Tracker(LETTERS, { details: true });
    const ram = kind === "battle-map" ? battleRam() : party();
    t.update(4, ram.slice());
    scene(t, 5, kind, "x");
    const ev = only(t.update(200, ram.slice()), "map_seen");
    assert.equal(ev.length, 1, kind);
    assert.equal(ev[0].map, ram[MAP.map.addr]);
    assert.equal(ev[0].count, 110, `${kind}: 11 x 10 squares from the camera at the corner`);
    assert.equal(ev[0].position, null, "the leader is parked off the map");
    assert.deepEqual(only(t.update(400, ram.slice()), "map_seen"), [], "nothing new");
  }
});

// While the next round's list is half built (allies first, place 0), the turn
// must not be read from the old round's list: when the old round's first actor is also the
// half-built list's first entry, that would tell a turn of the old round.
/** Round 1 is [0, $80, 1], played to its last turn; round 2's list is then built in two steps. Returns what came after. */
function nextRound(second: number[]): { turns: [number, number][]; rounds: number[] } {
  const { t, ram } = battleTracker();
  order(ram, [0, 0x80, 1], 0);
  t.update(8, ram.slice());
  t.update(12, ram.slice()); // round 1, the turn of 0
  order(ram, [0, 0x80, 1], 1);
  t.update(16, ram.slice());
  order(ram, [0, 0x80, 1], 2);
  t.update(20, ram.slice());
  const out: GameEvent[] = [];
  order(ram, [0, 1], 0); // round 2, half built: allies first
  out.push(...t.update(24, ram.slice()));
  order(ram, second, 0);
  out.push(...t.update(28, ram.slice()));
  out.push(...t.update(32, ram.slice()));
  return { turns: only(out, "battle_turn").map((e) => [e.round, e.combatant]), rounds: only(out, "battle_round").map((e) => e.round) };
}

test("a half-built list never makes a turn of the round before", () => {
  const r = nextRound([0, 1, 0x80]);
  assert.deepEqual(r.rounds, [2]);
  assert.deepEqual(r.turns, [[2, 0]]);
});

// A round whose order is the same as the round before must still be counted (the order is random
// but can repeat).
test("a round whose order repeats the round before is still a new round", () => {
  const r = nextRound([0, 0x80, 1]);
  assert.deepEqual(r.rounds, [2]);
  assert.deepEqual(r.turns, [[2, 0]]);
});

/** Map 3 seen at frame 120, one column more at 130 (not yet reported), then map 4 entered at 140. */
function leaveMap(): Extract<GameEvent, { type: "map_seen" }>[] {
  const t = new Tracker(LETTERS, { details: true });
  const ram = party();
  t.update(4, ram.slice());
  scene(t, 5, "exploring");
  assert.deepEqual(only(t.update(100, ram.slice()), "map_seen"), [], "the first 120 frames");
  assert.equal(only(t.update(120, ram.slice()), "map_seen").length, 1);
  camera(ram, 24, 8);
  assert.deepEqual(only(t.update(130, ram.slice()), "map_seen"), []);
  ram[MAP.map.addr] = 4;
  return only(t.update(140, ram.slice()), "map_seen");
}

test("squares seen are reported at once on a map change, else every 120 frames", () => {
  const ev = leaveMap();
  // The column seen on map 3 before leaving, and map 4's first view (11 x 10 squares).
  assert.deepEqual(
    ev.map((e) => e.count).sort((a, b) => a - b),
    [10, 110],
  );
  const column = ev.find((e) => e.count === 10)!;
  assert.deepEqual(
    decodeSquares(column.squares),
    Array.from({ length: 10 }, (_, y) => y * 64 + 11),
  );
  assert.equal(column.position, null, "the leader's place is given only for the map on screen");
});

// The event's own `map` wins over the context's (the context names the map on screen now).
test("squares of the map just left are reported for that map", () => {
  const ev = leaveMap();
  assert.deepEqual(
    ev.map((e) => [e.map, e.count]).sort((a, b) => a[0] - b[0]),
    [
      [3, 10],
      [4, 110],
    ],
  );
});

test("without the details option the basic events are the same and no detail event is made", () => {
  const run = (details: boolean) => {
    const t = new Tracker(LETTERS, { details });
    const out: string[][] = [];
    const ram = battleRam();
    scene(t, 1, "battle-map", "moving");
    out.push(types(t.update(4, ram.slice())));
    order(ram, [0, 0x80], 0);
    out.push(types(t.update(8, ram.slice())));
    out.push(types(t.update(12, ram.slice())));
    put16(ram, enemy(0) + RECORD.hp, 0);
    ram[ally(0) + RECORD.level] = 2;
    out.push(types(t.update(16, ram.slice())));
    ram[MAP.battle.addr] = 0xff;
    ram[MAP.map.addr] = 3;
    out.push(types(t.update(800, ram.slice())));
    return out;
  };
  const basic = run(false);
  const detailed = run(true);
  for (const list of basic) for (const x of list) assert.ok(!DETAIL_TYPES.has(x), x);
  assert.deepEqual(
    detailed.map((l) => l.filter((x) => !DETAIL_TYPES.has(x))),
    basic,
  );
  assert.ok(
    detailed.flat().some((x) => DETAIL_TYPES.has(x)),
    "the detailed run did make details",
  );
  assert.deepEqual(basic, [["state_jump"], [], [], ["level_gained"], ["map_entered", "battle_ended"]]);
});
