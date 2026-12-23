// What the keyboard and a controller mean to the player: the one place the mapping is written
// down. The player (player.ts) reads its input through this, and the Controls page of its menu
// is made from the same tables, so the two cannot drift apart.
//
// Nothing here touches the page: it is plain logic, tested in Node (test/player-ui.test.ts,
// test/keymap.test.ts). The player can change which key and which controller button does what
// (the Controls page):
// the tables below are the defaults, the mapping itself lives in keymap.ts, which knows nothing
// of any game.

import { Keymap, keyLabel, padButtonLabel } from "./keymap.ts";
import type { Slots } from "./keymap.ts";

export { keyLabel, padButtonLabel };

/** The three-button pad's buttons, in the order the Controls page lists them. Names are the machine's (buttonMask). */
export const THREE_BUTTONS = ["Up", "Down", "Left", "Right", "A", "B", "C", "Start"];
/** The six-button pad's extra buttons. They reach a game only if its module asks for a six-button pad. */
export const SIX_BUTTON_EXTRAS = ["X", "Y", "Z", "Mode"];
/** Every console button, in the order the Controls page lists them. */
export const CONSOLE_BUTTONS = [...THREE_BUTTONS, ...SIX_BUTTON_EXTRAS];
/** The player's own functions that a key or button can be given. "panelPrev" and "panelNext" step the second screen's panel one place left or right, as a swipe does (PlayerHandle.setPanelStep). "map" opens a game's map over the picture (PlayerHandle.setQuickView); it does nothing in a game that gives none. */
export const PLAYER_ACTIONS = ["fast", "rewind", "pause", "save", "load", "companion", "map", "panelPrev", "panelNext"];
/** What each action is called on the Controls page. */
export const ACTION_LABELS: Record<string, string> = {
  Up: "Up",
  Down: "Down",
  Left: "Left",
  Right: "Right",
  A: "A",
  B: "B",
  C: "C",
  Start: "Start",
  X: "X",
  Y: "Y",
  Z: "Z",
  Mode: "Mode",
  fast: "Fast forward",
  rewind: "Rewind",
  pause: "Pause",
  save: "Save state",
  load: "Load state",
  companion: "Panels",
  map: "Map",
  panelPrev: "Panel left",
  panelNext: "Panel right",
};

/**
 * Keyboard defaults: action to its keys (codes). The console's A, B, C are Z, X, C, and again on
 * the home row (A, S, D), with Space for A (the "do it" button). The six-button pad's extra
 * buttons have no key here; a six-button game takes SIX_BUTTON_KEY_DEFAULTS.
 */
export const KEY_DEFAULTS: Slots = {
  Up: ["ArrowUp"],
  Down: ["ArrowDown"],
  Left: ["ArrowLeft"],
  Right: ["ArrowRight"],
  A: ["KeyZ", "KeyA", "Space"],
  B: ["KeyX", "KeyS"],
  C: ["KeyC", "KeyD"],
  Start: ["Enter"],
  X: [""],
  Y: [""],
  Z: [""],
  Mode: [""],
  fast: ["Tab"],
  rewind: ["Backspace"],
  pause: ["KeyP"],
  save: ["F5"],
  load: ["F8"],
  companion: ["KeyM"],
  // No key in the shared table: a game that gives a map names its own (QuickView.key), which the
  // player uses while the map has no key of the player's choosing.
  map: [""],
  panelPrev: [""],
  panelNext: [""],
};

/**
 * Controller defaults, standard layout: action to its button number. The console's A, B, C sit in
 * a row from left to right, as X, A, B do on an Xbox pad (the same as the Genesis Plus GX core's
 * defaults in RetroArch). The shoulders are fast forward (right) and rewind (left). Quick save,
 * quick load, the companion and the six-button pad's extra buttons have no button unless given
 * one; so has the map (a game's map over the picture, where the game has one), as the six-button
 * pad's Y may take the free face button (test/keymap.test.ts). The menu is View/Back (Select), movable; View/Back with Start, and Guide, always open it (SystemButtons).
 */
