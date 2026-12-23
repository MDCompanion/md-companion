// Trip planner: the fuel rule, reach, verdicts, routes and the home point. Every coordinate here is
// invented for the tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildRecap,
  course,
  deriveRoute,
  FRAMES_PER_TENTH,
  fuelFor,
  fuelRule,
  homeOutOfReach,
  learnRate,
  LEARN_MIN_DISTANCE,
  mapPoint,
  MARGIN_FACTOR,
  MARGIN_UNITS,
  measuredRate,
  planTrip,
  reachOneWay,
  reachWithReturn,
  ROUTE_MAX,
  sessions,
  STARTING_SYSTEM,
  verdict,
  type LoggedEvent,
} from "../core/index.ts";

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);
const ctx = (galaxy: { x: number; y: number } | null, fuel: number | null, seq = 0) => ({
  frame: seq,
  stardate: null,
  hoursElapsed: null,
  galaxy,
  screen: null,
  fuel,
  money: 0,
  seq,
  t: 1_000_000 + seq * 1000,
});
const class1 = fuelRule(1, null);

test("the measured rate: 1/16 map unit per frame, one tenth per 3, 4, 5, 6 or 9 frames", () => {
  near(measuredRate(1)!, 1.6 / 3);
  near(measuredRate(2)!, 0.4);
  near(measuredRate(3)!, 0.32);
  near(measuredRate(4)!, 1.6 / 6);
  near(measuredRate(5)!, 1.6 / 9);
  assert.equal(measuredRate(0), null);
  assert.equal(measuredRate(7), null);
  assert.equal(measuredRate(null), null);
  assert.deepEqual(Object.keys(FRAMES_PER_TENTH), ["1", "2", "3", "4", "5"]);
  // Better engines always cost less per unit.
  for (let c = 2; c <= 5; c++) assert.ok(measuredRate(c)! < measuredRate(c - 1)!);
});

test("an unknown engine class plans at the class 1 rate and says so", () => {
  const r = fuelRule(9, null);
  assert.equal(r.source, "assumed");
  assert.equal(r.engineClass, null);
  near(r.perUnit, measuredRate(1)!);
  assert.equal(fuelRule(3, null).source, "measured");
});

test("fuel for a leg carries the margin; nothing for no distance", () => {
  assert.equal(fuelFor(0, class1), 0);
  near(fuelFor(10, class1), class1.perUnit * (10 * MARGIN_FACTOR + MARGIN_UNITS));
  assert.ok(fuelFor(10, class1) > 10 * class1.perUnit, "never less than the bare rate");
  assert.ok(fuelFor(20, class1) < 2 * fuelFor(10, class1), "the fixed part is per leg");
});

test("one-way reach is the inverse of the fuel for a leg", () => {
  for (const fuel of [3, 12.5, 40, 200]) near(fuelFor(reachOneWay(fuel, class1), class1), fuel, 1e-9);
  assert.equal(reachOneWay(0, class1), 0);
  assert.equal(reachOneWay(0.2, class1), 0, "less than the margin: nowhere");
  assert.ok(reachOneWay(20, fuelRule(5, null)) > reachOneWay(20, class1));
});

test("reach with return is an ellipse with the ship and home as foci", () => {
  const ship = { x: 40, y: 40 },
    home = { x: 46, y: 48 }; // 10 apart
  const r = reachWithReturn(ship, 30, home, class1)!;
  assert.ok(r);
  near(r.sum, (30 / class1.perUnit - 2 * MARGIN_UNITS) / MARGIN_FACTOR);
  near(r.farthest, (r.sum + 10) / 2);
  near(r.everywhere, (r.sum - 10) / 2);
  // A point on the ellipse costs exactly the fuel there and back, margins included.
  const t = r.everywhere / 10; // straight away from home
  const p = { x: ship.x - 6 * t, y: ship.y - 8 * t };
  near(fuelFor(Math.hypot(p.x - ship.x, p.y - ship.y), class1) + fuelFor(Math.hypot(p.x - home.x, p.y - home.y), class1), 30, 1e-9);
  // Not enough to get home at all: no ellipse.
  assert.equal(reachWithReturn(ship, fuelFor(10, class1) - 0.01, home, class1), null);
  // At home: a circle, the one-way reach of half the fuel.
  const c = reachWithReturn(home, 30, home, class1)!;
  near(c.farthest, reachOneWay(15, class1));
  near(c.everywhere, c.farthest);
});

