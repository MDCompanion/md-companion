// Display > Layout: how one screen is shared between the game and its panels (layouts.ts). The Layout
// row steps through the layouts this screen offers and puts each on screen at once, behind the menu;
// under it a drawing of each one in proportion (a click picks one). Then one row per place of the
// chosen layout (a panel pinned there, or Cycling), the side, the letters, the page's own rows (the
// shop helper) and Reset. Plain logic over the page's PageLayout, so it is tested in Node.

import {
  choosePlaces,
  CYCLE,
  isDocked,
  LAYOUT_NAMES,
  layoutMode,
  layoutRects,
  layoutZoom,
  modeLayout,
  placeChoice,
  placeNames,
} from "./layouts.ts";
import type { LayoutId, PlaceFill, Side } from "./layouts.ts";
import type { MenuChoice, MenuItem, MenuPage } from "./menu.ts";
import { esc, pageHelpers } from "./pagekit.ts";
import type { PageView } from "./pagekit.ts";
import { controllerFirst } from "./touch.ts";
import type { PageLayout } from "./types.ts";

/** The Layout row's id (the page itself is "layout"): its value is the companion's place (hidden, beside, third). */
export const LAYOUT_ROW = "layoutChoice";
/** The rows that belong to the page's layout (PageLayout.set) start with this. */
export const LAYOUT_PREFIX = "layout.";
export const LAYOUT_RESET = "layout.reset";

export const SIDE_CHOICES: readonly MenuChoice[] = [
  { value: "right", label: "Right" },
  { value: "left", label: "Left" },
];
export const LETTER_CHOICES: readonly MenuChoice[] = [
  { value: "small", label: "Small" },
  { value: "normal", label: "Normal" },
  { value: "large", label: "Large" },
];

/** The one line of help under the Layout page's rows; F9 only where there is a keyboard to speak of. */
export const layoutHelp = (pad = controllerFirst()) =>
  `L2 and R2 (Panel left and right) step through the panels not pinned anywhere. L2 + R2${pad ? "" : " or F9"} opens any panel over the game.`;

/** The layout on screen now, for a companion place `mode`: Game alone unless it is a docked layout this screen offers. */
export function shownLayout(mode: string | undefined, offered: readonly LayoutId[]): LayoutId {
  const id = modeLayout(mode);
  return offered.includes(id) ? id : "alone";
}

/** Each place of layout `id` on this screen, with what it shows (null for a place left empty). */
export function placesOf(layout: PageLayout, id: LayoutId): (PlaceFill | null)[] {
  const { width, height } = layout.screen();
  const chosen = layout.chosen();
  const rects = layoutRects(id, width, height, chosen.side);
  return choosePlaces(
    layout.tabs.map((t) => t.id),
    layout.quick,
    rects.places,
    chosen.places,
  );
}

/**
 * The drawing under the Layout row: every layout this screen offers, each in the screen's own shape
 * and in proportion, the game in green with its game pixels and zoom, each place in blue with its panel
 * and "pinned" or "cycles". The one on screen is marked; each is a `data-pick` of its Layout value.
 */