export const PAD_DEFAULTS: Slots = {
  Up: ["12"],
  Down: ["13"],
  Left: ["14"],
  Right: ["15"],
  A: ["2"],
  B: ["0"],
  C: ["1"],
  Start: ["9"],
  X: [""],
  Y: [""],
  Z: [""],
  Mode: [""],
  fast: ["5"],
  rewind: ["4"],
  save: [""],
  load: [""],
  companion: [""],
  map: [""],
  // View/Back (Select on a handheld, button 8) opens the menu, which pauses the game; Pause has no button of its own here.
  menu: ["8"],
  pause: [""],
  // The free lower shoulders (L2, R2): the second screen's panel, left and right.
  panelPrev: ["6"],
  panelNext: ["7"],
};

/** The menu is always on Esc and full screen always on F11 (and Alt+Enter): these can be changed by no one. */
export const MENU_KEY = "Escape";
export const FULLSCREEN_KEY = "F11";
/** On the Controls page: clears the binding that has the focus. Fixed, like the menu's own keys. */
export const CLEAR_KEY = "Delete";
/**
 * "Mark this moment" for the test report (report.ts), while the player has given F6 to nothing.
 * Fixed and outside the table, like F11; it changes nothing in the game.
 */
export const MARK_KEY = "F6";
/**
 * The next state slot (with Shift, the previous), while the player has given F7 to nothing: RetroArch's
 * "slot up" key (its "slot down", F6, is the mark above). Fixed and outside the table, like MARK_KEY.
 */
export const SLOT_KEY = "F7";

/**
 * Keys that cannot be given to anything, and why. Esc and F11 are the ways back (to this menu,
 * out of full screen) whatever else has been changed; F9 opens
 * the panels; the rest the browser or the system takes, or the player
 * never passes on (a press with Ctrl, Alt or the system key held is not a game key).
 */
export const KEY_RESERVED: Record<string, string> = {
  Escape: "it opens the menu (and cancels here)",
  F11: "it is always full screen",
  F9: "it opens the panels",
  F12: "reserved by the browser",
  Delete: "it clears a binding on this page",
  ControlLeft: "reserved by the browser",
  ControlRight: "reserved by the browser",
  AltLeft: "reserved by the browser and Alt+Enter",
  AltRight: "reserved by the browser and Alt+Enter",
  MetaLeft: "reserved by the system",
  MetaRight: "reserved by the system",
  OSLeft: "reserved by the system",
  OSRight: "reserved by the system",
  ContextMenu: "reserved by the system",
  PrintScreen: "reserved by the system",
  CapsLock: "lock keys are not reliable",
  NumLock: "lock keys are not reliable",
  ScrollLock: "lock keys are not reliable",
};

/** View / Back (Select on a handheld): by default the menu (Controls: Menu, movable). With Start: always the menu. While waiting for a new button: cancels. */
export const PAD_BACK = 8;
/** The button marked Start: with View/Back, the menu; in the menu, closes it (whatever it gives the game). */
export const PAD_START = 9;
/** Guide (the middle button), where the system lets the page see it: the menu. */
export const PAD_GUIDE = 16;
/** In the menu, on the Controls page: clears the binding that has the focus (as RetroArch's Y does). */
export const PAD_CLEAR = 3;
/** With View/Back held: "Mark this moment" for the test report, while Advanced > Test report > Mark button is on. */
export const PAD_MARK = 3;
/**
 * With View/Back held, the save states (the hotkey habit of RetroArch set-ups, Select with a
 * shoulder): right shoulder saves, left shoulder loads, left and right on the D-pad change the slot.
 * Physical buttons, outside the table, like PAD_MARK.
 */
export const PAD_STATE_SAVE = 5;
export const PAD_STATE_LOAD = 4;
export const PAD_SLOT_PREV = 14;
export const PAD_SLOT_NEXT = 15;
/** Which state function View/Back with a partner asked for (SystemButtons). */
export type StateChord = "save" | "load" | "prev" | "next";