test("verdicts: go and return, go only, out of reach", () => {
  const ship = { x: 10, y: 10 },
    home = { x: 10, y: 10 };
  const dest = { x: 13, y: 14 }; // 5 away
  const go = fuelFor(5, class1);
  const both = 2 * go;
  const v1 = verdict(ship, both + 1, dest, home, class1);
  assert.equal(v1.kind, "return");
  near(v1.left, 1);
  near(v1.distance, 5);
  const v2 = verdict(ship, both - 0.5, dest, home, class1);
  assert.equal(v2.kind, "oneway");
  near(v2.short, 0.5);
  near(v2.left, both - 0.5 - go);
  const v3 = verdict(ship, go - 0.1, dest, home, class1);
  assert.equal(v3.kind, "out");
  near(v3.short, 5 - reachOneWay(go - 0.1, class1));
  assert.ok(v3.short > 0 && v3.left < 0);
  // Exactly enough counts as enough.
  assert.equal(verdict(ship, both, dest, home, class1).kind, "return");
  // The way home is from the destination, not from the ship.
  const far = verdict({ x: 0, y: 0 }, 100, { x: 30, y: 0 }, { x: 60, y: 0 }, class1);
  near(far.fuelBack, fuelFor(30, class1));
});

test("a trip through stops and home, with running totals and the first leg it cannot cover", () => {
  const ship = { x: 0, y: 0 },
    a = { x: 3, y: 4 },
    b = { x: 3, y: 14 },
    home = { x: 0, y: 0 };
  const legs = [5, 10, Math.hypot(3, 14)];
  const need = legs.map((d) => fuelFor(d, class1));
  const fuel = need[0] + need[1] + 0.25;
  const p = planTrip(ship, fuel, [a, b], home, class1);
  assert.equal(p.legs.length, 3);
  legs.forEach((d, i) => {
    near(p.legs[i].distance, d);
  });
  near(p.legs[1].totalDistance, 15);
  near(p.legs[1].totalFuel, need[0] + need[1]);
  near(p.legs[1].left, 0.25);
  assert.deepEqual(
    p.legs.map((l) => l.ok),
    [true, true, false],
  );
  assert.equal(p.firstShort, 2);
  assert.equal(p.ok, false);
  near(p.left, fuel - need[0] - need[1] - need[2]);
  const q = planTrip(ship, 999, [a, b], null, class1);
  assert.equal(q.legs.length, 2, "no home leg when there is no home");
  assert.equal(q.ok, true);
  assert.equal(planTrip(ship, 1, [], home, class1).legs[0].distance, 0, "home from home: a leg of nothing");
  assert.equal(planTrip(ship, 1, [], home, class1).fuel, 0);
});

