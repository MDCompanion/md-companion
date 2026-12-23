// SPOILERS: this file is a route through the game.
//
// Shining in the Darkness button script following a fixed route (no exploration), after RPGClassics'
// walkthrough and maps (shrines.rpgclassics.com/genesis/sitd). Remakes
// the five saved states used by panels.test.ts from power-on:
//   town.state, labyrinth-1-entrance.state, labyrinth-1-corridor.state,
//   labyrinth-1-door.state, labyrinth-1-chest.state
//
// Usage:
//   node packages/games/shining-in-the-darkness/bot/reach.ts [--out <dir>]

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { FACING_ADDR, HP_ADDR, POS_X_ADDR, POS_Y_ADDR, countVisited } from "../panels.ts";
import { u16 } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

/** One hold: [frames, button] ("" for no buttons). */
export type Hold = readonly [number, string];

/** One straight segment along the written route: [direction (0 N, 1 E, 2 S, 3 W), squares]. */
export type Segment = readonly [0 | 1 | 2 | 3, number];

export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;

const tapHolds = (btn: string, hold: number, wait: number, times = 1): Hold[] =>
  Array.from({ length: times }, (): Hold[] => [
    [hold, btn],
    [wait, ""],
  ]).flat();

/** Steps 1-2 of the route: logos, title, empty slot, enter name "HIRO", confirm Yes. */
export const NEW_ADVENTURE_HOLDS: readonly Hold[] = [
  [500, ""],
  ...tapHolds("Start", 8, 60),
  ...tapHolds("C", 8, 45, 8),
  // Name entry grid -> H, I, R, O, End, Yes
  ...tapHolds("Right", 4, 10, 7),
  ...tapHolds("C", 6, 15),
  ...tapHolds("Right", 4, 10, 1),
  ...tapHolds("C", 6, 15),
  ...tapHolds("Down", 4, 10, 1),
  ...tapHolds("C", 6, 15),
  ...tapHolds("Left", 4, 10, 3),
  ...tapHolds("C", 6, 15),
  ...tapHolds("Right", 4, 10, 3),
  ...tapHolds("Down", 4, 10, 2),
  ...tapHolds("C", 8, 60, 2),
];

/** Step 4 of the route: Thornwood Village -> overworld (B) -> Labyrinth (Left, C). */
export const ENTER_LABYRINTH_HOLDS: readonly Hold[] = [
  ...tapHolds("B", 8, 180),
  ...tapHolds("Left", 8, 40),
  ...tapHolds("C", 8, 180),
  [60, ""],
];

/** Step 5: (16, 30) -> (21, 26), 9 steps (10 squares visited). */
export const ROUTE_TO_CORRIDOR: readonly Segment[] = [
  [0, 1], // N 1 to (16, 29)
  [1, 2], // E 2 to (18, 29)
  [0, 3], // N 3 to (18, 26)
  [1, 3], // E 3 to (21, 26)
];

/** Step 6: (21, 26) -> (23, 28) facing West at locked bronze door (22, 28), 6 steps (16 visited). */
export const ROUTE_TO_DOOR: readonly Segment[] = [
  [1, 3], // E 3 to (24, 26)
  [2, 2], // S 2 to (24, 28)
  [3, 1], // W 1 to (23, 28)
];

/** Step 7: (16, 30) -> (3, 30) facing East at closed chest (4, 30), 33 steps (34 visited). */
export const ROUTE_TO_CHEST: readonly Segment[] = [
  [0, 1], // N 1 to (16, 29)
  [1, 2], // E 2 to (18, 29)
  [0, 2], // N 2 to (18, 27)
  [3, 2], // W 2 to (16, 27)
  [0, 1], // N 1 to (16, 26)
  [3, 4], // W 4 to (12, 26)
  [2, 4], // S 4 to (12, 30)
  [3, 6], // W 6 to (6, 30)
  [0, 2], // N 2 to (6, 28)
  [3, 5], // W 5 to (1, 28)
  [2, 2], // S 2 to (1, 30)
  [1, 2], // E 2 to (3, 30)
];

