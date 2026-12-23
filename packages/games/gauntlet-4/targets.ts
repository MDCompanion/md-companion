// Exit squares and keys still in the maze. Reads the layout in work RAM.
//
// Standing on a square dispatches through the long table at ROM $67F0, one address per maze
// byte (the byte is read at $67DA). These bytes' handlers call the exit routine at $6C74
// whenever the player word at +$5A is zero:
//   4, 5 and 6 → $6BFE
//   $19 → $6CC8, which also stores +1 at $E85C
//   $1A → $6CE0, which also stores -1 at $E85C
// Byte $1B is the key: $752E adds one to the player word at +$CC and clears the maze byte.

import { MAZE_SIDE, mazeByte } from "./maze.ts";

export const EXIT_BYTE: ReadonlySet<number> = new Set([0x04, 0x05, 0x06, 0x19, 0x1a]);
export const KEY_BYTE = 0x1b;
/** A maze square is 16 pixels, the same scale as the camera words. */
const SQUARE = 16;

export function exits(ram: Uint8Array): { col: number; row: number }[] {
  const out: { col: number; row: number }[] = [];
  for (let row = 0; row < MAZE_SIDE; row++) {
    for (let col = 0; col < MAZE_SIDE; col++) {
      if (EXIT_BYTE.has(mazeByte(ram, col, row))) out.push({ col, row });
    }
  }
  return out;
}

export function keys(ram: Uint8Array): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let row = 0; row < MAZE_SIDE; row++) {
    for (let col = 0; col < MAZE_SIDE; col++) {
      if (mazeByte(ram, col, row) === KEY_BYTE) out.push({ x: col * SQUARE, y: row * SQUARE });
    }
  }
  return out;
}
