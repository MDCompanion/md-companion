// Moving between a surface's panels (panelpage.ts): the swipe rule, the order, and
// what the compact row shows. Pure and tested in Node; the surface does the DOM part.
//
// A swipe is horizontal travel of at least SWIPE_MM with the vertical travel at most SWIPE_SLOPE
// of it, begun on an element that does not take horizontal drags itself: one marked with
// OWN_DRAG_ATTR (a map that drags and pinches) or inside one, or a box that scrolls sideways.
// Swiping left shows the next panel, swiping right the previous one, as a phone's home screens and
// a photo viewer do. The order goes round: after the last panel comes the first.

export { OWN_DRAG_ATTR } from "../companion-kit/src/pagepanels.ts";

/** The least horizontal travel, in millimetres, that changes panel. */
export const SWIPE_MM = 12;
/** The most vertical travel a swipe may have, as a share of its horizontal travel. */
export const SWIPE_SLOPE = 0.5;

/**
 * The step a finished drag asks for: +1 the next panel (moved left), -1 the previous (moved
 * right), 0 none. `dx`, `dy` in CSS pixels, `mm` CSS pixels per millimetre; `owned` when the drag
 * began on an element that takes horizontal drags itself.
 */
export function swipeStep(dx: number, dy: number, mm: number, owned = false): -1 | 0 | 1 {
  if (owned || !(mm > 0)) return 0;
  if (Math.abs(dx) < SWIPE_MM * mm) return 0;
  if (Math.abs(dy) > SWIPE_SLOPE * Math.abs(dx)) return 0;
  return dx < 0 ? 1 : -1;
}

/** The panel `delta` steps from `shown` in `ids`' order, going round from the last to the first and back; null when none is shown or there is only one. */
export function steppedPanel(ids: readonly string[], shown: string | null, delta: number): string | null {
  const at = shown === null ? -1 : ids.indexOf(shown);
  if (at < 0 || delta === 0) return null;
  if (ids.length < 2) return null;
  const to = (((at + delta) % ids.length) + ids.length) % ids.length;
  return to === at ? null : ids[to];
}

/** What the compact row shows: the shown panel's name, one dot per panel (the shown one lit), and which chevrons go anywhere. */
export interface CompactRow {
  name: string;
  /** One per panel, true for the one shown; none when there is a single panel. */
  dots: boolean[];
  prev: boolean;
  next: boolean;
}

/** The compact row for these panels with `shown` on show (the first when `shown` is not among them). */
export function compactRow(panels: readonly { id: string; title: string }[], shown: string | null): CompactRow {
  const found = panels.findIndex((p) => p.id === shown);
  const at = found < 0 ? 0 : found;
  const many = panels.length > 1;
  return {
    name: panels[at]?.title ?? "",
    dots: many ? panels.map((_, i) => i === at) : [],
    prev: many, // the panels go round, so both chevrons always lead somewhere
    next: many,
  };
}
