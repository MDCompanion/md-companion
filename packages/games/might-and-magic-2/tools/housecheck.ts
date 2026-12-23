// The Tweaks of Might and Magic: Gates to Another World shown in play, by buttons only, plain game
// against changed game. Not part of `npm test` (about two minutes of emulation). Needs the ROM through
// local/config.json and the saved state middlegate-cartographer.state (local/states/might-and-magic-2,
// or the folder in $MM2_STATES).
//
// Cartographer: walk to Middlegate's inn and leave the member with the skill there (yes to the
//   registry, Choose Party, the first name, back, Leave the Inn), then walk to the three nearest
//   squares the game's own Auto-Map record does not hold, and count the squares it holds.
// Natural aging: rest 400 times from the menu (two rests make a day) and read the first member's age.
// Message delay: the word the game's message wait adds to its frame clock ($FFFE44), at power-on
//   and after choosing Delay 1 and Delay 5 in the game's menu.
//
// Usage: node packages/games/might-and-magic-2/tools/housecheck.ts

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { FASTER_MESSAGES, FREE_CARTOGRAPHER, NO_NATURAL_AGING } from "../houserules.ts";
import { game } from "../module.ts";
import { partyView, routeTo } from "../panels.ts";

const found = findGames().find((g) => g.known.game.id === "might-and-magic-2");
if (!found) throw new Error("Might and Magic ROM not found through local/config.json");
const rom = new Uint8Array(readFileSync(found.path));
const STATE = join(process.env.MM2_STATES ?? localPath("states/might-and-magic-2"), "middlegate-cartographer.state");

function machine(patches: RomPatch[], fromState = true): Genesis {
  const m = new Genesis(rom, { render: false, sound: false, cartridge: readCartridge(rom, game.cartridge) });
  if (fromState) m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  for (const p of patches) {
    const r = m.applyPatch(p);
    if (r !== "done") throw new Error(`${p.id}: ${r}`);
  }
  return m;
}
function press(m: Genesis, button: string, hold = 4, after = 40): void {
  for (let f = 0; f < hold + after; f++) {
    m.setButtons(0, f < hold ? buttonMask(button) : 0);
    m.runFrame();
  }
}
const word = (m: Genesis, at: number) => (m.ram[at] << 8) | m.ram[at + 1];
const facing = (m: Genesis) => String.fromCharCode(m.ram[0xf3b4]);
const square = (m: Genesis) => ({ x: m.ram[0xf3a4], y: m.ram[0xf3a6] });
const walls = (m: Genesis) => Array.from(m.ram.subarray(0xf422, 0xf422 + 256));

/** Turns, then steps forward, along the way through the walls in work RAM. */
function walkTo(m: Genesis, x: number, y: number): void {
  const way = routeTo(walls(m), square(m), { x, y });
  if (!way) throw new Error(`no way to ${x},${y}`);
  let at = square(m);
  for (const s of way) {
    const dir = s.y > at.y ? "N" : s.y < at.y ? "S" : s.x > at.x ? "E" : "W";
    for (let k = 0; k < 4 && facing(m) !== dir; k++) {
      const turn = ("NESW".indexOf(dir) - "NESW".indexOf(facing(m)) + 4) % 4;
      press(m, turn === 3 ? "Left" : "Right", 4, 20);
    }
    press(m, "Up", 4, 30);
    at = s;
  }
}

/** Squares the game's own Auto-Map record ($FFF642, two bytes a row, high bit first) holds. */
const AUTOMAP = 0xf642;
const recorded = (m: Genesis, x: number, y: number) => (m.ram[AUTOMAP + y * 2 + (x >> 3)] >> (7 - (x & 7))) & 1;
function squares(m: Genesis): number {
  let n = 0;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) n += recorded(m, x, y);
  return n;
}

function cartographer(patches: RomPatch[]): string {
  const m = machine(patches);
  press(m, "", 0, 5);
  walkTo(m, 7, 3);
  press(m, "", 0, 60);
  for (const b of ["C", "C", "C", "B", "Down", "Down", "Down", "Down", "C"]) press(m, b, 4, 100);
  const party = partyView(m.ram);
  const holders = party.filter((p) => p.skills.includes("Cartographer")).length;
  const before = squares(m);
  for (let k = 0; k < 3; k++) {
    const here = square(m);
    let best: { x: number; y: number; d: number } | null = null;
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        if (recorded(m, x, y)) continue;
        const way = routeTo(walls(m), here, { x, y });
        if (way && (!best || way.length < best.d)) best = { x, y, d: way.length };
      }
    if (!best) break;
    walkTo(m, best.x, best.y);
    press(m, "", 0, 30);
  }
  return `${party.length} in the party, ${holders} with Cartographer; squares recorded ${before} before three new squares, ${squares(m)} after`;
}

function aging(patches: RomPatch[]): string {
  const m = machine(patches);
  press(m, "", 0, 5);
  const age = partyView(m.ram)[0].age;
  for (let k = 0; k < 400; k++) {
    press(m, "C", 4, 60);
    press(m, "C", 4, 120);
    press(m, "C", 4, 60);
    press(m, "", 0, 30);
  }
  return `the first member's age ${age}, after 400 rests ${partyView(m.ram)[0].age}`;
}

function delay(patches: RomPatch[]): string {
  const boot = machine(patches, false);
  press(boot, "", 0, 900);
  const pick = (n: number) => {
    const m = machine(patches);
    press(m, "C");
    for (let i = 0; i < 4; i++) press(m, "Down");
    press(m, "C");
    for (let i = 1; i < n; i++) press(m, "Down");
    press(m, "C");
    return word(m, 0xfe44);
  };
  return `frames a message stays: ${word(boot, 0xfe44)} from power-on, ${pick(1)} at Delay 1, ${pick(5)} at Delay 5`;
}

for (const [name, check, patch] of [
  ["Cartographer", cartographer, FREE_CARTOGRAPHER],
  ["Natural aging", aging, NO_NATURAL_AGING],
  ["Message delay", delay, FASTER_MESSAGES],
] as const) {
  console.log(`${name}, plain: ${check([])}`);
  console.log(`${name}, Tweak: ${check([patch])}`);
}
