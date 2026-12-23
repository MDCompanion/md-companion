// What a game gives so that its companion panels can run inside the page, with no server: on
// Android, and in the standalone page on the PC. Types only.
//
// The page host (packages/standalone/pagehost.ts) feeds the game's pure panel logic a few times a
// second and posts what comes out on the panel channel. Each panel then draws those views into a
// rectangle of the size it is given; it never touches the machine and never asks a server.
//
// Three ways to give the panel logic:
//   `views`    work-RAM snapshots in, plain JSON-safe views out (Phantasy Star IV: all it needs is
//              in work RAM);
//   `observe`  for a game whose companion needs more (Shining Force II): the ROM, every event the
//              game's watchers push (lines of text, scenes, map copies), and storage kept between
//              sessions (a journal, the squares seen). The page opens it once, before the game runs.
//   `open`     between the two (Might and Magic II): work-RAM snapshots in and views out, as
//              `views`, but with the ROM, a few JSON records kept between sessions by name, and
//              actions from its panels (a pin dropped, a setting changed). The page host makes a
//              PageObserver of it (pagehost.ts, setupObserver), so `observe` is the one mechanism
//              underneath and the records live in the same PanelStore.

import type { HookEvent } from "./memory/source.ts";
import type { Genesis } from "../../machine/src/genesis.ts";

/** The rectangle a panel draws in, in CSS pixels, and `mm`: the CSS pixels in one layout unit (panelpage.ts `panelUiMm`), not in a real millimetre. */
export interface PanelSize {
  width: number;
  height: number;
  mm: number;
}

/**
 * Storage kept between sessions for one game's companion: IndexedDB in the page (the app's own
 * storage on Android), under the game's id, beside the saves. Keys are the game's own.
 */
export interface PanelStore {
  unreadable?(): void;
  get(key: string): Promise<Uint8Array | null>;
  set(key: string, bytes: Uint8Array): Promise<void>;
  /** Every key that starts with `prefix`, sorted. */
  keys(prefix: string): Promise<string[]>;
}

/** What the page gives an `observe` companion. */
export interface PageContext {
  /** The ROM being played (names and text tables are read from it). */
  rom: Uint8Array;
  store: PanelStore;
  /** The clock, in milliseconds since 1970; replaceable in tests. */
  now(): number;
}

/**
 * What the player holds this frame, told to a companion that presses buttons itself (`pad` below):
 * the console buttons from keys, controller and touch (the machine's bit order), and whether any
 * key or controller button at all is down.
 */
export interface HeldInput {
  buttons: number;
  any: boolean;
}

/** A companion running in the page: everything the player sends in, views out. */
export interface PageObserver<V> {
  /**
   * One delivery from the player (every few frames): the work RAM (null when it carries events
   * only) and the events since the last, in order. Called for every delivery: keep it cheap.
   */
  take(frame: number, ram: Uint8Array | null, events: HookEvent[]): void;
  /** The views now (called at most a few times a second, and only when `version` changed). */
  views(): V;
  /** Changes whenever `views()` would: saves comparing big views. Without it the views are compared as JSON. */
  version?(): string;
  /** Something a panel asked for (the player naming a map): sent from any panel page to the game page. */
  act?(action: unknown): void;
  /** The game page is closing: keep what is not kept yet. */
  close?(): void;
  /** As PanelLogic.pad: the page hands it to the player's input path (PlayerHandle.setAutoPad). */
  pad?(ram: Uint8Array, held: HeldInput): number;
  /** True while the presses `pad` gives should be played at the player's fast-forward speed (PlayerHandle.setAutoFast). */
  fast?(): boolean;
  /**
   * Only for a feature that writes the game's memory (Dune's camera jump and Build panel; no other
   * game has one): called by the game page once for every frame of play, between two frames, with the live machine
   * (PlayerHandle.setBetweenFrames). It may write the machine's memory, and only to do what the
   * player asked for on a panel (an `act`). Keep it very cheap when nothing was asked.
   */
  between?(machine: Genesis): void;
}