export const PAD_RESERVED: Record<string, string> = {
  // Only the Menu row starts on it (the defaults are not checked); a swap never hands it to another action (Keymap.rebind).
  [String(PAD_BACK)]: "reserved for the menu and save states",
  [String(PAD_GUIDE)]: "it opens the menu",
};

/** A six-button game's keyboard defaults: the home row (A, S, D) is X, Y and Z, not second copies of A, B and C. */
export const SIX_BUTTON_KEY_DEFAULTS: Slots = {
  ...KEY_DEFAULTS,
  A: ["KeyZ", "", "Space"],
  B: ["KeyX", ""],
  C: ["KeyC", ""],
  X: ["KeyA"],
  Y: ["KeyS"],
  Z: ["KeyD"],
};

/** A new keyboard mapping, at the defaults (a six-button game's own when `sixButton`). */
export function newKeyMap(sixButton = false): Keymap {
  return new Keymap(sixButton ? SIX_BUTTON_KEY_DEFAULTS : KEY_DEFAULTS, {
    reserved: KEY_RESERVED,
    valid: (code) => /^[A-Za-z][A-Za-z0-9]*$/.test(code) && code !== "Unidentified",
  });
}
/** A new controller mapping, at the defaults. */
export function newPadMap(): Keymap {
  return new Keymap(PAD_DEFAULTS, { reserved: PAD_RESERVED, valid: (code) => /^(?:[0-9]|[1-2][0-9]|3[01])$/.test(code) });
}
/** The defaults, for whoever is not given a mapping. */
const DEFAULT_KEYS = newKeyMap();
const DEFAULT_PAD = newPadMap();

/** How far a stick must be pushed to count as a direction. */
export const STICK_THRESHOLD = 0.5;

/** The part of a browser's Gamepad that is used here. */
export interface PadLike {
  buttons: readonly { pressed: boolean }[];
  axes: readonly number[];
}

const down = (pad: PadLike, index: number): boolean => !!pad.buttons[index] && pad.buttons[index].pressed;
const anyDown = (pad: PadLike, codes: readonly string[]): boolean => codes.some((code) => down(pad, Number(code)));

/** The console buttons a controller is holding: its buttons as mapped, and the left stick as a D-pad (always). */
export function padButtons(pad: PadLike, map: Keymap = DEFAULT_PAD): string[] {
  const x = pad.axes[0] ?? 0;
  const y = pad.axes[1] ?? 0;
  const stick: Record<string, boolean> = {
    Up: y < -STICK_THRESHOLD,
    Down: y > STICK_THRESHOLD,
    Left: x < -STICK_THRESHOLD,
    Right: x > STICK_THRESHOLD,
  };
  return CONSOLE_BUTTONS.filter((button) => stick[button] || anyDown(pad, map.codes(button)));
}

/** The player's own functions a controller is holding (fast forward, rewind, ...), as mapped. */
export function padActions(pad: PadLike, map: Keymap = DEFAULT_PAD): string[] {
  return PLAYER_ACTIONS.filter((action) => anyDown(pad, map.codes(action)));
}

/** The controller buttons held down now, by number, as strings (for capturing a new binding). */
export function padHeld(pad: PadLike): string[] {
  const out: string[] = [];
  pad.buttons.forEach((b, i) => {
    if (b && b.pressed) out.push(String(i));
  });
  return out;
}

/**
 * What a controller press means while the Controls page waits for a new button: buttons already
 * held when the waiting began count only once let go and pressed again; View/Back (Select)
 * cancels; Guide is refused; any other new press is the answer. `held` is every button down now,
 * `before` those down at the last look.
 */
