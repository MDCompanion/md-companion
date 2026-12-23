// The player's public shapes (what mountPlayer is given and hands back) and the save files it reads.

import type { Genesis, MachineState } from "../machine/src/genesis.ts";
import type { PadLike } from "./controls.ts";
import type { MenuChoice } from "./menu.ts";
import type { LayoutId, Side } from "./layouts.ts";

/** What a saved-state file holds: the machine, and the playthrough the companion logs it under. */
export interface SavedGame {
  machine: MachineState;
  tag: string;
  /** What the game's wide-view rules keep for this moment (WideViewRules.stateSave), if they keep anything. */
  view?: string;
}

/** One of the twelve state slots, as the server lists them. */
export interface SlotInfo {
  slot: number;
  savedAt: number | null;
  thumb: boolean;
}

/** The Exit state: when it was saved (null: none) and whether it has a picture (/save/exitinfo). */
export interface ExitInfo {
  savedAt: number | null;
  thumb: boolean;
}

/** One Tweaks row as the menu shows it, with the value it holds now (PlayerHandle.tweaks). */
export interface TweakNow {
  /** The setting's key, "house.<id>". */
  id: string;
  label: string;
  value: string;
  choices: { value: string; label: string }[];
  /** True when the tweak does not fit this version of the game (it stays as the game came). */
  refused: boolean;
}

export interface PlayerHandle {
  /** The running machine (null until the ROM has loaded). */
  machine(): Genesis | null;
  // For a panel on another screen (packages/standalone/remote.ts): each takes the same path as
  // the menu or the key that does the same thing, so the game page says what it did as usual.
  /** Saves state slot "0" to "11" as the menu's Save does (with its picture). */
  saveState(slot: string): Promise<boolean>;
  /** Loads state slot "0" to "11" as the menu's Load does. */
  loadState(slot: string): Promise<boolean>;
  /** The current state slot, "0" to "11" (the menu's State slot row, F5 and F8). */
  stateSlot(): string;
  /** Makes a slot the current one, as the State slot row does; false for anything but "0" to "11". */
  setStateSlot(slot: string): boolean;
  /** Whether Undo load state and Undo save state have something to put back. */
  canUndo(): { load: boolean; save: boolean };
  /** Undo load state and Undo save state, as the menu's rows do. */
  undoLoadState(): Promise<boolean>;
  undoSaveState(): Promise<boolean>;
  paused(): boolean;
  /**
   * Pauses or resumes as the pause key does; false when it was already so (or the page has stopped).
   * `by` "panels": the panel layer holds the pause (the badge then says how to close it).
   */
  setPaused(on: boolean, by?: "panels"): boolean;
  /** The Tweaks rows with their values now. */
  tweaks(): TweakNow[];
  /** Sets one Tweak as the menu's Tweaks page does; false for a key, value or refused tweak it cannot take. */
  setTweak(key: string, value: string): boolean;
  /**
   * For a companion that presses the console's buttons itself (a walk the player asked for): `fn`
   * is called for every frame of play, just before the buttons are shown to the game, with the
   * machine (to read) and what the player holds (the console buttons from keys, controller and
   * touch, and whether any key or controller button at all is down), and returns buttons to add
   * for that frame. Presses only: it reaches the game through the same `setButtons` as the
   * player's own. Not called while paused, in the menu or rewinding. Null (the default) takes it away.
   */
  setAutoPad(fn: ((machine: Genesis, held: { buttons: number; any: boolean }) => number) | null): void;
  /**
   * A companion that presses buttons for the player may also ask for its presses to be played
   * fast: while `fn` returns true the game runs at the player's own fast-forward speed (and sound
   * is handled as fast forward handles it), and the moment it returns false the speed is the
   * player's again; nothing of the player's is changed. Asked once a display frame and between
   * frames run. Taken away with the companion's presses if they fail. Null (the default): never.
   */
  setAutoFast(fn: (() => boolean) | null): void;
  /**
   * Only for a companion feature that writes the game's memory (Dune's camera jump and Build panel;
   * no other game has one): `fn` is called once for every frame of play, between two frames (before the wide view places itself
   * and before the buttons are read), with the live machine. It may write the machine's memory,
   * and only to do what the player asked for on a panel. Not called while paused, in the menu or
   * rewinding. A fault takes it away. Null (the default): nothing is called.
   */
  setBetweenFrames(fn: ((machine: Genesis) => void) | null): void;
  padActions(pad: PadLike): string[];
  /** Called with -1 or +1 on a press of the "Panel left" or "Panel right" button or key; null (the default): nothing. */
  setPanelStep(fn: ((delta: number) => void) | null): void;
  /** The page's layout asks for this zoom where the player's Zoom is Auto (layouts.ts); 0 gives Auto back. */
  setLayoutZoom(zoom: number): void;
  /** Gives the game a picture over the picture (QuickView), or takes it away (null). */
  setQuickView(view: QuickView | null): void;
  /** Opens or closes that picture as its button does; false when nothing changed. */
  setQuickOpen(on: boolean): boolean;
  /** True while that picture is open. */
  quickOpen(): boolean;
  /**
   * For the page around the player, when something it keeps for the game could not be written
   * (a companion's record): the player is told as for a save of its own that failed.
   */
  saveFailed(): void;
}