/**
 * What the page gives an `open` companion: the ROM, what it kept last time, and a way to keep it.
 * Each value is kept as JSON in the game's PanelStore under its name ("automap.json"), as the
 * Node host keeps files in the game's companion folder.
 */
export interface PanelSetup {
  /** The ROM being played (tables read from it), or null when the page could not give it. */
  rom: Uint8Array | null;
  /** What `keep` was given in earlier sessions, by name. */
  kept: Record<string, unknown>;
  /** Keeps a JSON-safe value under a name until the next session. Never throws. */
  keep(name: string, value: unknown): void;
}

/** An `open` companion for one game page: snapshots in, views out, and what a panel asks of it. */
export interface PanelLogic<V> {
  /** `frame`: the snapshot's frame number, so that a companion can tell a jump in time (a loaded position). */
  observe(ram: Uint8Array, frame?: number): V;
  /** Something a panel asked for with PanelTools.act: it changes what the logic keeps, never the game's memory. */
  act?(action: unknown): void;
  /** Each event a game module's watcher sent (GameModule.watch), in order; the views are looked at again after. */
  event?(ev: HookEvent): void;
  /**
   * For a companion that presses the console's buttons for the player (Might and Magic II's tap to
   * walk): called once for every frame of play, before the buttons are shown to the game, with the
   * live work RAM (to read, never to write or keep) and what the player holds. Returns the buttons
   * to add for that frame (the machine's bit order), 0 for none. The player's own presses always
   * reach the game; a companion gives way to them. Keep it very cheap.
   */
  pad?(ram: Uint8Array, held: HeldInput): number;
}

/** What a panel may use besides its views. */
export interface PanelTools {
  /** The game's companion storage, to read (a map's picture); null where the page has none. */
  store: PanelStore | null;
  /** Asks the game page's companion to do something (PageObserver.act), wherever this panel is. */
  act(action: unknown): void;
  /** Draws the panel on show again (something it waited for, such as a picture, is ready). */
  redraw(): void;
  /** Shows another of the game's panels (a link from one panel to another). */
  show(panelId: string): void;
}

/**
 * The attribute a panel puts on an element that takes horizontal drags itself (a map that drags
 * and pinches): a drag begun on it, or inside it, never changes panel. Any value, the empty one too.
 */
export const OWN_DRAG_ATTR = "data-own-drag";

export interface PagePanel<V> {
  /** Short and folder-safe ("party", "map"); `show=` in the panel page's address names it. */
  id: string;
  /** For the tab and the panel's name in the surface's row: at most about 12 characters. */
  title: string;
  /** Outside the cycle. Player controls sit below game references in Menu. Details open from a link only. */
  menuOnly?: true | "reference" | "detail";
  /** Offer a Menu reference only while it has something to show, including when opened by a link. */
  referenceWhen?(views: V): boolean;
  /** Draws the views into `root` (emptied by the caller when the panel or the size changes). */
  draw(root: HTMLElement, views: V, size: PanelSize, tools?: PanelTools): void;
  /** A live name for the panel's tab ("Map 19", a place's name), used instead of `title` when given; null for `title`. */
  tabLabel?(views: V): string | null;
  /** True when the whole panel takes horizontal drags, so no swipe begun on it changes panel (the row's chevrons still do). */
  ownDrags?: boolean;
}

/** A Second screen option owned by a game's panels, remembered as "sfp.<key>" (matches player.ts ExtraSetting). */
export interface PanelDisplaySetting {
  key: string;
  label: string;
  choices: { value: string; label: string }[];
  normal: string;
  hint(): string;
  changed(value: string): void;
}

