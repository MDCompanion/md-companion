// Phantasy Star III's wide view: a picture bigger than the console's 320 by 224 on map screens,
// with the game itself unchanged. Pure. The rules are shared with Phantasy Star II
// (packages/games/shared/blockmap.ts); this file says where III keeps its map.
//
// Checked in the running game on two maps: the whole current map is in work RAM as two layouts of
// one byte per 32 x 32 pixel block, plane A's at $FF2000 and plane B's at $FF3200 ($1200 bytes
// each), row after row, the map's width in blocks to a row (width and height in blocks at $FFD208
// and $FFD20E). The blocks are defined at $FF4400, 34 bytes each: a word, then 4 x 4 name-table
// entries. The scroll words at $FFD200 (minus the camera's x for plane A, then B) and $FFD204 (the
// camera's y for A, then B) are what the vertical interrupt sends. When $FFD222 is set plane B's
// layout has half the resolution (public disassembly; not seen): such a map keeps the console's
// size. The main game is screen $10 at $FFD012; a menu replaces the whole picture (plane B then
// disagrees, so the surroundings go black and the size follows at the next dark frame). The fog's
// record keeps a snapshot for each of the game's own saves (saveslots.ts).

import type { Genesis } from "../../machine/src/genesis.ts";
import { ObjectSprites } from "./sprites.ts";
import { SaveSlots } from "./saveslots.ts";
import { BlockMapWideView } from "../shared/blockmap.ts";
import type { BlockMapLayout } from "../shared/blockmap.ts";
import { u16 as w } from "../shared/bytes.ts";

export const SCREEN = 0xd012;
export const SCREEN_MAIN = 0x10;
export const SCENE = 0xd022;
export const LAYOUT_A = 0x2000;
export const LAYOUT_B = 0x3200;
export const LAYOUT_BYTES = 0x1200;
export const BLOCKS = 0x4400;
export const BLOCK_STRIDE = 34;
export const HALF_B = 0xd222;
/**
 * The world maps' scene numbers: every `SceneID_...World` in the public disassembly's
 * ps3.constants.asm (brecert/ps3disasm). Only 0 has been seen here (96 x 48 blocks).
 */
export const WORLD_SCENES = new Set([0, 2, 4, 6, 8, 0xa, 0xc, 0xe, 0x10, 0xba, 0x1e4, 0x1e6, 0x1e8, 0x1ea, 0x378]);

export const LAYOUT: BlockMapLayout = {
  onMap: (ram) => w(ram, SCREEN) === SCREEN_MAIN && w(ram, HALF_B) === 0,
  mapIndex: (ram) => w(ram, SCENE),
  worldMap: (ram) => WORLD_SCENES.has(w(ram, SCENE)),
  size: (ram) => [w(ram, 0xd208), w(ram, 0xd20e)],
  cameras: (ram) => [-w(ram, 0xd200) & 0xffff, w(ram, 0xd204), -w(ram, 0xd202) & 0xffff, w(ram, 0xd206)],
  layoutA: LAYOUT_A,
  layoutB: LAYOUT_B,
  layoutBytes: LAYOUT_BYTES,
  blocks: BLOCKS,
  blockBytes: 256 * BLOCK_STRIDE,
  blockStride: BLOCK_STRIDE,
  entryOffset: 2,
};

export function wideView(machine: Genesis): BlockMapWideView {
  return new BlockMapWideView(machine, LAYOUT, new ObjectSprites(machine.rom), new SaveSlots(machine));
}
