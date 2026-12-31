// The "over" layer: the companion panels over the game on one screen.
// For a one-screen handheld, or a PC with one window, where there is no second
// page to show the panels on.
//
// One button in the game page (top right, under the menu's) or F9 or both triggers together (L2 and
// R2, which no console button has by default) opens a full-screen layer; on a one-screen handheld L2 or R2 alone opens it
// too (`singleScreenTriggers`), and elsewhere one of them alone steps the second screen's panel. It is a
// layer with the same panels the panel page shows: the game's own, the save shelf and the Tweaks,
// drawn by the same code (panelfeed.ts `PanelFeed`, kitpanels.ts) and fed by the same messages,
// taken here from the game page's own posts instead of the channel. Its commands go to the page's
// own GameRemote, so a state loads through `PlayerHandle` as from the panel page.
//
// While it is open the layer takes the pad and the keys: the D-pad (or arrows) moves between every
// button, A (or Enter) presses, B (or Esc) goes back from a question (or the list of panels) or
// closes, the shoulders (or Tab) step to the next or previous panel; touch works too (a swipe, the
// chevrons at the ends of the surface's row, its name for the list of every panel). The game pauses
// while it is open unless the layer's own panel says "Game runs" (the original game had no such
// layer, so pausing is the default). The player never sees the pad or the keys meanwhile: key
// presses are stopped before the player's own listener, and its view of the controllers
// (`navigator.getGamepads`) shows nothing pressed until every button held at the close is let go
// (PadGate). A second screen showing the panel page changes nothing here.
//
// On a screen wider than 4:3 with no second screen, a column of squares at the right edge, one per
// panel of the game with its first letter (two where two panels share one, "+" for the list of every
// panel with the Saves, Tweaks and this help), opens the same layer as a box the size of the Duo's
// bottom screen beside the column (1280 by 960 screen pixels where the screen has 1080 rows, else
// 4:3 at 90% of the height), so the game shows round it. The same square, a tap on the game or B
// closes it. The squares always stand at the very edge of the screen, outside the console's own picture, where in the
// wide view only a game that moves a status display there draws anything. They stay clear of such a display by going
// up or down the edge, or to the left edge, never inwards over the play. With a controller in use they turn faint
// when nobody has touched the screen for a few seconds.
// Only games whose status displays were checked against the column have it
// (PagePanels.oneScreenTabs). They wear the game's look once the panels have shown it. The layer's
// own panel turns them off; with them off, on a narrower screen or with the on-screen pad, the one
// button and the full-screen layer are used.
//
// The decisions are plain functions, tested in Node (test/overlayer.test.ts); mountOverLayer is
// browser only.

import type { PagePanel, PagePanels, PanelSize, PanelStore } from "../companion-kit/src/pagepanels.ts";
import type { PanelMessage } from "./panelchannel.ts";
import { addKitStyle, cycle } from "./panelpage.ts";
import { PanelFeed } from "./panelfeed.ts";
import { OVER_PAUSE_KEY, OVER_TABS_KEY } from "../player/menu.ts";
import type { ExtraSetting } from "../player/types.ts";
import { PanelTriggers } from "../player/pad.ts";
import { NavRepeater, padNav } from "../player/controls.ts";
import { controllerFirst } from "../player/touch.ts";
import type { PadLike } from "../player/controls.ts";

/** The key that opens and closes the layer: F9, which cannot be given to anything else (controls.ts, KEY_RESERVED). */
export const OVER_KEY = "F9";
/** The controller buttons that open and close it together: left and right trigger (standard layout). */
export const OVER_PAD = [6, 7] as const;
/** Shoulders: previous and next panel while the layer is open. */
export const PAD_PREV_PANEL = 4;
export const PAD_NEXT_PANEL = 5;
// Keep the original on/off preferences for squares and the single button.
export const TABS_SETTING = "psc.over.tabs";
/** A square's side on a touch screen, as a share of the screen's height: 7 mm of the Duo's 69 mm bottom screen, its tap size. */
export const TAB_SHARE = 7 / 69;
/** A square's side with a mouse, in CSS pixels (the page's other buttons are 44). */
export const TAB_MOUSE = 48;
/** The squares never come smaller than this (CSS pixels); with less room the one button stays. */
const TAB_LEAST = 32;
/** The top of the column stays under the menu's button (top 10, 44 tall: packages/player/style.ts). */
const TAB_TOP = 62;
/** Where "pause the game while the layer is open" is kept: "pause" (the default) or "run". */
export const PAUSE_SETTING = "psc.over.pause";

/** A trigger counts as pressed past half way (it is analogue on many pads). */
const pressed = (b: { pressed: boolean; value?: number } | undefined): boolean => !!b && (b.pressed || (b.value ?? 0) > 0.5);

/** True while both triggers are held on this controller. */
export function bothTriggers(buttons: readonly { pressed: boolean; value?: number }[]): boolean {
  return OVER_PAD.every((i) => pressed(buttons[i]));
}

/** A press made of buttons held together: true once, when the last of them goes down. */
export class Chord {
  private was = false;
  update(down: boolean): boolean {
    const fire = down && !this.was;
    this.was = down;
    return fire;
  }
}

/**
 * True for a message from the layer's panels that pauses or resumes the game by hand (the Saves
 * panel's Pause and Resume): the layer then no longer owns the pause, so closing it leaves the
 * game as the player set it.
 */
export function pausesByHand(message: PanelMessage): boolean {
  return message.kind === "command" && (message.command.do === "pause" || message.command.do === "resume");
}

/** The pause setting as kept, or the default. */
export function pauseChoice(stored: string | null): "pause" | "run" {
  return stored === "run" ? "run" : "pause";
}

/**
 * The layer's rectangle in CSS pixels and its CSS pixels per millimetre: the whole height, as wide
 * as the window up to 16:9 (an ultra-wide window keeps the panels in the middle), sized as if the
 * height were the 69 mm of the Duo's bottom screen, as the Companion column is.
 */
