// "Last time": sessions split by gaps in real time, and the recap of the previous one. Invented data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRecap, deriveLeads, sessions, SESSION_GAP_MS, type LoggedEvent } from "../core/index.ts";

const MIN = 60_000,
  HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 5, 1, 20, 0);
let seq = 0;
const ev = (t: number, body: Record<string, unknown>, extra: Record<string, unknown> = {}): LoggedEvent =>
  ({
    frame: 0,
    stardate: "01:01-01-4621",
    hoursElapsed: 1,
    galaxy: { x: 5, y: 6 },
    screen: null,
    ...extra,
    ...body,
    seq: ++seq,
    t,
  }) as LoggedEvent;
const planet = (n: number) => ({ system: { x: 5, y: 6 }, x: 10, y: 10, key: `5,6:p${n}`, index: n });

function evening(): LoggedEvent[] {
  return [
    ev(T0, { type: "state_discontinuity", reason: "first_snapshot" }, { fuel: 40, money: 5000 }),
    ev(T0 + 5 * MIN, { type: "launched" }, { fuel: 40, money: 5000 }),
    ev(T0 + 10 * MIN, { type: "entered_system", system: { x: 20, y: 21 } }, { fuel: 30, money: 5000, galaxy: { x: 20, y: 21 } }),
    ev(T0 + 12 * MIN, { type: "orbited", planet: planet(2) }, { fuel: 29, money: 5000, galaxy: { x: 20, y: 21 } }),
    ev(T0 + 13 * MIN, { type: "readout", id: "a", planet: planet(2), label: "L", value: "V" }, { galaxy: { x: 20, y: 21 } }),
    ev(T0 + 15 * MIN, { type: "landed", planet: planet(2), site: { x: 4, y: 4 } }, { galaxy: { x: 20, y: 21 } }),
    ev(T0 + 40 * MIN, { type: "balance_changed", delta: 750, balance: 5750 }, { fuel: 28, money: 5750, galaxy: { x: 20, y: 21 } }),
    ev(
      T0 + 41 * MIN,
      { type: "text_line", id: "rom:1", message: 1, source: "message", text: "SEEK 100,120." },
      { fuel: 28, money: 5750, galaxy: { x: 20, y: 21 } },
    ),
    ev(
      T0 + 42 * MIN,
      { type: "text_line", id: "rom:2", message: 1, source: "message", text: "TELL NO ONE." },
      { fuel: 28, money: 5750, galaxy: { x: 20, y: 21 } },
    ),
    ev(T0 + 50 * MIN, { type: "lifted_off" }, { fuel: 27, money: 5750, galaxy: { x: 20, y: 21 } }),
    ev(T0 + 70 * MIN, { type: "state_discontinuity", reason: "returned_to_title" }, { fuel: 27, money: 5750, galaxy: { x: 20, y: 21 } }),
  ];
}

test("sessions are split where real time jumps by more than the gap; lead actions are not play", () => {
  const evs = evening();
  evs.push(ev(T0 + 70 * MIN + SESSION_GAP_MS - 1, { type: "launched" })); // still the same session
  evs.push(ev(T0 + 5 * HOUR, { type: "lead_note", lead: "x", note: "n" })); // a note typed later: not a session
  evs.push(ev(T0 + 26 * HOUR, { type: "launched" })); // the next day
  const s = sessions(evs);
  assert.equal(s.length, 2);
  assert.deepEqual([s[0].start, s[0].end], [T0, T0 + 70 * MIN + SESSION_GAP_MS - 1]);
  assert.equal(s[1].start, T0 + 26 * HOUR);
});

test("the recap of a finished evening", () => {
  const evs = evening();
  const r = buildRecap(evs, deriveLeads(evs), T0 + 20 * HOUR)!;
  assert.equal(r.durationMs, 70 * MIN);
  assert.equal(r.awayMs, 20 * HOUR - 70 * MIN);
  assert.equal(r.approximate, false);
  assert.deepEqual([r.place, r.at, r.planet], ["orbit", { x: 20, y: 21 }, null], "a return to the title does not hide where the ship was");
  assert.deepEqual(r.counts, { systemsEntered: 1, distinctSystems: 1, landings: 1, planetsOrbited: 1, planetsScanned: 1, messages: 1 });
  assert.deepEqual(r.balance, { start: 5000, end: 5750 });
  assert.deepEqual(r.fuel, { start: 40, end: 27 });
  assert.deepEqual(
    r.leads.map((l) => l.text),
    ["100,120"],
  );
  assert.deepEqual(
    r.lines.map((l) => l.text),
    ["SEEK 100,120.", "TELL NO ONE."],
  );
});

test("while a new session is going on, the recap is of the one before", () => {
  const evs = evening();
  evs.push(ev(T0 + 24 * HOUR, { type: "state_discontinuity", reason: "first_snapshot" }));
  const r = buildRecap(evs, [], T0 + 24 * HOUR + 2 * MIN)!;
  assert.equal(r.end, T0 + 70 * MIN);
  assert.equal(r.awayMs, 24 * HOUR - 70 * MIN, "away until the new session began");
  // Only one session, still going on: nothing to recap.
  assert.equal(buildRecap(evening(), [], T0 + 75 * MIN), null);
  assert.equal(buildRecap([], [], T0), null);
});

test("older logs: no times of their own, no fuel; balance from its changes", () => {
  const old = [
    {
      type: "launched",
      frame: 0,
      stardate: "A",
      hoursElapsed: 0,
      galaxy: { x: 1, y: 1 },
      screen: null,
      session: "2026-01-01T10:00:00.000Z",
      seq: 1,
    },
    {
      type: "balance_changed",
      delta: -200,
      balance: 800,
      frame: 0,
      stardate: "B",
      hoursElapsed: 0,
      galaxy: { x: 1, y: 1 },
      screen: null,
      session: "2026-01-01T10:00:00.000Z",
      seq: 2,
    },
    {
      type: "state_discontinuity",
      reason: "time_jumped",
      frame: 0,
      stardate: "C",
      hoursElapsed: 0,
      galaxy: { x: 9, y: 9 },
      screen: null,
      session: "2026-01-01T10:00:00.000Z",
      seq: 3,
    },
  ] as LoggedEvent[];
  const r = buildRecap(old, [], Date.parse("2026-01-02T10:00:00.000Z"))!;
  assert.deepEqual([r.approximate, r.durationMs, r.fuel, r.balance], [true, 0, null, { start: 1000, end: 800 }]);
  assert.deepEqual(
    [r.place, r.at, r.stardateStart, r.stardateEnd],
    [null, { x: 9, y: 9 }, "A", "C"],
    "after a jump in time the place is not known",
  );
});
