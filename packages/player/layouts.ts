// Layouts on one screen: where the game goes and where its panels are docked beside it.
//
// A layout is a short list of rectangles in real screen pixels: the game's space and the panel
// places in a column at one edge. The game gets everything the column leaves, at full height. Each
// place shows one panel at a time: a pinned place always the same one, the tabs place every panel
// that has no place of its own (it follows the game and is the one the Panel left / right buttons
// step). Nothing floats and nothing overlaps, except the panel view over the game that every
// layout keeps (F9, or L2 + R2).
//
// Plain functions, no page: the page (packages/standalone/boot.ts) measures the window and applies
// the rectangles; the Panels row (settingpages.ts) asks which layouts this screen offers.

import { SCREEN_HEIGHT, SCREEN_WIDTH } from "../machine/src/render.ts";
import { autoZoom } from "./filters.ts";

/** The shapes of screen a layout is chosen for. A handheld is the Android app, a touch-only screen, or a page marked as one (the Deck). */
export type ScreenShape = "handheld" | "monitor" | "ultrawide";

/**
 * "alone": the game has the whole screen (the panel view still opens over it).
 * "quarter": a column of a quarter of the width, a square place over the tabs place; the game at Auto zoom.
 * "third": a column of a third of the width, two places of half the height; the game at its own zoom (360 rows).
 */
export type LayoutId = "alone" | "quarter" | "third";

/** Whether the Panels row's choice docks the panels in places beside the game (a quarter or a third of the width). */
export const isDocked = (mode: string | undefined): boolean => mode === "beside" || mode === "third";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Place extends Rect {
  /** A pinned place shows one panel; the tabs place (at most one, the last) shows the rest. */
  role: "pinned" | "tabs";
}

export interface Layout {
  id: LayoutId;
  game: Rect;
  /** The zoom the layout asks for, in screen pixels per game pixel; 0 for Auto (the player's own choice). */
  zoom: number;
  places: Place[];
}

/** The side the column stands at. */
export type Side = "left" | "right";

/** The fewest game pixels of width a layout leaves the game: the console's own picture. */
export const LEAST_GAME_WIDTH = SCREEN_WIDTH;

/** Rows of game pixels the Third column shows: 1080 rows at 3x, 2160 at 6x. */
const THIRD_ROWS = 360;

/** The shape of a screen of `width` by `height` real pixels. Wider than 2:1 is ultra-wide. */
export function screenShape(width: number, height: number, handheld: boolean): ScreenShape {
  if (handheld) return "handheld";
  return height > 0 && width / height > 2 ? "ultrawide" : "monitor";
}

/** The rectangles of layout `id` on a screen of `width` by `height` real pixels, the column at `side`. */
export function layoutRects(id: LayoutId, width: number, height: number, side: Side = "right"): Layout {
  const w = Math.max(0, Math.floor(width));
  const h = Math.max(0, Math.floor(height));
  if (id === "alone") return { id, game: { x: 0, y: 0, w, h }, zoom: 0, places: [] };
  const column = Math.floor(id === "quarter" ? w / 4 : w / 3);
  const x = side === "left" ? 0 : w - column;
  const game: Rect = { x: side === "left" ? column : 0, y: 0, w: w - column, h };
  if (id === "quarter") {
    const top = Math.min(column, h);
    return {
      id,
      game,
      zoom: 0,
      places: [
        { role: "pinned", x, y: 0, w: column, h: top },
        { role: "tabs", x, y: top, w: column, h: h - top },
      ],
    };
  }
  const top = Math.floor(h / 2);
  return {
    id,
    game,
    zoom: Math.max(1, Math.floor(h / THIRD_ROWS)),
    places: [
      { role: "pinned", x, y: 0, w: column, h: top },
      { role: "tabs", x, y: top, w: column, h: h - top },
    ],
  };
}

/** The zoom the game is shown at in `layout`: its own, or Auto for the game's space. */
export function layoutZoom(layout: Layout): number {
  return layout.zoom || autoZoom(layout.game.w, layout.game.h, SCREEN_WIDTH, SCREEN_HEIGHT);
}

/**
 * The layouts a screen offers, in the order they are listed. Game alone everywhere; the Quarter and
 * Third columns on a monitor (16:9, 16:10), where the game keeps at least the console's own width.
 */
export function layoutsFor(shape: ScreenShape, width: number, height: number): LayoutId[] {
  const offered: LayoutId[] = ["alone"];
  if (shape !== "monitor") return offered;
  for (const id of ["quarter", "third"] as const) {
    const layout = layoutRects(id, width, height);
    if (Math.floor(layout.game.w / layoutZoom(layout)) >= LEAST_GAME_WIDTH) offered.push(id);
  }
  return offered;
}