export function drawLayouts(layout: PageLayout, current: LayoutId): string {
  const { width, height, offered } = layout.screen();
  if (!(width > 0 && height > 0)) return "";
  const chosen = layout.chosen();
  const title = (id: string) => layout.tabs.find((t) => t.id === id)?.title ?? id;
  const across = 168;
  const scale = across / width;
  const box = (x: number, y: number, w: number, h: number) =>
    `left:${(x * scale).toFixed(1)}px;top:${(y * scale).toFixed(1)}px;width:${(w * scale).toFixed(1)}px;height:${(h * scale).toFixed(1)}px`;
  const one = (id: LayoutId): string => {
    const rects = layoutRects(id, width, height, chosen.side);
    const zoom = layoutZoom(rects);
    const fills = choosePlaces(
      layout.tabs.map((t) => t.id),
      layout.quick,
      rects.places,
      chosen.places,
    );
    const game = `<div class="sfp-lay-game" style="${box(rects.game.x, rects.game.y, rects.game.w, rects.game.h)}">Game<br>${Math.floor(rects.game.w / zoom)} x ${Math.floor(rects.game.h / zoom)}<br>${zoom}x</div>`;
    const places = rects.places
      .map((p, i) => {
        const fill = fills[i];
        if (!fill) return "";
        const what =
          "pinned" in fill ? `${esc(title(fill.pinned))}<br>pinned` : `${fill.tabs.map((t) => esc(title(t))).join(" / ")}<br>cycles`;
        // The tabs place takes what the pinned ones leave when one is left empty.
        const top = fills.slice(0, i).every((f) => !f) ? 0 : p.y;
        return `<div class="sfp-lay-place" style="${box(p.x, top, p.w, p.y + p.h - top)}">${what}</div>`;
      })
      .join("");
    const on = id === current;
    return `<div class="sfp-lay${on ? " sfp-lay-on" : ""}" data-pick="${layoutMode(id)}" role="button" aria-pressed="${on}"><div class="sfp-lay-screen" style="width:${across}px;height:${(height * scale).toFixed(1)}px">${game}${places}</div><div class="sfp-lay-name">${esc(LAYOUT_NAMES[id])}</div></div>`;
  };
  return `<div class="sfp-lays">${offered.map(one).join("")}</div>`;
}

/** Display > Layout. Without a page that docks its panels it says so and has no rows. */
export function layoutPage(id: string, v: PageView): MenuPage {
  const layout = v.place.layout;
  if (!layout || !v.state.companion) return { id, title: "Layout", why: "This game has no panels to place beside it.", items: [] };
  const { extraRows } = pageHelpers(v);
  const { offered } = layout.screen();
  const mode = v.settings.companion;
  const current = shownLayout(mode, offered);
  const choices: MenuChoice[] = offered.map((l) => ({ value: layoutMode(l), label: LAYOUT_NAMES[l] }));
  // The one column of every panel (a handheld that chose "Beside the game" on the Second screen page) is shown as it is.
  const value = isDocked(mode) && !choices.some((c) => c.value === mode) ? mode! : layoutMode(current);
  if (!choices.some((c) => c.value === value)) choices.push({ value, label: "Beside the game" });
  const rows: MenuItem[] = [
    {
      id: LAYOUT_ROW,
      label: "Layout",
      kind: "choice",
      value,
      choices,
      figure: drawLayouts(layout, current),
      hint: `Game alone: panels open over the game (L2 + R2${controllerFirst() ? "" : " or F9"}). A column: panels always on show beside the game. Only layouts that fit this screen are listed.`,
    },
  ];
  if (current !== "alone") {
    const fills = placesOf(layout, current);
    const names = placeNames(fills.length);
    const tabChoices: MenuChoice[] = [...layout.tabs.map((t) => ({ value: t.id, label: t.title })), { value: CYCLE, label: "Cycling" }];
    fills.forEach((fill, i) => {
      if (!fill) return;
      rows.push({
        id: `${LAYOUT_PREFIX}place${i}`,
        label: names[i],
        kind: "choice",
        value: placeChoice(fill),
        choices: tabChoices,
        hint: "Pick a panel to pin it here, or Cycling to show the rest in turn (L2 and R2 step them). Only one place can cycle.",
        ...(i === fills.findIndex((f) => f) ? { group: "Places" } : {}),
      });
    });
    const chosen = layout.chosen();
    rows.push(
      {
        id: `${LAYOUT_PREFIX}side`,
        label: "Panels side",
        kind: "choice",
        value: chosen.side satisfies Side,
        choices: [...SIDE_CHOICES],
        hint: "Which side of the screen the panels are on.",
      },
      {
        id: `${LAYOUT_PREFIX}letters`,
        label: "Panel text size",
        kind: "choice",
        value: chosen.letters,
        choices: [...LETTER_CHOICES],
        hint: "Text size in the panels beside the game, for every game on this screen shape. Normal matches a handheld's second screen.",
      },
    );
  }
  rows.push(...extraRows("layout"), {
    id: LAYOUT_RESET,
    label: "Reset this game's layout",
    kind: "action",
    hint: "Restore this game's default layout on this screen shape.",
  });
  return { id, title: "Layout", body: `<p>${esc(layoutHelp())}</p>`, items: rows };
}
