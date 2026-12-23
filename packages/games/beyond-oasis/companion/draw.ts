// Drawing the room Ali is in, shared by the page beside the game on the PC and the panel. It
// touches nothing beyond the canvas context it is given, so a test can draw into a stand-in.

import type { RoomView } from "../panels.ts";

/** Nothing, floor, an object (a boat, a rock), water, a wall or cliff. */
export const CELL_COLOURS = ["#0b0d12", "#c9b07a", "#7a6a58", "#2a5a9a", "#3a3f4a"];
export const ROOM_LEGEND = "Tan floor, blue water, grey walls. White Ali, red others, box the screen";

/** Draws every cell, `cell` canvas pixels a cell, from the canvas's top left. Sized by the caller. */
export function drawRoom(ctx: CanvasRenderingContext2D, r: RoomView, cell: number): void {
  ctx.clearRect(0, 0, r.width * cell, r.height * cell);
  for (let y = 0; y < r.height; y++) {
    for (let x = 0; x < r.width; x++) {
      ctx.fillStyle = CELL_COLOURS[r.cells.charCodeAt(y * r.width + x) - 48] ?? CELL_COLOURS[0];
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  const dot = Math.max(3, cell * 2);
  ctx.fillStyle = "#ff4a4a";
  for (const o of r.others) ctx.fillRect(Math.round(o.x * cell - dot / 2), Math.round(o.y * cell - dot), dot, dot);
  if (r.view) {
    const line = Math.max(1, Math.round(cell / 3));
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = line;
    ctx.strokeRect(
      Math.round(r.view.x * cell) + line / 2,
      Math.round(r.view.y * cell) + line / 2,
      Math.round(r.view.width * cell) - line,
      Math.round(r.view.height * cell) - line,
    );
  }
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(r.ali.x * cell, r.ali.y * cell - dot / 2, Math.max(2.5, cell * 1.3), 0, Math.PI * 2);
  ctx.fill();
}
