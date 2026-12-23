// What the player's parts share while a game runs, in one object that mountPlayer makes and hands
// to each part that needs it. What only one part uses stays inside that part.

import type { CompanionFeed } from "../companion-kit/src/feed.ts";
import type { GameWatch, MenuInputSession, SlowDownWatch, WideViewRules } from "../machine/src/game.ts";
import type { Genesis } from "../machine/src/genesis.ts";

export interface PlayerState {
  /** The console, once the game has started. */
  machine: Genesis | null;
  /** The companion's record of the playthrough (its tag, what it saw), made with the machine. */
  feed: CompanionFeed | null;
  /** The game module's own watchers on the machine (text lines, scene changes), if it has any. */
  watch: GameWatch | null;
  /** The game's rules for a picture bigger than the console's, if it has them. */
  wideView: WideViewRules | null;
  /** The picture the console's renderer draws into, made with the machine. */
  image: ImageData | null;
  /** The cartridge's bytes as fetched. */
  rom: Uint8Array | null;
  /** The game's menus by mouse, tap and number keys (GameModule.menuInput): made with each machine; used only while the setting is on. */
  menuSession: MenuInputSession | null;
  /** Whether the server has a companion to feed (it says so when the game starts). */
  companion: boolean;
  paused: boolean;
  /** Set once this copy of the page has been replaced by another (see `send`): it then stops for good. */
  superseded: boolean;
  /** Why nothing was started (a cartridge that is not supported), or "". */
  refused: string;
  /** The rewind key or button is held and the game is going back (rewind.ts). */
  rewinding: boolean;
  /** True from a power-on with "Skip the opening" on until the title screen listens. */
  skippingOpening: boolean;
}

/** What the frame loop shares with the making of a machine, a jump to another moment and the companion's hooks. */
export interface LoopState {
  /** Wall-clock length of one frame, and how few frames a second counts as the page falling behind (both by the console's region). */
  frameMs: number;
  slowBelow: number;
  /** The game's danger watch (GameModule.slowDown), made with each machine. */
  slowWatch: SlowDownWatch | null;
  /** True when, in the last frame run, the title screen was listening for its button (speed.ts). */
  titleReady: boolean;
  /** The title screen's "press ... to begin" hint has been acted on, and the frame it was last looked at (to notice a power cycle). */
  titleAnswered: boolean;
  titleFrame: number;
  /** Set when a new machine starts or the game jumps: the world map's zoom then changes at once instead of after a short hold. */
  worldZoomJump: boolean;
  /** A companion's own presses, added to the player's each frame (PlayerHandle.setAutoPad); null for none. */
  autoPad: ((machine: Genesis, held: { buttons: number; any: boolean }) => number) | null;
  /** A memory-writing feature's moment between frames (PlayerHandle.setBetweenFrames); null for none. */
  betweenFrames: ((machine: Genesis) => void) | null;
  /** A companion's wish to have its presses played fast (PlayerHandle.setAutoFast); null for none. */
  autoFast: (() => boolean) | null;
  /** Steps the second screen's panel (PlayerHandle.setPanelStep); null for none. */
  panelStep: ((delta: number) => void) | null;
}

/** The loop's state before any game, for a console whose frame is this long. */
export const newLoopState = (frameMs: number): LoopState => ({
  frameMs,
  slowBelow: 50,
  slowWatch: null,
  titleReady: false,
  titleAnswered: false,
  titleFrame: 0,
  worldZoomJump: false,
  autoPad: null,
  betweenFrames: null,
  autoFast: null,
  panelStep: null,
});

/** Fast forward and the speed steps (speedcontrol.ts), shared with the controls that work them and the frame loop. */
export interface SpeedState {
  /** Fast forward switched on by a press. */
  fastToggle: boolean;
  /** The fast-forward key is held, and the controller's fast-forward button. */
  fastHeld: boolean;
  padFast: boolean;
  /** With the fast-forward button on Steps: the speed stepped to (1 = normal), and when the press now down began (0 = none, -1 = already taken as a long press). */
  fastStep: number;
  stepPressAt: number;
  /** Set when "Slow down on danger" stopped a held fast forward: it stays stopped until the button is let go. */
  heldStopped: boolean;
  /** The speed reached over the last second while running fast, in times the console's (NaN when not measured). */
  reachedSpeed: number;
}

