// A small box beside the highlighted row of a list the game has open (a shop's), in the game's own
// look, on the game's page. Where the black bar at the list's side is wide enough it sits there, level
// with the row, and covers nothing. Otherwise it is a short wide box over the picture: under the row
// while the cursor is in the list's upper half, above it in the lower half. Its letters are the biggest
// whole Size that fits, never bigger than the game's own letters and never under Size 2.
// The rules are plain functions (tested in Node); `rowHelper` puts the box on the page (browser only).

import type { Beside, BesideHost, PagePanel } from "../../companion-kit/src/pagepanels.ts";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The highlighted row and the list's whole window (its frame included), in pixels of the console's picture. */
export interface ListPlace {
  row: Rect;
  list: Rect;
}

/** The console's picture on the page: CSS pixels, and one game pixel's width in them. */
export interface Picture {
  left: number;
  top: number;
  width: number;
  height: number;
  gamePx: number;
}

export interface HelperBox {
  /** "tall" in a side bar (10 letters by 5 lines), "wide" over the picture (2 lines of 22 letters). */
  form: "tall" | "wide";
  /** The letters' Size: device pixels per dot of the game's font. */
  size: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A box's device pixels per Size: the tall form is 10 letters wide and five lines, the wide form two lines of 22. */
export const TALL = { width: 86, height: 87 };
export const WIDE = { width: 198, height: 48 };
/** CSS pixels between the picture and a box in the bar. */
const GAP = 8;
const SMALLEST = 2;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/**
 * Where the box goes, or null when not even Size 2 fits. `height` is the box's measured height once
 * drawn (CSS pixels); before that the form's own height is used.
 */
export function helperBox(o: {
  picture: Picture;
  place: ListPlace;
  screen: { width: number; height: number };
  dpr: number;
  height?: number;
}): HelperBox | null {
  const { picture: p, place, screen, dpr } = o;
  const g = p.gamePx;
  // The game's own letters: one dot of its font is one game pixel.
  const most = Math.floor(g * dpr + 1e-9);
  if (most < SMALLEST) return null;
  const right = p.left + (place.list.x + place.list.width / 2) * g >= p.left + p.width / 2;
  const bar = right ? screen.width - (p.left + p.width) : p.left;
  const rowMiddle = p.top + (place.row.y + place.row.height / 2) * g;
  for (let k = most; k >= SMALLEST; k--) {
    const width = (TALL.width * k) / dpr;
    if (width + GAP > bar) continue;
    const height = o.height ?? (TALL.height * k) / dpr;
    const left = right ? p.left + p.width + GAP : p.left - GAP - width;
    return { form: "tall", size: k, left, top: clamp(rowMiddle - height / 2, 0, screen.height - height), width, height };
  }
  const k = Math.max(SMALLEST, most - 1);
  const width = (WIDE.width * k) / dpr;
  if (width > p.width) return null;
  const height = o.height ?? (WIDE.height * k) / dpr;
  const below = place.row.y + place.row.height / 2 < place.list.y + place.list.height / 2;
  const left = clamp(p.left + place.row.x * g, p.left, p.left + p.width - width);
  const top = below ? p.top + (place.row.y + place.row.height + 2) * g : p.top + (place.row.y - 2) * g - height;
  return { form: "wide", size: k, left, top: clamp(top, 0, screen.height - height), width, height };
}

/** The panel's layout unit for letters of Size `size`, the theme's body letters being `letterMm` of them (panelstyle.ts). */
export const sizeMm = (size: number, letterMm: number, dpr: number): number => (10 * size + 1) / (letterMm * dpr);

/** The stored choice: "auto" (the default), "always" or "off". */
export function besideChoice(stored: string | null): "auto" | "always" | "off" {
  return stored === "always" || stored === "off" ? stored : "auto";
}

/** Whether the box may show: never under Off or while the menu or the panels cover the game; under Auto not while the panels show elsewhere. */
export function besideShown(choice: string | null, elsewhere: boolean, covered: boolean): boolean {
  const c = besideChoice(choice);
  return c !== "off" && !covered && (c === "always" || !elsewhere);
}

/**
 * The game's box: `place` gives the highlighted row and its list, or null when the box has nothing to
 * show; `panel` draws the lines (in the game's look when wrapped by its panel style), reading
 * `root.dataset.form` ("tall" or "wide"); `letterMm` is that look's body letter size (bodyMm);
 * `style` the rules for the panel's elements.
 */
export function rowHelper<V>(o: {
  label: string;
  hint: string;
  letterMm: number;
  place(views: V): ListPlace | null;
  panel: PagePanel<V>;
  style: string;
}): Beside {
  return {
    label: o.label,
    hint: o.hint,
    mount(host: BesideHost, stored: string | null) {
      document.head.appendChild(Object.assign(document.createElement("style"), { textContent: o.style }));
      const root = document.createElement("div");
      root.className = "pp-body psc-beside";
      root.style.cssText = "position: fixed; z-index: 3; pointer-events: none; overflow: hidden; box-sizing: border-box;";
      root.hidden = true;
      document.body.appendChild(root);
      let choice = besideChoice(stored);
      function place(): void {
        const views = host.views() as V | null;
        const at = views && besideShown(choice, host.elsewhere(), host.covered()) ? o.place(views) : null;
        const picture = at ? host.picture() : null;
        const screen = { width: window.innerWidth, height: window.innerHeight };
        const dpr = window.devicePixelRatio || 1;
        const box = picture && at ? helperBox({ picture, place: at, screen, dpr }) : null;
        root.hidden = !box;
        if (!box || !views) return;
        const mm = sizeMm(box.size, o.letterMm, dpr);
        root.dataset.form = box.form;
        root.style.setProperty("--mm", `${mm}px`);
        Object.assign(root.style, { left: `${box.left}px`, width: `${box.width}px`, height: "" });
        o.panel.draw(root, views, { width: box.width, height: box.height, mm });
        // Level with the row (or clear of it) by the height the lines took.
        const drawn = helperBox({ picture: picture!, place: at!, screen, dpr, height: root.offsetHeight });
        root.style.top = `${drawn?.top ?? box.top}px`;
      }
      // The cursor moves a row in a few frames; a look ten times a second follows it.
      setInterval(place, 100);
      return {
        setChoice(value: string) {
          choice = besideChoice(value);
          place();
        },
      };
    },
  };
}
