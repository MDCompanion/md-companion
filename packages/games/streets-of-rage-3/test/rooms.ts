// Stage select via Options. Source: https://gamefaqs.gamespot.com/genesis/586496-streets-of-rage-3/answers/55143-how-to-do-stage-code-it-did-not-work-
import { stageSelect, enterStage } from "../bot/cityhall.ts";
import assert from "node:assert/strict";
import { u16 } from "../../shared/bytes.ts";
import { start, controls } from "../../streets-of-rage/test/streetcheck.ts";
import { status } from "../status.ts";
import { wideView, STAGE_ADDR, planeAMismatches } from "../wideview.ts";
const g = start("streets-of-rage-3");
const v = wideView(g);
const { run, tap, sample, watchArrivals, checkArrival } = controls(g, v);
stageSelect(tap, run);
const menu = g.snapshot();
let total = 0;
for (let k = 0; k < 6; k++) {
  g.restore(menu);
  enterStage(g, k, tap, run);
  const opening = g.snapshot();
  watchArrivals();
  const result = sample();
  const stage = u16(g.ram, STAGE_ADDR);
  const bad = planeAMismatches(g);
  console.log(k + 1, stage, result, bad, status(g.ram));
  assert.equal(stage, k);
  assert.equal(result.wide, 24);
  assert.equal(bad, 0);
  assert.ok(result.right);
  if (k === 4) {
    assert.ok(result.left);
    g.restore(opening);
    for (let j = 0; j < 60; j++) {
      run(5, "Right+B");
      run(10, "Right");
    }
    assert.ok(u16(g.ram, 0x8890) > 0);
    assert.equal(sample().wide, 24);
  }
  if (!k) {
    g.restore(opening);
    run(120, "Right");
    for (let j = 0; j < 30; j++) {
      run(6, "Right+B");
      run(7, "Right");
    }
    const player = status(g.ram)!;
    console.log("After attacking", player);
    let score = 0;
    for (let x = 10; x < 16; x++) {
      const digit = (u16(g.vdp.vram, 0xe080 + x * 2) & 2047) - 0x6c0;
      score = score * 10 + (digit === 11 ? 0 : digit);
    }
    assert.ok(score > 0);
    assert.equal(player.score, score);
    g.restore(opening);
    const hp = status(g.ram)!.health;
    for (let i = 0; i < 8; i++) tap("A", 30);
    assert.ok(status(g.ram)!.health < hp);
    assert.notEqual(status(g.ram)!.special, "Ready");
  }
  checkArrival(k + 1);
  total += result.far;
}
assert.ok(total > 0, "Off-screen pieces match the live tiles and palette");
