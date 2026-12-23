// The keyboard: console buttons and the player's own keys as mapped (Controls page), the menu's
// keys while it is open, a game's map, typing into a game's own menus, and the keys kept from
// the browser. Keys never reach the game while a text box has the keyboard.

import { buttonMask } from "../machine/src/genesis.ts";
import type { MenuInputSession } from "../machine/src/game.ts";
import { CONSOLE_BUTTONS, FULLSCREEN_KEY, KEY_DEFAULTS, MARK_KEY, MENU_KEY, PLAYER_ACTIONS, SLOT_KEY } from "./controls.ts";
import type { NavAction } from "./controls.ts";
import type { Keymap } from "./keymap.ts";
import type { MenuNav } from "./menu.ts";
import { MENU_KEYS } from "./menucontrol.ts";
import { prevStep } from "./speed.ts";
import type { InputState, PlayerState, RewindKeys, SpeedState } from "./state.ts";
import type { TypeBar } from "./typebar.ts";

/** A key tap is shown to the game for at least this many frames, however short it was. */
const MIN_PRESS_FRAMES = 2;

export interface KeyboardParts {
  state: PlayerState;
  input: InputState;
  fastForward: SpeedState;
  rewindKeys: RewindKeys;
  settings: Record<string, string>;
  keyMap: Keymap;
  nav: MenuNav;
  /** The typing box (typebar.ts): its keys are its own. */
  typeBar: TypeBar;
  /** The message in the middle of the picture: its buttons take Enter and Space themselves. */
  noticeEl: HTMLElement;
  /** The game's menu session, while the setting is on. */
  menuInputOn: () => MenuInputSession | null;
  /** A key was used: the touch buttons step aside. */
  noteKey: () => void;
  releaseTouch: () => void;
  // the menu and the Controls page
  setDevice: (now: "keys" | "pad" | "pointer") => void;
  openMenu: (page: string) => void;
  menuInput: (action: NavAction) => void;
  endCapture: (note: string) => void;
  captureKey: (e: KeyboardEvent) => void;
  // a game's map over the picture
  quickIsOpen: () => boolean;
  openQuick: () => void;
  closeQuick: () => void;
  // the player's own functions
  toggleFullscreen: () => void;
  togglePause: () => void;
  toggleFast: () => void;
  toggleCompanion: () => void;
  stepPanels: (delta: number) => void;
  markNow: () => void;
  saveState: (slot: string) => Promise<boolean>;
  quickLoad: () => Promise<boolean>;
  stepStateSlot: (step: number) => Promise<void>;
  stepDown: () => void;
  stepHeld: () => void;
  stepUp: () => void;
  setStep: (speed: number) => void;
  rewindIsOff: () => void;
  showBadge: () => void;
  say: (text: string) => void;
  log: (text: string) => void;
}

