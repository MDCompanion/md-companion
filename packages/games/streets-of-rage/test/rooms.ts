// Stage select via Options. Source: https://www.youtube.com/watch?v=mOdF_LBpUAY
import assert from "node:assert/strict";
import { u16 } from "../../shared/bytes.ts";
import { start, controls } from "../../streets-of-rage/test/streetcheck.ts";
import { status } from "../status.ts";
import { wideView, STAGE_ADDR, planeMismatches } from "../wideview.ts";
const g = start("streets-of-rage");
const v = wideView(g);
const { run, tap, sample, watchArrivals, checkArrival } = controls(g, v);
run(360);
tap("Start", 90);
tap("Start", 150);
tap("Down");
tap("Down");
run(5, "Start", "Right+A+B+C");
run(150, "", "Right+A+B+C");
run(12);
for (let j = 0; j < 4; j++) tap("Down");
const menu = g.snapshot();
let total = 0;
for (let k = 0; k < 8; k++) {
  g.restore(menu);
  for (let j = 0; j < k; j++) tap("Right");
  for (let j = 0; j < 6; j++) tap("Start", 100);
  run(420);
  watchArrivals();
  const result = sample(k === 7 ? "Left" : "Right");
  const stage = u16(g.ram, STAGE_ADDR);
  const bad = [0, 1].map((l) => planeMismatches(g, l));
  console.log(k + 1, stage, result, bad, status(g.ram));
  assert.equal(stage, k);
  assert.equal(result.wide, k === 6 ? 0 : 24);
  if (k !== 6) {
    assert.equal(bad[0], 0);
    assert.ok(result.left && result.right);
  }
  if (!k) {
    for (let i = 0; i < 30; i++) {
      run(6, "Right+B");
      run(7, "Right");
    }
    console.log("After attacking", status(g.ram));
    assert.ok(status(g.ram)!.score > 0);
  }
  if (k !== 6) checkArrival(k + 1);
  total += result.far;
}
assert.ok(total > 0, "Off-screen pieces match the live tiles and palette");