test("the course in the game's 16 directions", () => {
  assert.equal(course({ x: 5, y: 5 }, { x: 5, y: 5 }), null);
  assert.equal(course({ x: 5, y: 5 }, { x: 5, y: 9 })!.compass, "N", "+y is north");
  assert.equal(course({ x: 5, y: 5 }, { x: 9, y: 5 })!.compass, "E");
  assert.equal(course({ x: 5, y: 5 }, { x: 5, y: 1 })!.compass, "S");
  assert.equal(course({ x: 5, y: 5 }, { x: 1, y: 5 })!.compass, "W");
  const ne = course({ x: 0, y: 0 }, { x: 7, y: 7 })!;
  assert.deepEqual([ne.compass, ne.direction, ne.between], ["NE", 2, false]);
  near(ne.degrees, 45);
  // 10 degrees east of north: between N and NNE, nearer N.
  const c = course({ x: 0, y: 0 }, { x: Math.sin((10 * Math.PI) / 180) * 20, y: Math.cos((10 * Math.PI) / 180) * 20 })!;
  assert.deepEqual([c.compass, c.between, c.otherCompass], ["N", true, "NNE"]);
  // Just west of north: the other direction is NNW, and 359 degrees is still N.
  const w = course({ x: 0, y: 0 }, { x: -1, y: 20 })!;
  assert.deepEqual([w.compass, w.otherCompass, w.between], ["N", "NNW", false]);
  assert.equal(course({ x: 0, y: 0 }, { x: -20, y: 9 })!.compass, "WNW");
});

test("the warning: only in hyperspace, and only once the way home is not covered", () => {
  const home = { x: 20, y: 20 },
    ship = { x: 20, y: 40 };
  const need = fuelFor(20, class1);
  assert.equal(homeOutOfReach("hyperspace", ship, need + 0.01, home, class1), false);
  assert.equal(homeOutOfReach("hyperspace", ship, need - 0.01, home, class1), true);
  assert.equal(homeOutOfReach("system", ship, 0.5, home, class1), false, "not burning fuel in a system");
  assert.equal(homeOutOfReach("hyperspace", null, 0.5, home, class1), false);
  assert.equal(homeOutOfReach("hyperspace", ship, null, home, class1), false);
  assert.equal(homeOutOfReach("hyperspace", home, 0, home, class1), false, "at home there is no way to go");
});

// A trip through hyperspace as the log records it.
function trip(
  from: { x: number; y: number },
  to: { x: number; y: number },
  f0: number,
  f1: number,
  seq: number,
  via: { x: number; y: number }[] = [],
): LoggedEvent[] {
  return [
    { type: "jumped", from, ...ctx(from, f0, seq) },
    ...via.map(
      (g, i) =>
        ({
          type: "text_line",
          id: `ram:${seq}-${i}`,
          message: 0,
          source: "unknown",
          text: "A LINE.",
          ...ctx(g, null, seq + 1 + i),
        }) as LoggedEvent,
    ),
    { type: "entered_system", system: to, ...ctx(to, f1, seq + 9) },
  ] as LoggedEvent[];
}

test("the rate learned from the log: fuel against straight distance, trip by trip", () => {
  const evs = [...trip({ x: 10, y: 10 }, { x: 16, y: 18 }, 50, 44.5, 10), ...trip({ x: 16, y: 18 }, { x: 16, y: 28 }, 44.5, 39, 30)];
  const l = learnRate(evs)!;
  assert.equal(l.trips, 2);
  near(l.distance, 20);
  near(l.fuel, 11);
  near(l.perUnit, 0.55);
  // Positions seen on the way count: the course was longer than the straight line.
  const bent = learnRate(trip({ x: 0, y: 0 }, { x: 20, y: 0 }, 50, 39, 1, [{ x: 10, y: 10 }]))!;
  near(bent.distance, 2 * Math.hypot(10, 10));
  // Enough of it, and believable: planned with.
  const r = fuelRule(1, l);
  assert.equal(r.source, "log");
  near(r.perUnit, 0.55);
  assert.ok(l.distance >= LEARN_MIN_DISTANCE);
});

test("the learned rate is not used when there is too little of it, or it is not believable", () => {
  const short = learnRate(trip({ x: 0, y: 0 }, { x: 0, y: 5 }, 20, 17, 1))!;
  assert.equal(fuelRule(1, short).source, "measured", "5 units is too little");
  const cheap = learnRate(trip({ x: 0, y: 0 }, { x: 0, y: 40 }, 50, 45, 1))!;
  assert.equal(fuelRule(1, cheap).source, "measured", "far below the measured rate: not trusted");
  assert.deepEqual(fuelRule(1, cheap).learned, cheap, "but reported");
  const dear = learnRate(trip({ x: 0, y: 0 }, { x: 0, y: 40 }, 80, 20, 1))!;
  assert.equal(fuelRule(1, dear).source, "measured", "far above: a detour or an encounter");
});

