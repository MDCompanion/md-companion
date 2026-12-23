// Drawing Dune's mission map, shared by the page beside the game on the PC (page.ts, fed by the
// Node host) and the panel (pagepanels.ts, fed by the page host). It touches nothing beyond the
// canvas context it is given, so a test can draw into a stand-in.
//
// Ground the player has not uncovered is drawn dark, as the game's own shroud, unless `all` is
// asked for (off by default). Units and buildings are only ever drawn on uncovered squares.

import type { DuneMapView } from "../panels.ts";

/** Nothing, sand, rock, dunes, mountain, spice, thick spice, built. */
export const GROUND_COLOURS = ["#0b0d12", "#c9a46a", "#6b4a2a", "#e0c48c", "#4a4038", "#e07a2a", "#b8481a", "#8f96a3"];
/** Nothing, your unit, another's unit, your building, another's building. */
export const MARK_COLOURS = ["", "#4fc3ff", "#ff4040", "#2a7fff", "#c02020"];
export const SHROUD = "#15171d";
export const DUNE_LEGEND = "Tan sand, brown rock, orange spice, dark mountain; blue yours, red others";

/** A rectangle of the map in squares, counted from the mission's first square. */
export interface MapWindow {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** True when the view holds a whole map to draw. */
export function duneReady(v: DuneMapView): boolean {
  const count = v.width * v.height;
  return v.on && v.width > 0 && v.squares.length === count && v.seen.length === count && v.marks.length === count;
}

export function wholeMap(v: DuneMapView): MapWindow {
  return { x: 0, y: 0, width: v.width, height: v.height };
}

/** A window of `width` by `height` squares round the camera's view, kept inside the map. */
export function nearView(v: DuneMapView, width: number, height: number): MapWindow {
  const w = Math.min(width, v.width);
  const h = Math.min(height, v.height);
  const cx = v.view ? v.view.x + v.view.width / 2 : v.width / 2;
  const cy = v.view ? v.view.y + v.view.height / 2 : v.height / 2;
  const x = Math.max(0, Math.min(v.width - w, Math.round(cx - w / 2)));
  const y = Math.max(0, Math.min(v.height - h, Math.round(cy - h / 2)));
  return { x, y, width: w, height: h };
}

/**
 * Draws the squares of `win`, `cell` canvas pixels a square, from the canvas's top left, and the
 * camera's view as a white box. Sized by the caller.
 */
export function drawDune(ctx: CanvasRenderingContext2D, v: DuneMapView, cell: number, all: boolean, win: MapWindow = wholeMap(v)): void {
  ctx.clearRect(0, 0, win.width * cell, win.height * cell);
  const inset = Math.max(1, Math.round(cell / 6));
  for (let wy = 0; wy < win.height; wy++) {
    for (let wx = 0; wx < win.width; wx++) {
      const i = (win.y + wy) * v.width + win.x + wx;
      const x = wx * cell;
      const y = wy * cell;
      const seen = v.seen.charCodeAt(i) === 49;
      ctx.globalAlpha = seen ? 1 : 0.45;
      ctx.fillStyle = seen || all ? (GROUND_COLOURS[v.squares.charCodeAt(i) - 48] ?? GROUND_COLOURS[0]) : SHROUD;
      ctx.fillRect(x, y, cell, cell);
      ctx.globalAlpha = 1;
      const mark = v.marks.charCodeAt(i) - 48;
      if (mark >= 3) {
        ctx.fillStyle = MARK_COLOURS[mark];
        ctx.fillRect(x, y, cell, cell);
      } else if (mark >= 1) {
        ctx.fillStyle = MARK_COLOURS[mark];
        ctx.fillRect(x + inset, y + inset, cell - 2 * inset, cell - 2 * inset);
      }
    }
  }
  if (v.view) {
    const line = Math.max(1, Math.round(cell / 6));
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = line;
    ctx.strokeRect(
      Math.round((v.view.x - win.x) * cell) + line / 2,
      Math.round((v.view.y - win.y) * cell) + line / 2,
      Math.round(v.view.width * cell),
      Math.round(v.view.height * cell),
    );
  }
}
