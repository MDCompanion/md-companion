// Spoilers. Check both round selectors and replay the approach to the lift.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { writePatch } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { game } from "../module.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { stageSelect, enterStage } from "../bot/cityhall.ts";
import { STAGE_ADDR, CAM_AX_ADDR } from "../wideview.ts";

const copies = findGames().find((c) => c.known.game.id === game.id)?.copies ?? [];
for (const copy of copies) {
  if (copy.identity.support !== "supported" || !copy.extras || !/Japan|US/.test(copy.version)) continue;
  const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
  const version = versionRegister(game.region?.(rom));
  for (const rule of HOUSE_RULES) {
    const patch = rule.patchFor ? rule.patchFor(rom) : rule.patch;
    assert.ok(patch);
    writePatch(rom, patch, true);
  }
  const g = new Genesis(rom, { version, sound: true });
  function run(n: number, b = "") {
    g.setButtons(0, buttonMask(b));
    for (let i = 0; i < n; i++) g.runFrame();
  }
  function tap(b: string, n = 10) {
    run(5, b);
    run(n);
  }
  stageSelect(tap, run, copy.version.includes("Japan"));
  const menu = g.snapshot();
  for (const presses of [6, 5]) {
    g.restore(menu);
    enterStage(g, presses, tap, run);
    assert.equal(u16(g.ram, 0xfb00), 14);
    console.log(copy.version, presses, "Right presses, stage", u16(g.ram, STAGE_ADDR) + 1);
    assert.equal(u16(g.ram, STAGE_ADDR), presses % 6);
  }
  if (!copy.version.includes("US")) continue;
  // Step 1. The lift door still blocks the way after the robots.
  for (let j = 0; j < 260; j++) {
    run(4, "A");
    run(11, "Left");
  }
  run(150, "Left+Up");
  tap("Left+B", 150);
  console.log("Lift approach, stage", u16(g.ram, STAGE_ADDR) + 1, "camera", u16(g.ram, CAM_AX_ADDR));
}
