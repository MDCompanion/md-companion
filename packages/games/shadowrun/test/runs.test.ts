// The run card, the taxi guide and the run log (runs.ts): the log from made-up memory (a run
// turned down, taken, paid; kept and read back), then with a ROM in the library and the saved position
// sr_o2, a run taken by buttons only (the route follower) and the card and the map's mark it
// gives. Skipped without them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { NAME, NUYEN, RECORD } from "../panels.ts";
import { AreaTracker, panelViews } from "../panels.ts";
import { CARRYING, RUN, RunLog, TAXI_ORDER, readRun, runLines, taxiView, thin } from "../runs.ts";
import { Follower, WAY_OUT } from "../bot/follow.ts";
import { enterJumpHouse, takeDelivery } from "../bot/route.ts";
import { shadowrunRom, startAt, stateFile } from "../bot/run.ts";
import { moneyLine } from "../companion/runsdraw.ts";

const rom = new Uint8Array(0x100);
function ram(nuyen = 0): Uint8Array {
  const r = new Uint8Array(0x10000);
  r.set(
    [..."RUNNER    "].map((c) => c.charCodeAt(0)),
    RECORD + NAME,
  );
  r[RUN] = r[RUN + 1] = 0xff;
  r[NUYEN + 2] = nuyen >> 8;
  r[NUYEN + 3] = nuyen & 0xff;
  return r;
}
function offer(r: Uint8Array, pay: number): void {
  r.set([0, 2, 2, 3, 0x0a, 2, 6, 1, pay >> 8, pay & 0xff], RUN);
}
const off = (r: Uint8Array) => (r[RUN] = r[RUN + 1] = 0xff);

test("the log: a run turned down is not logged; one taken is, and paid when the record ends with nuyen gained", () => {
  let t = 1000;
  const log = new RunLog(null, () => t++);
  const r = ram(10);
  const see = (area: number) =>
    log.observe(r, readRun(r), area, "Jump House", { nuyen: (r[NUYEN + 2] << 8) | r[NUYEN + 3], karma: 1 }, rom);
  see(13);
  offer(r, 45);
  see(13);
  assert.equal(log.taken, false);
  off(r);
  see(13);
  assert.equal(log.runs.length, 0, "turned down");
  offer(r, 45);
  see(13);
  see(2); // left the bar with it: taken
  assert.equal(log.taken, true);
  assert.equal(log.runs.length, 1);
  assert.equal(log.runs[0].outcome, "open");
  assert.equal(log.runs[0].where, "Jump House");
  r[CARRYING] = 1;
  see(2);
  r[CARRYING] = 0;
  off(r);
  r[NUYEN + 3] = 55;
  see(2);
  assert.equal(log.runs[0].outcome, "paid");
  const v = log.view();
  assert.deepEqual([v.taken, v.paid, v.earned, v.best, v.bestPay], [1, 1, 45, "Jump House", 45]);
  assert.deepEqual(
    v.money.map((m) => m.nuyen),
    [10, 55],
  );
  // Kept and read back; a run still open in the record is known again, not logged twice.
  offer(r, 60);
  see(13);
  see(2);
  const again = new RunLog(JSON.parse(JSON.stringify(log.record())));
  again.observe(r, readRun(r), 2, "", { nuyen: 55, karma: 1 }, rom);
  assert.equal(again.runs.length, 2);
  assert.equal(again.taken, true);
  off(r);
  again.observe(r, readRun(r), 2, "", { nuyen: 55, karma: 1 }, rom);
  assert.equal(again.runs[1].outcome, "unpaid");
  // Pay a moment later still counts.
  again.observe(r, readRun(r), 2, "", { nuyen: 115, karma: 1 }, rom);
  assert.equal(again.runs[1].outcome, "paid");
  again.forget();
  assert.equal(again.view().taken, 0);
});

