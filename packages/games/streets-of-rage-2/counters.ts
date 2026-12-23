// Streets of Rage 2's counters at the edges of the wide view. The renderer takes the top strip to the
// corners as the console showed it, with the scenery and fighters behind it. The counters are alone on
// the chip's window plane, so here they are put there without what is behind them.
import type { Genesis } from "../../machine/src/genesis.ts";
import { WideRenderer, wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;

/** The source's top panel: the counters' lines, and the column where the right part begins. */
interface CounterMap extends MapSource {
  readonly topPanel: number;
  readonly topPanelSplit: number;
  readonly panelsAtEdges: boolean;
}

// A static adapter to the renderer's protected line buffers: no renderer of its own.
class CounterLines extends WideRenderer {
  /** The counters' own pixels of line `y` into `held`, 0 where they have none. */
  static lift(renderer: CounterLines, y: number, held: Uint32Array): void {
    const { left, planeA, rgb, vdp } = renderer;
    const shown = (vdp.reg[1] & 64) !== 0;
    if (shown) renderer.drawPlaneAOrWindow(y, SCREEN_WIDTH, left, left + SCREEN_WIDTH);
    for (let x = 0; x < SCREEN_WIDTH; x++) {
      const pixel = shown ? planeA[left + x] : 0;
      held[y * SCREEN_WIDTH + x] = pixel & 15 ? rgb[pixel & 63] : 0;
    }
  }
}

/** Wraps the renderer's line drawing for this map. */
export function movedCounters(machine: Genesis, map: CounterMap): void {
  const r = wideRenderer(machine);
  if (!r) return;
  const draw = r.renderLine.bind(r);
  const lines = map.topPanel;
  const held = new Uint32Array(lines * SCREEN_WIDTH);
  r.renderLine = (y) => {
    const moves = r.map === map && map.panelsAtEdges && r.left > 0 && r.right > 0;
    if (!moves || y < r.pictureHeight - 1) {
      draw(y);
      if (moves && r.mapDrawn && y < lines) CounterLines.lift(r, y, held);
      return;
    }
    // The last line: the renderer now puts the whole strip over the map, in the first rows the screen shows.
    const { outWidth, pixels } = r;
    const cut = (out: number, seen: number) => Math.max(0, Math.ceil((out - seen) / 2));
    const first = cut(r.outHeight, r.seenHeight) * outWidth;
    const behind = pixels.slice(first, first + lines * outWidth);
    draw(y);
    if (!r.mapDrawn) return;
    pixels.set(behind, first);
    const side = Math.min(cut(outWidth, r.seenWidth), outWidth - SCREEN_WIDTH);
    for (let i = 0; i < held.length; i++) {
      const x = i % SCREEN_WIDTH;
      const at = first + ((i - x) / SCREEN_WIDTH) * outWidth + x;
      if (held[i]) pixels[at + (x < map.topPanelSplit ? side : outWidth - SCREEN_WIDTH - side)] = held[i];
    }
  };
}
