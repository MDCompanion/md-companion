// The Tweaks of Shining in the Darkness shown in play, by buttons only, plain game against changed
// game. Not part of `npm test` (minutes of emulation). Needs the US/Europe ROM through local/config.json
// and the saved state local/states/shining-in-the-darkness/labyrinth-1-corridor.state.
//
// Random battles: from the corridor, walk three squares west and back again for a fixed number of
// steps, fleeing each battle (Down, C), and count the battles. The hero's hit points run out after
// about 150 steps of fleeing at level 1, so the walk is 120 steps. Rewards: walk until a battle, then
// press C until it is won (restoring the battle's start and waiting a little longer each try when
// the party falls); the same battle, with the same presses, is then played on each changed game and
// the experience and gold it adds are compared with the plain game's.
//
// Usage: node packages/games/shining-in-the-darkness/tools/housecheck.ts [steps] [corridor state file]

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { ROOT, sinkL, sinkR } from "../../housecheckkit.ts";
import { face, fleeBattle, isFreeWalk, stepFrames, tap, waitFree } from "../bot/reach.ts";
import {
  HALF_RANDOM_BATTLES,
  NO_RANDOM_BATTLES,
  REWARDS_X15,
  REWARDS_X2,
  REWARDS_X3,
  THIRD_RANDOM_BATTLES,
  TWO_THIRDS_RANDOM_BATTLES,
} from "../houserules.ts";
import { EXP_ADDR, GOLD_ADDR, HP_ADDR } from "../panels.ts";

const found = findGames().find((g) => g.known.game.id === "shining-in-the-darkness");
if (!found) throw new Error("Shining in the Darkness ROM not found through local/config.json");
const rom = cartridgeImage(new Uint8Array(readFileSync(found.path)));
const start = decodeState(
  new Uint8Array(readFileSync(process.argv[3] ?? resolve(ROOT, "local/states/shining-in-the-darkness/labyrinth-1-corridor.state"))),
) as MachineState;
const u32 = (m: Genesis, a: number) => ((u16(m.ram, a) << 16) | u16(m.ram, a + 2)) >>> 0;

function machine(patches: RomPatch[], state: MachineState): Genesis {
  const m = new Genesis(rom, { sound: true, battery: true });
  m.restore(state);
  for (const p of patches) {
    const r = m.applyPatch(p);
    if (r !== "done") throw new Error(`${p.id}: ${r}`);
  }
  return m;
}
const drain = (m: Genesis) => m.sound?.drain(sinkL, sinkR);

/** One step forward; true when a battle started (no free walk soon after). */
function stepAhead(m: Genesis): boolean {
  tap(m, "Up", 10, 46);
  drain(m);
  return !waitFree(m, 4);
}

/**
 * Steps three squares west and three east in turn from (21, 26) and counts the battles in `steps`
 * steps, fleeing each one (Down, C). Going back to before the step instead would meet the same
 * battle again: the game's random number moves only when one is drawn, not with time.
 */
function countBattles(patches: RomPatch[], from: MachineState, steps: number): { battles: number; walked: number } {
  const m = machine(patches, from);
  let battles = 0;
  for (let s = 0; s < steps; s++) {
    try {
      face(m, Math.floor(s / 3) % 2 === 0 ? 3 : 1);
    } catch {
      return { battles, walked: s }; // stuck after a flee (the party fell): count what was walked
    }
    if (!stepAhead(m)) continue;
    battles++;
    const atBattle = m.snapshot();
    for (let t = 0; t < 6 && !(fleeBattle(m) && u16(m.ram, HP_ADDR) > 0); t++) {
      m.restore(atBattle);
      stepFrames(m, 7 * (t + 1));
    }
    if (!isFreeWalk(m)) return { battles, walked: s + 1 };
  }
  return { battles, walked: steps };
}

/** Presses C until the battle ends; true when won (back in free walk with HP left). */
function fight(m: Genesis): boolean {
  for (let k = 0; k < 200; k++) {
    if (u16(m.ram, HP_ADDR) === 0) return false;
    if (isFreeWalk(m)) return true;
    tap(m, "C", 6, 20);
    drain(m);
  }
  return false;
}

/** Walks to the first battle on the plain game and finds a waiting time that wins it. */
function firstWin(): { atBattle: MachineState; wait: number } {
  const m = machine([], start);
  for (let s = 0; s < 200; s++) {
    face(m, Math.floor(s / 3) % 2 === 0 ? 3 : 1);
    if (!stepAhead(m)) continue;
    const atBattle = m.snapshot();
    for (let wait = 0; wait < 40; wait++) {
      m.restore(atBattle);
      stepFrames(m, wait * 5);
      if (fight(m)) return { atBattle, wait };
    }
    throw new Error(`battle after step ${s} never won`);
  }
  throw new Error("no battle in 200 steps");
}

function gains(patches: RomPatch[], atBattle: MachineState, wait: number): { exp: number; gold: number } {
  const m = machine(patches, atBattle);
  const exp = u32(m, EXP_ADDR);
  const gold = u32(m, GOLD_ADDR);
  stepFrames(m, wait * 5);
  if (!fight(m)) throw new Error("the same battle was not won on a changed game");
  return { exp: u32(m, EXP_ADDR) - exp, gold: u32(m, GOLD_ADDR) - gold };
}

const steps = Number(process.argv[2] ?? 120);
for (const [name, p] of [
  ["Normal", []],
  ["Two thirds", [TWO_THIRDS_RANDOM_BATTLES]],
  ["Half", [HALF_RANDOM_BATTLES]],
  ["A third", [THIRD_RANDOM_BATTLES]],
  ["Off", [NO_RANDOM_BATTLES]],
] as const) {
  const t = Date.now();
  const { battles, walked } = countBattles([...p], start, steps);
  console.log(`random battles ${name}: ${battles} in ${walked} steps (${((Date.now() - t) / 1000).toFixed(0)} s)`);
}
const { atBattle, wait } = firstWin();
console.log(`first battle won after waiting ${wait * 5} frames`);
for (const [name, p] of [
  ["Normal", []],
  ["x1.5", [REWARDS_X15]],
  ["x2", [REWARDS_X2]],
  ["x3", [REWARDS_X3]],
] as const) {
  const g = gains([...p], atBattle, wait);
  console.log(`rewards ${name}: experience +${g.exp}, gold +${g.gold}`);
}