test("trips broken by a jump in time, an encounter or a refill are left out; a ship change starts afresh", () => {
  const broken: LoggedEvent[] = [
    { type: "jumped", from: { x: 0, y: 0 }, ...ctx({ x: 0, y: 0 }, 50, 1) },
    { type: "state_discontinuity", reason: "state_restored", ...ctx(null, 50, 2) },
    { type: "entered_system", system: { x: 0, y: 30 }, ...ctx({ x: 0, y: 30 }, 34, 3) },
  ] as LoggedEvent[];
  assert.equal(learnRate(broken), null);
  const enc: LoggedEvent[] = [
    { type: "jumped", from: { x: 0, y: 0 }, ...ctx({ x: 0, y: 0 }, 50, 1) },
    { type: "encounter_start", ...ctx({ x: 0, y: 9 }, 45, 2) },
    { type: "entered_system", system: { x: 0, y: 30 }, ...ctx({ x: 0, y: 30 }, 34, 3) },
  ] as LoggedEvent[];
  assert.equal(learnRate(enc), null);
  assert.equal(learnRate(trip({ x: 0, y: 0 }, { x: 0, y: 30 }, 20, 25, 1)), null, "more fuel at the end: not a measurement");
  const changed = [
    ...trip({ x: 0, y: 0 }, { x: 0, y: 30 }, 50, 34, 1),
    { type: "ship_changed", ...ctx({ x: 0, y: 30 }, 34, 20) } as LoggedEvent,
    ...trip({ x: 0, y: 30 }, { x: 0, y: 50 }, 34, 26, 30),
  ];
  const l = learnRate(changed)!;
  assert.equal(l.trips, 1);
  near(l.distance, 20);
  assert.equal(learnRate([]), null);
  // Events without fuel teach nothing.
  assert.equal(learnRate(trip({ x: 0, y: 0 }, { x: 0, y: 30 }, null as unknown as number, 20, 1)), null);
});

test("the route from the log: add, remove, clear, and stops reached drop off", () => {
  const evs: LoggedEvent[] = [
    { type: "route_added", x: 30, y: 40, ...ctx(null, 10, 1) },
    { type: "route_added", x: 50, y: 60, ...ctx(null, 10, 2) },
    { type: "route_added", x: 70, y: 20, ...ctx(null, 10, 3) },
  ] as LoggedEvent[];
  assert.deepEqual(
    deriveRoute(evs).stops.map((s) => [s.x, s.y]),
    [
      [30, 40],
      [50, 60],
      [70, 20],
    ],
  );
  const removed = [...evs, { type: "route_removed", at: 1, x: 50, y: 60, ...ctx(null, 10, 4) } as LoggedEvent];
  assert.deepEqual(
    deriveRoute(removed).stops.map((s) => [s.x, s.y]),
    [
      [30, 40],
      [70, 20],
    ],
  );
  // The same removal sent twice (two pages): the second finds nothing that matches and changes nothing.
  const twice = [...removed, { type: "route_removed", at: 1, x: 50, y: 60, ...ctx(null, 10, 5) } as LoggedEvent];
  assert.deepEqual(
    deriveRoute(twice).stops.map((s) => [s.x, s.y]),
    [
      [30, 40],
      [70, 20],
    ],
  );
  // A stale place in the list: the stop is found by its coordinates.
  const stale = [...evs, { type: "route_removed", at: 0, x: 70, y: 20, ...ctx(null, 10, 4) } as LoggedEvent];
  assert.deepEqual(
    deriveRoute(stale).stops.map((s) => [s.x, s.y]),
    [
      [30, 40],
      [50, 60],
    ],
  );
  const cleared = [
    ...evs,
    { type: "route_cleared", ...ctx(null, 10, 4) } as LoggedEvent,
    { type: "route_added", x: 1, y: 2, ...ctx(null, 10, 5) } as LoggedEvent,
  ];
  assert.deepEqual(
    deriveRoute(cleared).stops.map((s) => [s.x, s.y]),
    [[1, 2]],
  );
  // Entering a system at (or next to) a stop takes it off; a system entered before it was added does not.
  const reached = [
    { type: "entered_system", system: { x: 70, y: 20 }, ...ctx({ x: 70, y: 20 }, 9, 0) } as LoggedEvent,
    ...evs,
    { type: "entered_system", system: { x: 31, y: 41 }, ...ctx({ x: 31, y: 41 }, 9, 6) } as LoggedEvent,
  ];
  assert.deepEqual(
    deriveRoute(reached).stops.map((s) => [s.x, s.y]),
    [
      [50, 60],
      [70, 20],
    ],
  );
  // The route is a plan, not a log: it holds ROUTE_MAX stops at most.
  const many = Array.from({ length: ROUTE_MAX + 3 }, (_, i) => ({ type: "route_added", x: i, y: i, ...ctx(null, 1, i) }) as LoggedEvent);
  assert.equal(deriveRoute(many).stops.length, ROUTE_MAX);
});