/** Pure trace of a segment list from (sx, sy), returning the final square and step count. */
export function traceSegments(sx: number, sy: number, segments: readonly Segment[]): { x: number; y: number; steps: number } {
  let x = sx;
  let y = sy;
  let steps = 0;
  for (const [dir, count] of segments) {
    x += DX[dir] * count;
    y += DY[dir] * count;
    steps += count;
  }
  return { x, y, steps };
}

function runHolds(m: Genesis, holds: readonly Hold[]): void {
  for (const [frames, btn] of holds) {
    const mask = btn ? buttonMask(btn) : 0;
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, mask);
      m.runFrame();
    }
  }
}

export function stepFrames(m: Genesis, frames: number, btn = ""): void {
  const mask = btn ? buttonMask(btn) : 0;
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, mask);
    m.runFrame();
  }
}

export function tap(m: Genesis, btn: string, hold = 10, wait = 44): void {
  stepFrames(m, hold, btn);
  stepFrames(m, wait);
}

/** True when the 68000 is parked in the labyrinth free-walk polling loop ($2EFC -> $5DE6). */
export function isFreeWalk(m: Genesis): boolean {
  const sp = m.cpu.snapshot().r[15] & 0xffff;
  const out: number[] = [];
  for (let a = sp; a < sp + 32 && a < 0x10000; a += 2) {
    const v = ((m.ram[a] << 24) | (m.ram[a + 1] << 16) | (m.ram[a + 2] << 8) | m.ram[a + 3]) >>> 0;
    if (v > 0x200 && v < 0x100000 && (v & 1) === 0) out.push(v);
  }
  return out[0] === 0x2efc && out[1] === 0x5de6;
}

export function waitFree(m: Genesis, maxTicks = 12): boolean {
  for (let i = 0; i < maxTicks; i++) {
    if (isFreeWalk(m)) return true;
    stepFrames(m, 15);
  }
  return isFreeWalk(m);
}

/** Flees a random battle by pressing Down + C on the battle ring until back in free walk. */
export function fleeBattle(m: Genesis): boolean {
  for (let k = 0; k < 40; k++) {
    if (isFreeWalk(m)) return true;
    if (u16(m.ram, HP_ADDR) === 0) return false;
    tap(m, "Down", 6, 10);
    if (isFreeWalk(m)) return true;
    tap(m, "C", 6, 20);
  }
  return isFreeWalk(m);
}

export function face(m: Genesis, want: 0 | 1 | 2 | 3): void {
  for (let tries = 0; tries < 6; tries++) {
    if (!waitFree(m, 8)) fleeBattle(m);
    const cur = m.ram[FACING_ADDR] & 3;
    if (cur === want) return;
    const diff = (want - cur + 4) & 3;
    tap(m, diff === 3 ? "Left" : "Right", 10, 40);
  }
  throw new Error(`could not turn to facing ${want}; stayed at ${m.ram[FACING_ADDR]}`);
}

/** Walks an explicit list of segments along the written route, fleeing any random battles. */
function walkRoute(m: Genesis, segments: readonly Segment[]): void {
  let wx = m.ram[POS_X_ADDR];
  let wy = m.ram[POS_Y_ADDR];
  for (const [dir, count] of segments) {
    for (let s = 0; s < count; s++) {
      const tx = wx + DX[dir];
      const ty = wy + DY[dir];
      const before = m.snapshot();
      let reached = false;
      for (let tries = 0; tries < 10; tries++) {
        if (u16(m.ram, HP_ADDR) === 0) {
          m.restore(before);
          stepFrames(m, 13 * (tries + 1));
        }
        const cx = m.ram[POS_X_ADDR];
        const cy = m.ram[POS_Y_ADDR];
        if (cx === tx && cy === ty) {
          reached = true;
          break;
        }
        const stepDir = (ty < cy ? 0 : tx > cx ? 1 : ty > cy ? 2 : 3) as 0 | 1 | 2 | 3;
        face(m, stepDir);
        tap(m, "Up", 10, 46);
        if (!waitFree(m, 4)) {
          const atBattle = m.snapshot();
          const hpBefore = u16(m.ram, HP_ADDR);
          for (let ft = 0; ft < 6; ft++) {
            if (ft > 0) {
              m.restore(atBattle);
              stepFrames(m, 5 * ft);
            }
            fleeBattle(m);
            if (isFreeWalk(m) && u16(m.ram, HP_ADDR) >= hpBefore) break;
          }
        }
        if (u16(m.ram, HP_ADDR) >= 1 && m.ram[POS_X_ADDR] === tx && m.ram[POS_Y_ADDR] === ty) {
          reached = true;
          break;
        }
      }
      if (!reached) {
        throw new Error(
          `route blocked at (${m.ram[POS_X_ADDR]},${m.ram[POS_Y_ADDR]}) trying to reach (${tx},${ty}), HP=${u16(m.ram, HP_ADDR)}`,
        );
      }
      wx = tx;
      wy = ty;
    }
  }
}

