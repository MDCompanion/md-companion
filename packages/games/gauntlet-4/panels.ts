// Gauntlet IV's maze panel: the whole 32 by 32 maze from the layout in work RAM (maze.ts), with
// walls, exits, keys and the players' squares, and the camera's picture. Pure. Read from one
// work-RAM snapshot:
// - the layout at $FFE246, one byte a 16-pixel square, rows and columns wrapping at 32;
// - walls are bytes 9 to $12 (the painters' neighbour rule), exits 4, 5, 6, $19 and $1A, a key
//   $1B (targets.ts), bytes 7 and 8 the pieces that join each other (painter $19D8A; drawn as
//   doors, which is a guess from the arcade games: not watched opening), bytes $1C to $2B the
//   other things on the floor that get an object record, $13 to $18 the other fixed pieces;
// - the players: up to four longs from $FF0B50 point to player records; the record's x and y
//   (+2, +4) plus 7 and 8, masked with $1F0, are the square the game reads under the player
//   (ROM $67C2);
// - the mode byte at $FFF004 is not zero once a maze is in play (wideview.ts); the camera words
//   $FFE73C and $FFE742 are the world pixel at the picture's top left, and the maze takes the
//   picture's left 216 pixels (the status panel the other 104).
// The page host (companion/pagepanels.ts) is the only host: this game has no Node companion host.

import { MAZE, MAZE_SIDE } from "./maze.ts";
import { EXIT_BYTE, KEY_BYTE } from "./targets.ts";
import { CAMERA_X, CAMERA_Y, MODE, PANEL_WIDTH } from "./wideview.ts";
import { u16 as word } from "../shared/bytes.ts";

/** Work RAM offset of the four player pointers (longs). */
export const PLAYERS = 0x0b50;
export const SQUARE = 16;

/** The kinds of square, as the characters of `squares`. */
export const MAZE_KIND = { floor: 0, wall: 1, exit: 2, key: 3, door: 4, thing: 5, fixed: 6 } as const;

export interface MazeView {
  on: boolean;
  /** Squares across and down (32 by 32 while a maze is in play). */
  side: number;
  /** One character a square, row by row (MAZE_KIND). */
  squares: string;
  /** The players' squares, in pointer order (player 1 first). */
  players: { col: number; row: number }[];
  /** The console's picture of the maze, in squares from the maze's top left (it may run past an edge: the maze wraps). */
  view: { x: number; y: number; width: number; height: number } | null;
}

export const MAZE_OFF: MazeView = { on: false, side: 0, squares: "", players: [], view: null };

/** The kind of square a layout byte names. */
export function kindOfByte(byte: number): number {
  if (byte >= 9 && byte <= 0x12) return MAZE_KIND.wall;
  if (EXIT_BYTE.has(byte)) return MAZE_KIND.exit;
  if (byte === KEY_BYTE) return MAZE_KIND.key;
  if (byte === 7 || byte === 8) return MAZE_KIND.door;
  if (byte >= 0x1c && byte <= 0x2b) return MAZE_KIND.thing;
  if (byte >= 0x13 && byte <= 0x18) return MAZE_KIND.fixed;
  return MAZE_KIND.floor;
}

/** The players' squares from the pointers at $FF0B50 (a pointer outside work RAM is no player). */
export function playerSquares(ram: Uint8Array): { col: number; row: number }[] {
  const out: { col: number; row: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const at = PLAYERS + i * 4;
    // The 68000's addresses are 24 bits: the top byte of the long is not part of it.
    const pointer = (ram[at + 1] << 16) | (ram[at + 2] << 8) | ram[at + 3];
    if (pointer < 0xff0000 || pointer > 0xfffff0) continue;
    const base = pointer & 0xffff;
    const x = word(ram, base + 2);
    const y = word(ram, base + 4);
    out.push({ col: ((x + 7) & 0x1f0) >> 4, row: ((y + 8) & 0x1f0) >> 4 });
  }
  return out;
}

/** The maze in this snapshot; off until a maze is in play (the mode byte) and while its layout is empty. */
export function mazeView(ram: Uint8Array): MazeView {
  if (ram[MODE] === 0) return MAZE_OFF;
  const out = new Array<string>(MAZE_SIDE * MAZE_SIDE);
  let walls = 0;
  for (let i = 0; i < out.length; i++) {
    const kind = kindOfByte(ram[MAZE + i]);
    if (kind === MAZE_KIND.wall) walls++;
    out[i] = String(kind);
  }
  if (walls === 0) return MAZE_OFF;
  const span = MAZE_SIDE * SQUARE;
  const wrap = (v: number) => ((((v << 16) >> 16) % span) + span) % span;
  const cx = wrap(word(ram, CAMERA_X));
  const cy = wrap(word(ram, CAMERA_Y));
  return {
    on: true,
    side: MAZE_SIDE,
    squares: out.join(""),
    players: playerSquares(ram),
    view: { x: cx / SQUARE, y: cy / SQUARE, width: (320 - PANEL_WIDTH) / SQUARE, height: 224 / SQUARE },
  };
}
