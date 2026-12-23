// Pause, fast forward and the speed steps, and the badge in the corner of the picture that says
// which of them is on.

import { nextStep, speedLabel, STEP_LONG_PRESS_MS } from "./speed.ts";
import { controllerFirst } from "./touch.ts";
import type { InputState, PlayerState, SpeedState } from "./state.ts";

export interface SpeedParts {
  state: PlayerState;
  fastForward: SpeedState;
  input: InputState;
  settings: Record<string, string>;
  badgeEl: HTMLElement;
  /** The key that does a player action, as the badge names it. */
  keyOf: (action: string) => string;
  /** The controller button that does a player action, as the badge names it, or "" when it has none. */
  padOf: (action: string) => string;
  log: (text: string) => void;
  /** The companion asks for fast forward (its own reasons). */
  companionFast: () => boolean;
  /** What the badge says while rewinding (rewindcontrol.ts). */
  rewindText: () => string;
  finishRewind: () => void;
}

/**
 * What the badge says while paused: how to resume with the device last used. A
 * handheld (`handheld`) is never told a key. While the panels hold the pause
 * (`panels`), B or Esc goes back through them (a list inside a panel first, then the panels close),
 * so the badge says that, short enough to sit beside the panels. `touch`: a tap on the game can
 * resume; without it a controller with no pause button is told nothing it cannot do.
 */
export function pausedText(
  device: "keys" | "pad" | "pointer",
  key: string,
  pad: string,
  handheld = false,
  panels = false,
  touch = true,
): string {
  const usesPad = handheld || device === "pad";
  if (panels) {
    if (usesPad) return "Paused · B goes back";
    if (device === "keys") return "Paused · Esc goes back";
    return "Paused";
  }
  if (device === "keys" && !handheld) return `Paused · ${key} to resume`;
  if (usesPad && pad) return `Paused · ${pad} to resume`;
  return touch || !usesPad ? "Paused · Tap to resume" : "Paused";
}

export function speedControl({
  state,
  fastForward,
  input,
  settings,
  badgeEl,
  keyOf,
  padOf,
  log,
  companionFast,
  rewindText,
  finishRewind,
}: SpeedParts) {
  /** Paused, or running fast: said in the corner of the picture, for as long as it is so. */
  let shownBadge = "";
  const showBadge = () => {
    const fast = heldFast() || fastForward.fastToggle || companionFast();
    const text = state.superseded
      ? ""
      : state.paused
        ? pausedText(input.device, keyOf("pause"), padOf("pause"), controllerFirst(), pausedFor === "panels", navigator.maxTouchPoints > 0)
        : state.rewinding
          ? `◀◀ Rewind ${rewindText()}`
          : state.skippingOpening
            ? "▶▶ Skipping the opening"
            : fast
              ? `▶▶ Fast forward ${speedLabel(Number(settings.fastSpeed), fastForward.reachedSpeed)}`
              : fastForward.fastStep > 1
                ? `▶▶ Speed ${speedLabel(fastForward.fastStep, fastForward.reachedSpeed)}`
                : "";
    if (text === shownBadge) return;
    shownBadge = text;
    badgeEl.textContent = text;
    badgeEl.hidden = text === "";
  };
  /** Who holds the pause: "panels" while the panel layer paused the game, else "". */
  let pausedFor = "";
  const togglePause = (by = "") => {
    if (state.superseded) return;
    if (state.rewinding) finishRewind();
    state.paused = !state.paused;
    pausedFor = state.paused ? by : "";
    log(state.paused ? "paused" : "resumed");
    showBadge();
  };
  const toggleFast = () => {
    fastForward.fastToggle = !fastForward.fastToggle;
    fastForward.reachedSpeed = NaN;
    showBadge();
  };
  /** Fast forward held on the key or the button (Hold), unless "Slow down on danger" stopped it until it is let go. */
  function heldFast(): boolean {
    if (settings.fastButton === "steps") return false;
    if (!fastForward.fastHeld && !fastForward.padFast) fastForward.heldStopped = false;
    return (fastForward.fastHeld || fastForward.padFast) && !fastForward.heldStopped;
  }
  /** The speed on Steps (FAST_STEPS); 1 is normal. */
  function setStep(speed: number): void {
    if (speed === fastForward.fastStep) return;
    fastForward.fastStep = speed;
    fastForward.reachedSpeed = NaN;
    log(`speed step: ${speed}x`);
    showBadge();
  }
  /** On Steps: the button went down (the step is made when it comes up, unless it was a long press). */
  function stepDown(): void {
    fastForward.stepPressAt = performance.now();
  }
  /** On Steps: the button still down; held long enough, normal speed at once. */
  function stepHeld(): void {
    if (fastForward.stepPressAt > 0 && performance.now() - fastForward.stepPressAt >= STEP_LONG_PRESS_MS) {
      fastForward.stepPressAt = -1;
      setStep(1);
    }
  }
  /** On Steps: the button came up: a short press is one step up. */
  function stepUp(): void {
    if (fastForward.stepPressAt > 0) setStep(nextStep(fastForward.fastStep));
    fastForward.stepPressAt = 0;
  }
  return {
    showBadge,
    /** Says the badge again even if its text has not changed (the speed reached was measured anew). */
    refreshBadge: () => {
      shownBadge = "\u0000";
      showBadge();
    },
    togglePause,
    toggleFast,
    heldFast,
    setStep,
    stepDown,
    stepHeld,
    stepUp,
  };
}