export interface RemadeSummary {
  file: string;
  frame: number;
  pos: [number, number];
  facing: number;
  visited: number;
  hp: number;
}

/** Runs the full route from power-on and writes all five saved states to `outDir`. */
export function remakeStates(romPath: string, outDir: string): RemadeSummary[] {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romPath)));
  const cartridge = readCartridge(rom, game.cartridge);
  const version = versionRegister(resolveConsole(game.region?.(rom), cartridge.regions, undefined));
  const m = new Genesis(rom, { render: drawWide, sound: true, battery: true, cartridge, version });

  mkdirSync(outDir, { recursive: true });
  const results: RemadeSummary[] = [];
  const save = (file: string) => {
    writeFileSync(resolve(outDir, file), encodeState(m.snapshot()));
    results.push({
      file,
      frame: m.frame,
      pos: [m.ram[POS_X_ADDR], m.ram[POS_Y_ADDR]],
      facing: m.ram[FACING_ADDR],
      visited: countVisited(m.ram, 0),
      hp: u16(m.ram, HP_ADDR),
    });
  };

  // Steps 1-3: Title, name entry "HIRO", castle opening, exit to Thornwood Village.
  runHolds(m, NEW_ADVENTURE_HOLDS);
  for (let i = 0; i < 240; i++) {
    tap(m, "C", 6, 20);
    if ((m.ram[0x1607] & 1) !== 0) break;
  }
  stepFrames(m, 60);
  tap(m, "B", 8, 120);
  for (let i = 0; i < 10; i++) tap(m, "C", 6, 20);
  stepFrames(m, 60);
  save("town.state");

  // Step 4: Thornwood Village -> overworld -> Labyrinth Level 1 entrance (16, 30) facing North.
  runHolds(m, ENTER_LABYRINTH_HOLDS);
  waitFree(m, 10);
  const entrance = m.snapshot();
  save("labyrinth-1-entrance.state");

  // Step 5: Walk east to (21, 26) facing East.
  walkRoute(m, ROUTE_TO_CORRIDOR);
  face(m, 1);
  waitFree(m, 10);
  save("labyrinth-1-corridor.state");

  // Step 6: Continue to (23, 28) facing West at locked bronze door (22, 28).
  walkRoute(m, ROUTE_TO_DOOR);
  face(m, 3);
  waitFree(m, 10);
  save("labyrinth-1-door.state");

  // Step 7: From entrance (16, 30), walk west to (3, 30) facing East and open chest (4, 30).
  m.restore(entrance);
  walkRoute(m, ROUTE_TO_CHEST);
  face(m, 1);
  waitFree(m, 10);
  tap(m, "C", 10, 35);
  tap(m, "C", 10, 90);
  for (let k = 0; k < 12 && !isFreeWalk(m); k++) tap(m, "C", 10, 30);
  waitFree(m, 10);
  save("labyrinth-1-chest.state");

  return results;
}

if (import.meta.main) {
  const outIdx = process.argv.indexOf("--out");
  if (outIdx < 0 || !process.argv[outIdx + 1]) {
    console.error("usage: node reach.ts --out <folder>  (battles are random, so remade positions differ in HP from the stored ones)");
    process.exit(1);
  }
  const outDir = resolve(process.argv[outIdx + 1]);
  const found = findGames().find((g) => g.known.game.id === "shining-in-the-darkness");
  if (!found) {
    console.error("Shining in the Darkness ROM not found.");
    process.exit(1);
  }
  const summary = remakeStates(found.path, outDir);
  for (const s of summary) {
    console.log(`${s.file}: frame=${s.frame} pos=(${s.pos[0]},${s.pos[1]}) dir=${s.facing} visited=${s.visited} hp=${s.hp}`);
  }
}