/** Which panels a place shows: one pinned panel, or the tabs place's list. */
export type PlaceFill = { pinned: string } | { tabs: string[] };

/**
 * The game's panels shared out over `places`: the first pinned place takes the panel the game names
 * for its one-press view (`quick`, a map) or else its first panel, further pinned places the next
 * panels in order, the tabs place the rest. A pinned place is left empty (null) when it would leave
 * the tabs place nothing, so a game with one panel shows it in the tabs place alone.
 */
export function fillPlaces(panelIds: readonly string[], quick: string | undefined, places: readonly Place[]): (PlaceFill | null)[] {
  const first = quick && panelIds.includes(quick) ? quick : panelIds[0];
  const order = first === undefined ? [] : [first, ...panelIds.filter((id) => id !== first)];
  let next = 0;
  const pinnedCount = places.filter((p) => p.role === "pinned").length;
  const pinnable = Math.max(0, Math.min(pinnedCount, order.length - 1));
  let pinnedSoFar = 0;
  return places.map((p) => {
    if (p.role === "tabs") return { tabs: order.slice(next) };
    if (pinnedSoFar >= pinnable) return null;
    pinnedSoFar++;
    return { pinned: order[next++] };
  });
}

/** The Layout row's names (Display > Layout). */
export const LAYOUT_NAMES: Readonly<Record<LayoutId, string>> = { alone: "Game alone", quarter: "Quarter column", third: "Third column" };

/** The Panels row's value (the companion's place on the page) that puts a layout on screen, and back. */
export const layoutMode = (id: LayoutId): string => (id === "quarter" ? "beside" : id === "third" ? "third" : "hidden");
export const modeLayout = (mode: string | undefined): LayoutId => (mode === "beside" ? "quarter" : mode === "third" ? "third" : "alone");

/** A place's choice that lets it cycle through the panels no other place is pinned to. */
export const CYCLE = "cycle";

/** The names of a docked layout's places, top to bottom. */
export const placeNames = (count: number): string[] =>
  count === 2 ? ["Top place", "Bottom place"] : Array.from({ length: count }, (_, i) => `Place ${i + 1}`);

/**
 * The game's panels shared out over `places` with the player's choices: `chosen[i]` is a panel's id
 * (pinned there), CYCLE, or missing for the default of fillPlaces. At most one place cycles: a later
 * place that also says CYCLE keeps its default pin. The cycling place holds every panel no place is
 * pinned to (all of them if every panel is pinned elsewhere).
 */
export function choosePlaces(
  panelIds: readonly string[],
  quick: string | undefined,
  places: readonly Place[],
  chosen: readonly (string | undefined)[],
): (PlaceFill | null)[] {
  const base = fillPlaces(panelIds, quick, places);
  const picks = base.map((fill, i): string | null => {
    if (!fill) return null;
    const c = chosen[i];
    if (c === CYCLE || (c !== undefined && panelIds.includes(c))) return c;
    return "pinned" in fill ? fill.pinned : CYCLE;
  });
  // One cycling place at most: the first that asks keeps it; another goes back to its default, or the first other panel.
  let cycling = -1;
  picks.forEach((p, i) => {
    if (p !== CYCLE) return;
    if (cycling < 0) cycling = i;
    else {
      const fill = base[i];
      picks[i] = fill && "pinned" in fill ? fill.pinned : (panelIds.find((id) => !picks.includes(id)) ?? panelIds[0] ?? null);
    }
  });
  const pinned = picks.filter((p): p is string => p !== null && p !== CYCLE);
  const rest = panelIds.filter((id) => !pinned.includes(id));
  return picks.map((p) => (p === null ? null : p === CYCLE ? { tabs: rest.length ? rest : [...panelIds] } : { pinned: p }));
}

/** A place's choice as the Layout menu shows it: its pinned panel, or CYCLE. */
export const placeChoice = (fill: PlaceFill): string => ("pinned" in fill ? fill.pinned : CYCLE);

/**
 * Every place's choice after the player picks `value` for place `index`: the others keep theirs, except
 * that making a place the cycling one pins the place that cycled to the panel it is showing (`showing`).
 */
export function pickPlace(
  fills: readonly (PlaceFill | null)[],
  index: number,
  value: string,
  showing: (i: number) => string | null,
): (string | undefined)[] {
  return fills.map((fill, i) => {
    if (!fill) return undefined;
    if (i === index) return value;
    if (value === CYCLE && "tabs" in fill) return showing(i) ?? fill.tabs[0];
    return placeChoice(fill);
  });
}
