// The travel log from invented logs. Invented coordinates and values only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveTravelLog, numberPlanets, numberSystemObjects, type TravelInput } from "../core/index.ts";

let seq = 0;
const stamp = (h: number) => `${String(h % 24).padStart(2, "0")}:${String((Math.floor(h / 24) % 30) + 1).padStart(2, "0")}-01-4621`;
const ev = (type: string, h: number, extra: Partial<TravelInput> = {}): TravelInput => ({
  type,
  seq: ++seq,
  hoursElapsed: 8640 + h,
  stardate: stamp(h),
  ...extra,
});
const sys = { x: 12, y: 34 };
const ref = (index: number, x: number, y: number, s = sys) => ({ key: `${s.x},${s.y}:p${index}`, system: s, x, y, index });
// Star at (3000, 3000); planets in table order 1-5, deliberately not in order of distance.
const STAR = { x: 3000, y: 3000 };
const FIVE = [
  { index: 1, x: 3000, y: 4500 }, // 1500 from the star: third
  { index: 2, x: 3400, y: 3000 }, // 400: first
  { index: 3, x: 3000, y: 900 }, // 2100: fourth
  { index: 4, x: 2200, y: 3000 }, // 800: second
  { index: 5, x: 5900, y: 3000 }, // 2900: fifth
];
const seen = (h: number, s = sys, planets = FIVE, star = STAR) => ev("system_seen", h, { system: s, star, planets });

test("a system seen with five planets: two orbited, one scanned, one landed on twice", () => {
  const log = [
    ev("jumped", 0, { galaxy: { x: 20, y: 20 } }),
    ev("entered_system", 3, { system: sys, galaxy: sys }),
    seen(3),
    ev("orbited", 4, { planet: ref(4, 2200, 3000) }),
    ev("readout", 4, { planet: ref(4, 2200, 3000), id: "a|L1|V1", label: "L1", value: "V1" }),
    ev("readout", 4, { planet: ref(4, 2200, 3000), id: "a|L1|V2", label: "L1", value: "V2" }),
    ev("readout", 4, { planet: ref(4, 2200, 3000), id: "a|L1|V1", label: "L1", value: "V1" }), // the same line again
    ev("left_orbit", 5, { planet: ref(4, 2200, 3000) }),
    ev("orbited", 6, { planet: ref(1, 3000, 4500) }),
    ev("landed", 7, { planet: ref(1, 3000, 4500), site: { x: 10, y: 20 } }),
    ev("lifted_off", 8),
    ev("landed", 9, { planet: ref(1, 3000, 4500), site: { x: 70, y: 40 } }),
    ev("lifted_off", 10),
  ];
  const t = deriveTravelLog(log, [
    { x: 12, y: 34, starClass: 13 },
    { x: 1, y: 1, starClass: 10 },
  ]);
  assert.equal(t.systems.length, 1);
  const s = t.systems[0];
  assert.equal(s.starClass, 13);
  assert.equal(s.visits, 1);
  assert.equal(s.listed, true);
  assert.equal(s.firstStardate, stamp(3));
  assert.equal(s.lastStardate, stamp(9));
  assert.deepEqual(
    s.planets.map((p) => [p.number, p.index, p.state]),
    [
      [1, 2, "unvisited"],
      [2, 4, "scanned"],
      [3, 1, "landed"],
      [4, 3, "unvisited"],
      [5, 5, "unvisited"],
    ],
  );
  assert.equal(s.visited, 2);
  assert.equal(s.known, 5);
  const scanned = s.planets[1],
    landed = s.planets[2];
  assert.deepEqual(scanned.readouts, { L1: ["V1", "V2"] });
  assert.equal(scanned.orbits, 1);
  assert.equal(scanned.firstOrbit, stamp(4));
  assert.equal(landed.landings, 2);
  assert.deepEqual(landed.lastLanding, { x: 70, y: 40, stardate: stamp(9) });
  assert.equal(s.planets[0].key, "12,34:p2", "an unvisited planet carries the key it will have");
  assert.deepEqual(s.planets[0].readouts, {}, "nothing about an unvisited planet beyond where it is");
  assert.deepEqual(t.totals, { systems: 1, planetsVisited: 2, planetsKnown: 5 });
});

test("a system from an older log has no planet list: the planets known from orbits, unnumbered, until the next visit", () => {
  const old = { x: 200, y: 7 };
  const log: TravelInput[] = [
    ev("entered_system", 1, { system: old, galaxy: old }),
    // Logged by position before the table was read, and one by its record number.
    ev("orbited", 2, { planet: { key: "200,7:2250,2950", system: old, x: 2250, y: 2950 } }),
    ev("orbited", 3, { planet: ref(5, 5900, 3000, old) }),
  ];
  const before = deriveTravelLog(log).systems[0];
  assert.equal(before.listed, false);
  assert.deepEqual(
    before.planets.map((p) => [p.number, p.state, p.key]),
    [
      [null, "orbited", "200,7:p5"],
      [null, "orbited", "200,7:2250,2950"],
    ],
  );
  assert.equal(before.known, 2);
  assert.equal(before.visited, 2);

  // The next visit records the list; the planet logged by position is matched by where it is.
  const after = deriveTravelLog([...log, ev("jumped", 4), ev("entered_system", 20, { system: old, galaxy: old }), seen(20, old)])
    .systems[0];
  assert.equal(after.listed, true);
  assert.equal(after.visits, 2);
  assert.equal(after.known, 5);
  assert.deepEqual(
    after.planets.map((p) => [p.number, p.index, p.state, p.key]),
    [
      [1, 2, "unvisited", "200,7:p2"],
      [2, 4, "orbited", "200,7:2250,2950"],
      [3, 1, "unvisited", "200,7:p1"],
      [4, 3, "unvisited", "200,7:p3"],
      [5, 5, "orbited", "200,7:p5"],
    ],
  );
});

