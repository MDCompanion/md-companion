// Drawing Gauntlet IV's simple map for the panel (pagepanels.ts), and the marks drawn over the art
// map. It touches nothing beyond the canvas context it is given, so a test can draw into a
// stand-in.

import type { MazeView } from "../panels.ts";

/** Floor, wall, exit, key, door, thing, fixed piece (MAZE_KIND). */
export const MAZE_COLOURS = ["#15171d", "#4a5470", "#3fbf5f", "#f0d040", "#b07840", "#c08ae8", "#3a8f9a"];
/** A wall's edge where it meets the floor: the merged outline that reads on a busy maze. */
export const WALL_EDGE = "#aab4cc";
/** Players 1 to 4. */
export const PLAYER_COLOURS = ["#ff5050", "#50a0ff", "#ffe060", "#60e080"];

/** The swatch key under the simple map: colour, shape and words. */
export const MAZE_KEY: { colour: string; shape: "square" | "dot" | "box"; label: string }[] = [
  { colour: MAZE_COLOURS[1], shape: "square", label: "Wall" },
  { colour: MAZE_COLOURS[2], shape: "square", label: "Exit" },
  { colour: MAZE_COLOURS[4], shape: "square", label: "Door" },
  { colour: MAZE_COLOURS[3], shape: "dot", label: "Key" },
  { colour: MAZE_COLOURS[5], shape: "dot", label: "Pick-up" },
  { colour: "#ffffff", shape: "box", label: "Screen" },
];

/** True when the view holds a whole maze to draw. */
export function mazeReady(v: MazeView): boolean {
  return v.on && v.side > 0 && v.squares.length === v.side * v.side;
}

/** The squares drawn: from (x, y), width by height, in squares (the whole maze when absent). */
export interface MazeWindow {
  x: number;
  y: number;
  width: number;
  height: number;
}

const kindAt = (v: MazeView, col: number, row: number) =>
  v.squares.charCodeAt((((row % v.side) + v.side) % v.side) * v.side + (((col % v.side) + v.side) % v.side)) - 48;

/**
 * Draws the maze, `cell` canvas pixels a square, the window's top left at the canvas's: floor and
 * walls whole squares with a light edge where a wall meets the floor, exits and doors whole squares,
 * keys and things as dots, the console's picture as a white box (drawn again across the edge it
 * runs past, as the maze wraps) and the players as squares with a white ring. Sized by the caller.
 */
export function drawMaze(
  ctx: CanvasRenderingContext2D,
  v: MazeView,
  cell: number,
  win: MazeWindow = { x: 0, y: 0, width: v.side, height: v.side },
): void {
  const edge = Math.max(1, Math.round(cell / 8));
  for (let r = 0; r < win.height; r++) {
    for (let c = 0; c < win.width; c++) {
      const col = win.x + c;
      const row = win.y + r;
      const kind = kindAt(v, col, row);
      const x = c * cell;
      const y = r * cell;
      ctx.fillStyle = MAZE_COLOURS[0];
      ctx.fillRect(x, y, cell, cell);
      if (kind === 0) continue;
      ctx.fillStyle = MAZE_COLOURS[kind] ?? MAZE_COLOURS[0];
      if (kind === 3 || kind === 5) {
        const inset = Math.max(1, Math.round(cell / 4));
        ctx.beginPath();
        ctx.arc(x + cell / 2, y + cell / 2, Math.max(1, cell / 2 - inset), 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.fillRect(x, y, cell, cell);
      if (kind !== 1) continue;
      // The wall's outline: an edge on each side that is not wall too, so joined walls read as one.
      ctx.fillStyle = WALL_EDGE;
      if (kindAt(v, col, row - 1) !== 1) ctx.fillRect(x, y, cell, edge);
      if (kindAt(v, col, row + 1) !== 1) ctx.fillRect(x, y + cell - edge, cell, edge);
      if (kindAt(v, col - 1, row) !== 1) ctx.fillRect(x, y, edge, cell);
      if (kindAt(v, col + 1, row) !== 1) ctx.fillRect(x + cell - edge, y, edge, cell);
    }
  }
  const at = (col: number, row: number) => {
    // A square's place in the window, taking the wrap the nearest way.
    const dx = (((col - win.x) % v.side) + v.side) % v.side;
    const dy = (((row - win.y) % v.side) + v.side) % v.side;
    return { x: dx * cell, y: dy * cell };
  };
  if (v.view) {
    const line = Math.max(1, Math.round(cell / 8));
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = line;
    const span = v.side * cell;
    const o = at(Math.floor(v.view.x), Math.floor(v.view.y));
    const fx = (v.view.x - Math.floor(v.view.x)) * cell;
    const fy = (v.view.y - Math.floor(v.view.y)) * cell;
    for (const dx of [0, -span]) {
      for (const dy of [0, -span]) {
        ctx.strokeRect(o.x + fx + dx + line / 2, o.y + fy + dy + line / 2, v.view.width * cell - line, v.view.height * cell - line);
      }
    }
  }
  const ring = Math.max(1, Math.round(cell / 6));
  v.players.forEach((p, n) => {
    const { x, y } = at(p.col, p.row);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x - ring, y - ring, cell + 2 * ring, cell + 2 * ring);
    ctx.fillStyle = PLAYER_COLOURS[n] ?? PLAYER_COLOURS[0];
    ctx.fillRect(x, y, cell, cell);
  });
}

/** Where the marks over the art map go, in the picture's pixels: keys, things, players and the screen's box. */
export function artMarks(
  v: MazeView,
  square: number,
): {
  keys: { x: number; y: number }[];
  things: { x: number; y: number }[];
  players: { x: number; y: number }[];
  screen: { x: number; y: number; width: number; height: number } | null;
} {
  const keys: { x: number; y: number }[] = [];
  const things: { x: number; y: number }[] = [];
  for (let i = 0; i < v.squares.length; i++) {
    const k = v.squares.charCodeAt(i) - 48;
    if (k !== 3 && k !== 5) continue;
    const p = { x: (i % v.side) * square + square / 2, y: Math.floor(i / v.side) * square + square / 2 };
    (k === 3 ? keys : things).push(p);
  }
  return {
    keys,
    things,
    players: v.players.map((p) => ({ x: p.col * square + square / 2, y: p.row * square + square / 2 })),
    screen: v.view ? { x: v.view.x * square, y: v.view.y * square, width: v.view.width * square, height: v.view.height * square } : null,
  };
}
