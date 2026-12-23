// Contra: Hard Corps Status panel: when it takes the memory for a game. $2C04 is no sign of one: at each
// start of a stage the game's input recorder copies player 2's block there, and that byte is his owned
// weapons ($FA2F; the copy is at ROM $1238-$1242, US). It stays 1 after a game over, and is another value
// when player 2 starts a stage with a picked-up weapon. The game's main step ($A002) and its demo flag
// ($A008, 1 while a demo plays and 0 in a game) are the signs.

import assert from "node:assert/strict";
import { test } from "node:test";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { RAM } from "../module.ts";
import { GAME_STEP, status } from "../status.ts";
import { consoleFor, localRom } from "./roms.ts";

const u16 = (b: Uint8Array, a: number) => (b[a] << 8) | b[a + 1];
const rom = localRom("US");
const skip = rom ? false : "no Contra: Hard Corps (US) ROM";

function machine() {
  const m = new Genesis(rom!, { sound: false, version: consoleFor(rom!) });
  const seen: string[] = [];
  const run = (frames: number, buttons = 0) => {
    m.setButtons(0, buttons);
    for (let i = 0; i < frames; i++) {
      m.runFrame();
      seen.push(status(m.ram).scene);
    }
    m.setButtons(0, 0);
  };
  /** From the title into stage 1. */
  const begin = () => {
    for (const b of ["Start", "Start", "B", "A", "C", "Start", "Start", "Start", "B", "Start"]) {
      run(6, buttonMask(b));
      run(90);
    }
    for (let k = 0; k < 60; k++) {
      run(4, buttonMask("B"));
      run(26);
      if (u16(m.ram, RAM.stage) === 0x0c00 && u16(m.ram, RAM.p1X) > 0) break;
    }
  };
  run(750);
  begin();
  return { m, run, seen, begin };
}

test("US: once a stage has begun the panel never calls it the title or a demo", { skip }, () => {
  const { run, seen } = machine();
  run(200);
  const first = seen.indexOf("play");
  assert.ok(first > 0);
  assert.equal(seen.indexOf("other", first), -1);
});

test("US: after a game over the next demo shows no players", { skip }, () => {
  const { m, run, seen } = machine();
  for (let f = 0; f < 6000 && m.ram[RAM.p1Lives] > 0; f++) run(1, buttonMask("Right"));
  run(500);
  run(6, buttonMask("Down")); // END
  run(40);
  run(6, buttonMask("Start"));
  run(100);
  assert.equal(u16(m.ram, RAM.stage), 0x3000, "back to the opening");
  const from = seen.length;
  let demo = 0;
  for (let f = 0; f < 4000; f++) {
    run(1);
    if (m.ram[0xa008] === 1 && u16(m.ram, RAM.stage) === 0x0c00) demo++;
  }
  assert.ok(demo > 600, "the demo played");
  assert.equal(seen.indexOf("play", from), -1);
});

test("US: a second game started from the title after a game over is on the panel again", { skip }, () => {
  const { m, run, seen, begin } = machine();
  for (let f = 0; f < 6000 && m.ram[RAM.p1Lives] > 0; f++) run(1, buttonMask("Right"));
  run(500);
  run(6, buttonMask("Down")); // END
  run(40);
  const over = seen.length;
  run(6, buttonMask("Start"));
  run(1200);
  assert.equal(seen.indexOf("play", over), -1, "the title shows no player");
  begin();
  run(200);
  const v = status(m.ram);
  assert.ok(v.scene === "play");
  assert.deepEqual([v.players.length, v.players[0].lives, v.continues], [1, 2, 5]);
  assert.equal(seen.indexOf("other", seen.indexOf("play", over)), -1, "and stays");
});

test("made-up memory: player 2 starts a stage with a picked-up weapon, both players stay on the panel", () => {
  const ram = new Uint8Array(0x10000);
  ram[RAM.stage] = 0x1a;
  ram[RAM.p1Lives] = 3;
  ram[RAM.p1Weapons + 1] = 1;
  ram[RAM.p2Lives] = 2;
  ram[RAM.p2Weapons] = 4;
  ram[RAM.p2Weapons + 1] = 0x11;
  ram[RAM.continuesWord + 1] = 6;
  ram[0x2c04] = ram[RAM.p2Weapons + 1]; // as the game's recorder copies it
  ram[GAME_STEP + 1] = 0x0d;
  assert.equal(status(ram).scene, "play");
});
