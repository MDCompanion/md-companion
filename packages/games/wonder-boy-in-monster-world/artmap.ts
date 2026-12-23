// Wonder Boy in Monster World's Map picture: the whole room Shion is in, in the game's own art,
// built by the shared builder (../shared/artmap.ts) from the same layer records the wide view reads
// (wideview.ts `layerEntry`), the tiles and colours in video memory. The room's plane A, and plane B
// behind it where plane B is a layer that repeats sideways (a sky or a far wall); a plane B drawn
// as screens moves at its own speed and is left out (the backdrop colour shows instead).
// Built after the screen settles and again when a door or passage opens.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { artMapWatch } from "../shared/artmap.ts";
import type { ArtMapFacts } from "../shared/artmap.ts";
import { styleWatch } from "./gamestyle.ts";
import { FAR_LAYER, LAYER, inPlay, layerBlock, layerEntry } from "./wideview.ts";
import { movedBy } from "./builds.ts";

/** Area and room numbers in work RAM. `moved` below: how much
 * higher the RAM given has them (builds.ts); the panels' copy has everything where the US/Europe build does. */
export const AREA = 0x9668;
export const ROOM = 0x9669;

const word = (ram: Uint8Array, at: number) => (ram[at] << 8) | ram[at + 1];

/** The room's size in pixels from plane A's record: largest block column and row (+$44, +$46 / 64), 16 pixels a block. */
export function roomPixels(ram: Uint8Array, moved = 0): [number, number] | null {
  const layer = LAYER + moved;
  if (word(ram, layer + 0x22) === 0) return null;
  return [(word(ram, layer + 0x44) + 1) * 16, ((word(ram, layer + 0x46) >> 6) + 1) * 16];
}

/** The key of the room on show: area and room. */
export const roomKey = (ram: Uint8Array, moved = 0) => `wb:${ram[AREA + moved]}-${ram[ROOM + moved]}`;

/** The next locked music door in Alsedo Cave. Its top left block becomes
 * $10 when the tune succeeds. Zero means all three are open. */
export function musicDoor(rom: Uint8Array, ram: Uint8Array, moved = 0): number | null {
  if (ram[AREA + moved] !== 3 || ram[ROOM + moved] !== 0) return null;
  const first = layerBlock(rom, ram, LAYER + moved, 28, 4);
  if (first === 0x300) return 1;
  if (first !== 0x10) return null;
  const second = layerBlock(rom, ram, LAYER + moved, 60, 9);
  if (second === 0x302) return 2;
  if (second !== 0x10) return null;
  const third = layerBlock(rom, ram, LAYER + moved, 18, 18);
  if (third === 0x304) return 3;
  return third === 0x10 ? 0 : null;
}

/** In the bottom pyramid room the switch clears the floor itself. */
export function pyramidFloor(rom: Uint8Array, ram: Uint8Array, moved = 0) {
  return layerBlock(rom, ram, LAYER + moved, 20, 8);
}

// Opening a passage can take several frames after the story bit changes.
// Watch the actual blocks so the last redraw shows the finished doorway.
function passage(rom: Uint8Array, ram: Uint8Array, moved: number): number | null {
  const area = ram[AREA + moved];
  const room = ram[ROOM + moved];
  const block = (x: number, y: number) => layerBlock(rom, ram, LAYER + moved, x, y);
  if (area === 6 && room === 2) return block(10, 5);
  // Watch the two halves of the jets blocking the way forward. The
  // propellers beside the globes can still cycle after a globe breaks.
  if (area === 9 && room === 2) return block(8, 14) * 0x10000 + block(10, 14);
  if (area === 9 && room === 3) return block(21, 10) * 0x10000 + block(21, 12);
  if (area === 9 && room === 5) return block(3, 34);
  if (area === 11 && room === 2) return block(32, 22);
  if (area === 11 && room === 1) return block(47, 10) * 0x10000 + block(47, 22);
  if (area === 11 && room === 0) return pyramidFloor(rom, ram, moved);
  if (area !== 7) return musicDoor(rom, ram, moved);
  switch (room) {
    case 0:
      return block(6, 8);
    case 4:
      return block(15, 9);
    case 6:
      return block(27, 8);
    case 8:
      return block(14, 5) * 0x10000 + block(14, 18);
    case 10:
      return block(15, 5);
    default:
      return null;
  }
}

/** True for a far layer that repeats sideways (kinds 3, 4, 5, 7: wideview.ts). */
function repeatsSideways(ram: Uint8Array, far: number): boolean {
  const kind = ram[far + 1] & 7;
  return kind === 3 || kind === 4 || kind === 5 || kind === 7;
}

export const WB_ART_FACTS: ArtMapFacts = {
  areaSize: (rom, ram) => roomPixels(ram, movedBy(rom)),
  areaKey: (rom, ram) => roomKey(ram, movedBy(rom)),
  inPlay: (machine: Genesis) => !(machine.ram[0x8a50] & 0x80) && inPlay(machine),
  cell(rom, ram, layer, cellX, cellY) {
    const moved = movedBy(rom);
    if (layer === 0) return layerEntry(rom, ram, LAYER + moved, cellX, cellY);
    return repeatsSideways(ram, FAR_LAYER + moved) ? layerEntry(rom, ram, FAR_LAYER + moved, cellX, cellY) : 0;
  },
};

/** `GameModule.watch`: the room's picture for the Map, and the status bar's look for the theme. */
export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const art = artMapWatch(WB_ART_FACTS)(machine, sink);
  let door: number | null = null;
  const style = styleWatch(machine, sink);
  return {
    afterFrame() {
      // A door opens without changing room. Refresh the picture, keeping
      // the room key so the parts already seen stay visible.
      const next = passage(machine.rom, machine.ram, movedBy(machine.rom));
      if (next !== null && door !== null && next !== door) art.reset();
      door = next;
      art.afterFrame();
      style.afterFrame();
    },
    reset() {
      door = null;
      art.reset();
      style.reset();
    },
  };
}

/** Shion's place in the room, in pixels: his entity's x and y less the pixel space's origin $1000 (`$9EEE`). */
export function shionAt(ram: Uint8Array, moved = 0): [number, number] {
  const e = word(ram, 0x9eee + moved);
  return [word(ram, (e - 0x3800) & 0xffff) - 0x1000, word(ram, (e - 0x3700) & 0xffff) - 0x1000];
}

/** A room's chunk, as the layer keeps it: 16 by 12 blocks, 256 by 192 pixels. */
export const CHUNK_W = 256;
export const CHUNK_H = 192;

/**
 * The chunks of the room the console's picture shows now, numbered across then down: plane A's
 * camera words (+4, +6, less $1000) are the play field's top-left, 256 wide and 160 tall under the
 * status bar.
 */
export function chunksInView(ram: Uint8Array): number[] {
  const size = roomPixels(ram);
  if (!size) return [];
  const across = Math.ceil(size[0] / CHUNK_W);
  const down = Math.ceil(size[1] / CHUNK_H);
  const x = word(ram, LAYER + 4) - 0x1000;
  const y = word(ram, LAYER + 6) - 0x1000;
  const out: number[] = [];
  for (let cy = Math.max(0, Math.floor(y / CHUNK_H)); cy <= Math.min(down - 1, Math.floor((y + 159) / CHUNK_H)); cy++)
    for (let cx = Math.max(0, Math.floor(x / CHUNK_W)); cx <= Math.min(across - 1, Math.floor((x + 255) / CHUNK_W)); cx++)
      out.push(cy * across + cx);
  return out;
}