export function layerBox(width: number, height: number): { left: number; top: number; width: number; height: number; mm: number } {
  const w = Math.max(0, Math.min(width, Math.round((height * 16) / 9)));
  const h = Math.max(0, height);
  return { left: Math.round((width - w) / 2), top: 0, width: w, height: h, mm: Math.min(w / 91, h / 69) };
}

type TabChoice = boolean | "hidden";
export function tabsChoice(stored: string | null): TabChoice {
  return stored === "hidden" ? "hidden" : stored !== "off";
}

export function syncShortcuts(root: HTMLElement, column: HTMLElement, choice: TabChoice, squares: boolean, menu: boolean) {
  root.classList.toggle("ov-tabbed", squares || choice === "hidden");
  column.hidden = !squares || menu;
}

export function nextShortcut(current: TabChoice, squares: boolean): TabChoice {
  if (current === "hidden") return squares;
  return current && squares ? false : "hidden";
}

/**
 * The squares' letters for panel titles, in order: the first letter or digit, as a capital, and the
 * first two where two titles share the first, so neither looks like the only one. Titles alike in
 * both (Match, Market) take the first letter that tells them apart instead of the second: MT, MR.
 */
export function tabLetters(titles: readonly string[]): string[] {
  const chars = titles.map((t) => [...t.toUpperCase()].filter((c) => /[\p{L}\p{N}]/u.test(c)));
  const first = chars.map((c) => c[0] ?? "?");
  const two = chars.map((c, i) => (first.filter((f) => f === first[i]).length > 1 ? c.slice(0, 2).join("") : first[i]));
  return two.map((t, i) => {
    const alike = chars.filter((_, j) => two[j] === t);
    const at = alike.length > 1 ? chars[i].findIndex((_, n) => new Set(alike.map((c) => c[n])).size === alike.length) : -1;
    return at > 0 ? first[i] + chars[i][at] : t;
  });
}

/** True when the squares are offered: on, no second screen showing the panels, no on-screen pad, and a screen wider than 4:3. */
export function showsTabs(width: number, height: number, flags: { on: boolean; second: boolean; touchPad: boolean }): boolean {
  return flags.on && !flags.second && !flags.touchPad && height > 0 && width / height > 4 / 3 + 0.01;
}

/** How long the squares stay plain after a touch or a mouse move, and whether they are faint now: only with a controller in use, and never while the panels are open. */
const FAINT_AFTER_MS = 3000;
export const faintTabs = (o: { controller: boolean; open: boolean; quietMs: number }): boolean =>
  o.controller && !o.open && o.quietMs >= FAINT_AFTER_MS;

/** The game's picture on the page: its left and right edges in CSS pixels and one game pixel's width in CSS pixels. */
export interface PictureEdge {
  left: number;
  right: number;
  gamePx: number;
  /** Its top and bottom edges, and one game pixel's height. Absent: the page's height, and square pixels. */
  top?: number;
  bottom?: number;
  rowPx?: number;
}

/** The column and the box beside it, in CSS pixels; `mm` is the box's CSS pixels per millimetre, as `layerBox`'s. */
export interface TabLayout {
  side: number;
  gap: number;
  x: number;
  ys: number[];
  rightTabInset: number;
  box: { left: number; top: number; width: number; height: number; mm: number };
}

/**
 * Where the squares and the box go on a page of `width` by `height` CSS pixels at `dpr` screen
 * pixels each, for `count` squares, or null when they do not fit (the full-screen layer then).
 * The column stands at the screen's right edge, stacked from the bottom (from the top with `top`), or at its left edge,
 * stacked from the top. Where the game has a display at that edge (`clear`) the column starts past it, never further in;
 * with too little edge left the squares get a little smaller. The box is 1280 by 960 screen
 * pixels on a screen of 1080 rows or more, else 4:3 at 90% of the height, never wider than the
 * room left of the column, and centred top to bottom.
 */
