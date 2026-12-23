// Phantasy Star II's wide view: a picture bigger than the console's 320 by 224 on map screens,
// with the game itself unchanged. Pure. The rules are shared with Phantasy Star III
// (packages/games/shared/blockmap.ts); this file says where II keeps its map.
//
// Checked in the running game at a town and on the open field: the whole current map is in work
// RAM as two layouts of one byte per 32 x 32 pixel block, the one at $FF9000 for plane B and the
// one at $FFA800 for plane A, row after row, the map's width in blocks to a row (width and height
// in pixels at $FFF722 and $FFF720). The blocks are defined at $FF6800, 32 bytes each: 4 x 4
// name-table entries, row after row. The camera is at $FFF71E (x) and $FFF71C (y) for plane A
// and $FFF71A, $FFF718 for plane B. Boxes and menus are drawn into plane A only. Objects beyond
// the picture: sprites.ts. The fog's record keeps a snapshot for each of the game's own saves
// (saveslots.ts).

import type { Genesis } from "../../machine/src/genesis.ts";
import { BlockMapCopy, BlockMapWideView } from "../shared/blockmap.ts";
import type { BlockMapLayout } from "../shared/blockmap.ts";
import { ObjectSprites } from "./sprites.ts";
import { SaveSlots } from "./saveslots.ts";
import { u16 as w } from "../shared/bytes.ts";

/** Work RAM offsets (US/Europe revision 02). */
export const GAME_MODE = 0xf600; // byte
export const MODE_MAP = 0x0c;
export const MAP_INDEX = 0xc640;
export const MAP_WIDTH = 0xf722;
export const MAP_HEIGHT = 0xf720;
export const LAYOUT_B = 0x9000;
export const LAYOUT_A = 0xa800;
export const LAYOUT_BYTES = 0x1800;
export const BLOCKS = 0x6800;
export const BLOCK_BYTES = 0x2000;

export const LAYOUT: BlockMapLayout = {
  onMap: (ram) => ram[GAME_MODE] === MODE_MAP,
  mapIndex: (ram) => w(ram, MAP_INDEX),
  // The open field (map $00, MotaviaOutside in the public disassembly's ps2.constants.asm), for the player's
  // "Auto zoom on world map".
  worldMap: (ram) => w(ram, MAP_INDEX) === 0,
  size: (ram) => [w(ram, MAP_WIDTH) >> 5, w(ram, MAP_HEIGHT) >> 5],
  cameras: (ram) => [w(ram, 0xf71e), w(ram, 0xf71c), w(ram, 0xf71a), w(ram, 0xf718)],
  layoutA: LAYOUT_A,
  layoutB: LAYOUT_B,
  layoutBytes: LAYOUT_BYTES,
  blocks: BLOCKS,
  blockBytes: BLOCK_BYTES,
  blockStride: 32,
  entryOffset: 0,
};

/** The current map as work RAM holds it (II's layout). */
export class MapCopy extends BlockMapCopy {
  constructor() {
    super(LAYOUT);
  }
}

/** II's wide view; it says when the party is on the open field through the layout's `worldMap`. */
export class PS2WideView extends BlockMapWideView {
  constructor(machine: Genesis) {
    super(machine, LAYOUT, new ObjectSprites(machine.rom), new SaveSlots(machine));
  }
}

export function wideView(machine: Genesis): BlockMapWideView {
  return new PS2WideView(machine);
}