export interface PagePanels<V = unknown> {
  /** A fresh observer of work RAM (and the snapshot's frame): called once per game page; the observer may keep what it has seen. */
  views?(): (ram: Uint8Array, frame: number) => V;
  /** Or a fuller companion (see above), opened once per game page; takes the place of `views`. */
  observe?(context: PageContext): Promise<PageObserver<V>>;
  /** Or snapshots in and views out with a ROM, kept records and actions (see above); takes the place of `views`. */
  open?(setup: PanelSetup): PanelLogic<V>;
  panels: PagePanel<V>[];
  /** A stable destination whose contents and name change with the scene, even in a pinned place. */
  context?: {
    slot: string;
    current(views: V): PagePanel<V>;
    /** Bring this primary destination forward when the scene changes. Defaults to the changing slot. */
    focus?(views: V): string;
  };
  /** A temporary tab. Bring it forward once on entry, then respect manual picks until it goes away. */
  temporary?(views: V): PagePanel<V> | null;
  /**
   * Follow the game: the id of the panel that suits the moment these views show (the map while
   * walking, the party in a battle), or null to leave the one on show. The surface shows it unless
   * the player picked a tab by hand in the last minute (packages/standalone/panelpage.ts).
   */
  follow?(views: V): string | null;
  /** Styles for the panels' own elements; sizes in `var(--mm)` (the page sets it). */
  style?: string;
  /**
   * One panel the player can lay over the game at one tap or key (its button beside the menu's,
   * the "map" action): `panel` names it, `label` is the button's name, `key` the key it gets while
   * the player has given the map none (PlayerHandle.setQuickView). The game pauses while it is
   * open. Absent: no such button.
   */
  quick?: { label: string; panel: string; key?: string };
  /** Optional rows for the menu's Second screen page (under Display), shown only for this game (a theme row first, then the game's own). */
  displaySettings?: readonly PanelDisplaySetting[];
  /** Dresses the panels every game gets (Saves, Tweaks) in this game's own look, as its panels. */
  dress?(panel: PagePanel<unknown>): PagePanel<unknown>;
  /**
   * The squares that open the panels over the game on one screen (packages/standalone/overlayer.ts):
   * present for a game whose status displays were checked against them; `inset` is the game pixels
   * kept free at the column's edge of a wide picture, for a game whose wide view puts a status
   * display there (0 when absent); `side` "left" puts the column at the left edge, for a game whose
   * status panel goes to the right edge; `top` stacks a right-hand column from the top, for a game
   * whose wide view puts a status display in the bottom-right corner. Absent: no squares, only the
   * one button (`quick`).
   */
  oneScreenTabs?: { inset?: number; side?: "left" | "right"; top?: boolean };
  /**
   * A dashboard drawn in the black bar left of the game's picture on a screen wider than it,
   * for a game with no wider view: the player's Display page
   * offers it, on by default (packages/standalone/margin.ts). Absent: the bar stays black.
   */
  margin?: PagePanel<V>;
  /**
   * A small box beside the highlighted row of a list the game has open (a shop's), on the game's
   * page (packages/games/shared/rowhelper.ts). The player's Display page offers it as Auto, Always
   * or Off. Absent: no box and no row.
   */
  beside?: Beside;
}

/** What the game's page tells a box beside the game's picture. */
export interface BesideHost {
  /**
   * The console's own picture on the page in CSS pixels (no wide-view margins) and one game pixel's
   * width in CSS pixels, or null while none is shown.
   */
  picture(): { left: number; top: number; width: number; height: number; gamePx: number } | null;
  /** True while the panels show elsewhere: a second screen or window, or a column beside the game. */
  elsewhere(): boolean;
  /** True while something covers the game: the menu or the panels over it. */
  covered(): boolean;
  /** The game page's latest views, or null before the first. */
  views(): unknown;
}

export interface Beside {
  label: string;
  hint: string;
  /** Puts the box on the page; `choice` is the stored "auto", "always" or "off". */
  mount(host: BesideHost, choice: string | null): { setChoice(choice: string): void };
}

/**
 * CSS pixels per "millimetre" for a panel drawn over the game picture (PlayerHandle.setQuickView),
 * `width` x `height` CSS pixels: sized as the over layer sizes its panels (the height as the Duo's
 * 69 mm bottom screen, the width as its 91 mm), kept between 3 (a desk's column is 3.6) and 5, so
 * a big monitor does not get buttons a thumb's width tall.
 */
export function quickMm(width: number, height: number): number {
  return Math.max(3, Math.min(5, width / 91, height / 69));
}