export function keyboardInput(parts: KeyboardParts) {
  const { state, input, fastForward, rewindKeys, settings, keyMap, nav, typeBar, noticeEl, menuInputOn, noteKey, releaseTouch } = parts;
  const { setDevice, openMenu, menuInput, endCapture, captureKey, quickIsOpen, openQuick, closeQuick } = parts;
  const { toggleFullscreen, togglePause, toggleFast, toggleCompanion, stepPanels, markNow, saveState, quickLoad, stepStateSlot } = parts;
  const { stepDown, stepHeld, stepUp, setStep, rewindIsOff, showBadge, say, log } = parts;
  /** The key last taken as typing by the menu session: its repeats are swallowed too. */
  let typedHeld = "";
  const typing = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    // Only a text box is typing: after anything else was used the keys must still reach the game.
    return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
  };
  /**
   * The keys the player had for its own functions at first (Tab, Backspace, F5, F8): kept from the
   * browser even after being moved, so a moved F5 never reloads the page and Tab never moves focus.
   */
  const GUARDED_KEYS = PLAYER_ACTIONS.flatMap((action) => KEY_DEFAULTS[action] ?? []).filter((code) => /^(Tab|Backspace|F\d+)$/.test(code));
  window.addEventListener("keydown", (e) => {
    // Typing in the typing box (Android's keyboard sends "Unidentified" keys): the box's own, not
    // the game's, and not a sign that a keyboard is in use (the touch buttons stay).
    if (typeBar.owns(e.target)) return;
    if (e.target instanceof Node && noticeEl.contains(e.target)) return; // a message's buttons (a save that could not be read) take Enter and Space themselves
    input.keysDown.add(e.code);
    noteKey();
    // The Controls page waits for a key: this one is it (or Esc, which cancels).
    if (input.rebinding) {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (input.rebinding.column !== "keys") {
        if (e.code === MENU_KEY) endCapture("Unchanged.");
        return;
      }
      setDevice("keys");
      captureKey(e);
      return;
    }
    // Full screen: F11, or Alt+Enter. Wherever the keyboard is, and with the menu open or not.
    if (
      (e.code === FULLSCREEN_KEY && !e.ctrlKey && !e.altKey && !e.metaKey) ||
      (e.code === "Enter" && e.altKey && !e.ctrlKey && !e.metaKey)
    ) {
      e.preventDefault();
      if (!e.repeat) toggleFullscreen();
      return;
    }
    const bound = keyMap.action(e.code);
    if (nav.isOpen) {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const action = MENU_KEYS[e.code];
      if (action) {
        e.preventDefault();
        setDevice("keys");
        // Choosing and going back act once per press; moving repeats while the key is held.
        if (!e.repeat || action === "up" || action === "down" || action === "left" || action === "right") menuInput(action);
      } else if ((bound && PLAYER_ACTIONS.includes(bound)) || GUARDED_KEYS.includes(e.code)) {
        e.preventDefault(); // not while the menu is open
      }
      return;
    }
    // A game's map over the picture: its key or Esc closes it, and nothing else reaches the game.
    if (quickIsOpen()) {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      if (!e.repeat && (e.code === MENU_KEY || bound === "map")) closeQuick();
      return;
    }
    if (typing(e) || e.ctrlKey || e.altKey || e.metaKey) {
      if (!e.repeat && bound && CONSOLE_BUTTONS.includes(bound))
        log(`key ${e.code} NOT sent to the game: ${typing(e) ? "a text box has the keyboard" : "a modifier key is held"}`);
      return;
    }
    if (input.keysSwallowed.has(e.code)) {
      e.preventDefault(); // still held from the menu
      return;
    }
    // Keys typed where a game's menu session asks for them (when switched on): the digits and the
    // point (the key that types "." or "," on this keyboard) while the player has given them to
    // nothing, and Backspace and Enter whatever they are bound to. The session takes them only where its game asks for typing (`typed`, which a
    // session may leave out); a key it does not take is whatever it was.
    const typedKey =
      state.paused || !state.machine
        ? ""
        : /^(Digit|Numpad)[0-9]$/.test(e.code)
          ? bound || e.shiftKey
            ? ""
            : e.code.slice(-1)
          : e.code === "NumpadDecimal" || e.key === "." || e.key === ","
            ? bound
              ? ""
              : "."
            : e.shiftKey
              ? ""
              : e.code === "Backspace"
                ? "Backspace"
                : e.code === "Enter" || e.code === "NumpadEnter"
                  ? "Enter"
                  : "";
    if (typedKey) {
      const session = menuInputOn();
      if (session?.typed) {
        try {
          const taken = e.repeat ? typedHeld === e.code : session.typed(state.machine!, typedKey);
          for (const line of session.takeNotes()) say(line);
          if (!e.repeat) typedHeld = taken ? e.code : "";
          if (taken) {
            e.preventDefault();
            if (!e.repeat) log(`key ${e.code} -> typed in the game's menu`);
            return;
          }
        } catch (error) {
          state.menuSession = null; // a module's fault never stops the game
          log(`menu input removed: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    // The keys 1 to 9 in a game's own menus (GameModule.menuInput, when switched on), unless the
    // player has given the key to something else.
    if (!bound && !state.paused && state.machine && /^(Digit|Numpad)[1-9]$/.test(e.code)) {
      const session = menuInputOn();
      if (session) {
        try {
          const taken = e.repeat || session.key(state.machine, Number(e.code.slice(-1)));
          for (const line of session.takeNotes()) say(line);
          if (taken) {
            e.preventDefault();
            if (!e.repeat) log(`key ${e.code} -> the game's menu`);
            return;
          }
        } catch (error) {
          state.menuSession = null; // a module's fault never stops the game
          log(`menu input removed: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    const button = bound && CONSOLE_BUTTONS.includes(bound) ? bound : null;
    if (!e.repeat)
      log(
        `key ${e.code} -> ${button ?? (bound ? `player control (${bound})` : e.code === MENU_KEY ? "player control (menu)" : "not a game key")}`,
      );
    if (button) {
      const bit = buttonMask(button);
      input.held |= bit;
      if (!e.repeat) input.owedFrames.set(bit, MIN_PRESS_FRAMES);
      e.preventDefault();
    } else if (e.code === MENU_KEY) {
      e.preventDefault();
      setDevice("keys");
      if (!e.repeat) openMenu("main");
    } else if (bound === "fast") {
      // Hold to fast forward; with Shift it stays on until pressed again. On Steps: a press a
      // step up, Shift+the key straight back to normal.
      e.preventDefault();
      if (settings.fastButton === "steps") {
        if (e.repeat) stepHeld();
        else if (e.shiftKey) setStep(1);
        else stepDown();
      } else if (e.shiftKey) {
        if (!e.repeat) toggleFast();
      } else {
        fastForward.fastHeld = true;
        showBadge();
      }
    } else if (bound === "rewind") {
      // Hold to run time backwards; let go to play on from there (the main loop does it). On Steps
      // while sped up: a press is one step down instead, and that press never rewinds.
      e.preventDefault();
      if (rewindKeys.keyRewindStepped) {
        // the press that stepped down, still held
      } else if (!e.repeat && settings.fastButton === "steps" && fastForward.fastStep > 1) {
        rewindKeys.keyRewindStepped = true;
        setStep(prevStep(fastForward.fastStep));
      } else if (settings.rewind === "0") {
        if (!e.repeat) rewindIsOff();
      } else rewindKeys.rewindKey = true;
    } else if (bound === "pause") {
      e.preventDefault();
      if (!e.repeat) togglePause();
    } else if (bound === "companion") {
      e.preventDefault();
      if (!e.repeat) toggleCompanion();
    } else if (bound === "panelPrev" || bound === "panelNext") {
      e.preventDefault();
      if (!e.repeat) stepPanels(bound === "panelNext" ? 1 : -1);
    } else if (bound === "map") {
      e.preventDefault();
      if (!e.repeat) openQuick();
    } else if (bound === "save") {
      e.preventDefault();
      if (!e.repeat) void saveState(settings.slot);
    } else if (bound === "load") {
      e.preventDefault();
      if (!e.repeat) void quickLoad();
    } else if (!bound && e.code === SLOT_KEY) {
      // The next state slot (Shift: the previous), while the player has given F7 to nothing.
      e.preventDefault();
      void stepStateSlot(e.shiftKey ? -1 : 1);
    } else if (!bound && e.code === MARK_KEY) {
      // The test report's mark (report.ts), while the player has given F6 to nothing.
      e.preventDefault();
      if (!e.repeat) markNow();
    } else if (GUARDED_KEYS.includes(e.code)) {
      e.preventDefault(); // moved to another key: still not the browser's
    }
  });
  window.addEventListener("keyup", (e) => {
    input.keysDown.delete(e.code);
    input.keysSwallowed.delete(e.code);
    const bound = keyMap.action(e.code);
    if (bound && CONSOLE_BUTTONS.includes(bound)) {
      input.held &= ~buttonMask(bound);
      if (!typing(e)) e.preventDefault();
    } else if (bound === "fast") {
      fastForward.fastHeld = false;
      if (settings.fastButton === "steps") stepUp();
      showBadge();
    } else if (bound === "rewind") {
      rewindKeys.rewindKey = false;
      rewindKeys.keyRewindStepped = false;
    }
  });
  window.addEventListener("blur", () => {
    input.held = 0;
    releaseTouch();
    fastForward.fastHeld = false;
    rewindKeys.rewindKey = false;
    rewindKeys.keyRewindStepped = false;
    input.keysDown.clear();
    input.keysSwallowed.clear();
    showBadge();
    log("window lost focus: keys will not reach the game until it is clicked");
  });
}
