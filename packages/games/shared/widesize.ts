// Which picture size a wide view shows (the console's own or the big one) and how it is set on the
// renderer. Shared by many wide views: a change here changes every one of them.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideRenderer } from "../../wideview/render.ts";

const SCREEN_HEIGHT = 224;

/** The planes show the copy when no more than this many of the 1,120 cells on screen differ. */
export const MISMATCH_LIMIT = 24;
/** A change of picture size waits for a dark screen, but not longer than this many frames. */
export const HOLD_FRAMES = 45;

export type SizeClass = "wide" | "console";

/**
 * Decides between the big picture and the console's own, a frame at a time. While the screen is
 * dark the size follows what is wanted at once (nothing can be seen to jump). While it is lit a
 * change waits for HOLD_FRAMES frames that all want it, so that one odd frame changes nothing.
 */
export class SizeChooser {
  current: SizeClass = "console";
  private waited = 0;

  step(want: SizeClass, dark: boolean, atOnce = false): SizeClass {
    if (want === this.current) this.waited = 0;
    else if (atOnce || dark || ++this.waited > HOLD_FRAMES) {
      this.current = want;
      this.waited = 0;
    }
    return this.current;
  }
}

/** Sets the renderer for the size chosen: the console's picture alone, or centred in the wide view (also shared/blockmap.ts).
 * `rows`: lines in the console's own picture, for a game that draws 240. */
export function showSize(
  view: { scene: string; forceConsole: boolean; viewWidth: number; viewHeight: number },
  m: Genesis,
  renderer: WideRenderer,
  size: SizeClass,
  rows = SCREEN_HEIGHT,
): boolean {
  if (view.forceConsole || size === "console") {
    view.scene = "console";
    renderer.around = "none";
    return renderer.setView(0, 0, 0, 0);
  }
  view.scene = "map";
  renderer.around = "map";
  const width = (m.vdp.reg[12] & 1) !== 0 ? 320 : 256;
  const wide = Math.max(width, view.viewWidth | 0);
  const high = Math.max(rows, view.viewHeight | 0);
  const left = (wide - width) >> 1;
  const top = (high - rows) >> 1;
  return renderer.setView(left, wide - width - left, top, high - rows - top);
}
