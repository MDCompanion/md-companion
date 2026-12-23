// Stage select via Options. Source: https://gamefaqs.gamespot.com/genesis/563344-streets-of-rage-2/cheats
import assert from "node:assert/strict";
import { u16 } from "../../shared/bytes.ts";
import { start, controls } from "../../streets-of-rage/test/streetcheck.ts";
import { status } from "../status.ts";
import { wideView, STAGE_ADDR, planeMismatches, romTables } from "../wideview.ts";
const g = start("streets-of-rage-2");
const v = wideView(g);
const { run, tap, sample, watchArrivals, checkArrival } = controls(g, v);
run(180);
for (let j = 0; j < 3; j++) {
  run(6, "Start");
  run(100);
}
tap("Up", 12);
run(6, "Start", "A+B");
run(120, "", "A+B");
run(12);
for (let j = 0; j < 5; j++) tap("Down");
const menu = g.snapshot();
let total = 0;
for (let k = 0; k < 8; k++) {
  g.restore(menu);
  for (let j = 0; j < k; j++) tap("Right");
  for (let j = 0; j < 6; j++) tap("Start", 100);
  // Let the player finish walking in from the left.
  run(45);
  watchArrivals();
  run(255);
  const result = sample();
  const stage = u16(g.ram, STAGE_ADDR);
  const bad = [0, 1].map((l) => planeMismatches(g, romTables(g.rom)!, l));
  console.log(k + 1, stage, result, bad, status(g.ram));
  assert.equal(stage, k * 2);
  if (!k) {
    for (let i = 0; i < 30; i++) {
      run(6, "Right+B");
      run(7, "Right");
    }
    console.log("After attacking", status(g.ram));
    const window = ((g.vdp.reg[3] & 60) << 10) + 128;
    let score = 0;
    for (let x = 10; x < 16; x++) {
      const digit = (u16(g.vdp.vram, window + x * 2) & 2047) - 0x790;
      score = score * 10 + (digit === 11 ? 0 : digit);
    }
    assert.ok(score > 0);
    assert.equal(status(g.ram)!.score, score);
  }
  assert.equal(result.wide, 24);
  assert.ok(result.left && result.right);
  assert.deepEqual(bad, [0, 0]);
  checkArrival(k + 1, k === 6);
  total += result.far;
}
assert.ok(total > 0, "Off-screen pieces match the live tiles and palette");