export function padCapture(
  held: string[],
  before: ReadonlySet<string>,
): { kind: "none" } | { kind: "cancel" } | { kind: "press"; code: string } {
  const fresh = held.filter((code) => !before.has(code));
  if (!fresh.length) return { kind: "none" };
  if (fresh.includes(String(PAD_BACK))) return { kind: "cancel" };
  return { kind: "press", code: fresh[0] };
}

/** What a controller is asking of the menu, as bits. A chooses and B goes back, as everywhere. */
export const NAV_UP = 1;
export const NAV_DOWN = 2;
export const NAV_LEFT = 4;
export const NAV_RIGHT = 8;
export const NAV_CHOOSE = 16;
export const NAV_BACK = 32;
export const NAV_CLOSE = 64;
export const NAV_CLEAR = 128;
export const NAV_PREV = 256;
export const NAV_NEXT = 512;
export type NavAction = "up" | "down" | "left" | "right" | "choose" | "back" | "close" | "clear" | "prev" | "next";
const NAV_NAMES: [number, NavAction][] = [
  [NAV_UP, "up"],
  [NAV_DOWN, "down"],
  [NAV_LEFT, "left"],
  [NAV_RIGHT, "right"],
  [NAV_CHOOSE, "choose"],
  [NAV_BACK, "back"],
  [NAV_CLOSE, "close"],
  [NAV_CLEAR, "clear"],
  [NAV_PREV, "prev"],
  [NAV_NEXT, "next"],
];
const NAV_DIRECTIONS = NAV_UP | NAV_DOWN | NAV_LEFT | NAV_RIGHT;

/**
 * Menu bits for one controller: D-pad or left stick moves, A (0) chooses, B (1) goes back, Start
 * closes, Y (3) clears a binding on the Controls page, L1 (4) and R1 (5) step the sections. Always these physical buttons, whatever
 * the game has been given: the menu must work however the buttons were changed, so that a
 * change can always be undone.
 */
export function padNav(pad: PadLike): number {
  let bits = 0;
  for (const name of padButtons(pad, DEFAULT_PAD)) {
    if (name === "Up") bits |= NAV_UP;
    else if (name === "Down") bits |= NAV_DOWN;
    else if (name === "Left") bits |= NAV_LEFT;
    else if (name === "Right") bits |= NAV_RIGHT;
  }
  if (down(pad, 0)) bits |= NAV_CHOOSE;
  if (down(pad, 1)) bits |= NAV_BACK;
  if (down(pad, PAD_START)) bits |= NAV_CLOSE;
  if (down(pad, PAD_CLEAR)) bits |= NAV_CLEAR;
  if (down(pad, 4)) bits |= NAV_PREV;
  if (down(pad, 5)) bits |= NAV_NEXT;
  return bits;
}

/**
 * Turns held menu bits into single steps. A direction steps once when pressed, then, if it is
 * kept down, again after `delay` and every `interval` milliseconds. Choose, back, close and
 * clear act once per press. Anything already down when `reset` is called is ignored until it is
 * let go, so the press that opened the menu does not also act inside it.
 */
export class NavRepeater {
  private was = 0;
  private ignored = 0;
  private nextAt = 0;
  private delay: number;
  private interval: number;

  constructor(delay = 380, interval = 110) {
    this.delay = delay;
    this.interval = interval;
  }

  reset(bits = 0): void {
    this.was = bits;
    this.ignored = bits;
  }

  update(bits: number, now: number): NavAction[] {
    this.ignored &= bits;
    bits &= ~this.ignored;
    const pressed = bits & ~this.was;
    let fire = pressed;
    if (pressed & NAV_DIRECTIONS) this.nextAt = now + this.delay;
    else if (bits & NAV_DIRECTIONS && now >= this.nextAt) {
      fire |= bits & NAV_DIRECTIONS;
      this.nextAt = now + this.interval;
    }
    this.was = bits;
    return NAV_NAMES.filter(([bit]) => fire & bit).map(([, name]) => name);
  }
}