/** The rewind key and button (rewindcontrol.ts), shared with the controls that read them. */
export interface RewindKeys {
  /** Backspace is down, and the controller's left shoulder. */
  rewindKey: boolean;
  padRewind: boolean;
  /** On Steps, a press of the rewind button while sped up steps the speed down instead of rewinding; these hold that press back from rewinding until it is let go (pad and key apart). */
  padRewindStepped: boolean;
  keyRewindStepped: boolean;
}

/** What is kept beside the cartridge's save memory, shared by power-on, the machine's making and the writes. */
export interface SaveRecords {
  /** The playthrough tag of each of the game's own save slots (/save/tags), and whether they are still to be written. */
  slotTags: (string | null)[];
  slotTagsDirty: boolean;
  /** What the rules keep beside the cartridge's save memory (WideViewRules.cartridgeSave), as last read or written, and whether it is still to be written. */
  viewCartText: string | null;
  viewCartDirty: boolean;
}

/** Play since the last autosave (autosave.ts): real time, frames, and whether a console button was given to the game. */
export interface AutosaveClock {
  playMs: number;
  frames: number;
  touched: boolean;
}

/** What the controller code and the Controls page share about the player's input. */
export interface InputState {
  /** What the player last used, so the menu can say which buttons work it. */
  device: "keys" | "pad" | "pointer";
  /** The Controls page waiting for a new key or button (which action, place, column, until when); meanwhile no key or button does anything else. */
  rebinding: { action: string; slot: number; column: "keys" | "pad"; until: number } | null;
  /** Controller buttons down at the last look while waiting: only a new press counts. */
  captureDown: Set<string>;
  /** Every controller button down at the last look, by number. */
  padRaw: Set<string>;
  /** Console buttons held on the keyboard now, and how many more frames each recent tap must still be shown. */
  held: number;
  owedFrames: Map<number, number>;
  /** Keys down now, and those still held from the menu (kept from the game until let go). */
  keysDown: Set<string>;
  keysSwallowed: Set<string>;
  /** What the controller holds for the game, its name and its menu directions, from the last look (once per display frame). */
  padMask: number;
  padName: string;
  padNavBits: number;
  /** After the menu closes, what is still held on the controller is kept from the game until it is let go. */
  padSwallow: boolean;
  /** The game's own key for its map (QuickView.key), when it was put on the "map" action: never stored. */
  mapKeyLent: string;
}

/** The state before any game has started. */
export const newPlayerState = (): PlayerState => ({
  machine: null,
  feed: null,
  watch: null,
  wideView: null,
  image: null,
  rom: null,
  menuSession: null,
  companion: false,
  paused: false,
  superseded: false,
  refused: "",
  rewinding: false,
  skippingOpening: false,
});

export const newSaveRecords = (): SaveRecords => ({ slotTags: [], slotTagsDirty: false, viewCartText: null, viewCartDirty: false });

export const newAutosaveClock = (): AutosaveClock => ({ playMs: 0, frames: 0, touched: false });

export const newInputState = (): InputState => ({
  device: "keys",
  rebinding: null,
  captureDown: new Set(),
  padRaw: new Set(),
  held: 0,
  owedFrames: new Map(),
  keysDown: new Set(),
  keysSwallowed: new Set(),
  padMask: 0,
  padName: "",
  padNavBits: 0,
  padSwallow: false,
  mapKeyLent: "",
});

export const newSpeedState = (): SpeedState => ({
  fastToggle: false,
  fastHeld: false,
  padFast: false,
  fastStep: 1,
  stepPressAt: 0,
  heldStopped: false,
  reachedSpeed: Number.NaN,
});

export const newRewindKeys = (): RewindKeys => ({ rewindKey: false, padRewind: false, padRewindStepped: false, keyRewindStepped: false });
