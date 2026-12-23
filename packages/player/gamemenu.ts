// A game's own menus by touch, taps and typing (GameModule.menuInput, when switched on): the
// typing box for the system's on-screen keyboard, and a tap on the picture told to the game's
// module as the pixel it hit. A double click on the picture is full screen when taps are not the game's.

import type { MenuInputSession } from "../machine/src/game.ts";
import { wideRenderer } from "../wideview/render.ts";
import type { MenuNav } from "./menu.ts";
import type { PlayerState } from "./state.ts";
import { TypeBar, barWanted, hasAppBridge } from "./typebar.ts";

/** A click on the picture for GameModule.menuInput counts only as a tap: a press that moved less than this (CSS pixels, about 2 mm) and lasted less than TAP_MS, with one finger. */
const TAP_PX = 8;
const TAP_MS = 600;

export interface GameMenuParts {
  state: PlayerState;
  settings: Record<string, string>;
  nav: MenuNav;
  stage: HTMLElement;
  /** Both canvases the picture can be on, and the one showing now. */
  canvas: HTMLCanvasElement;
  glCanvas: HTMLCanvasElement;
  surface: () => HTMLCanvasElement;
  /** Whether a finger has been seen on the picture (touch.ts). */
  touch: { sawTouch: () => boolean };
  menuInputOn: () => MenuInputSession | null;
  typeBarOn: () => boolean;
  quickIsOpen: () => boolean;
  toggleFullscreen: () => void;
  say: (text: string) => void;
  log: (text: string) => void;
}

/**
 * The picture's `touch-action` while a game takes drags on it (MenuInputSession.gesture): "none",
 * or a finger drag pans the page and ends in pointercancel before the game sees it. "" otherwise,
 * so every other game's picture keeps the browser's own touch handling.
 */
export const pictureTouchAction = (session: MenuInputSession | null) => (session?.gesture ? "none" : "");

