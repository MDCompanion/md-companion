// The controller, read once per display frame whether or not the game is running, because it
// also works the menu: what it holds for the game, the player's own buttons (fast forward,
// rewind, quick save and load, the map), the View/Back chords, and the Controls page's waiting.

import type { GameModule } from "../machine/src/game.ts";
import { buttonMask } from "../machine/src/genesis.ts";
import {
  CONSOLE_BUTTONS,
  PAD_BACK,
  PAD_GUIDE,
  PAD_MARK,
  PAD_SLOT_NEXT,
  PAD_SLOT_PREV,
  PAD_START,
  PAD_STATE_LOAD,
  PAD_STATE_SAVE,
  STICK_THRESHOLD,
  SystemButtons,
  padActions,
  padButtons,
  padCapture,
  padHeld,
  padNav,
} from "./controls.ts";
import type { NavAction, NavRepeater } from "./controls.ts";
import type { Keymap } from "./keymap.ts";
import type { MenuNav } from "./menu.ts";
import { padLabel } from "./session.ts";
import { prevStep } from "./speed.ts";
import type { InputState, RewindKeys, SpeedState } from "./state.ts";

/** Observe the stick even in menus so a held direction cannot fire on closing one. */
export class RightStick {
  private held = new Set<number>();

  flick(pad: Pick<Gamepad, "axes" | "index">, actions: GameModule["rightStick"]): number {
    if (!actions) return 0;
    const x = pad.axes[2] ?? 0;
    const y = pad.axes[3] ?? 0;
    const distance = Math.max(Math.abs(x), Math.abs(y));
    if (distance < 0.25) this.held.delete(pad.index);
    if (distance <= STICK_THRESHOLD || this.held.has(pad.index)) return 0;
    this.held.add(pad.index);
    const button = Math.abs(x) >= Math.abs(y) ? (x < 0 ? actions.left : actions.right) : y < 0 ? actions.up : actions.down;
    return button ? buttonMask(button) : 0;
  }
}

export interface PadParts {
  rightStick?: GameModule["rightStick"];
  input: InputState;
  fastForward: SpeedState;
  rewindKeys: RewindKeys;
  settings: Record<string, string>;
  padMap: Keymap;
  nav: MenuNav;
  /** Turns held menu directions into steps (shared with the menu, which resets it on opening). */
  repeater: NavRepeater;
  // the menu and the Controls page
  setDevice: (now: "keys" | "pad" | "pointer") => void;
  openMenu: (page: string) => void;
  closeMenu: () => void;
  menuInput: (action: NavAction) => void;
  endCapture: (note: string) => void;
  capturePad: (code: string) => void;
  // a game's map over the picture
  quickIsOpen: () => boolean;
  closeQuick: () => void;
  toggleQuick: () => void;
  // the player's own functions
  togglePause: () => void;
  markNow: () => void;
  saveState: (slot: string) => Promise<boolean>;
  quickLoad: () => Promise<boolean>;
  stepStateSlot: (step: number) => Promise<void>;
  toggleCompanion: () => void;
  stepPanels: (delta: number) => void;
  stepDown: () => void;
  stepHeld: () => void;
  stepUp: () => void;
  setStep: (speed: number) => void;
  rewindIsOff: () => void;
}

/**
 * L2 and R2 step the second screen's panel when one is let go, unless the other was down at any time
 * while it was held: both together open the layer over the game (overlayer.ts OVER_PAD), however many
 * frames apart they went down.
 */
export class PanelTriggers {
  private chord = false;
  private prev = false;
  private next = false;
  /** The steps (-1 left, +1 right) to make this frame, given the actions held; `allow` false (a swallowed pad) makes none. */
  update(acts: ReadonlySet<string>, allow = true): number[] {
    const prev = acts.has("panelPrev");
    const next = acts.has("panelNext");
    if (prev && next) this.chord = true;
    const steps = [];
    if (allow && !this.chord) {
      if (this.prev && !prev) steps.push(-1);
      if (this.next && !next) steps.push(1);
    }
    if (!prev && !next) this.chord = false;
    this.prev = prev;
    this.next = next;
    return steps;
  }
}

