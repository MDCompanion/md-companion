// Ecco: The Tides of Time's Status panel values and Tweaks: the status read from an invented work
// RAM and ROM; and (with a local game file, skipped without it) in Big Water, reached by its public
// password, the plain game drowns Ecco when he waits; with Air on his air stays full; with Health
// on his health is full at every frame's end while he drowns; with Swimming on he goes further.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { drawWide } from "../../../wideview/render.ts";
import { inPlay } from "../wideview.ts";
import { AIR, AIR_FULL, HEALTH, HEALTH_FULL as HEALTH_MAX, LEVEL, RECORD, levelName, statusOf } from "../status.ts";
import { AIR_STAYS, HEALTH_FULL, SWIM_FASTER } from "../houserules.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";

const found = findGames().find((g) => g.known.game.id === "ecco-tides-of-time");

function putText(rom: Uint8Array, at: number, text: string): void {
  for (let i = 0; i < text.length; i++) rom[at + i] = text.charCodeAt(i);
}

test("status: air and health as parts of full, the level's name from its ROM record", () => {
  const rom = new Uint8Array(0x400);
  putText(rom, 0x120, "sea of darkness\0");
  putText(rom, 0x220, "selection scr\0");
  putText(rom, 0x320, "home bay\x01");
  const ram = new Uint8Array(0x10000);
  ram[LEVEL] = 0x0f;
  ram[RECORD + 2] = 0x01;
  ram[AIR] = AIR_FULL >> 9;
  ram[AIR + 1] = (AIR_FULL >> 1) & 0xff;
  ram[HEALTH + 1] = HEALTH_MAX + 1;
  assert.deepEqual(statusOf(ram, rom), { level: 0x0f, name: "Sea of Darkness", air: 0.5, health: 1 });
  assert.equal(levelName(rom, 0x200), "Opening bay");
  assert.equal(levelName(rom, 0x300), "");
  assert.equal(levelName(rom, 0x10000), "");
});

function hold(machine: Genesis, frames: number, buttons: string | string[] = []): void {
  const mask = buttonMask(buttons as never);
  for (let i = 0; i < frames; i++) {
    machine.setButtons(0, mask);
    machine.runFrame();
  }
}

/** Power-on to Big Water by its public password (almarsguides.com), as objects.test.ts does. */
function bigWater(rom: Uint8Array): Genesis {
  const machine = new Genesis(rom, { render: drawWide });
  hold(machine, 700);
  hold(machine, 8, "Start");
  hold(machine, 200);
  hold(machine, 8, "Start");
  hold(machine, 400);
  hold(machine, 700, "Left");
  hold(machine, 200);
  const tap = (button: string, gap = 10) => {
    hold(machine, 3, button);
    hold(machine, gap);
  };
  let row = 0;
  let column = 8;
  for (const letter of "QQCQRDRA") {
    const n = letter.charCodeAt(0) - 65;
    for (; row < Math.floor(n / 13); row++) tap("Down");
    for (; row > Math.floor(n / 13); row--) tap("Up");
    for (; column < n % 13; column++) tap("Right");
    for (; column > n % 13; column--) tap("Left");
    tap("C", 20);
  }
  tap("Start", 200);
  let steady = 0;
  for (let f = 0; f < 4000 && steady < 30; f++) {
    hold(machine, 1, f % 200 >= 100 && f % 200 < 140 && steady === 0 ? (Math.floor(f / 200) % 2 ? "A" : "Start") : []);
    steady = inPlay(machine) ? steady + 1 : 0;
  }
  assert.ok(steady >= 30, "Big Water never in play");
  return machine;
}

/** Put on once in play (a faster swim would change the way to the password screen). */
function putOn(machine: Genesis, patches: RomPatch[]): void {
  for (const p of patches) {
    let result = machine.applyPatch(p);
    for (let f = 0; result === "busy" && f < 10; f++) {
      hold(machine, 1);
      result = machine.applyPatch(p);
    }
    assert.equal(result, "done", p.id);
  }
}

test("Tweaks: in Big Water the plain game drowns a waiting Ecco; Air and Health keep both full; Swimming goes further", {
  skip: found ? false : "no Ecco: The Tides of Time ROM found",
}, () => {
  const word = (m: Genesis, at: number) => (m.ram[at] << 8) | m.ram[at + 1];
  const run = (patches: RomPatch[]) => {
    const machine = bigWater(new Uint8Array(readFileSync(found!.path)));
    putOn(machine, patches);
    const airAtOn = word(machine, AIR);
    const x = word(machine, 0xaa1a);
    const y = word(machine, 0xaa1e);
    for (let f = 0; f < 200; f++) hold(machine, 1, f < 100 ? ["Down", "B"] : ["Left", "B"]);
    const moved = Math.abs(((word(machine, 0xaa1a) - x) << 16) >> 16) + Math.abs(((word(machine, 0xaa1e) - y) << 16) >> 16);
    let air = Infinity;
    let health = Infinity;
    for (let f = 0; f < 4500; f++) {
      hold(machine, 1);
      air = Math.min(air, word(machine, AIR));
      health = Math.min(health, word(machine, HEALTH));
    }
    return { moved, air, health, airAtOn };
  };
  const plain = run([]);
  assert.ok(plain.air === 0 && plain.health < HEALTH_MAX / 2, `plain game: lowest air ${plain.air}, health ${plain.health}`);
  // Air: never below what it was when the Tweak went on, through 4,500 frames of waiting.
  const breath = run([AIR_STAYS]);
  assert.ok(breath.air > 0 && breath.air >= breath.airAtOn, `lowest air ${breath.air}, ${breath.airAtOn} when put on`);
  // Health alone: Ecco still drowns, and his health is full again at every frame's end.
  const kept = run([HEALTH_FULL]);
  assert.equal(kept.air, 0);
  assert.ok(kept.health >= HEALTH_MAX, `lowest health ${kept.health} while drowning`);
  const fast = run([SWIM_FASTER]);
  assert.ok(fast.moved > plain.moved * 1.1, `moved ${fast.moved} with Swimming on, ${plain.moved} without`);
});
