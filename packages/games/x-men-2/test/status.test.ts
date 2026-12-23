// X-Men 2: Clone Wars's status from made-up work RAM: the stage by the scene numbers the game
// registers, the X-Man, health in bars, the meter only for the characters that have it, and nothing
// shown outside a stage or in an attract demo.

import { test } from "node:test";
import assert from "node:assert/strict";
import { RAM, xmenView } from "../status.ts";
import { statusRows } from "../companion/pagepanels.ts";

const put16 = (ram: Uint8Array, at: number, v: number) => {
  ram[at] = v >> 8;
  ram[at + 1] = v & 0xff;
};

/** RAM where the game registered Siberia as scene 0 and Avalon's outside as scene 9 (the RAM bytes g_Scn*). */
function ram(scene: number, character: number): Uint8Array {
  const r = new Uint8Array(0x10000);
  r[(0x200 - 0x3b70) & 0xffff] = 0;
  r[(0x200 - 0x3b4a) & 0xffff] = 9;
  put16(r, RAM.scene, scene);
  r[RAM.character] = character;
  put16(r, RAM.lives, 8);
  put16(r, RAM.player1 + 0x68, 0x700);
  return r;
}

test("a stage, the X-Man, health and lives; no meter for Wolverine", () => {
  assert.deepEqual(xmenView(ram(0, 5)), { on: true, stage: "Siberia", character: "Wolverine", health: 7, lives: 8, meter: -1 });
  assert.equal(xmenView(ram(9, 5)).stage, "Avalon, outside");
});

test("the meter for a character with the second bar, as a share of full", () => {
  const r = ram(0, 1);
  r[RAM.hasMeter] = 1;
  put16(r, RAM.player1 + 0x9e, 0x10);
  const v = xmenView(r);
  assert.equal(v.meter, 0x10);
  assert.deepEqual(statusRows(v).at(-1), ["Power", "50%"]);
});

test("nothing outside a stage, before a character, or in an attract demo", () => {
  assert.equal(xmenView(ram(0x30, 5)).on, false, "the title is no stage");
  assert.equal(xmenView(ram(0, 0xff)).on, false, "no character yet");
  const demo = ram(0, 5);
  demo[RAM.demo] = 1;
  assert.equal(xmenView(demo).on, false);
});
