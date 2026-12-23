// The test report (report.ts): its caps, the speed arithmetic per bucket, the marks that look
// back, the text's fixed sections, error lines cut to one line, and folder paths left out.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LOG_LINES,
  MARK_SECONDS,
  MAX_BUCKETS,
  MAX_EVENTS,
  MAX_MARKS,
  MAX_REPORT,
  TestReport,
  errorLine,
  reportFileName,
  scrubPaths,
  type SecondSample,
} from "../report.ts";

const clock = () => {
  let t = 1000;
  return { now: () => t, step: (ms: number) => (t += ms) };
};

const sample = (over: Partial<SecondSample> = {}): SecondSample => ({
  game: "Sonic",
  view: "fill",
  zoom: "2",
  size: "640 x 360",
  frames: 60,
  workMs: 300,
  drawMs: 30,
  draws: 60,
  renderMs: 4,
  renderFrames: 2,
  worstMs: 9,
  frame: 600,
  place: "",
  stood: false,
  ...over,
});

test("a bucket gives mean and worst frames per second, and ms per frame split three ways", () => {
  const r = new TestReport(clock().now);
  r.second(sample({ frames: 60, workMs: 300, drawMs: 30, draws: 60, renderMs: 4, renderFrames: 2, worstMs: 9 }));
  r.second(sample({ frames: 40, workMs: 500, drawMs: 20, draws: 40, renderMs: 6, renderFrames: 1, worstMs: 30 }));
  r.second(sample({ frames: 0, stood: true })); // paused: not counted
  const text = r.text([]);
  // 100 frames in 2 s: 50.0 fps, worst second 40; 800 ms / 100 frames = 8.00; 50 ms / 100 draws = 0.50; 10 ms / 3 timed = 3.33.
  assert.match(text, /^2 \| 50\.0 \/ 40 \| 8\.00, 0\.50, 3\.33 \| 30\.0 \| Sonic \| fill \| zoom 2 \| 640 x 360$/m);
});

test("different settings make different buckets, and past the cap they are counted together", () => {
  const r = new TestReport(clock().now);
  for (let i = 0; i < MAX_BUCKETS + 5; i++) r.second(sample({ zoom: String(i) }));
  const text = r.text([]);
  const rows = text.split("\n").filter((l) => /\| Sonic \| fill \| zoom /.test(l));
  assert.equal(rows.length, MAX_BUCKETS);
  assert.match(text, /^5 \| 60\.0 \/ 60 \|.*\(other buckets\)$/m);
});

test("events keep the newest 200 and count the rest", () => {
  const c = clock();
  const r = new TestReport(c.now);
  for (let i = 0; i < MAX_EVENTS + 7; i++) {
    c.step(100);
    r.event(`setting zoom = ${i}`);
  }
  const text = r.text([]);
  assert.match(text, /== Events \(200, 7 older dropped\)/);
  assert.ok(!text.includes("setting zoom = 6\n"));
  assert.ok(text.includes("setting zoom = 7\n"));
  assert.match(text, /^\+0\.8s setting zoom = 7$/m);
});

