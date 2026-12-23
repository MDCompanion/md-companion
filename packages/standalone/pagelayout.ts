// What Display > Layout keeps for the game page (packages/player/layoutpage.ts draws it): the layout,
// the side and each place's panel per game and per shape of screen, the panels' letters per shape of
// screen for every game. Plain logic over a key store, so it is tested in Node; boot.ts lays the page
// out from it.

import { CYCLE, pickPlace } from "../player/layouts.ts";
import type { PlaceFill, ScreenShape, Side } from "../player/layouts.ts";
import type { PageLayout } from "../player/types.ts";
import { PANEL_LETTER_UNITS, PANEL_LETTERS_DEFAULT } from "./panelpage.ts";
import type { PanelLetters } from "./panelpage.ts";

/** Where the companion's place was kept before it was kept per game: a handheld still starts from it. */
export const OLD_COMPANION_KEY = "sfp.companion";

/** The storage keys of one game's layout on one shape of screen, and of the letters for every game on it. */
export function layoutKeys(gameId: string, shape: ScreenShape) {
  return {
    layout: `psc.layout.${gameId}.${shape}`,
    places: `psc.places.${gameId}.${shape}`,
    side: `psc.side.${gameId}.${shape}`,
    letters: `psc.letters.${shape}`,
  };
}

export interface LayoutStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  forget(key: string): void;
}

export interface PageLayoutParts {
  gameId: string;
  shape: ScreenShape;
  tabs: { id: string; title: string }[];
  quick?: string;
  store: LayoutStore;
  screen: PageLayout["screen"];
  /** The places as the page shows them now (by place), and the panel place `i` is showing. */
  fills: () => (PlaceFill | null)[];
  showing: (i: number) => string | null;
  /** Lays the page out again after a change. */
  arrange: () => void;
}

/** The letters step of a stored value, or the default. */
export const lettersOf = (value: string | null): PanelLetters =>
  value !== null && value in PANEL_LETTER_UNITS ? (value as PanelLetters) : PANEL_LETTERS_DEFAULT;

export function pageLayout(parts: PageLayoutParts): PageLayout {
  const { gameId, shape, tabs, quick, store, screen, fills, showing, arrange } = parts;
  const keys = layoutKeys(gameId, shape);
  const chosen = () => {
    const places = (store.get(keys.places) ?? "").split(",").map((p) => (p === CYCLE || tabs.some((t) => t.id === p) ? p : undefined));
    const side: Side = store.get(keys.side) === "left" ? "left" : "right";
    return { places, side, letters: lettersOf(store.get(keys.letters)) };
  };
  return {
    stored: keys.layout,
    // Game alone (the wide picture) until the player picks a layout; a handheld keeps the place it had before layouts were kept per game.
    get normal(): string {
      return (shape === "handheld" && store.get(OLD_COMPANION_KEY)) || "hidden";
    },
    screen,
    tabs,
    quick,
    chosen,
    set(id: string, value: string) {
      const place = /^layout\.place(\d+)$/.exec(id);
      if (place)
        store.set(
          keys.places,
          pickPlace(fills(), Number(place[1]), value, showing)
            .map((p) => p ?? "")
            .join(","),
        );
      else if (id === "layout.side") store.set(keys.side, value === "left" ? "left" : "right");
      else if (id === "layout.letters") store.set(keys.letters, lettersOf(value));
      else return;
      arrange();
    },
    reset() {
      store.forget(keys.layout);
      store.forget(keys.places);
      store.forget(keys.side);
      arrange();
    },
  };
}
