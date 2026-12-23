// The buttons the game is given each frame (keys, controller, touch, and taps held long enough to
// be seen), and the line under the picture that says what it is being told, with a warning when
// keys cannot reach it.

import type { GameModule } from "../machine/src/game.ts";
import { buttonMask } from "../machine/src/genesis.ts";
import type { AutosaveClock, InputState, LoopState, PlayerState } from "./state.ts";

export interface ButtonParts {
  game: GameModule;
  state: PlayerState;
  input: InputState;
  clock: AutosaveClock;
  loop: LoopState;
  settings: Record<string, string>;
  /** The console buttons that answer the game's title screen, as bits. */
  titleBits: number;
  /** What the touch buttons hold (touch.ts). */
  touchMask: () => number;
  statusEl: HTMLElement;
  inputEl: HTMLElement;
  inputWarnEl: HTMLElement;
  infoEl: HTMLElement;
}

export function gameButtons({
  game,
  state,
  input,
  clock,
  loop,
  settings,
  titleBits,
  touchMask,
  statusEl,
  inputEl,
  inputWarnEl,
  infoEl,
}: ButtonParts) {
  // What the game is being told right now, and a warning when keys cannot reach it. The warning
  // is always shown; the rest only when asked for (Advanced > Input display, Frame rate).
  const BUTTON_NAMES = ["Up", "Down", "Left", "Right", "A", "B", "C", "Start"];
  let shownInput = "";
  const showInput = (mask: number) => {
    const names = BUTTON_NAMES.filter((n) => mask & buttonMask(n));
    const text =
      settings.input === "on"
        ? `Input: ${names.length ? names.join(" ") : "none"}${input.padName ? ` · controller: ${input.padName}` : ""}`
        : "";
    const a = document.activeElement as HTMLElement | null;
    const typingNow = !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable);
    const warn = typingNow
      ? "Typing in a text box. Click the game to play."
      : !document.hasFocus()
        ? "This window is not in front: click the game."
        : "";
    if (text + warn === shownInput) return;
    shownInput = text + warn;
    inputEl.textContent = text;
    inputWarnEl.textContent = warn;
    showInfo();
  };
  const showInfo = () => {
    statusEl.hidden = settings.fps !== "on";
    infoEl.hidden = settings.input !== "on" && settings.fps !== "on" && inputWarnEl.textContent === "";
  };

  /** Writes the input line again (a setting that shows it was changed). */
  const refreshInputLine = () => {
    shownInput = "\u0000"; // so the line is written again
    showInput(input.held | input.padMask | touchMask());
    showInfo();
  };
  /** Buttons to show the game this frame: those down now, and taps not yet shown long enough. */
  const buttonsForFrame = (): number => {
    let mask = input.held | input.padMask | touchMask();
    for (const [bit, left] of input.owedFrames) {
      mask |= bit;
      if (left <= 1) input.owedFrames.delete(bit);
      else input.owedFrames.set(bit, left - 1);
    }
    if (mask) clock.touched = true;
    // A game whose screens want another button than the one players expect says so itself.
    if (game.mapButtons && state.machine) mask = game.mapButtons(state.machine, mask);
    // Once the title screen has been answered its hint has done its job.
    if (loop.titleReady && mask & titleBits) loop.titleAnswered = true;
    showInput(mask);
    return mask;
  };
  return { showInfo, refreshInputLine, buttonsForFrame };
}