/**
 * The controller's two middle buttons. View/Back alone is a tap (what it does is its binding: the
 * menu or pause), seen when it is let go, so that View/Back with Start (the menu) is not also a tap. While View/Back is down, and
 * after the pair until Start is let go, Start is kept from the game.
 */
export class SystemButtons {
  private backWas = false;
  private guideWas = false;
  private chord = false;
  private hideStart = false;
  /** True after an update in which View/Back with the mark button (PAD_MARK) was pressed: mark the test report once. */
  marked = false;

  private statesWas: Record<StateChord, boolean> = { save: false, load: false, prev: false, next: false };

  /**
   * `markButton`: whether the button that marks the test report with View/Back is down, when that
   * is switched on (else false). `states`: whether each partner of View/Back for the save states
   * is down (PAD_STATE_SAVE ...); one press of a partner while View/Back is held is one `state`.
   */
  update(
    back: boolean,
    start: boolean,
    guide: boolean,
    markButton = false,
    states: Partial<Record<StateChord, boolean>> = {},
  ): { menu: boolean; tap: boolean; hideStart: boolean; state?: StateChord } {
    let menu = guide && !this.guideWas;
    let tap = false;
    let state: StateChord | null = null;
    this.marked = false;
    const fresh = (["save", "load", "prev", "next"] as StateChord[]).find((k) => !!states[k] && !this.statesWas[k]) ?? null;
    if (back && start && !this.chord) {
      this.chord = true;
      this.hideStart = true;
      menu = true;
    } else if (back && markButton && !this.chord) {
      this.chord = true; // so letting View/Back go is not also a tap
      this.marked = true;
    } else if (back && fresh && !start) {
      this.chord = true; // so letting View/Back go is not also a tap
      state = fresh;
    }
    if (!back && this.backWas && !this.chord) tap = true;
    if (!back && !start && !markButton) this.chord = false;
    if (!start) this.hideStart = false;
    this.backWas = back;
    this.guideWas = guide;
    this.statesWas = { save: !!states.save, load: !!states.load, prev: !!states.prev, next: !!states.next };
    return { menu, tap, hideStart: this.hideStart || back, ...(state ? { state } : {}) };
  }
}

/** The keys that give an action (a console button or one of the player's own), as printed on them, in order. */
export function keysFor(action: string, map: Keymap = DEFAULT_KEYS): string[] {
  return map.codes(action).map(keyLabel);
}

/** The first key of an action as printed, or "no key". For texts that name one key ("F5 saves"). */
export function keyName(action: string, map: Keymap = DEFAULT_KEYS): string {
  return keysFor(action, map)[0] ?? "no key";
}

/** The controller button of an action, as printed on an Xbox pad, or "" when it has none. */
export function padFor(action: string, map: Keymap = DEFAULT_PAD): string {
  const code = map.codes(action)[0];
  return code === undefined ? "" : padButtonLabel(code);
}

/** The title screen's hint: the first key of each button that answers it (no arrows), and, with `withPad`, those buttons' controller buttons. */
export function titleHint(
  buttons: string[],
  withPad: boolean,
  keyMap: Keymap = DEFAULT_KEYS,
  padMap: Keymap = DEFAULT_PAD,
  /** A handheld (touch.ts `controllerFirst`): its buttons only, no keys. */
  padOnly = false,
): string {
  const tag = (k: string) => `<kbd>${k.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] as string)}</kbd>`;
  const keys = [
    ...new Set(
      buttons
        .map((b) => keyMap.codes(b).find((code) => !code.startsWith("Arrow") && code !== "Space"))
        .filter((c): c is string => !!c)
        .map(keyLabel),
    ),
  ];
  const pads = [...new Set(buttons.map((b) => padFor(b, padMap)).filter((p) => p !== ""))];
  if (padOnly)
    return pads.length
      ? `Press ${pads.map(tag).join(" or ")} to begin`
      : `Assign ${buttons.filter((b) => !b.startsWith("Arrow")).join(" or ")} in Controls &gt; Game buttons to begin`;
  return `Press ${keys.map(tag).join(" or ")} to begin${withPad && pads.length ? ` · on the controller, ${pads.map(tag).join(" or ")}` : ""}`;
}

