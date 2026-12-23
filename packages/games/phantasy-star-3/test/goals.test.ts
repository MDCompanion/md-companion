// The goal line: read from a saved position, and from made-up work RAM for later steps.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { localPath } from "../../shared/localdata.ts";
import { goalOf } from "../goals.ts";

const STATE = localPath("states/phantasy-star-3/open-field-near-start.state");

test("out of Landen's dungeon, the goal is the cyborg the Yaata boatman wants", {
  skip: !existsSync(STATE) && "needs the saved position",
}, () => {
  const ram = (decodeState(new Uint8Array(readFileSync(STATE))) as MachineState).ram;
  assert.match(goalOf(ram)!, /boatman needs a cyborg/);
});

test("the generation picks its own steps; a step no flag tells shows nothing", () => {
  const ram = new Uint8Array(0x10000);
  assert.match(goalOf(ram)!, /Find Maia/);
  ram[0xbf00 + 0x10] = 0xff;
  assert.match(goalOf(ram)!, /Shusoran/);
  ram[0xd01f] = 1;
  assert.equal(goalOf(ram), undefined);
  ram[0xbf00 + 0x28] = 0xff;
  assert.match(goalOf(ram)!, /queen, Sari/);
  ram[0xd01f] = 4;
  assert.equal(goalOf(ram), undefined);
});

// Carry earlier flags forward so a stale generation or an old chest cannot
// override the current step. Each row is [event, goal, chest, scene].
type Step = [number, RegExp, number?, number?];
function route(hero: string, generation: number, steps: Step[]) {
  const ram = new Uint8Array(0x10000);
  ram[0xd01f] = generation;
  for (const [event, expected, chest, scene = 0] of steps) {
    if (event) ram[0xbf00 + event] = 0xff;
    if (chest) ram[0xbca0 + chest] = 0xff;
    ram[0xd022] = scene >> 8;
    ram[0xd023] = scene & 255;
    const memory = ram.slice();
    test(`${hero} next goal matches ${expected}`, () => assert.match(goalOf(memory)!, expected));
  }
}

route("Rhys", 0, [
  [0, /Find Maia/],
  [4, /Lena at the gate/],
  [7, /Yaata boatman/],
  [9, /Island Cave/],
  [0xc, /Lyle's chest/],
  [0, /with the Sapphire/, 3],
  [0xe, /weather control/],
  [0xf, /first floor/],
  [0x10, /Shusoran/],
  [0x12, /Moon Stone/],
  [0x13, /defeat its king/],
  [0x14, /Choose Maia/],
]);
route("Ayn", 1, [
  [0x20, /Speak to Rhys/],
  [0x22, /Visit Lyle/],
  [0x23, /sail back/],
  [0x24, /deserted Cille/],
  [0, /Dragon's Tear/, 0x55],
  [0, /Endora/, 0x56],
  [0x25, /free Thea/],
  [0x28, /queen, Sari/],
  [0x29, /Cape Dragon Spine/],
  [0x2a, /Techna castle/],
  [0x31, /defeat Siren/],
  [0x34, /Choose Thea/],
]);
const laya: Step[] = [
  [0, /whirlpool/, 0x3a],
  [0x4f, /Mystoke/],
  [0, /Aerone/, 0x2c],
];
route("Nial", 2, [[0x40, /Speak to Rhys/], [0x42, /Satera/], [0x49, /Ryan/], [0x4e, /Sub Parts/], ...laya, [0x51, /defeat him/]]);
test("Nial's marriage screen follows the duel", () => {
  const ram = new Uint8Array(0x10000);
  ram[0xd01f] = 2;
  ram[0xbf51] = 0xff;
  ram[0xd007] = 8;
  assert.match(goalOf(ram)!, /Choose Laya/);
});

const ending: Step[] = [
  [0, /Aqua Parts/, 0x42],
  [0, /sunken palace/, 0x2e],
  [0xe3, /Show Orakio/],
  [0xe4, /Pick up Miun/],
  [0, /find Siren/, 0x58],
  [0xe5, /Pick up Siren/],
  [0, /word of power/, 0x5a],
  [0xe6, /Return to Skyhaven/],
  [0xe7, /Rulakir/],
  [0xe8, /east wall/],
  [0xea, /Defeat Dark Force/],
];
const fromLanden: Step[] = [
  [0, /South Divisia/, 0, 0x244],
  [0, /Sub Parts/, 0, 0x246],
  ...laya,
  [0, /recruit Kara/, 0, 0x26e],
  [0x88, /Aero Parts/],
  ...ending,
];
route("Sean", 3, [[0x60, /Escape Azura/], [0x61, /Sari/], [0x62, /northwest/], [0, /Ask Sari/, 0, 0x1a8], ...fromLanden]);
route("Crys", 4, [[0x80, /attacks on Landen/], [0x81, /southwest cave/], ...fromLanden]);
route("Adan", 5, [[0xa0, /earthquake/, 0x3a], [0xa1, /Gwyn/, 0x2c], [0, /recruit Kara/, 0, 0x272], [0xa8, /Aero Parts/], ...ending]);
route("Aron", 6, [[0xc0, /Aron and Kara/], [0xc1, /recruit Laya/, 0x42], [0x4f, /Aqua Parts/], ...ending.slice(1)]);

test("the southwest cave leads to Elysium before Divisia on each route from Landen", () => {
  for (const [generation, start] of [
    [2, 0x42],
    [3, 0x62],
    [4, 0x81],
  ]) {
    const ram = new Uint8Array(0x10000);
    ram[0xd01f] = generation;
    ram[0xbf00 + start] = 0xff;
    assert.match(goalOf(ram)!, /southwest cave to Elysium.*Divisia/);
  }
});