export function padInput(parts: PadParts) {
  const {
    input,
    fastForward,
    rewindKeys,
    settings,
    padMap,
    nav,
    repeater,
    setDevice,
    openMenu,
    closeMenu,
    menuInput,
    endCapture,
    capturePad,
  } = parts;
  const { quickIsOpen, closeQuick, toggleQuick, togglePause, markNow, saveState, quickLoad, stepStateSlot, toggleCompanion, stepPanels } =
    parts;
  const { stepDown, stepHeld, stepUp, setStep, rewindIsOff } = parts;
  const system = new SystemButtons();
  /** The player's own functions a controller held at the last look (quick save, quick load and the companion act once per press). */
  let padActsWas = new Set<string>();
  /** The Menu and Pause buttons (other than View/Back, which acts when let go) held at the last look: each acts once per press. */
  let padPressWas = new Set<string>();
  const stick = new RightStick();
  const triggers = new PanelTriggers();
  const pollPads = (now: number) => {
    let mask = 0;
    let flick = 0;
    let fast = false;
    let rewind = false;
    let back = false;
    let start = false;
    let guide = false;
    let markButton = false;
    const chords = { save: false, load: false, prev: false, next: false };
    let navBits = 0;
    let name = "";
    const acts = new Set<string>();
    const press = new Set<string>();
    const raw = new Set<string>();
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad) continue;
      name = padLabel(pad);
      flick |= stick.flick(pad, parts.rightStick);
      const b = (i: number) => !!pad.buttons[i] && pad.buttons[i].pressed;
      // The console's buttons and the player's own, as mapped (Controls page; by default the
      // right shoulder fast forwards and the left rewinds).
      const names = padButtons(pad, padMap);
      if (names.length) mask |= buttonMask(names);
      for (const action of padActions(pad, padMap)) acts.add(action);
      for (const action of ["menu", "pause"])
        if (padMap.codes(action).some((c) => c !== String(PAD_BACK) && b(Number(c)))) press.add(action);
      if (b(PAD_BACK)) back = true;
      if (b(PAD_START)) start = true;
      if (b(PAD_GUIDE)) guide = true;
      if (b(PAD_MARK)) markButton = true;
      // With View/Back held: save, load and the state slot (SystemButtons).
      if (b(PAD_STATE_SAVE)) chords.save = true;
      if (b(PAD_STATE_LOAD)) chords.load = true;
      if (b(PAD_SLOT_PREV)) chords.prev = true;
      if (b(PAD_SLOT_NEXT)) chords.next = true;
      navBits |= padNav(pad);
      for (const code of padHeld(pad)) raw.add(code);
    }
    fast = acts.has("fast");
    rewind = acts.has("rewind");
    input.padRaw = raw;
    input.padName = name;
    input.padNavBits = navBits;
    const sys = system.update(back, start, guide, markButton && settings.markbutton === "on", chords);
    // What the Menu and Pause buttons ask for: View/Back when it is let go, any other button when pressed.
    const backIs = (action: string) => padMap.codes(action).includes(String(PAD_BACK));
    const asked = (action: string) => (sys.tap && backIs(action)) || (press.has(action) && !padPressWas.has(action));
    const wantMenu = sys.menu || asked("menu");
    const wantPause = asked("pause");
    padPressWas = press;
    // The Controls page waiting for a key or button: the menu does not move meanwhile.
    if (input.rebinding) {
      input.padMask = 0;
      fastForward.padFast = false;
      rewindKeys.padRewind = false;
      if (now > input.rebinding.until) endCapture("Nothing was pressed: unchanged.");
      else {
        const got = padCapture([...raw], input.captureDown);
        if (got.kind === "cancel") {
          setDevice("pad");
          endCapture("Unchanged.");
        } else if (got.kind === "press" && input.rebinding.column === "pad") {
          setDevice("pad");
          capturePad(got.code);
        }
      }
      input.captureDown = raw;
      if (!input.rebinding) repeater.reset(navBits); // the button just pressed does not also work the menu
      return;
    }
    // A game's map over the picture: Back, the menu's buttons or the map's own button close it.
    if (quickIsOpen() && !nav.isOpen) {
      input.padMask = 0;
      fastForward.padFast = false;
      rewindKeys.padRewind = false;
      if (wantMenu || wantPause || (acts.has("map") && !padActsWas.has("map"))) {
        setDevice("pad");
        closeQuick();
      }
      padActsWas = acts;
      input.padSwallow = true;
      return;
    }
    if (nav.isOpen) {
      input.padMask = 0;
      fastForward.padFast = false;
      rewindKeys.padRewind = false;
      // Inside the menu a Menu button that is a face button would also be a choice: only View/Back and the fixed ways close it.
      if (sys.menu || (sys.tap && backIs("menu"))) {
        setDevice("pad");
        closeMenu();
        return;
      }
      for (const action of repeater.update(navBits, now)) {
        setDevice("pad");
        menuInput(action);
      }
      return;
    }
    if (wantMenu) {
      setDevice("pad");
      openMenu("main");
      repeater.reset(navBits); // the press that opened the menu does not also work it
      return;
    }
    if (wantPause) {
      setDevice("pad");
      togglePause();
    }
    if (system.marked) markNow();
    if (sys.state === "save") void saveState(settings.slot);
    else if (sys.state === "load") void quickLoad();
    else if (sys.state === "prev" || sys.state === "next") void stepStateSlot(sys.state === "prev" ? -1 : 1);
    // While View/Back is down, its partners for the states (the shoulders, left and right on the
    // D-pad) are kept from the game and from fast forward and rewind.
    if (back) {
      const partners = [
        PAD_STATE_SAVE,
        PAD_STATE_LOAD,
        PAD_SLOT_PREV,
        PAD_SLOT_NEXT,
        ...(settings.markbutton === "on" ? [PAD_MARK] : []),
      ].map(String);
      mask &= ~buttonMask(CONSOLE_BUTTONS.filter((b) => padMap.codes(b).some((c) => partners.includes(c))));
      for (const action of [...acts]) if (padMap.codes(action).some((c) => partners.includes(c))) acts.delete(action);
      fast = acts.has("fast");
      rewind = acts.has("rewind");
    }
    if (flick && !input.padSwallow) input.owedFrames.set(flick, 2);
    if (input.padSwallow) {
      if (mask === 0 && acts.size === 0) input.padSwallow = false;
      mask = 0;
      fast = false;
      rewind = false;
      acts.clear();
    }
    // While View/Back is down the button marked Start is kept from the game (it may be the
    // menu's other half), whatever console button it has been given.
    if (sys.hideStart) mask &= ~buttonMask(CONSOLE_BUTTONS.filter((b) => padMap.codes(b).includes(String(PAD_START))));
    // Quick save, quick load and the companion, when given a button: once per press.
    for (const action of acts) {
      if (padActsWas.has(action)) continue;
      if (action === "save") void saveState(settings.slot);
      else if (action === "load") void quickLoad();
      else if (action === "companion") toggleCompanion();
      else if (action === "map") toggleQuick();
    }
    for (const delta of triggers.update(acts, !input.padSwallow)) stepPanels(delta);
    padActsWas = acts;
    input.padMask = mask;
    if (settings.fastButton === "steps") {
      // Steps: each press raises the speed a step (after 16x, normal); a long press, normal at once.
      if (fast && !fastForward.padFast) stepDown();
      else if (fast) stepHeld();
      else if (fastForward.padFast) stepUp();
    } else if (!fastForward.padFast || !fast) fastForward.stepPressAt = 0;
    fastForward.padFast = fast;
    if (!rewind) rewindKeys.padRewindStepped = false;
    else if (!rewindKeys.padRewind && !rewindKeys.padRewindStepped && settings.fastButton === "steps" && fastForward.fastStep > 1) {
      // Steps: the rewind button while sped up is one step down (16x, 8x, 4x, 2x, normal).
      rewindKeys.padRewindStepped = true;
      setStep(prevStep(fastForward.fastStep));
    }
    if (rewindKeys.padRewindStepped) rewind = false;
    if (rewind && !rewindKeys.padRewind && settings.rewind === "0") rewindIsOff();
    rewindKeys.padRewind = rewind;
  };
  return pollPads;
}