export interface ControlRow {
  what: string;
  keys: string[];
  /** A few words after the keys ("hold"). */
  note?: string;
  pad: string;
}

/** The whole mapping, for the help and welcome pages: first the console's buttons, then the player's own. */
export function controlsTable(keyMap: Keymap = DEFAULT_KEYS, padMap: Keymap = DEFAULT_PAD): { game: ControlRow[]; player: ControlRow[] } {
  const keys = (action: string) => keysFor(action, keyMap);
  const pad = (action: string, none = "in the menu") => padFor(action, padMap) || none;
  const directions = ["Left", "Up", "Down", "Right"];
  const dpadIsDefault = directions.every((d) => padMap.codes(d).join() === PAD_DEFAULTS[d].join());
  const back = padButtonLabel(PAD_BACK);
  // The menu's button (Select unless moved), then the two ways that never change.
  const menuButton = padFor("menu", padMap);
  const menuPad = [
    menuButton || "none",
    ...(menuButton === back ? [] : [`${back} with ${padButtonLabel(PAD_START)}`]),
    padButtonLabel(PAD_GUIDE),
  ].join(", ");
  // The six-button pad's extra buttons are listed only once one has been given a key or button.
  const extras = SIX_BUTTON_EXTRAS.filter((b) => keyMap.codes(b).length || padMap.codes(b).length);
  return {
    game: [
      {
        what: "D-pad",
        keys: directions.map((d) => keys(d)[0] ?? "no key"),
        pad: dpadIsDefault ? "D-pad or left stick" : `${directions.map((d) => pad(d, "none")).join(", ")}, or left stick`,
      },
      ...["A", "B", "C", "Start", ...extras].map((b) => ({ what: b, keys: keys(b), pad: pad(b, "none") })),
    ],
    player: [
      { what: "Menu", keys: [keyLabel(MENU_KEY)], pad: menuPad },
      { what: "Pause", keys: keys("pause"), pad: pad("pause", "none (the menu pauses)") },
      // No "hold" here: in Steps mode each press steps up; the line under the table says how it works now.
      { what: "Fast forward", keys: keys("fast"), pad: pad("fast", "none") },
      {
        what: "Rewind",
        keys: keys("rewind"),
        note: "hold, when on",
        pad: padFor("rewind", padMap) ? `${padFor("rewind", padMap)} (hold)` : "none",
      },
      { what: "Save state", keys: keys("save"), pad: padFor("save", padMap) || `${back} with ${padButtonLabel(String(PAD_STATE_SAVE))}` },
      { what: "Load state", keys: keys("load"), pad: padFor("load", padMap) || `${back} with ${padButtonLabel(String(PAD_STATE_LOAD))}` },
      {
        what: "State slot",
        keys: [keyLabel(SLOT_KEY)],
        note: "next; with Shift, previous",
        pad: `${back} with ${padButtonLabel(String(PAD_SLOT_PREV))} or ${padButtonLabel(String(PAD_SLOT_NEXT))}`,
      },
      { what: "Full screen", keys: [keyLabel(FULLSCREEN_KEY)], pad: "in the menu" },
      { what: "Panels", keys: keys("companion"), pad: pad("companion", "none") },
      {
        what: "Panel left, right",
        keys: [...keys("panelPrev"), ...keys("panelNext")].length ? [...keys("panelPrev"), ...keys("panelNext")] : ["no key"],
        pad: `${pad("panelPrev", "none")}, ${pad("panelNext", "none")}`,
      },
      // A game's map over the picture: listed once it has a key or a button (a game lends its key: QuickView.key).
      ...(keys("map").length || padFor("map", padMap) ? [{ what: "Map", keys: keys("map"), pad: pad("map", "none") }] : []),
    ],
  };
}
