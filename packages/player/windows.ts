// Where the picture and the companion's panels are: the panels beside the game, hidden, or in
// their own window (a window closed by the player brings them back), and the browser's full
// screen, which keeps Esc for the menu where the browser allows.

import type { GameModule } from "../machine/src/game.ts";
import { values } from "./choices.ts";
import { isDocked, layoutsFor, screenShape } from "./layouts.ts";
import { canOpenCompanionWindow, companionChoices, oneOf } from "./menu.ts";
import { hasAppBridge } from "./typebar.ts";
import type { MenuNav } from "./menu.ts";
import type { PlayerState } from "./state.ts";

/** Whether this device can open the companion's panels in a window of their own. */
export const canOpenWindow = () =>
  canOpenCompanionWindow({
    app: hasAppBridge(),
    coarse: typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches,
    fine: typeof window.matchMedia === "function" && window.matchMedia("(any-pointer: fine)").matches,
    standalone: typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches,
    handheld: document.documentElement.dataset.defaults === "handheld",
  });

/** A page that plays as a handheld: the Android app, a touch-only screen, or one marked as a handheld (the Deck). */
export const isHandheld = () =>
  hasAppBridge() ||
  document.documentElement.dataset.defaults === "handheld" ||
  (typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches &&
    !window.matchMedia("(any-pointer: fine)").matches);

/**
 * Whether this page's window offers the column a third of the width (layouts.ts: a monitor, the game kept
 * whole). Only the app's game page lays out places ("psc-companion" on its body); the games' own companion pages do not.
 */
export const offersThird = () => {
  if (!document.body.classList.contains("psc-companion")) return false;
  const dpr = window.devicePixelRatio || 1;
  const width = Math.round(window.innerWidth * dpr);
  const height = Math.round(window.innerHeight * dpr);
  return layoutsFor(screenShape(width, height, isHandheld()), width, height).includes("third");
};

/** The Panels row's choices on this page. */
export const companionPlaces = () => companionChoices(canOpenWindow(), offersThird());

export interface WindowParts {
  game: GameModule;
  state: PlayerState;
  settings: Record<string, string>;
  nav: MenuNav;
  remember: (key: string, value: string) => void;
  layoutChanged: () => void;
  focusPicture: () => void;
  renderMenu: () => void;
  say: (text: string, ms?: number) => void;
  log: (text: string) => void;
}

export function windowControl({ game, state, settings, nav, remember, layoutChanged, focusPicture, renderMenu, say, log }: WindowParts) {
  // Where the companion's panels are. "sf-gameonly" on the body hides everything but the game
  // (the page's own styles decide what that is).
  let panelsWindow: Window | null = null;
  /** The place beside the game the M key brings back: a quarter or a third of the width. */
  let docked = "beside";
  function applyCompanion(mode: string, fromUser: boolean): void {
    // A third of the width chosen on another screen is the usual column where this one does not offer it.
    if (mode === "third" && !offersThird()) mode = "beside";
    mode = oneOf(mode, values(companionPlaces()), "hidden");
    if (mode === "window") {
      if (!panelsWindow || panelsWindow.closed)
        panelsWindow = window.open("/?panels=1", `${game.id}-panels`, "popup,width=1100,height=800");
      if (!panelsWindow) {
        say("The browser blocked the new window. Allow pop-ups for this page, then choose it again.", 6000);
        mode = "beside";
      }
    } else if (panelsWindow && !panelsWindow.closed) {
      panelsWindow.close();
      panelsWindow = null;
    }
    settings.companion = mode;
    if (isDocked(mode)) docked = mode;
    // The page lays out its places from this (packages/standalone/boot.ts); the games' own companion pages only read the class.
    document.body.dataset.companion = mode;
    document.body.classList.toggle("sf-gameonly", !isDocked(mode));
    // A window cannot be reopened by the page itself next time (browsers block that), so it is not remembered.
    if (fromUser) remember("companion", mode === "window" ? docked : mode);
    log(`companion panels: ${mode}`);
    layoutChanged();
    if (!nav.isOpen) focusPicture();
  }
  /** The M key: the panels beside the game, or not. */
  const toggleCompanion = () => {
    if (!state.companion) return;
    if (settings.companion === "window") say("The companion is in its own window.");
    else applyCompanion(isDocked(settings.companion) ? "hidden" : docked, true);
  };
  // Closing the panels' window brings them back onto this page.
  setInterval(() => {
    if (settings.companion === "window" && panelsWindow && panelsWindow.closed) {
      panelsWindow = null;
      applyCompanion("beside", false);
      say("The companion's window was closed: its panels are back beside the game.", 5000);
      if (nav.isOpen) renderMenu();
    }
  }, 500);

  // Full screen is the browser's own. Inside it Esc would leave full screen before the page
  // ever saw the key; where the browser allows, the key is kept for the menu instead (holding
  // Esc still leaves, as do F11, Alt+Enter and the menu).
  const keyboardLock = (navigator as unknown as { keyboard?: { lock?: (keys: string[]) => Promise<void>; unlock?: () => void } }).keyboard;
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else
      void document.documentElement
        .requestFullscreen()
        .catch(() => say("The browser refused full screen. Press F11 on the keyboard.", 5000));
    if (!nav.isOpen) focusPicture();
  };
  document.addEventListener("fullscreenchange", () => {
    const on = !!document.fullscreenElement;
    log(`full screen ${on ? "on" : "off"}`);
    if (keyboardLock && on && keyboardLock.lock) void keyboardLock.lock(["Escape"]).catch(() => undefined);
    if (keyboardLock && !on && keyboardLock.unlock) keyboardLock.unlock();
    layoutChanged();
    if (nav.isOpen) renderMenu();
  });
  /** Closes the panels' own window, if one is open (leaving the game). */
  const closePanels = () => {
    if (panelsWindow && !panelsWindow.closed) panelsWindow.close();
  };
  return { applyCompanion, toggleCompanion, toggleFullscreen, closePanels };
}