test("revisits count arrivals; a launch from the starport where the ship already was is not one; most recent first", () => {
  const a = { x: 40, y: 50 },
    b = { x: 60, y: 70 };
  const log = [
    ev("launched", 0, { galaxy: a }), // the starting starport: an arrival in that system
    seen(0, a),
    ev("docked", 2, { galaxy: a }),
    ev("launched", 3, { galaxy: a }), // still there: not a new visit
    ev("jumped", 4, { galaxy: a }),
    ev("entered_system", 9, { system: b, galaxy: b }),
    ev("jumped", 10, { galaxy: b }),
    ev("entered_system", 15, { system: a, galaxy: a }),
    ev("jumped", 16, { galaxy: a }),
    ev("entered_system", 21, { system: b, galaxy: b }),
  ];
  const t = deriveTravelLog(log);
  assert.deepEqual(
    t.systems.map((s) => [s.key, s.visits]),
    [
      ["60,70", 2],
      ["40,50", 2],
    ],
  );
  assert.equal(t.systems[1].lastStardate, stamp(15));
  assert.equal(t.systems[0].listed, false);
  assert.deepEqual(t.totals, { systems: 2, planetsVisited: 0, planetsKnown: 5 });
});

test("a saved state loaded back in time duplicates nothing", () => {
  const p = ref(2, 3400, 3000);
  const log = [
    ev("entered_system", 1, { system: sys, galaxy: sys }),
    seen(1),
    ev("orbited", 2, { planet: p }),
    ev("readout", 2, { planet: p, id: "b|L|V", label: "L", value: "V" }),
    ev("landed", 3, { planet: p, site: { x: 5, y: 6 } }),
    ev("lifted_off", 4),
    ev("orbited", 5, { planet: p }), // back in orbit after lift-off: a second orbit
    // The player loads a state saved earlier, in orbit of the same planet: the tracker reports the orbit again.
    ev("state_discontinuity", 2, { reason: "time_went_back" } as Partial<TravelInput>),
    ev("orbited", 2, { planet: p }),
    ev("readout", 2, { planet: p, id: "b|L|V", label: "L", value: "V" }),
    ev("landed", 3, { planet: p, site: { x: 5, y: 6 } }), // the same landing played again
    ev("lifted_off", 4),
    ev("state_discontinuity", 0, { reason: "state_restored" } as Partial<TravelInput>),
    ev("entered_system", 1, { system: sys, galaxy: sys }), // the same arrival played again
    seen(1),
    ev("orbited", 30, { planet: p }), // and then something new
    ev("landed", 31, { planet: p, site: { x: 50, y: 6 } }),
  ];
  const s = deriveTravelLog(log).systems[0];
  assert.equal(s.visits, 1);
  const pl = s.planets.find((x) => x.index === 2)!;
  assert.equal(pl.orbits, 3);
  assert.equal(pl.landings, 2);
  assert.deepEqual(pl.readouts, { L: ["V"] });
  assert.deepEqual(pl.lastLanding, { x: 50, y: 6, stardate: stamp(31) });
  assert.equal(s.planets.length, 5);
});

test("planets are numbered outward from the star, and the numbers do not depend on where on its orbit a planet is", () => {
  const n = numberPlanets(STAR, FIVE);
  assert.deepEqual(
    n.map((p) => [p.index, p.number]),
    [
      [2, 1],
      [4, 2],
      [1, 3],
      [3, 4],
      [5, 5],
    ],
  );
  // The same planets turned round the star by any angle.
  const turned = FIVE.map((p, i) => {
    const a = 0.7 + i,
      r = Math.hypot(p.x - STAR.x, p.y - STAR.y);
    return { index: p.index, x: Math.round(STAR.x + r * Math.cos(a)), y: Math.round(STAR.y + r * Math.sin(a)) };
  });
  assert.deepEqual(
    numberPlanets(STAR, turned).map((p) => [p.index, p.number]),
    n.map((p) => [p.index, p.number]),
  );
  // Equal distances go by record number; the star itself is never numbered.
  assert.deepEqual(
    numberSystemObjects([
      { index: 0, ...STAR },
      { index: 2, x: 3500, y: 3000 },
      { index: 1, x: 2500, y: 3000 },
    ]),
    new Map([
      [1, 1],
      [2, 2],
    ]),
  );
});
