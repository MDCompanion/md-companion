// How fast the game runs in the player: the choices on the menu's Speed page, how many frames
// to run for the time that has passed, and when sound can play. (When the opening before the
// title screen is over is for the game module to say: GameModule.titleReady.) Plain logic, nothing here
// touches the page; tested in Node (test/player-ui.test.ts).

import type { MenuChoice } from "./menu.ts";

/**
 * Fast forward (Tab, Shift+Tab, the right shoulder), in times the console's speed. The default
 * is 8x, not the first choice: the list reads best from slow to fast.
 */
export const FAST_SPEEDS: MenuChoice[] = [2, 4, 8, 16].map((n) => ({ value: String(n), label: `${n}x` }));
export const FAST_DEFAULT = "8";

/**
 * What the fast-forward button does: Hold runs fast while it is held (the default); Steps raises
 * the speed a step with each press (FAST_STEPS), and a long press goes back to
 * normal. A game module may make Steps its default (GameModule.speedSteps).
 */
export const FAST_BUTTON: MenuChoice[] = [
  { value: "hold", label: "Hold" },
  { value: "steps", label: "Steps" },
];
/** The speeds a press steps through with the button on Steps; after the last, normal again. */
export const FAST_STEPS = [1, 2, 4, 8, 16];
/** A press held this long (ms) with the button on Steps goes back to normal speed. */
export const STEP_LONG_PRESS_MS = 600;

/** The speed after one more press on Steps: the next step up, and after the fastest, normal. */
export function nextStep(speed: number): number {
  const i = FAST_STEPS.indexOf(speed);
  return i < 0 || i === FAST_STEPS.length - 1 ? 1 : FAST_STEPS[i + 1];
}

/** The speed after one press of the rewind button on Steps while sped up: the next step down, then normal. */
export function prevStep(speed: number): number {
  const i = FAST_STEPS.indexOf(speed);
  return i <= 0 ? 1 : FAST_STEPS[i - 1];
}

/**
 * The speed the badge shows: the one asked for, and, when the device ran well short of it over
 * the last second (less than 85%), the speed it reached, so a phone that cannot keep up at 16x
 * says so instead of claiming 16x. `reached` is in times the console's speed; NaN when unknown.
 */
export function speedLabel(asked: number, reached: number): string {
  if (!(reached > 0) || reached >= asked * 0.85) return `${asked}x`;
  return `${asked}x (this device keeps up at ${Math.max(1, Math.round(reached))}x)`;
}

/** A steady speed for ordinary play, as a fraction of the console's. */
export const GAME_SPEEDS: MenuChoice[] = [0.5, 0.75, 1, 1.25, 1.5, 2].map((n) => ({ value: String(n), label: `${Math.round(n * 100)}%` }));
export const GAME_DEFAULT = "1";

/** How fast the simulated 68000 runs against the rest of the console (Genesis.cpuSpeed). */
export const CPU_SPEEDS: MenuChoice[] = [1, 1.5, 2].map((n) => ({ value: String(n), label: `${Math.round(n * 100)}%` }));
export const CPU_DEFAULT = "1";

/** The speed to run at now: fast forward when it is on, else the steady game speed. */
export function currentSpeed(fastOn: boolean, fastSpeed: number, gameSpeed: number): number {
  return fastOn ? fastSpeed : gameSpeed;
}

/**
 * Sound plays only at the console's own speed. Faster or slower, the game makes more or fewer
 * samples than the speakers play in the same time; played as they come they would pile up or
 * run out (crackle and a growing delay), and stretched to fit they would change pitch, which is
 * worse to listen to than nothing. So at any other speed the samples are made and thrown away.
 */
export function soundPlays(speed: number): boolean {
  return speed === 1;
}

/** At most this many frames' worth of real time is run in one go, per unit of speed. */
const MAX_FRAMES_PER_TICK = 4;

/**
 * Turns real time into frames to run. Time owed carries over between calls, so 75% runs three
 * frames for every four the display shows. When the page falls far behind (a hidden tab, a slow
 * machine at 16x) the debt is dropped instead of being caught up in a burst.
 */
export class FramePacer {
  owed = 0;

  /** Frames to run now, after `elapsedMs` of real time at `speed` times the console's rate. */
  due(elapsedMs: number, speed: number, frameMs: number): number {
    this.owed += (elapsedMs * speed) / frameMs;
    const limit = Math.max(1, Math.ceil(MAX_FRAMES_PER_TICK * speed));
    const run = Math.min(Math.floor(this.owed), limit);
    this.owed -= run;
    if (this.owed > limit) this.owed = 0;
    return run;
  }

  reset(): void {
    this.owed = 0;
  }
}

/** Skipping the opening is given up after this many frames (about 33 seconds of game time) if the title never comes. */
export const OPENING_GIVE_UP_FRAMES = 2000;