export function tabLayout(o: {
  width: number;
  height: number;
  dpr: number;
  touch: boolean;
  count: number;
  picture: PictureEdge | null;
  /**
   * The rows of the game's picture that its displays take at the column's edge, counted from its top and from its
   * bottom, in a picture of 224 rows. A taller one keeps its displays further in by the same share, 16 rows in 224.
   */
  clear?: { top?: number; bottom?: number };
  /** "left" for a game whose wide view puts a status panel at the right edge. Default "right". */
  side?: "left" | "right";
  /** A right-hand column stacked from the top, for a game with a status display in the bottom-right corner. */
  top?: boolean;
}): TabLayout | null {
  const { width, height, count } = o;
  const dpr = o.dpr > 0 ? o.dpr : 1;
  if (count < 1 || width <= 0 || height <= 0) return null;
  let side = o.touch ? Math.round(height * TAB_SHARE) : TAB_MOUSE;
  let gap = Math.max(4, Math.round(side * 0.12));
  const picture = o.picture;
  const left = o.side === "left";
  // The free part of the edge: under the menu's button and any display there, down to the foot or a display there.
  // A zoom too big for the screen cuts the picture, and its displays step in by the cut: count from what is seen.
  const seenTop = Math.max(0, picture?.top ?? 0);
  const seenBottom = Math.min(height, picture?.bottom ?? height);
  const rowPx = picture?.rowPx ?? picture?.gamePx ?? 1;
  const taken = (rows: number | undefined) => (rows ? (rows + Math.max(0, (seenBottom - seenTop) / rowPx - 224) / 14) * rowPx : 0);
  const [above, below] = [taken(o.clear?.top), taken(o.clear?.bottom)];
  const first = () => Math.ceil(above ? Math.max(TAB_TOP, seenTop + above + gap) : TAB_TOP);
  const end = () => Math.floor(below ? seenBottom - below - gap : height - gap);
  const room = end() - first();
  if (count * (side + gap) > room) side = Math.floor(room / count - gap);
  if (side < TAB_LEAST) return null;
  gap = Math.max(4, Math.round(side * 0.12));
  // At the left edge the column is stacked from the top: the bottom left holds the player's information line.
  const x = Math.round(left ? gap : width - gap - side);
  const ys = Array.from({ length: count }, (_, i) =>
    left || o.top ? first() + i * (side + gap) : end() - (count - i) * side - (count - 1 - i) * gap,
  );
  let h = height * dpr >= 1080 ? 960 / dpr : Math.round(height * 0.9);
  let w = height * dpr >= 1080 ? 1280 / dpr : Math.round((h * 4) / 3);
  const most = left ? width - (x + side) - 2 * gap : x - 2 * gap;
  if (w > most) {
    w = Math.max(0, Math.floor(most));
    h = Math.round((w * 3) / 4);
  }
  if (w < 200) return null;
  w = Math.round(w);
  h = Math.round(h);
  return {
    side,
    gap,
    x,
    ys,
    rightTabInset: picture && !left ? Math.max(0, Math.ceil((picture.right - x) / picture.gamePx)) : 0,
    box: {
      left: left ? x + side + gap : x - gap - w,
      top: Math.round((height - h) / 2),
      width: w,
      height: h,
      mm: Math.min(w / 91, h / 69),
    },
  };
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type Direction = "up" | "down" | "left" | "right";

/**
 * The next button in a direction, by position on screen: the nearest whose middle lies that way,
 * counting a step aside twice as much as a step ahead. -1 when there is none (the focus stays).
 */
export function nextFocus(rects: readonly Rect[], from: number, direction: Direction): number {
  const at = rects[from];
  if (!at) return rects.length ? 0 : -1;
  const cx = at.x + at.width / 2;
  const cy = at.y + at.height / 2;
  let best = -1;
  let bestScore = Infinity;
  rects.forEach((r, i) => {
    if (i === from) return;
    const dx = r.x + r.width / 2 - cx;
    const dy = r.y + r.height / 2 - cy;
    const ahead = direction === "right" ? dx : direction === "left" ? -dx : direction === "down" ? dy : -dy;
    const aside = direction === "left" || direction === "right" ? Math.abs(dy) : Math.abs(dx);
    // Only what is clearly that way: ahead by more than a pixel, and not further aside than ahead plus half its own size.
    const room = direction === "left" || direction === "right" ? (at.height + r.height) / 2 : (at.width + r.width) / 2;
    if (ahead <= 1 || aside > ahead + room) return;
    const score = ahead + 2 * aside;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

/** What a key does while the layer is open (or, for F9, always). "pass" leaves it to the browser and the player. */
export type LayerKey = "toggle" | Direction | "choose" | "back" | "next" | "prev" | "block" | "pass";

export function layerKey(
  e: { code: string; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
  open: boolean,
): LayerKey {
  if (e.ctrlKey || e.altKey || e.metaKey) return "pass";
  if (e.code === OVER_KEY) return "toggle";
  if (!open) return "pass";
  switch (e.code) {
    case "ArrowUp":
      return "up";
    case "ArrowDown":
      return "down";
    case "ArrowLeft":
      return "left";
    case "ArrowRight":
      return "right";
    case "Enter":
    case "NumpadEnter":
    case "Space":
      return "choose";
    case "Escape":
    case "Backspace":
      return "back";
    case "Tab":
      return e.shiftKey ? "prev" : "next";
    case "F11":
      return "pass"; // full screen still works
    default:
      return "block";
  }
}

/** The part of a browser Gamepad that the player reads, so a copy can stand in for it. */
export interface GatePad extends PadLike {
  id: string;
  index: number;
  connected: boolean;
  mapping: string;
  timestamp: number;
}

const RELEASED = Object.freeze({ pressed: false, touched: false, value: 0 });

/** The axes the player reads: the left stick (controls.ts `padButtons`). */
export const GATE_AXES = 2;

/**
 * True while a controller holds something the player would act on: any button down (each can be
 * mapped on the Controls page; `pressed`, as the player reads it) or the left stick pushed. Other
 * axes are left out: a DirectInput pad in Chrome on Windows reports its hat as axis 9 at about
 * 1.29 or 3.29 at rest, and some rest their triggers at -1, so counting them kept the controllers
 * hidden until the page was loaded again.
 */
export function holdsMapped(pad: GatePad | null): boolean {
  if (!pad) return false;
  if (pad.buttons.some((b) => !!b && b.pressed)) return true;
  for (let i = 0; i < GATE_AXES; i++) if (Math.abs(pad.axes[i] ?? 0) > 0.5) return true;
  return false;
}

/**
 * What the player sees of the controllers. While the layer is open, every controller with nothing
 * pressed; after it closes, the same until every button and stick held then is let go, so the B
 * that closed it (or the triggers) never reaches the game; then the controllers as they are.
 */
export class PadGate {
  private state: "pass" | "hide" | "swallow" = "pass";

  get hiding(): boolean {
    return this.state !== "pass";
  }

  hide(): void {
    this.state = "hide";
  }

  /** The layer has closed: pass the controllers on again once nothing is held. */
  release(): void {
    if (this.state === "hide") this.state = "swallow";
  }

  filter<T extends GatePad | null>(pads: readonly T[]): (T | GatePad | null)[] {
    if (this.state === "swallow" && !pads.some(holdsMapped)) this.state = "pass";
    if (this.state === "pass") return [...pads];
    return pads.map((p) =>
      p
        ? {
            id: p.id,
            index: p.index,
            connected: p.connected,
            mapping: p.mapping,
            timestamp: p.timestamp,
            axes: p.axes.map(() => 0),
            buttons: p.buttons.map(() => RELEASED),
          }
        : null,
    );
  }
}

export interface OverLayerOptions {
  /** The player's pause, through its handle (the pause key's own path). */
  player: {
    padActions?(pad: PadLike): string[];
    paused(): boolean;
    /** `by` "panels": this layer holds the pause, so the badge says how to close it. */
    setPaused(on: boolean, by?: "panels"): boolean;
    machine?(): { renderer: { outWidth: number; outHeight?: number } | null } | null;
  };
  /** True while another screen or the Companion column shows the panels: then no squares. */
  secondScreen?: () => boolean;
  singleScreenTriggers?: () => boolean;
  /** The player's element (.sfp): the open button goes on its stage; its menu being open stops the layer opening. */
  playerRoot: HTMLElement;
  lookup: (gameId: string) => PagePanels | undefined;
  hasTweaks: (gameId: string) => boolean;
  picture: (gameId: string, slot: number) => Promise<Uint8Array | null>;
  storeFor?: (gameId: string) => PanelStore | null;
  /** Every message the game page posts on the channel (its state, its views, results). */
  own(fn: (message: PanelMessage) => void): void;
  /** Hands a message to the game page's own listeners, as if a panel page had sent it. */
  deliver(message: PanelMessage): void;
}

const ICON = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M2.5 12.5h15M8 12.5v4M12 12.5v4" stroke="currentColor" stroke-width="2"/></svg>`;

const STYLE = `
  .ov-open { all: unset; box-sizing: border-box; position: absolute; top: 62px; right: 10px; width: 44px; height: 44px; border-radius: 10px; background: #0b0d12cc; border: 1px solid #ffffff33; color: #fff; display: grid; place-items: center; cursor: pointer; opacity: 0.65; transition: opacity 0.3s; z-index: 4; touch-action: manipulation; }
  .ov-open:hover { opacity: 1; }
  .sfp-idle:not(.sfp-touchon) .ov-open { opacity: 0; pointer-events: none; }
  .ov-tabbed .ov-open { display: none; }
  .ov-layer { position: fixed; inset: 0; z-index: 1050; background: #05070cf0; }
  .ov-layer[hidden] { display: none; }
  .ov-box { position: absolute; }
  .ov-layer .pp-tabs button.ov-close, .ov-layer .pp-nav button.ov-close { flex: none; width: calc(var(--mm) * 9); font-size: calc(var(--mm) * 4.4); }
  .ov-layer .pp-nav button.ov-close { margin-right: 0; }
  .ov-layer button:focus { outline: none; }
  .ov-layer.ov-keys button.ov-focus { outline: calc(var(--mm) * 0.7) solid #e8c170; }
  .ov-help { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.4); }
  .ov-help p { flex: none; margin: 0; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #c5cad6; }
  .ov-help p b { color: #fff; font-weight: 600; }
  .ov-layer.ov-beside { background: #0000004d; }
  .ov-tabs { position: fixed; inset: 0; z-index: 1051; pointer-events: none; }
  .ov-tabs[hidden] { display: none; }
  .ov-tab { all: unset; box-sizing: border-box; position: absolute; display: grid; place-items: center; pointer-events: auto; cursor: pointer; touch-action: manipulation;
    border-radius: 10%; background: #0b0d12d9; border: 2px solid #ffffff55; color: #fff; font: 700 var(--tab-font) system-ui, sans-serif; line-height: 1; opacity: 0.8; transition: opacity 0.3s; }
  .ov-tab:hover, .ov-tab.on { opacity: 1; }
  .ov-tabs.ov-faint .ov-tab { opacity: 0.3; }
  .ov-tab.on { background: #192a44; border-color: #6aa3ff; }
  .ov-tabs.gs .ov-tab { background: var(--gs-back); color: var(--gs-text); border-radius: 0; border: var(--gs-button-fw) solid transparent;
    border-image: var(--gs-button) var(--gs-button-slice) fill / var(--gs-button-fw) round; image-rendering: pixelated; font: normal var(--tab-gs) var(--gs-font), system-ui, sans-serif; font-synthesis: none; }
  .ov-tabs.gs .ov-tab.on { background: var(--gs-text); color: var(--gs-back); border-image: none; border-color: var(--gs-light); }
  .ov-tabs.ov-keys .ov-tab.ov-focus { outline: 3px solid #e8c170; outline-offset: 2px; }
`;

/** The game's look's colours, font and button frame, as the panels' own look set them on the panel surface (games/shared/panelstyle.ts). */
const LOOK_VARS = ["--gs-back", "--gs-text", "--gs-light", "--gs-font", "--gs-button", "--gs-button-slice", "--gs-button-fw"];

/** Display > Single screen uses the same stored choices as the Layer panel. */
export function layerSettings(
  panels: Pick<PagePanels, "oneScreenTabs"> | undefined,
  squaresFirst: "on" | "off",
  squaresNote: string,
  panelKeys: () => string,
  layer: () => Pick<ReturnType<typeof mountOverLayer>, "setTabs" | "setPause"> | null,
): ExtraSetting[] {
  return [
    {
      key: OVER_PAUSE_KEY,
      page: "single" as const,
      stored: PAUSE_SETTING,
      label: "Pause while panels are open",
      choices: [
        { value: "pause", label: "On" },
        { value: "run", label: "Off" },
      ],
      normal: "pause",
      hint: () => `Pause the game while panels are open (${panelKeys()}).`,
      changed: (value: string) => layer()?.setPause(pauseChoice(value)),
    },
    ...(panels
      ? [
          {
            key: OVER_TABS_KEY,
            page: "single" as const,
            stored: TABS_SETTING,
            label: "Panel shortcuts",
            choices: [
              ...(panels.oneScreenTabs ? [{ value: "on", label: "Squares" }] : []),
              { value: "off", label: "One button" },
              { value: "hidden", label: "Hidden" },
            ],
            normal: panels.oneScreenTabs ? squaresFirst : "off",
            hint: () =>
              (panels.oneScreenTabs ? "Squares gives each panel a button where space allows. " : "") +
              `One button opens all panels. When hidden, use ${panelKeys()}.` +
              (panels.oneScreenTabs && squaresNote ? squaresNote : ""),
            changed: (value: string) => layer()?.setTabs(tabsChoice(value)),
          },
        ]
      : []),
  ];
}

/** Mounts the layer and its button; returns what a developer's look needs. */
export function mountOverLayer(o: OverLayerOptions): {
  open(): void;
  openOnStep(): boolean;
  close(): void;
  isOpen(): boolean;
  setPause(value: "pause" | "run"): void;
  setTabs(on: TabChoice): void;
} {
  const style = document.createElement("style");
  style.textContent = STYLE;
  document.head.appendChild(style);
  addKitStyle();

  const readSetting = (): "pause" | "run" => {
    try {
      return pauseChoice(localStorage.getItem(PAUSE_SETTING));
    } catch {
      return "pause";
    }
  };
  let setting = readSetting();
  const readTabs = (): TabChoice => {
    try {
      return tabsChoice(localStorage.getItem(TABS_SETTING));
    } catch {
      return true;
    }
  };
  let tabsOn = readTabs();
  /** The game whose panels the squares open, from the page's own messages. */
  let gameId = "";
  /** Where the squares are now, or null when the one button and the full-screen layer are in use. */
  let tabs: TabLayout | null = null;
  /** The panel each square opens, in order; "" is the last square, the list of every panel. */
  let tabIds: string[] = [];
  let open = false;
  /** True when the layer paused the game, so closing it resumes it. */
  let pausedByLayer = false;

  const layer = document.createElement("div");
  layer.className = "ov-layer";
  layer.hidden = true;
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-label", "Panels");
  const box = document.createElement("div");
  box.className = "ov-box";
  layer.appendChild(box);
  document.body.appendChild(layer);

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "ov-close";
  closeButton.textContent = "✕";
  closeButton.setAttribute("aria-label", "Close the panels");
  closeButton.addEventListener("click", () => close());

  const sizeNow = (): PanelSize => {
    const b = tabs ? tabs.box : layerBox(innerWidth, innerHeight);
    layer.classList.toggle("ov-beside", !!tabs);
    box.style.left = `${b.left}px`;
    box.style.top = `${b.top}px`;
    box.style.width = `${b.width}px`;
    box.style.height = `${b.height}px`;
    return { width: b.width, height: b.height, mm: b.mm };
  };

  const applySetting = (value: "pause" | "run") => {
    setting = value;
    try {
      localStorage.setItem(PAUSE_SETTING, value);
    } catch {
      // not kept: the default next time
    }
    if (!open) return;
    if (value === "run" && pausedByLayer) {
      pausedByLayer = false;
      o.player.setPaused(false);
    } else if (value === "pause" && !o.player.paused()) {
      pausedByLayer = o.player.setPaused(true, "panels");
    }
  };

  /** The layer's own panel: how to work it, and whether the game pauses. Made once per root. */
  const layerPanel = (): PagePanel<unknown> => {
    const parts = new WeakMap<HTMLElement, { key: string; button: HTMLButtonElement; tabsButton: HTMLButtonElement }>();
    return {
      id: "layer",
      title: "Panel options",
      draw(root) {
        let p = parts.get(root);
        if (!p || !root.querySelector(".ov-help")) {
          const kit = document.createElement("div");
          kit.className = "kit";
          const row = document.createElement("div");
          row.className = "tweak";
          const label = document.createElement("span");
          label.textContent = "Pause while panels are open";
          const button = document.createElement("button");
          button.type = "button";
          button.dataset.id = "over-pause";
          button.addEventListener("click", () => {
            applySetting(setting === "pause" ? "run" : "pause");
            feed.surface.redraw();
          });
          row.append(label, button);
          const tabsRow = document.createElement("div");
          tabsRow.className = "tweak";
          const tabsLabel = document.createElement("span");
          tabsLabel.textContent = "Panel shortcuts";
          const tabsButton = document.createElement("button");
          tabsButton.type = "button";
          tabsButton.dataset.id = "over-tabs";
          tabsButton.addEventListener("click", () => {
            setTabs(nextShortcut(tabsOn, !!o.lookup(gameId)?.oneScreenTabs));
            feed.surface.redraw();
          });
          tabsRow.append(tabsLabel, tabsButton);
          const help = document.createElement("div");
          help.className = "ov-help";
          // A handheld: its buttons and touch only, no keys.
          const pad = controllerFirst();
          help.innerHTML = `<p><b>Open:</b> ${o.singleScreenTriggers?.() ? "L2 or R2, or " : ""}${pad ? "" : "F9 or "}both triggers (L2 + R2).</p><p><b>Move:</b> D-pad${pad ? "" : " or arrows"}. <b>Press:</b> A${pad ? "" : " or Enter"}. <b>Back:</b> B${pad ? "" : " or Esc"}.</p><p><b>Panels:</b> ${o.singleScreenTriggers?.() ? "L2 or R2" : "L1 or R1"}${pad ? "" : " or Tab"}, a swipe, or ‹ ›. All panels lists every panel, the save states and the Tweaks.</p>`;
          kit.append(row, tabsRow, help);
          root.replaceChildren(kit);
          p = { key: "", button, tabsButton };
          parts.set(root, p);
        }
        const key = `${setting} ${tabsOn}`;
        if (p.key === key) return;
        p.key = key;
        p.button.textContent = setting === "pause" ? "On" : "Off";
        p.button.classList.toggle("on", setting === "pause");
        p.tabsButton.textContent = tabsOn === "hidden" ? "Hidden" : tabsOn && o.lookup(gameId)?.oneScreenTabs ? "Squares" : "One button";
        p.tabsButton.classList.toggle("on", tabsOn === "hidden");
      },
    };
  };

  const feed = new PanelFeed(
    box,
    o.lookup,
    sizeNow(),
    {
      storeFor: o.storeFor,
      picture: o.picture,
      hasTweaks: o.hasTweaks,
      trailing: closeButton,
      onBack: () => close(),
      remember: "over",
      extraPanels: () => [layerPanel()],
    },
    (m) => {
      if (pausesByHand(m)) pausedByLayer = false;
      o.deliver(m);
    },
  );
  // The page's own messages reach the surface only while it is open; opening says hello for the latest.
  let sceneTitle = "";
  o.own((m) => {
    if ((m.kind === "views" || m.kind === "game") && m.game !== gameId) {
      gameId = m.game;
      sceneTitle = "";
      placeTabs();
    }
    if (m.kind === "views") {
      const title = o.lookup(m.game)?.context?.current(m.views).title ?? "";
      if (title !== sceneTitle) {
        sceneTitle = title;
        placeTabs();
      }
    }
    if (open) {
      feed.receive(m);
      markTab();
    }
  });

  // ---- focus: one button at a time, moved by the pad or the arrows
  let current: HTMLElement | null = null;
  let currentKey = "";
  let lastRect: Rect | null = null;
  const visible = (b: HTMLElement) => {
    const menu = layer.querySelector(".pp-list:not([hidden])");
    return (!menu || menu.contains(b)) && !b.closest("[inert]") && b.getClientRects().length > 0;
  };
  const buttons = (): HTMLButtonElement[] =>
    [...layer.querySelectorAll<HTMLButtonElement>("button"), ...(tabs ? column.querySelectorAll<HTMLButtonElement>("button") : [])].filter(
      (b) => !b.disabled && visible(b),
    );
  const keyOf = (b: HTMLElement) =>
    b.dataset.id ? `id:${b.dataset.id}` : b.dataset.slot ? `slot:${b.dataset.slot}` : `text:${b.textContent ?? ""}`;
  const rectOf = (b: HTMLElement): Rect => {
    const r = b.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  };
  const focus = (b: HTMLElement | null) => {
    if (current && current !== b) current.classList.remove("ov-focus");
    current = b;
    if (!b) return;
    currentKey = keyOf(b);
    lastRect = rectOf(b);
    b.classList.add("ov-focus");
    b.focus({ preventScroll: true });
  };
  /** Keeps the focus on a button that is on screen: the same one drawn again, else the nearest. */
  const ensure = () => {
    if (current && current.isConnected && visible(current) && !(current as HTMLButtonElement).disabled) {
      current.classList.add("ov-focus");
      return;
    }
    const all = buttons();
    if (!all.length) return focus(null);
    // When the picker opens or closes, follow its focus rather than the closest save command.
    const target = all.find((b) => b === document.activeElement);
    if (target && target.closest(".pp-list, .pp-nav")) return focus(target);
    const same = all.find((b) => keyOf(b) === currentKey);
    if (same) return focus(same);
    // A question has come up in place of the button pressed: its way back (Cancel) first, so a second press of A does nothing it asked about.
    const ask = all.find((b) => b.dataset.back);
    if (ask) return focus(ask);
    if (lastRect) {
      const c = { x: lastRect.x + lastRect.width / 2, y: lastRect.y + lastRect.height / 2 };
      let best = all[0];
      let bestD = Infinity;
      for (const b of all) {
        const r = rectOf(b);
        const d = Math.hypot(r.x + r.width / 2 - c.x, r.y + r.height / 2 - c.y);
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
      return focus(best);
    }
    focus(layer.querySelector<HTMLElement>(".pp-nav .pp-name") ?? all[0]);
  };
  const move = (direction: Direction) => {
    ensure();
    const all = buttons();
    const from = current ? all.indexOf(current as HTMLButtonElement) : -1;
    const to = from < 0 ? 0 : nextFocus(all.map(rectOf), from, direction);
    if (to >= 0 && all[to]) focus(all[to]);
  };
  const choose = () => {
    ensure();
    current?.click();
    requestAnimationFrame(ensure);
  };
  const back = () => {
    const ask = [...layer.querySelectorAll<HTMLElement>("[data-back]")].find((b) => visible(b));
    if (ask) {
      ask.click();
      requestAnimationFrame(ensure);
    } else close();
  };
  // Follow the same cycle as swiping and put focus back on the panel name.
  const stepPanel = (delta: number) => {
    if (!feed.surface.step(delta)) return;
    focus(layer.querySelector<HTMLElement>(".pp-nav .pp-name"));
  };
  const usedKeys = (on: boolean) => {
    layer.classList.toggle("ov-keys", on);
    column.classList.toggle("ov-keys", on);
  };
  // A touch, key or pad press in the layer holds following the game for a while (panelpage.ts), so the panel does not change under the player's hand.
  layer.addEventListener("pointerdown", (e) => {
    feed.surface.touched();
    usedKeys(false);
    const b = (e.target as HTMLElement).closest?.("button");
    if (b && layer.contains(b)) {
      if (current && current !== b) current.classList.remove("ov-focus");
      current = b;
      currentKey = keyOf(b);
      lastRect = rectOf(b);
    }
  });

  const realPads = (): (Gamepad | null)[] => {
    const f = (Navigator.prototype as { getGamepads?: () => (Gamepad | null)[] }).getGamepads;
    try {
      return f ? Array.from(f.call(navigator)) : [];
    } catch {
      return [];
    }
  };
  const gate = new PadGate();
  if (typeof navigator !== "undefined" && "getGamepads" in Navigator.prototype) {
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: () => gate.filter(realPads() as unknown as (GatePad | null)[]),
    });
  }

  const column = document.createElement("div");
  column.className = "ov-tabs";
  column.hidden = true;
  document.body.appendChild(column);
  /** When the screen was last touched, or the mouse moved, anywhere on the page. */
  let touchedAt = performance.now();
  for (const kind of ["pointerdown", "pointermove"])
    window.addEventListener(kind, () => void (touchedAt = performance.now()), { capture: true, passive: true });
  /** The picture's edges and game pixel, from the shown canvas and the renderer's size. */
  const pictureEdge = (): PictureEdge | null => {
    const shown = o.playerRoot.querySelector<HTMLElement>("canvas:not([hidden])");
    const renderer = o.player.machine?.()?.renderer;
    const [outWidth, outHeight] = [renderer?.outWidth ?? 0, renderer?.outHeight ?? 0];
    if (!shown || outWidth <= 0 || outHeight <= 0) return null;
    const r = shown.getBoundingClientRect();
    return r.width > 0
      ? { left: r.left, right: r.right, gamePx: r.width / outWidth, top: r.top, bottom: r.bottom, rowPx: r.height / outHeight }
      : null;
  };
  /** Takes the game's look from the panel surface (set there by the panels' own look) onto the squares. */
  const takeLook = () => {
    const surface = box.querySelector<HTMLElement>(".pp-surface");
    const worn = !!surface && !!surface.style.getPropertyValue("--gs-font");
    column.classList.toggle("gs", worn);
    for (const name of LOOK_VARS) {
      if (worn) column.style.setProperty(name, surface!.style.getPropertyValue(name));
      else column.style.removeProperty(name);
    }
  };
  /** Lights the square of the panel on show. */
  const markTab = () => {
    const shown = open ? feed.surface.shownPanel() : null;
    for (const b of column.querySelectorAll<HTMLElement>(".ov-tab")) {
      const id = b.dataset.panel ?? "";
      b.classList.toggle("on", id ? id === shown : open && !tabIds.includes(shown ?? ""));
    }
  };
  function placeTabs(): void {
    const game = gameId ? o.lookup(gameId) : undefined;
    const panels = game?.oneScreenTabs ? cycle(game) : [];
    const titles = panels.map((p) => (p.id === game?.context?.slot && sceneTitle ? sceneTitle : p.title));
    const flags = {
      on: tabsOn === true,
      second: o.secondScreen?.() ?? false,
      touchPad: o.playerRoot.classList.contains("sfp-touchon"),
    };
    const next =
      panels.length && showsTabs(innerWidth, innerHeight, flags)
        ? tabLayout({
            width: innerWidth,
            height: innerHeight,
            dpr: devicePixelRatio || 1,
            touch: matchMedia("(pointer: coarse)").matches,
            count: panels.length + 1,
            picture: pictureEdge(),
            clear: game?.oneScreenTabs?.clear,
            side: game?.oneScreenTabs?.side,
            top: game?.oneScreenTabs?.top,
          })
        : null;
    const renderer = o.player.machine?.()?.renderer;
    if (renderer && "rightTabInset" in renderer) renderer.rightTabInset = next?.rightTabInset ?? 0;
    const ids = [...panels.map((p) => p.id), ""];
    const changed = (tabs === null) !== (next === null);
    tabs = next;
    syncShortcuts(o.playerRoot, column, tabsOn, !!tabs, playerMenuOpen());
    if (!tabs) {
      if (changed && open) feed.surface.resize(sizeNow());
      return;
    }
    if (ids.join() !== tabIds.join() || !column.childElementCount || column.dataset.scene !== sceneTitle) {
      tabIds = ids;
      column.dataset.scene = sceneTitle;
      const letters = [...tabLetters(titles), "+"];
      column.replaceChildren(
        ...ids.map((id, i) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "ov-tab";
          b.tabIndex = -1;
          b.textContent = letters[i];
          b.dataset.panel = id;
          b.dataset.wide = letters[i].length > 1 ? "1" : "";
          const name = id ? titles[i] : "All panels";
          b.title = name;
          b.setAttribute("aria-label", name);
          b.addEventListener("click", () => pressTab(id));
          return b;
        }),
      );
    }
    const dpr = devicePixelRatio || 1;
    // Letters at whole game-font Sizes (a capital is 7 game pixels in a 10-pixel em, panelstyle.ts):
    // one letter half the square's height, two letters three quarters of its width.
    const sideDev = tabs.side * dpr;
    for (const [i, b] of [...column.querySelectorAll<HTMLElement>(".ov-tab")].entries()) {
      const wide = b.dataset.wide === "1";
      const k = Math.max(1, Math.floor(wide ? (sideDev * 0.75) / 16 : (sideDev * 0.5) / 7));
      b.style.left = `${tabs.x}px`;
      b.style.top = `${tabs.ys[i]}px`;
      b.style.width = b.style.height = `${tabs.side}px`;
      b.style.setProperty("--tab-gs", `${(10 * k) / dpr}px`);
      b.style.setProperty("--tab-font", `${Math.round(tabs.side * (wide ? 0.4 : 0.55))}px`);
    }
    if (open) feed.surface.resize(sizeNow());
    markTab();
  }
  /**
   * A square pressed: opens the layer on that panel; the square of the panel on show closes it.
   * The last square opens the list of every panel, and again goes back from it.
   */
  function pressTab(id: string): void {
    if (open && id && feed.surface.shownPanel() === id) {
      if (!feed.surface.closeList()) close();
      return;
    }
    if (!open) show();
    if (!open) return;
    if (id) feed.surface.choose(id, true);
    else if (!feed.surface.back()) feed.surface.toggleList(true);
    requestAnimationFrame(ensure);
    markTab();
  }
  function setTabs(on: TabChoice): void {
    tabsOn = on;
    try {
      localStorage.setItem(TABS_SETTING, on === "hidden" ? "hidden" : on ? "on" : "off");
    } catch {
      // not kept: the default next time
    }
    placeTabs();
  }
  let placedAt = 0;
  const placeSoon = () => {
    const now = performance.now();
    if (now - placedAt < 500) return;
    placedAt = now;
    placeTabs();
  };
  // A tap on the game round the box closes it.
  layer.addEventListener("click", (e) => {
    if (tabs && e.target === layer) close();
  });

  const playerMenuOpen = () => !!o.playerRoot.querySelector(".sfp-overlay:not([hidden])");
  const repeater = new NavRepeater();
  let navBits = 0;
  let shoulders = { prev: false, next: false };
  let triggers: PanelTriggers | null = null;
  let waitForRelease = false;

  function show(): void {
    if (open || playerMenuOpen()) return;
    open = true;
    triggers = o.singleScreenTriggers?.() ? new PanelTriggers() : null;
    waitForRelease = true;
    gate.hide();
    layer.hidden = false;
    if (setting === "pause" && !o.player.paused()) pausedByLayer = o.player.setPaused(true, "panels");
    feed.surface.resize(sizeNow());
    o.deliver({ kind: "hello" });
    // Buttons already down (the triggers, a held direction) do nothing in the layer until let go.
    repeater.reset(navBits);
    shoulders = { prev: true, next: true };
    current = null;
    currentKey = "";
    lastRect = null;
    focus(layer.querySelector<HTMLElement>(".pp-nav .pp-name") ?? buttons()[0] ?? null);
    markTab();
  }

  function close(): void {
    if (!open) return;
    feed.surface.closeList();
    open = false;
    triggers = null;
    gate.release();
    layer.hidden = true;
    current?.classList.remove("ov-focus");
    if (pausedByLayer && o.player.paused()) o.player.setPaused(false);
    pausedByLayer = false;
    takeLook();
    markTab();
    o.playerRoot.querySelector<HTMLElement>("canvas:not([hidden])")?.focus({ preventScroll: true });
  }

  // ---- keys: before the player's own listener (capture on the window)
  addEventListener(
    "keydown",
    (e) => {
      const action = layerKey(e, open);
      if (action === "pass") return;
      if (action === "toggle" && !open && playerMenuOpen()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (action === "toggle") {
        if (!e.repeat) (open ? close : show)();
        if (open) usedKeys(true);
        return;
      }
      feed.surface.touched();
      if (action === "block") return;
      usedKeys(true);
      if (action === "up" || action === "down" || action === "left" || action === "right") move(action);
      else if (e.repeat) return;
      else if (action === "choose") choose();
      else if (action === "back") back();
      else if (action === "next") stepPanel(1);
      else if (action === "prev") stepPanel(-1);
    },
    true,
  );
  // Let go of keys reaches the player as ever (so nothing stays held), but Enter and Space do not also click.
  addEventListener(
    "keyup",
    (e) => {
      if (open && (e.code === "Enter" || e.code === "Space" || e.code === "NumpadEnter")) e.preventDefault();
    },
    true,
  );
  addEventListener("resize", () => {
    placeTabs();
    if (open) feed.surface.resize(sizeNow());
  });

  // ---- the controller: both triggers open and close; in the layer, the menu's buttons
  const chord = new Chord();
  let lookAt = 0;
  const tick = (now: number) => {
    let both = false;
    let bits = 0;
    let prev = false;
    let next = false;
    const actions = triggers ? new Set<string>() : null;
    let connected = false;
    for (const pad of realPads()) {
      if (!pad) continue;
      connected = true;
      if (actions) for (const action of o.player.padActions?.(pad) ?? []) actions.add(action);
      if (bothTriggers(pad.buttons)) both = true;
      bits |= padNav(pad);
      if (pressed(pad.buttons[PAD_PREV_PANEL])) prev = true;
      if (pressed(pad.buttons[PAD_NEXT_PANEL])) next = true;
    }
    navBits = bits;
    if (chord.update(both)) {
      if (open) close();
      else show();
      if (open) usedKeys(true);
    } else if (open) {
      for (const action of repeater.update(bits, now)) {
        feed.surface.touched();
        usedKeys(true);
        if (action === "up" || action === "down" || action === "left" || action === "right") move(action);
        else if (action === "choose") choose();
        else if (action === "back") back();
        else if (action === "close") close();
      }
      if (open && triggers && actions) {
        if (waitForRelease) {
          waitForRelease = actions.has("panelPrev") || actions.has("panelNext");
        } else {
          for (const delta of triggers.update(actions, connected && !both)) {
            feed.surface.touched();
            usedKeys(true);
            stepPanel(delta);
          }
        }
      } else if (open) {
        if (prev && !shoulders.prev) stepPanel(-1);
        if (next && !shoulders.next) stepPanel(1);
      }
      if (open && current) ensure();
    }
    shoulders = { prev, next };
    // The player asks something over the game (whether to load a state of another version): the layer makes way.
    if (open && playerMenuOpen()) close();
    if (!open) placeSoon();
    column.classList.toggle("ov-faint", faintTabs({ controller: controllerFirst() || connected, open, quietMs: now - touchedAt }));
    if (tabs) {
      const covered = playerMenuOpen();
      if (column.hidden !== covered) column.hidden = covered;
    } else if (now - lookAt > 1000) {
      lookAt = now;
      takeLook();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  const stage = o.playerRoot.querySelector(".sfp-stage");
  if (stage) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ov-open";
    button.tabIndex = -1;
    button.innerHTML = ICON;
    button.setAttribute("aria-label", "Panels");
    button.title = `Panels (${o.singleScreenTriggers?.() ? "L2 or R2" : "both triggers"}${controllerFirst() ? "" : " or F9"})`;
    button.addEventListener("click", () => {
      show();
      usedKeys(false);
    });
    syncShortcuts(o.playerRoot, column, tabsOn, !!tabs, playerMenuOpen());
    stage.appendChild(button);
  }

  return {
    open: show,
    openOnStep: () => {
      if (!o.singleScreenTriggers?.()) return false;
      if (!gate.hiding && !playerMenuOpen()) {
        show();
        usedKeys(true);
      }
      return true;
    },
    close,
    isOpen: () => open,
    // The menu's row for the same stored value (Single screen, "Pause while panels are open").
    setPause: (value) => {
      applySetting(value);
      if (open) feed.surface.redraw();
    },
    setTabs: (on) => {
      setTabs(on);
      if (open) feed.surface.redraw();
    },
  };
}
