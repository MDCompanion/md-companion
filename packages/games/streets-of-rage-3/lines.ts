// What Streets of Rage 3's wide view adds to the renderer's own lines: the counters taken off the
// scenery and put at the edges, and fighters over the black past a street's end.
import type { Genesis } from "../../machine/src/genesis.ts";
import { WideRenderer, wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";

/** Lines at the top of the picture that hold the counters. */
export const HUD_LINES = 40;
/** The same with room for the ground's shaking, which moves the counters up and down with their plane. */
const HELD_LINES = HUD_LINES + 8;
/** Columns of the counters that go to the left edge, player 1's with the special meter; player 2's side goes to the right. */
const HUD_SPLIT = 160;
const SCREEN_WIDTH = 320;

/** What the lines ask of the wide view, besides the scenery. */
export interface StreetMap extends MapSource {
  /** The plane that holds the counters: 0 = A, 1 = B. */
  readonly countersOn: number;
  readonly panelsAtEdges: boolean;
  /** This frame: the street's pixel at the left of the console's picture, and where the street begins and ends. */
  readonly streetX: number;
  readonly streetFrom: number;
  readonly streetTo: number;
  /** Called before each line after the first. */
  atLine(y: number): void;
}

// A static adapter to the renderer's protected line buffers: no renderer of its own.
class StreetLines extends WideRenderer {
  /**
   * Lift one line of the counters into `held` (0 = nothing there) and show what is behind them.
   * The counters are the only thing on their plane in these lines, so nothing else is moved.
   */
  static lift(renderer: StreetLines, y: number, layer: number, backdrop: number, held: Uint32Array): void {
    const { left, planeA, planeB, sprites, rgb, pixels } = renderer;
    const row = (renderer.top + y) * renderer.outWidth + left;
    const counters = layer ? planeB : planeA;
    for (let i = 0; i < SCREEN_WIDTH; i++) {
      const x = left + i;
      const pixel = counters[x];
      held[y * SCREEN_WIDTH + i] = pixel & 15 ? rgb[pixel & 63] : 0;
      if (!(pixel & 15)) continue;
      const behind = renderer.front(sprites[x], layer ? planeA[x] : 0, layer ? 0 : planeB[x]);
      pixels[row + i] = rgb[behind < 0 ? backdrop : behind];
    }
  }

  /** Rows of the picture the screen cuts off at the top. */
  static cutTop(renderer: WideRenderer): number {
    return Math.max(0, Math.ceil((renderer.outHeight - renderer.seenHeight) / 2));
  }

  /** Put the held counters where the screen shows them whole: in the top corners, or in the middle. */
  static place(renderer: StreetLines, edges: boolean, held: Uint32Array): void {
    const { outWidth, outHeight, left, pixels } = renderer;
    const cut = StreetLines.cutTop(renderer);
    const down = edges ? cut : Math.max(cut, renderer.top);
    const side = Math.min(Math.max(0, Math.ceil((outWidth - renderer.seenWidth) / 2)), outWidth - SCREEN_WIDTH);
    for (let y = 0; y < HELD_LINES && down + y < outHeight; y++) {
      const row = (down + y) * outWidth;
      for (let i = 0; i < SCREEN_WIDTH; i++) {
        const colour = held[y * SCREEN_WIDTH + i];
        if (colour) pixels[row + i + (!edges ? left : i < HUD_SPLIT ? side : outWidth - SCREEN_WIDTH - side)] = colour;
      }
    }
  }

  /**
   * Line `y` past an end of the street, output columns `start` to `end`: black, with the fighters
   * and objects there. The planes' rows scroll apart, so this goes by the street and not by a plane.
   */
  static past(renderer: StreetLines, y: number, start: number, end: number): void {
    if (end <= start) return;
    const row = (renderer.top + y) * renderer.outWidth;
    renderer.pixels.fill(renderer.black, row + start, row + end);
    if (y < 0 || y >= renderer.pictureHeight || !(renderer.vdp.reg[1] & 64)) return;
    // Drawing the rows above and below can reuse the sprite line before we see it.
    if (renderer.top || renderer.bottom) renderer.drawSprites(y, SCREEN_WIDTH, start, end, false);
    for (let x = start; x < end; x++) {
      const pixel = renderer.sprites[x];
      if (pixel & 15) renderer.pixels[row + x] = renderer.rgb[pixel & 63];
    }
  }
}

/** Wraps the renderer's line drawing for this street. */
export function streetLines(machine: Genesis, map: StreetMap): void {
  const r = wideRenderer(machine);
  if (!r) return;
  const draw = r.renderLine.bind(r);
  const held = new Uint32Array(HELD_LINES * SCREEN_WIDTH);
  let edges = false;
  let lifted = false;
  let from = 0;
  let to = 0;
  r.renderLine = (y) => {
    if (y > 0 && r.map === map && r.mapDrawn) map.atLine(y);
    draw(y);
    if (r.map !== map || !r.mapDrawn || y >= r.pictureHeight) return;
    if (y === 0) {
      edges = map.panelsAtEdges && r.left > 0 && r.right > 0;
      // In the middle the console's picture already has them, unless the screen cuts the top off.
      lifted = edges || StreetLines.cutTop(r) > r.top;
      held.fill(0);
      from = Math.min(r.left, Math.max(0, r.left + map.streetFrom - map.streetX));
      to = Math.max(r.left + SCREEN_WIDTH, Math.min(r.outWidth, r.left + map.streetTo - map.streetX));
    }
    const { reg, vsram } = machine.vdp;
    const line = (y + vsram[map.countersOn]) & 255;
    if (lifted && y < HELD_LINES && line < HUD_LINES && reg[1] & 64) StreetLines.lift(r, y, map.countersOn, reg[7] & 63, held);
    const ends = (row: number) => {
      StreetLines.past(r, row, 0, from);
      StreetLines.past(r, row, to, r.outWidth);
    };
    ends(y);
    if (y < r.pictureHeight - 1) return;
    for (let row = 1; row <= r.top; row++) ends(-row);
    for (let row = 0; row < r.bottom; row++) ends(r.pictureHeight + row);
    if (lifted) StreetLines.place(r, edges, held);
  };
}