test("the log: loot or a sale is not the pay, a run left open by an earlier session is settled, and the best place is by exact average", () => {
  const r = ram(100);
  const money = () => ({ nuyen: (r[NUYEN + 2] << 8) | r[NUYEN + 3], karma: 1 });
  const log = new RunLog(null);
  const see = (area: number) => log.observe(r, readRun(r), area, "Jump House", money(), rom);
  offer(r, 45);
  see(13);
  see(2);
  r[NUYEN + 3] = 150; // 50 nuyen of loot during the run
  see(2);
  off(r); // the run gone without pay (a rewind, a saved state)
  see(2);
  assert.equal(log.runs[0].outcome, "unpaid", "loot is not the pay");
  r[NUYEN + 3] = 170; // an item sold just after
  see(2);
  assert.equal(log.runs[0].outcome, "unpaid", "a sale is not the pay");
  // Open when the app closed; the next session starts with no run in the record.
  offer(r, 60);
  see(13);
  see(2);
  assert.equal(log.runs[1].outcome, "open");
  off(r);
  const next = new RunLog(JSON.parse(JSON.stringify(log.record())));
  next.observe(r, readRun(r), 2, "", money(), rom);
  assert.equal(next.runs[1].outcome, "unpaid");
  const at = (where: string, pay: number) => ({ at: 0, type: "", where, from: "", to: "", pay, outcome: "paid" as const, key: "" });
  const best = new RunLog({
    runs: [
      at("A", 40),
      at("A", 41),
      at("A", 40),
      at("A", 41),
      at("A", 40),
      at("B", 40),
      at("B", 40),
      at("B", 40),
      at("B", 40),
      at("B", 41),
    ],
    money: [],
  });
  assert.deepEqual([best.view().best, best.view().bestPay], ["A", 40], "A 40.4 beats B 40.2");
});

test("the chart's points and thinning", () => {
  const pts = moneyLine(
    [
      { at: 0, nuyen: 0, karma: 0 },
      { at: 10, nuyen: 50, karma: 2 },
      { at: 20, nuyen: 100, karma: 1 },
    ],
    (s) => s.nuyen,
    200,
    100,
  );
  assert.deepEqual(pts, [
    { x: 0, y: 100 },
    { x: 100, y: 50 },
    { x: 200, y: 0 },
  ]);
  const list = Array.from({ length: 1000 }, (_, i) => i);
  const few = thin(list, 120);
  assert.equal(few.length, 120);
  assert.equal(few[0], 0);
  assert.equal(few[119], 999);
});

const real = shadowrunRom();
const start = stateFile("sr_o2.state");

test("with the ROM: the taxi guide names every district and its places from the game's tables", {
  skip: real ? false : "no ROM found",
}, () => {
  const v = taxiView(real!, 2, (d) => d === 2);
  assert.equal(v.stops.length, TAXI_ORDER.length);
  assert.equal(v.waiting, true);
  assert.equal(v.stops[0].ride, "here");
  assert.equal(v.stops[0].name, "Redmond Barrens");
  assert.ok(v.stops[0].places.length >= 10, "Redmond's places");
  assert.equal(v.stops.find((s) => s.area === 6)!.ride, "visa");
  const later = taxiView(real!, 0, (d) => d === 2 || d === 5 || d === 0);
  assert.equal(later.waiting, false);
  assert.equal(later.stops.find((s) => s.area === 4)!.ride, "yes");
  assert.equal(later.stops.find((s) => s.area === 4)!.fare, 75);
});

test("with the ROM: a run taken by buttons shows on the card, in the log and as the green mark", {
  skip: real && start ? false : "no ROM or no sr_o2.state",
  timeout: 300000,
}, () => {
  const fw = new Follower(startAt(real!, start!));
  const tracker = new AreaTracker(real!);
  const log = new RunLog();
  assert.ok(enterJumpHouse(fw));
  panelViews(tracker, fw.ram, log);
  assert.ok(takeDelivery(fw));
  let v = panelViews(tracker, fw.ram, log);
  assert.equal(v.run.on, true);
  assert.equal(v.run.type, "Delivery");
  assert.equal(v.run.stage, "offered", "still in the bar: not yet known to be taken");
  assert.equal(v.log.taken, 0);
  assert.equal(fw.walk(WAY_OUT), "in");
  fw.readOn();
  v = panelViews(tracker, fw.ram, log);
  assert.equal(v.run.stage, "taken");
  assert.equal(v.log.taken, 1);
  assert.equal(v.run.from.districtName, "Redmond Barrens");
  assert.ok(v.run.from.name && !v.run.from.name.startsWith("place"));
  assert.equal(v.run.nextHere, true);
  const goal = v.map.marks.filter((m) => m.goal);
  assert.equal(goal.length, 1, "one green mark");
  assert.equal(goal[0].name, v.run.from.name);
  assert.match(runLines(v.run)[0], /^Delivery, \d+ nuyen: /);
});
