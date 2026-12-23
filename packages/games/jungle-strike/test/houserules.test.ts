// Jungle Strike's Tweaks (../houserules.ts) on the running game, with a ROM in the library (found by
// library.ts, skipped without it). Each patch is put on the machine's copy of the ROM at power-on, as
// the player does, and campaign 1 is reached by buttons. Fuel: flown for 3,000 frames the fuel stays
// full (a plain machine's falls). Lives and Armour: flown until the fuel runs out, the helicopter is
// lost and the next one comes: the lives stay 3, and the armour, as the status panel reads it, is
// 2,000 in the first helicopter and in the next.
//
// The limit of Armour: the next helicopter takes its armour from its record in
// the level's things table (`move.w $C(a2),$2C(a1)` at $41378), which the game fills as a campaign
// starts. A saved position made before the tweak was on keeps 1,000 there, so the tweak shows from
// the next campaign start (a new game or a password), not in a flight already under way.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { JUNGLE_STATUS } from "../panels.ts";
import { JUNGLE_LEVEL } from "../module.ts";
import { statusView } from "../../desert-strike/panels.ts";
import { u16 as word } from "../../shared/bytes.ts";

const found = findGames().find((g) => g.known.game.id === "jungle-strike");

/** Power-on with the named tweaks on, then Start through the menu and briefing into flight. */
function flight(rom: Uint8Array, tweaks: string[]): Genesis {
  const m = new Genesis(rom);
  for (const rule of HOUSE_RULES) if (tweaks.includes(rule.id)) assert.equal(m.applyPatch(rule.patch), "done", rule.id);
  const press = (button: string, frames: number) => {
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, button ? buttonMask(button as "Start") : 0);
      m.runFrame();
    }
  };
  for (const [frames, button] of [
    [1500, ""],
    [10, "Start"],
    [600, ""],
    [10, "Start"],
    [360, ""],
  ] as [number, string][])
    press(button, frames);
  for (let n = 0; word(m.ram, 0x29e8) === 0 && word(m.ram, 0x29ea) === 0; n++) {
    assert.ok(n < 20, "the flight begins");
    press("Start", 10);
    press("", 290);
  }
  press("", 240);
  return m;
}

test("jungle-strike: Fuel keeps the tank full while flying; a plain machine's falls", {
  skip: found ? false : "no jungle-strike ROM found",
  timeout: 120000,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  for (const [tweaks, full] of [
    [["fuel"], true],
    [[], false],
  ] as [string[], boolean][]) {
    const m = flight(rom, tweaks);
    let lowest = 100;
    for (let f = 0; f < 3000; f++) {
      m.setButtons(0, buttonMask("Up"));
      m.runFrame();
      lowest = Math.min(lowest, statusView(m.ram, JUNGLE_STATUS).fuel);
    }
    if (full) assert.equal(lowest, 100);
    else assert.ok(lowest < 90, `plain fuel fell to ${lowest}`);
  }
});

test("jungle-strike: Lives and Armour: out of fuel, the helicopter is lost, the lives stay 3 and the next one has 2,000 armour", {
  skip: found ? false : "no jungle-strike ROM found",
  timeout: 180000,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = flight(rom, ["lives", "armour"]);
  const status = () => statusView(m.ram, JUNGLE_STATUS, { rom, level: JUNGLE_LEVEL });
  assert.equal(status().armour, 2000, "the first helicopter");
  assert.equal(status().lives, 3);
  let lost = false;
  let next = false;
  for (let f = 0; f < 16000 && !next; f++) {
    const s = status();
    if (s.fuel === 0 && s.armour === 0) lost = true;
    if (lost && s.fuel === 100 && s.armour > 0) next = true;
    m.setButtons(0, lost ? (f % 300 < 10 ? buttonMask("Start") : 0) : buttonMask("Up"));
    m.runFrame();
  }
  assert.ok(lost, "the helicopter ran out of fuel and was lost");
  assert.ok(next, "the next helicopter came");
  for (let i = 0; i < 120; i++) m.runFrame();
  assert.equal(status().lives, 3, "no life counted down");
  assert.equal(status().armour, 2000, "the next helicopter");
});