test("a mark copies the last 15 seconds, oldest first, with the settings; after 10 marks only the event", () => {
  const r = new TestReport(clock().now);
  for (let i = 1; i <= 20; i++) r.second(sample({ frame: i * 60, frames: 40 + i }));
  assert.equal(r.mark(1234, "view fill, zoom 2"), 1);
  const text = r.text([]);
  const block = text.slice(text.indexOf("MARK 1 +"), text.indexOf("== Events"));
  const seconds = block.split("\n").filter((l) => l.startsWith("  f"));
  assert.equal(seconds.length, MARK_SECONDS);
  assert.match(seconds[0], /^ {2}f360 46 fps/);
  assert.match(seconds[MARK_SECONDS - 1], /^ {2}f1200 60 fps/);
  assert.match(block, /settings: view fill, zoom 2/);
  for (let i = 2; i <= MAX_MARKS + 3; i++) r.mark(i, "");
  const later = r.text([]);
  assert.match(later, /== Marks \(13 made, 3 without their seconds\)/);
  assert.match(later, /MARK 13 at frame 13 \(its seconds not kept/);
  assert.ok(!later.includes("MARK 11 +"));
});

test("a mark before 15 seconds have passed copies what there is", () => {
  const r = new TestReport(clock().now);
  r.second(sample({ frame: 60 }));
  r.second(sample({ frame: 120 }));
  r.mark(130, "");
  const lines = r
    .text([])
    .split("\n")
    .filter((l) => l.startsWith("  f"));
  assert.deepEqual(
    lines.map((l) => l.split(" ")[2]),
    ["f60", "f120"],
  );
});

test("the sections come in a fixed order and the log keeps its last 100 lines", () => {
  const r = new TestReport(clock().now);
  r.set("App", "0.08");
  r.event("game started");
  const log = Array.from({ length: 150 }, (_, i) => `line ${i}`);
  const text = r.text(log);
  const order = ["MD COMPANION TEST REPORT", "== Setup", "== Speed by setting", "== Marks", "== Events", "== Page log"].map((h) =>
    text.indexOf(h),
  );
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
  );
  assert.ok(order.every((at) => at >= 0));
  assert.match(text, new RegExp(`== Page log \\(last ${LOG_LINES} lines\\)`));
  assert.ok(text.includes("\nline 50\n") && !text.includes("\nline 49\n"));
  assert.match(text, /^App: 0\.08$/m);
});

test("the whole report stays under 32 KB, giving up log lines first", () => {
  const r = new TestReport(clock().now);
  for (let i = 0; i < MAX_EVENTS; i++) r.event("x".repeat(290));
  const text = r.text(Array.from({ length: 100 }, () => "y".repeat(290)));
  assert.ok(text.length <= MAX_REPORT, `${text.length}`);
  assert.match(text, /== Events/);
});

test("an error is one line: message, then the first stack line", () => {
  const e = new TypeError("bad thing\nmore detail");
  const stack = "TypeError: bad thing\n    at tick (https://x/player.ts:3300:12)\n    at frame (https://x/player.ts:10:1)";
  assert.equal(errorLine(e.message, stack), "bad thing | at tick (https://x/player.ts:3300:12)");
  assert.equal(errorLine("no stack", undefined), "no stack");
  assert.ok(errorLine("z".repeat(1000)).length <= 240);
  const r = new TestReport(clock().now);
  r.error("uncaught", "boom", "Error: boom\n    at a (b.ts:1:2)");
  assert.match(r.text([]), /^\+0\.0s uncaught: boom \| at a \(b\.ts:1:2\)$/m);
});

test("folder paths are cut to the file name", () => {
  assert.equal(scrubPaths(`rom ${["D:", "games", "genesis-roms", "Sonic.md"].join("\\")} loaded`), "rom …/Sonic.md loaded");
  assert.equal(scrubPaths("open /storage/emulated/0/Roms/Sonic.md now"), "open …/Sonic.md now");
  assert.equal(
    scrubPaths("at https://appassets.androidplatform.net/player.ts:1:2"),
    "at https://appassets.androidplatform.net/player.ts:1:2",
  );
  const r = new TestReport(clock().now);
  r.set("ROM", ["C:", "Users", "someone", "roms", "Phantasy Star IV.md"].join("/"));
  assert.ok(!r.text([]).includes("someone"));
});

test("the saved file is named by date and time", () => {
  assert.equal(reportFileName(new Date(2026, 11, 6, 9, 5)), "md-companion-report-20261206-0905.txt");
});

test("Select with Y marks once, and letting Select go is then not a pause; with the mark button off nothing changes", async () => {
  const { SystemButtons } = await import("../controls.ts");
  const s = new SystemButtons();
  s.update(true, false, false, false);
  assert.equal(s.marked, false);
  assert.deepEqual(s.update(true, false, false, true), { menu: false, tap: false, hideStart: true });
  assert.equal(s.marked, true);
  s.update(true, false, false, true);
  assert.equal(s.marked, false, "once per press");
  assert.equal(s.update(false, false, false, false).tap, false);
  // Off (the player passes false): Select alone is a plain tap.
  s.update(true, false, false, false);
  assert.equal(s.update(false, false, false, false).tap, true);
});
