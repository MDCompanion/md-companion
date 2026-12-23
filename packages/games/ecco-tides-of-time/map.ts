// Ecco: The Tides of Time's level map panel: what the shared map (shared/eccomap.ts) needs from this
// game. Pure reads.
//
// The level and the guard are the wide view's (wideview.ts): plane A's context at $FFDCC6 gives the
// level's size in 128-pixel blocks (+$1A, +$1C) and position (+8, +$A), `layoutEntry` the cells,
// `inPlay` the guard. Positions often run a whole level past the map (Fault Zone's camera from
// 4,096 on a 4,096-pixel map): everything here is taken modulo the map. Measured on the running game:
//   - Ecco's middle is the word pair at $FFAA1A (x) and $FFAA1E (y), world pixels in the high halves
//     of 16.16 longs. $FFA8F0 / $FFA8F4 is a point 14 pixels ahead of it, $FFA970 one behind; the
//     same pattern as Ecco the Dolphin's three points, in another format.
//   - His facing is the byte at $FFAA52, a whole turn in 256 steps, 0 east and 64 south: holding
//     right, down, left, up, right and down, left and up read 0, 64, 128, 192, 32 and 160.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { EccoMapFacts } from "../shared/eccomap.ts";
import { eccoMapWatch, wrap } from "../shared/eccomap.ts";
import { LEVEL, inPlay, layoutEntry } from "./wideview.ts";
import { s32 as long, u16 as word } from "../shared/bytes.ts";

export const CTX_A = 0xdcc6;
export const CTX_B = 0xdcf0;
export const ECCO_X = 0xaa1a;
export const ECCO_Y = 0xaa1e;
export const FACING = 0xaa52;
const BLOCK_TABLE = 0xdd1a;

const POS_X = 0x08;
const POS_Y = 0x0a;
const MAP = 0x14;
const WIDTH = 0x1a;
const HEIGHT = 0x1c;

const signed = (n: number) => (n & 0x8000 ? n - 0x10000 : n);

/** A context's map size in cells, or null. */
function cells(ram: Uint8Array, ctx: number): [number, number] | null {
  const w = word(ram, ctx + WIDTH);
  const h = word(ram, ctx + HEIGHT);
  if (w === 0 || h === 0 || w > 256 || h > 256) return null;
  return [w * 16, h * 16];
}

/** The copy of the level that holds the context's picture, along one axis (the wide view reads cells in that copy). */
function copy(ram: Uint8Array, ctx: number, at: number, size: number): number {
  return Math.floor(signed(word(ram, ctx + at)) / (size * 8));
}

/** The facing byte as degrees on the map, 0 east and 90 south. */
export function facingDegrees(byte: number): number {
  return Math.round((byte * 360) / 256) % 360;
}

export const TIDES_MAP: EccoMapFacts = {
  levelSize(ram) {
    const c = cells(ram, CTX_A);
    return c ? [c[0] * 8, c[1] * 8] : null;
  },
  cell(rom, ram, layer, cellX, cellY) {
    const ctx = layer ? CTX_B : CTX_A;
    const c = cells(ram, ctx);
    if (!c) return 0;
    return layoutEntry(rom, ram, layer, cellX + copy(ram, ctx, POS_X, c[0]) * c[0], cellY + copy(ram, ctx, POS_Y, c[1]) * c[1]);
  },
  camera(ram) {
    const c = cells(ram, CTX_A);
    const x = signed(word(ram, CTX_A + POS_X));
    const y = signed(word(ram, CTX_A + POS_Y));
    return c ? [wrap(x, c[0] * 8), wrap(y, c[1] * 8)] : [x, y];
  },
  ecco(ram) {
    const c = cells(ram, CTX_A);
    if (!c) return null;
    return {
      x: wrap(signed(word(ram, ECCO_X)), c[0] * 8),
      y: wrap(signed(word(ram, ECCO_Y)), c[1] * 8),
      angle: facingDegrees(ram[FACING]),
    };
  },
  inPlay: (machine: Genesis) => inPlay(machine),
  // No rock rule: plane A holds the rock, the cave walls Ecco swims in front of and the water, in
  // palette lines that change from level to level (rock in line 2 in Fault Zone, line 1 in Fin to
  // Feather, where line 2 is the water). The map shows the level's colours only.
  rockLines: 0,
  levelKey(ram) {
    const parts = [ram[LEVEL], long(ram, BLOCK_TABLE)];
    for (const ctx of [CTX_A, CTX_B]) parts.push(long(ram, ctx + MAP), word(ram, ctx + WIDTH), word(ram, ctx + HEIGHT));
    return parts.map((n) => (n >>> 0).toString(16)).join(".");
  },
};

/** The game module's watchers: the map's picture, built on the machine from video memory. */
export const watch = eccoMapWatch(TIDES_MAP, (ram) => cells(ram, CTX_B));
