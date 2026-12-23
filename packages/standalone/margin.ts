// The dashboard beside the game's picture: a game's `margin` panel
// (PagePanels.margin) drawn in the black bar left of the picture when the screen is wider than the
// picture, from the game page's own views. Nothing is drawn where the bar is too narrow, and
// nothing at all for a game without such a panel. Browser only.

import type { PagePanel, PanelSize } from "../companion-kit/src/pagepanels.ts";

/** The stored choice (Display > Dashboard beside the picture), "on" or "off"; on until the player says otherwise. */
export const MARGIN_SETTING = "psc.margin";
export const MARGIN_KEY = "margin";

/** True unless the stored value says off. */
export function marginChoice(stored: string | null): boolean {
  return stored !== "off";
}

/**
 * Where the dashboard goes in the bar left of a picture whose left edge is `left` CSS pixels in,
 * `top` down and `height` tall, and its layout unit (letters are 4 of them), or null when the bar
 * is too narrow to hold it.
 */
export function marginBox(left: number, top: number, height: number): (PanelSize & { left: number; top: number }) | null {
  const gap = Math.max(6, Math.round(left * 0.06));
  const width = Math.floor(left - 2 * gap);
  if (width < 120 || height < 200) return null;
  // About 23 letters to a line of the bar, never under 12 CSS pixels a letter nor over 32.
  const mm = Math.min(8, Math.max(3, width / 46));
  return { left: gap, top: Math.round(top + gap), width, height: Math.floor(height - 2 * gap), mm };
}

/**
 * Where the dashboard goes now, or null: turned off, the panels shown elsewhere (a second screen or
 * the Companion column already has them), the menu open, no views yet, or no picture.
 */
export function marginNow(
  on: boolean,
  elsewhere: boolean,
  menuOpen: boolean,
  views: unknown,
  picture: { left: number; top: number; width: number; height: number } | undefined,
): ReturnType<typeof marginBox> {
  if (!on || elsewhere || menuOpen || views === null || !picture || picture.width <= 0) return null;
  return marginBox(picture.left, picture.top, picture.height);
}

export function mountMargin(o: {
  playerRoot: HTMLElement;
  panel: PagePanel<unknown>;
  /** The game's panel styles, for the panel's own elements. */
  style?: string;
  /** The game page's latest views, or null before the first. */
  views(): unknown;
  on: boolean;
  /** True while the panels show elsewhere: then no dashboard. */
  elsewhere?: () => boolean;
}): { setOn(on: boolean): void } {
  if (o.style) document.head.appendChild(Object.assign(document.createElement("style"), { textContent: o.style }));
  const root = document.createElement("div");
  root.className = "psc-margin";
  root.style.cssText = "position: fixed; z-index: 3; pointer-events: none; overflow: hidden;";
  root.hidden = true;
  document.body.appendChild(root);
  let on = o.on;
  function place(): void {
    const views = o.views();
    const shown = o.playerRoot.querySelector<HTMLElement>("canvas:not([hidden])");
    const menuOpen = !!o.playerRoot.querySelector(".sfp-overlay:not([hidden])");
    const box = marginNow(on, o.elsewhere?.() ?? false, menuOpen, views, shown?.getBoundingClientRect());
    root.hidden = !box;
    if (!box) return;
    Object.assign(root.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    root.style.setProperty("--mm", `${box.mm}px`);
    o.panel.draw(root, views, { width: box.width, height: box.height, mm: box.mm });
  }
  // The views change and the picture moves (the window, the player's view); a look twice a second follows both.
  setInterval(place, 500);
  return {
    setOn(value: boolean) {
      on = value;
      place();
    },
  };
}

/** The stored choice for a game's box beside the highlighted row of a list (PagePanels.beside): "auto", "always" or "off". */
export const BESIDE_SETTING = "psc.beside";
export const BESIDE_KEY = "beside";

/**
 * The console's own picture inside a shown canvas `rect` (CSS pixels) whose renderer adds margins round
 * it (a wide view), and one game pixel's width in CSS pixels; null for an empty canvas.
 */
export function consolePicture(
  rect: { left: number; top: number; width: number; height: number },
  r: { left: number; top: number; width: number; pictureHeight: number; outWidth: number; outHeight: number },
): { left: number; top: number; width: number; height: number; gamePx: number } | null {
  if (rect.width <= 0 || rect.height <= 0 || r.outWidth <= 0 || r.outHeight <= 0) return null;
  const gx = rect.width / r.outWidth;
  const gy = rect.height / r.outHeight;
  return { left: rect.left + r.left * gx, top: rect.top + r.top * gy, width: r.width * gx, height: r.pictureHeight * gy, gamePx: gx };
}
