// Two small helpers the games' page panels share: a map canvas sized to whole device pixels, and
// a check that skips drawing a view the panel has already drawn.

import type { PanelSize } from "../../companion-kit/src/pagepanels.ts";

/**
 * Sizes a canvas for a map of `w` by `h` squares to fit `room` CSS pixels, each square a whole
 * number of device pixels and at most `maxMm` layout units. Returns the square's size in canvas
 * pixels.
 */
export function fitSquares(
  canvas: HTMLCanvasElement,
  w: number,
  h: number,
  room: { width: number; height: number },
  mm: number,
  maxMm = 4,
): number {
  const dpr = globalThis.devicePixelRatio || 1;
  const cell = Math.max(1, Math.floor(Math.min(room.width / w, room.height / h, maxMm * mm) * dpr));
  if (canvas.width !== w * cell) canvas.width = w * cell;
  if (canvas.height !== h * cell) canvas.height = h * cell;
  canvas.style.width = `${(w * cell) / dpr}px`;
  canvas.style.height = `${(h * cell) / dpr}px`;
  return cell;
}

/** Makes every panel under `root` draw again on its next call, though its view is the same (its letters changed: the game's font came in, or the look). */
export function forgetDrawn(root: ParentNode): void {
  for (const drawn of root.querySelectorAll<HTMLElement>("[data-drawn]")) delete drawn.dataset.drawn;
}

/** True when `view` is what `root` last drew at this size (the host repeats views once a second). */
export function drewAlready(root: HTMLElement, view: unknown, size: PanelSize): boolean {
  const key = JSON.stringify([view, size.width, size.height, size.mm]);
  if (root.dataset.drawn === key) return true;
  root.dataset.drawn = key;
  return false;
}