/**
 * A picture a game's companion lays over the game at one tap or key (Phantasy Star IV's area map).
 * The player gives it a button beside the menu's (and on the touch pad), the "map" action's key
 * and controller button, pauses the game while it is open (unless it was paused already), and
 * closes it on the same tap, key or button, on Esc, on View / Back, or on its close button. While
 * it is open no key or button reaches the game.
 */
export interface QuickView {
  /** The button's name and the line at the top of the layer ("Map"). */
  label: string;
  /**
   * The key that opens it (a KeyboardEvent.code, "KeyN") while the player has given the "map"
   * action no key and the key does nothing else. Never stored: the shared defaults have no key for
   * it, and a key the player chooses on the Controls page wins.
   */
  key?: string;
  /** Draws into `root`, `width` x `height` CSS pixels: when opened and four times a second while open. */
  draw(root: HTMLElement, size: { width: number; height: number }): void;
}
/**
 * Where the page sits among several games (the server's /game.js says): the prefix of this game's
 * own settings in the page's storage, and whether the menu offers "Change game".
 */
export interface PlayerPlace {
  /** A plain ROM shares the generic module but has its own save directory. */
  gameId?: string;
  storagePrefix?: string;
  canChangeGame?: boolean;
  /** The title to show in place of the module's (a copy played with the plain player names itself). */
  title?: string;
  /** With no game found: the sentence to show, naming the folder to put ROM files in. */
  noRom?: string;
  /** Settings rows owned by the page that mounts the player (the Android app's second screen). */
  extraSettings?: readonly ExtraSetting[];
  /**
   * Answers the player's requests for the ROM, the saves and the companion (/rom, /save/...,
   * /native/...) in place of the network: the page with no server answers them from its own
   * storage. Without one they go to the server the page came from.
   */
  transport?: Transport;
  withoutSaving?: () => void;
  /** The page's panels docked beside the game (the app's game page): what Display > Layout shows and changes. */
  layout?: PageLayout;
}

/**
 * Display > Layout on a page that docks its panels in places beside the game (layouts.ts). The Layout
 * row itself is the companion's place (hidden, beside, third), kept under `stored` for this game and
 * this shape of screen; the rest is the page's own.
 */
export interface PageLayout {
  /** Where this game's layout is kept on this shape of screen, and what it is until the player picks one. */
  stored: string;
  normal: string;
  /** This window in real pixels and the layouts it offers (layouts.ts, layoutsFor). */
  screen(): { width: number; height: number; offered: LayoutId[] };
  /** The game's panels (its tabs) in order, and the one its one-press view shows (a map). */
  tabs: { id: string; title: string }[];
  quick?: string;
  /** What the player chose: each place's panel or CYCLE (missing for the default), the side, the letters step. */
  chosen(): { places: (string | undefined)[]; side: Side; letters: string };
  /** A row of the page changed: "layout.place<n>" (n from 0), "layout.side" or "layout.letters". */
  set(id: string, value: string): void;
  /** Forgets this game's layout, places and side on this shape of screen. */
  reset(): void;
}

/** One request of the player's, answered as `fetch` would answer it. */
export type Transport = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * A setting the page around the player owns but the player's menu shows and keeps: a choice row
 * on the Second screen, Single screen or Layout page under Display ("second", "single", "layout"),
 * in Display itself ("view", with View and Zoom) or under Advanced's Diagnostics ("advanced"),
 * remembered as "sfp.<key>" (shared by every game) like the player's own, or under `stored`.
 * `changed` hears the value once when the player starts and again on each change; nothing else in
 * the player reads it.
 */
export interface ExtraSetting {
  key: string;
  page: "second" | "single" | "advanced" | "view" | "layout";
  /** The full storage key, when the page around the player already keeps the value there (and may change it itself). */
  stored?: string;
  label: string;
  choices: MenuChoice[];
  /** The value until the player chooses one. */
  normal: string;
  /** The row's line of explanation, asked each time the page is drawn (it may say what is happening now). */
  hint(): string;
  changed(value: string): void;
}