export function gameMenuInput(parts: GameMenuParts) {
  const { state, nav, stage, canvas, glCanvas, surface, touch, menuInputOn, typeBarOn, quickIsOpen, toggleFullscreen, say, log } = parts;
  const typeBar = new TypeBar(stage, {
    send: (text) => {
      const session = state.menuSession;
      if (!session?.typeText || !state.machine) return text;
      const { dropped } = session.typeText(state.machine, text);
      for (const line of session.takeNotes()) say(line);
      return dropped;
    },
    say: (text) => say(text),
    focusGame: () => surface().focus({ preventScroll: true }),
    log: (text) => log(text),
  });
  setInterval(() => {
    const touchAction = pictureTouchAction(menuInputOn());
    for (const c of [canvas, glCanvas]) if (c.style.touchAction !== touchAction) c.style.touchAction = touchAction;
    const session = typeBarOn() && !state.paused && state.machine && !nav.isOpen && !quickIsOpen() ? state.menuSession : null;
    let prompt = null;
    try {
      prompt = session?.typingPrompt?.(state.machine!) ?? null;
    } catch (error) {
      state.menuSession = null; // a module's fault never stops the game
      log(`menu input removed: ${error instanceof Error ? error.message : String(error)}`);
    }
    // Touch here is a coarse main pointer or a finger seen on the picture, not maxTouchPoints alone:
    // a PC whose screen or pane reports touch points still has its keyboard's own typing path.
    typeBar.sync(
      prompt,
      barWanted({
        setting: session ? "on" : "off",
        boxOnly: !!session && !session.typed,
        touch: window.matchMedia("(pointer: coarse)").matches || touch.sawTouch(),
        app: hasAppBridge(),
      }),
    );
  }, 200);

  for (const c of [canvas, glCanvas]) {
    // The presses on the picture, so a drag or a pinch is never taken as a tap (below).
    const presses = new Set<number>();
    let lastPress: { x: number; y: number; t: number; many: boolean } | null = null;
    let stroke: { session: MenuInputSession; points: { x: number; y: number }[] } | null = null;
    c.addEventListener("pointermove", (e) => {
      if (!stroke || !lastPress || lastPress.many || !presses.has(e.pointerId)) return;
      if (stroke.points.length >= 2048) lastPress.many = true;
      else stroke.points.push({ x: e.clientX, y: e.clientY });
    });
    c.addEventListener("pointerdown", (e) => {
      c.focus();
      presses.add(e.pointerId);
      if (presses.size === 1) lastPress = { x: e.clientX, y: e.clientY, t: performance.now(), many: false };
      else if (lastPress) lastPress.many = true;
      const session = menuInputOn();
      stroke =
        session?.gesture && presses.size === 1 && !nav.isOpen && !quickIsOpen() && !state.paused
          ? { session, points: [{ x: e.clientX, y: e.clientY }] }
          : null;
    });
    c.addEventListener("pointerup", (e) => {
      if (!presses.delete(e.pointerId) || !stroke || !lastPress || lastPress.many) return;
      const { session, points } = stroke;
      stroke = null;
      points.push({ x: e.clientX, y: e.clientY });
      const first = points[0];
      const drag = points.some((p) => Math.hypot(p.x - first.x, p.y - first.y) > TAP_PX);
      if (!drag && performance.now() - lastPress.t <= TAP_MS) return;
      lastPress.many = true; // Suppress the synthetic click even for a drag back to its start.
      const r = state.machine && wideRenderer(state.machine);
      if (session !== menuInputOn() || !r || !state.machine || nav.isOpen || quickIsOpen() || state.paused) return;
      const box = c.getBoundingClientRect();
      if (!(box.width > 0 && box.height > 0)) return;
      const pixels = points.map((p) => ({
        x: Math.floor(((p.x - box.left) * r.outWidth) / box.width),
        y: Math.floor(((p.y - box.top) * r.outHeight) / box.height),
      }));
      if (pixels.some((p) => p.x < 0 || p.x >= r.outWidth || p.y < 0 || p.y >= r.outHeight)) return;
      try {
        session.gesture?.(state.machine, pixels, r, !drag);
        for (const line of session.takeNotes()) say(line);
      } catch (error) {
        state.menuSession = null;
        log(`menu input removed: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    c.addEventListener("pointercancel", (e) => {
      presses.delete(e.pointerId);
      if (stroke && lastPress) lastPress.many = true;
      else lastPress = null;
      stroke = null;
    });
    // Not while the game takes taps: two quick taps there are the game's, never full screen.
    c.addEventListener("dblclick", () => {
      if (!menuInputOn()) toggleFullscreen();
    });
    // A click or tap on the picture, for a game whose menus answer it (GameModule.menuInput, when
    // switched on): the module is told which pixel of the picture shown it was. A drag, a pinch or
    // a long press is not a tap.
    c.addEventListener("click", (e) => {
      const session = menuInputOn();
      const r = state.machine && wideRenderer(state.machine);
      if (!session || !state.machine || !r || nav.isOpen || quickIsOpen() || state.paused) return;
      const press = lastPress;
      lastPress = null;
      if (press && (press.many || Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_PX || performance.now() - press.t > TAP_MS))
        return;
      const box = c.getBoundingClientRect();
      if (!(box.width > 0) || !(box.height > 0)) return;
      const fx = (e.clientX - box.left) / box.width,
        fy = (e.clientY - box.top) / box.height;
      if (!(fx >= 0 && fx < 1 && fy >= 0 && fy < 1)) return;
      try {
        if (session.tap(state.machine, Math.floor(fx * r.outWidth), Math.floor(fy * r.outHeight), r))
          log("click on the picture: taken for the game's menu");
        for (const line of session.takeNotes()) say(line);
      } catch (error) {
        state.menuSession = null; // a module's fault never stops the game
        log(`menu input removed: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
  }
  return typeBar;
}
