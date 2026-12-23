// Dune's "Slow down on danger" (GameModule.slowDown): while the player runs the game fast, back
// to normal speed the moment a danger appears. Reads work RAM only. Pure.
//
// A danger is either of these, among the units the game draws (its drawing list at $F3AC, as the
// margin reader takes them: a harvester whose record reads not in use is still drawn and counts),
// on a square the player has uncovered (what is still under the shroud is not told; it counts once
// it comes into the open):
//   - worm sign: a sandworm, a unit whose type is 25 ("Sandworm" in the ROM's unit
//     table at $6C5BC, the PC's own number);
//   - an enemy near: a unit of another house within NEAR_SQUARES of one of the player's units or
//     buildings, counted in the battlefield's own squares (32 pixels, the grid at $7D9C), the
//     larger of the two distances across and down. Projectiles, carryalls and the frigate do not
//     count as enemies.
// Only a danger that was not there at the last look slows the game: speeding up again with an
// enemy already in sight is the player's choice, and it is not taken back until a new one comes.
//
// Records: units of $8C bytes from $1000, +2 type, +8 house, +$A y and +$C x (256 to a square, from the grid's first square); the grid's
// third byte $08 uncovered, $20 a building with its house in the low 3 bits; the player's house
// the word at $C274.

import { GRID, GRID_SIDE, HAS_BUILDING, PLAYER_HOUSE, SEEN, UNITS, UNIT_BYTES, UNIT_HOUSE } from "./panels.ts";
import type { SlowDown, SlowDownWatch } from "../../machine/src/game.ts";
import { drawnUnitObjects } from "./sprites.ts";
import { picturesKnown } from "./wideview.ts";
import { u16 as word } from "../shared/bytes.ts";

/** How near an enemy may come to the player's units or buildings, in squares, before it counts. */
export const NEAR_SQUARES = 8;
/** The sandworm's unit type (the ROM's unit table, entry 25). */
export const SANDWORM = 25;
/** Unit types that are never an enemy coming: carryall (0), the projectiles (19-24), the worm (25, its own danger), the frigate (26). */
const NOT_ENEMY = new Set([0, 19, 20, 21, 22, 23, 24, 25, 26]);
const UNIT_TYPE = 2;
const UNIT_Y = 0xa;
const UNIT_X = 0xc;

export interface Unit {
  n: number;
  type: number;
  house: number;
  sx: number;
  sy: number;
  seen: boolean;
}

/** The units the game draws, on the grid, each once: what the danger rule looks at. */
export function unitsInPlay(ram: Uint8Array): Unit[] {
  const out: Unit[] = [];
  // A unit with a turret has two objects on the list: count it once.
  for (const n of new Set([...drawnUnitObjects(ram)].map((d) => d.n))) {
    const at = UNITS + n * UNIT_BYTES;
    const sx = word(ram, at + UNIT_X) >> 8,
      sy = word(ram, at + UNIT_Y) >> 8;
    if (sx >= GRID_SIDE || sy >= GRID_SIDE) continue;
    const seen = (ram[GRID + (sy * GRID_SIDE + sx) * 4 + 2] & SEEN) !== 0;
    out.push({ n, type: ram[at + UNIT_TYPE], house: ram[at + UNIT_HOUSE], sx, sy, seen });
  }
  return out;
}

/**
 * The dangers in sight now, each with a name that stays the same while it lasts ("worm 40",
 * "enemy 35"). Empty off the battlefield (no player's house, an empty grid).
 */
export function dangers(ram: Uint8Array): Set<string> {
  const found = new Set<string>();
  const mine = word(ram, PLAYER_HOUSE);
  if (mine > 7) return found;
  const all = unitsInPlay(ram);
  // The player's squares: units and buildings.
  const friendly: [number, number][] = [];
  for (const u of all) if (u.house === mine && !NOT_ENEMY.has(u.type)) friendly.push([u.sx, u.sy]);
  for (let i = 0; i < GRID_SIDE * GRID_SIDE; i++) {
    const flags = ram[GRID + i * 4 + 2];
    if (flags & HAS_BUILDING && (flags & 7) === mine) friendly.push([i % GRID_SIDE, Math.floor(i / GRID_SIDE)]);
  }
  for (const u of all) {
    if (!u.seen) continue;
    if (u.type === SANDWORM) {
      found.add(`worm ${u.n}`);
      continue;
    }
    if (u.house === mine || NOT_ENEMY.has(u.type)) continue;
    if (friendly.some(([x, y]) => Math.max(Math.abs(x - u.sx), Math.abs(y - u.sy)) <= NEAR_SQUARES)) found.add(`enemy ${u.n}`);
  }
  return found;
}

/** Watches for a new danger: `update` once in a while with work RAM, whatever the speed. */
export class DangerWatch implements SlowDownWatch {
  private known = new Set<string>();

  /** What is new since the last look, as the words to show ("Worm sign", "Enemy near"), or null. */
  update(ram: Uint8Array): string | null {
    const now = dangers(ram);
    let worm = false,
      enemy = false;
    for (const d of now) {
      if (this.known.has(d)) continue;
      if (d.startsWith("worm")) worm = true;
      else enemy = true;
    }
    this.known = now;
    return worm ? "Worm sign" : enemy ? "Enemy near" : null;
  }

  reset(): void {
    this.known = new Set();
  }
}

export const slowDown: SlowDown = {
  label: "Slow down on danger",
  hint: `On: while the game runs fast, it goes back to normal speed when a sandworm comes into sight or an enemy comes within ${NEAR_SQUARES} squares of one of your units or buildings. Only what you can see counts. Off: fast forward runs on.`,
  open(rom: Uint8Array): SlowDownWatch | null {
    // Only on the cartridge whose records are known.
    return picturesKnown(rom) ? new DangerWatch() : null;
  },
};