test("home: the first launch's system, unless the player chose another; else the starting system", () => {
  assert.deepEqual(deriveRoute([]).home, { ...STARTING_SYSTEM, source: "default" });
  const launched: LoggedEvent[] = [
    { type: "launched", ...ctx({ x: 33, y: 44 }, 20, 1) },
    { type: "jumped", from: { x: 33, y: 44 }, ...ctx({ x: 33, y: 44 }, 20, 2) },
    { type: "launched", ...ctx({ x: 90, y: 90 }, 20, 3) },
  ] as LoggedEvent[];
  assert.deepEqual(deriveRoute(launched).home, { x: 33, y: 44, source: "starport" }, "the first launch, not a later one");
  const chosen = [...launched, { type: "home_set", x: 7, y: 8, ...ctx(null, 1, 4) } as LoggedEvent];
  assert.deepEqual(deriveRoute(chosen).home, { x: 7, y: 8, source: "player" });
  const reset = [...chosen, { type: "home_reset", ...ctx(null, 1, 5) } as LoggedEvent];
  assert.deepEqual(deriveRoute(reset).home, { x: 33, y: 44, source: "starport" });
  // A launch with no position known yet does not set home.
  assert.equal(deriveRoute([{ type: "launched", ...ctx(null, 1, 1) } as LoggedEvent]).home.source, "default");
});

test("route and home actions are not play: they do not make a session of their own", () => {
  const play: LoggedEvent[] = [{ type: "launched", ...ctx({ x: 1, y: 1 }, 5, 1), t: 0 } as LoggedEvent];
  const plan = { type: "route_added", x: 2, y: 2, ...ctx(null, 5, 2), t: 10 * 3600_000 } as LoggedEvent;
  assert.equal(sessions([...play, plan]).length, 1);
  assert.ok(buildRecap([...play, plan], [], 20 * 3600_000));
});

test("map points: whole numbers inside the galaxy, from numbers or digit strings", () => {
  assert.deepEqual(mapPoint(0, 0), { x: 0, y: 0 });
  assert.deepEqual(mapPoint("12", " 34 "), { x: 12, y: 34 });
  assert.deepEqual(mapPoint(250, 220), { x: 250, y: 220 });
  for (const [x, y] of [
    [251, 0],
    [0, 221],
    [-1, 3],
    [1.5, 2],
    ["", 3],
    ["4a", 1],
    [null, 1],
    [undefined, undefined],
    [NaN, 1],
  ])
    assert.equal(mapPoint(x, y), null, `${x},${y}`);
});
