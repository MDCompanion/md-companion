// Ecco the Dolphin's level map panel: what the shared map (shared/eccomap.ts) needs from this game.
// Pure reads.
//
// The level and the guard are the wide view's (wideview.ts): plane A's context gives the level's
// size and position, `layoutEntry` the cells, `inPlay` the guard. Measured on the running game:
//   - Ecco's head is the long pair at $FFA5A6 (x) and $FFA5AA (y), world pixels in 22.10 fixed
//     point (the value shifted right by 10). The pairs at $FFA5AE and $FFA5B6 sit either side of
//     it. The camera is not one of them: $FFB6B8 is the camera's own position in the same format.
//   - His facing is the byte at $FFB690, a whole turn in 256 steps, 0 east and 64 south: the way he
//     swims. Held in each of the eight directions in the opening cave it read 0, 32, 64, 96, 128,
//     160, 192 and 224, matching the direction his head travelled, and it keeps its value at rest.
//     ($FFB6E8 is ahead of $FFA5A6 while he swims, not behind the head.)
//   - The word at $FFA58E held 256 all through a swim in each of five levels (The Lagoon, The Vents,
//     Ridge Water, Island Zone, Deep Water), and the water line on the console's picture
//     was at world row 256 in The Lagoon and Ridge Water: taken as the surface. Not traced to a writer.
//   - Plane A holds the rock in palette line 3 and corals, plants, the surface's waves and the island
//     scenery above it in lines 0 to 2. Classed by plane alone, Ecco's head was "in rock" on up to 28%
//     of a swim's frames (among corals, under the waves); by line 3, on 0 to 0.6%, all at a wall.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { EccoMapFacts } from "../shared/eccomap.ts";
import { eccoMapWatch, wrap } from "../shared/eccomap.ts";
import { CTX_A, CTX_B, inPlay, layoutEntry } from "./wideview.ts";
import { s32 as long, u16 as word } from "../shared/bytes.ts";

export const HEAD_X = 0xa5a6;
export const HEAD_Y = 0xa5aa;
export const FACING = 0xb690;
/** The water's surface, a world pixel row: 256 in each of the five levels measured. */
export const SURFACE = 0xa58e;

const POS_X = 0x08;
const POS_Y = 0x0a;
const MAP = 0x18;
const SIZE = 0x1c;
const STRIDE = 0x1e;
const BLOCKS = 0x24;

const signed = (n: number) => (n & 0x8000 ? n - 0x10000 : n);

/** A context's map size in cells, or null. */
function cells(ram: Uint8Array, ctx: number): [number, number] | null {
  const stride = word(ram, ctx + STRIDE);
  const size = word(ram, ctx + SIZE);
  if (stride === 0 || size === 0 || size % stride !== 0) return null;
  return [stride * 16, (size / stride) * 16];
}

/** The copy of the level that holds the context's picture, along one axis (the wide view reads cells in that copy). */
function copy(ram: Uint8Array, ctx: number, at: number, size: number): number {
  return Math.floor(signed(word(ram, ctx + at)) / (size * 8));
}

/** The facing byte as degrees on the map, 0 east and 90 south. */
export function facingDegrees(byte: number): number {
  return Math.round((byte * 360) / 256) % 360;
}

export const ECCO_MAP: EccoMapFacts = {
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
    const x = long(ram, HEAD_X) >> 10;
    const y = long(ram, HEAD_Y) >> 10;
    return { x: wrap(x, c[0] * 8), y: wrap(y, c[1] * 8), angle: facingDegrees(ram[FACING]) };
  },
  inPlay: (machine: Genesis) => inPlay(machine),
  // Plane A's rock is drawn in palette line 3; its corals, plants and the surface's waves in the others.
  rockLines: 1 << 3,
  surface: (ram) => word(ram, SURFACE),
  levelKey(ram) {
    const parts: number[] = [];
    for (const ctx of [CTX_A, CTX_B]) {
      parts.push(long(ram, ctx + MAP), word(ram, ctx + SIZE), word(ram, ctx + STRIDE));
      for (let i = 0; i < 64; i++) parts.push(long(ram, ctx + BLOCKS + i * 4));
    }
    return parts.map((n) => (n >>> 0).toString(16)).join(".");
  },
};

/** The game module's watchers: the map's picture, built on the machine from video memory. */
export const watch = eccoMapWatch(ECCO_MAP, (ram) => cells(ram, CTX_B));
