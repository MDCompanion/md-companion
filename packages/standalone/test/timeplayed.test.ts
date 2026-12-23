// Time played (timeplayed.ts): visible time counts, hidden time does not, the total is saved about
// every 30 seconds, and a force quit between saves adds nothing.

import { test } from "node:test";
import assert from "node:assert/strict";
import { PlayClock, formatPlayed, mergePlayed, parsePlayed } from "../timeplayed.ts";

function rig() {
  let t = 1_000_000;
  let text: string | null = null;
  const clock = new PlayClock(
    "dune",
    () => t,
    () => text,
    (v) => (text = v),
  );
  return { clock, at: (s: number) => (t += s * 1000), saved: () => parsePlayed(text).dune ?? 0 };
}

test("visible time is counted and saved every 30 seconds; a force quit loses only the unsaved part", () => {
  const r = rig();
  r.clock.tick(true);
  for (let i = 0; i < 4; i++) r.at(10), r.clock.tick(true); // 40 s
  assert.equal(r.saved(), 30); // saved at the 30 s check; the last 10 s are not yet kept
});

test("hidden time (Home, lock, lid) does not count, and the total is saved when the page hides", () => {
  const r = rig();
  r.clock.tick(true);
  r.at(20);
  r.clock.tick(false);
  assert.equal(r.saved(), 20);
  r.at(3600);
  r.clock.tick(false); // the timer still fires while hidden
  r.clock.tick(true);
  r.at(5);
  r.clock.tick(false);
  assert.equal(r.saved(), 25);
});

test("a frozen page (a gap far longer than a check) adds at most a minute", () => {
  const r = rig();
  r.clock.tick(true);
  r.at(7200);
  r.clock.tick(true);
  assert.equal(r.saved(), 60);
});

test("the list shows h:mm, nothing for a game never played; an import never lowers a total", () => {
  assert.equal(formatPlayed(undefined), "");
  assert.equal(formatPlayed(30), "0:00");
  assert.equal(formatPlayed(60), "0:01");
  assert.equal(formatPlayed(3600 * 12 + 60 * 5 + 59), "12:05");
  assert.equal(formatPlayed(NaN), "");
  assert.deepEqual(parsePlayed("not json"), {});
  assert.deepEqual(parsePlayed('{"a":5,"b":"x","c":-1}'), { a: 5 });
  assert.deepEqual(parsePlayed(mergePlayed('{"a":100,"b":5}', '{"a":50,"b":9,"c":1}')), { a: 100, b: 9, c: 1 });
});
