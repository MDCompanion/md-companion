// Typing an amount on the keyboard where the game asks for one with its own digit-by-digit entry
// (the starport's Trade Depot), as plain logic: what the typed text means, which press takes the
// game's amount nearer to it, and a typist that gives the game those presses one at a time,
// watching the game after each. The sibling of typist.ts, which does the same for names.
//
// The game is never written to. The typed number becomes the presses a player would make: Left
// and Right to a place, Up and Down to step it, and A to accept, once the game's own amount reads
// exactly what was typed. After each press the typist checks the game's variables: the place or
// the amount must have changed exactly as the game's code changes them for that press, and
// nothing else may change. If anything else happens (the entry goes away, the most allowed
// changes, the amount moves by itself, the game does not answer in time) the typist drops the
// typing and presses nothing more: a wrong press is worse than no press. When the game cannot
// reach what was typed (above the most it allows, or a tenth on goods counted whole) the typist
// goes as near as the game lets it and does not accept by itself.
//
// Where the keys come from is not this file's business: menuinput.ts (MenuSession.typed) calls `type`,
// `backspace` and `accept`. How the entry works and how it is recognised is in amounts.ts. Nothing here
// touches the page or the machine, so it is tested in Node (test/amounts.test.ts).

import { PLACE_STEP, showAmount } from "./amounts.ts";
import type { AmountEntry } from "./amounts.ts";

/** The amount in tenths that a typed text means ("12" is 12.0, so 120; "12.5" is 125; ".5" is 5), or null when it means none yet ("" or "."). */
export function typedTenths(text: string): number | null {
  const found = /^(\d{0,3})(?:\.(\d?))?$/.exec(text);
  if (!found || (found[1] === "" && !found[2])) return null;
  return Number(found[1] || "0") * 10 + Number(found[2] || "0");
}

/** The typed text with `ch` (a digit or ".") added, or null when the result would not be an amount the game can show. */
export function addTyped(text: string, ch: string): string | null {
  if (ch === ".") return text.includes(".") ? null : text + ".";
  if (!/^\d$/.test(ch)) return null;
  const next = text + ch;
  return /^\d{0,3}(?:\.\d?)?$/.test(next) ? next : null;
}

/** The amount and the place, as the game keeps them. */
export interface AmountState {
  amount: number;
  place: number;
}

/**
 * What one new press does to the entry, exactly as the game's code does it: Right and Left move
 * the place one step among `places` (the decimal point is skipped; no wrap at the ends), Up and
 * Down add or take the place's step, and the result is clamped to 0 and to `max`.
 */
export function pressEffect(state: AmountState, button: string, max: number, places: readonly number[]): AmountState {
  const i = places.indexOf(state.place);
  if (button === "Right") return { amount: state.amount, place: places[Math.min(places.length - 1, i + 1)] };
  if (button === "Left") return { amount: state.amount, place: places[Math.max(0, i - 1)] };
  const step = PLACE_STEP[state.place];
  if (button === "Up") return { amount: Math.min(max, state.amount + step), place: state.place };
  if (button === "Down") return { amount: Math.max(0, state.amount - step), place: state.place };
  return state;
}

/**
 * The next press that takes the amount nearer to `goal` (0 to `max`), or null when it is there,
 * or when the game cannot reach it (then `why` says so). Steps that land exactly are used first,
 * the biggest place first. When the difference is smaller than the smallest step the places
 * allow (goods counted whole: the ones cannot be set), the amount goes to 0 or to the most
 * first, by clamping, if the goal is a whole number of steps from there.
 */
export function planPress(
  state: AmountState,
  goal: number,
  max: number,
  places: readonly number[],
): { button: string } | { button: null; why: string } {
  const { amount } = state;
  if (amount === goal) return { button: null, why: "" };
  const smallest = Math.min(...places.map((p) => PLACE_STEP[p]));
  const toPlace = (place: number, dir: "Up" | "Down") => ({
    button: place === state.place ? dir : places.indexOf(place) > places.indexOf(state.place) ? "Right" : "Left",
  });
  if ((goal - amount) % smallest !== 0) {
    // Every exact step keeps the difference; only the ends can change it. Down (or Up) at the
    // thousands goes there in at most ten presses, each one moving the amount the same way.
    if (goal === max || ((max - goal) % smallest === 0 && goal % smallest !== 0)) return toPlace(places[0], "Up");
    if (goal % smallest === 0) return toPlace(places[0], "Down");
    return { button: null, why: `the game cannot set exactly ${showAmount(goal)} here` };
  }
  const byStep = [...places].sort((a, b) => PLACE_STEP[b] - PLACE_STEP[a]);
  for (const place of byStep) {
    const step = PLACE_STEP[place];
    if (amount - goal >= step) return toPlace(place, "Down");
    if (goal - amount >= step) return toPlace(place, "Up");
  }
  return { button: null, why: `the game cannot set exactly ${showAmount(goal)} here` };
}

const BITS: Record<string, number> = { Up: 1, Down: 2, Left: 4, Right: 8, B: 16, C: 32, A: 64 };
/** The buttons the entry acts on (Start it ignores). */
const ENTRY_BUTTONS = 0x7f;

/** What the typist is shown of the game before each frame. */
export interface AmountView {
  /** The amount entry the game is waiting in, if we are sure of one (AmountEntries.read). */
  entry: AmountEntry | null;
  /** The buttons the game saw held when it last read the controller ($FF8332). */
  seen: number;
}

/** Longest waits, in frames of the game. Past any of them the typist gives up. The game reads the controller every frame here. */
export const AMOUNT_LIMITS = {
  /** for the game to see a held button and act on it */
  press: 20,
  /** for the game to see that the buttons are up, before the next press */
  clear: 20,
  /** frames in a row in which the entry cannot be read */
  blind: 12,
  /** for the entry to close after accepting */
  close: 40,
};
/** Frames the entry must stay away after accepting before that counts as having worked. */
const CLOSED_FRAMES = 6;

/** What the note over the picture shows. */
export interface AmountStatus {
  /** What has been typed, as typed. */
  typed: string;
  /** What it means, in tenths, or null ("" or "."). */
  target: number | null;
  /** The game's own amount, as last read, in tenths (null before the first reading). */
  shows: number | null;
  /** The most the game allows here, as last read. */
  max: number | null;
  /** "going": presses still to give; "there": the game shows the typed amount; "over": the typed amount is above the most, the game is at the most; "cannot": the game cannot set it; "accepting": accept pressed, waiting for the entry to close. */
  state: "going" | "there" | "over" | "cannot" | "accepting" | "";
}

export class AmountTypist {
  /** Why the last piece of work ended early ("" when it ran to its end, or nothing ran). */
  lastStop = "";
  /** Told why the typist gave up by itself (not when it was cancelled), and of keys it refused. */
  onNote: ((text: string) => void) | null = null;
  private typed = "";
  private entryId = "";
  private accepting = false;
  /** The press given and not yet seen to act; expect is null for accept, which closes the entry. */
  private step: { button: string; expect: AmountState | null; frames: number } | null = null;
  /** Frames waited for the game to see the buttons up before the next press. */
  private releaseFrames = 0;
  private last: { amount: number; place: number; max: number } | null = null;
  private heldSince = 0;
  private blind = 0;
  private closing = -1;
  private stuck = "";

  /** True while anything is typed: the typist then owns the entry until it is done or dropped. */
  get busy(): boolean {
    return this.typed !== "" || this.closing >= 0;
  }

  /** Drops the typing: nothing more is pressed. The game's amount stays where it is. */
  cancel(why = "cancelled"): void {
    if (this.busy) this.lastStop = why;
    this.reset();
  }

  /** Adds a digit or the point to what is typed for `entry`. False (and a note) when it would not make an amount the game can show. */
  type(entry: AmountEntry, ch: string): boolean {
    this.begin(entry);
    if (this.accepting || this.closing >= 0) {
      this.onNote?.("Accepting: wait a moment.");
      return false;
    }
    const next = addTyped(this.typed, ch);
    if (next === null) {
      this.onNote?.(ch === "." ? "There is only one decimal place." : "The game shows 999.9 at most.");
      return false;
    }
    this.typed = next;
    this.stuck = "";
    return true;
  }

  /** Takes back the last character typed. With nothing left, the typing ends and the game's amount stays as it is. */
  backspace(entry: AmountEntry): boolean {
    this.begin(entry);
    if (!this.typed || this.accepting || this.closing >= 0) return false;
    this.typed = this.typed.slice(0, -1);
    this.stuck = "";
    if (!this.typed) this.cancel("");
    return true;
  }

  /**
   * Accepts (the game's A) once the game's own amount reads exactly what was typed. False when
   * nothing is typed. Above the most the game allows, or where it cannot set the amount, it
   * refuses with a note and the game stays where it is.
   */
  accept(entry: AmountEntry): boolean {
    this.begin(entry);
    if (!this.typed) return false;
    const target = typedTenths(this.typed);
    if (target === null) {
      this.onNote?.("Type a number first.");
      return true;
    }
    const max = this.last ? this.last.max : entry.max;
    if (target > max) {
      this.onNote?.(`The most here is ${showAmount(max)}.`);
      return true;
    }
    if (this.stuck) {
      this.onNote?.(`Not accepted: ${this.stuck}.`);
      return true;
    }
    this.accepting = true;
    return true;
  }

  /** What the note over the picture shows. */
  status(): AmountStatus {
    const target = typedTenths(this.typed);
    const shows = this.last ? this.last.amount : null;
    const max = this.last ? this.last.max : null;
    let state: AmountStatus["state"] = "";
    if (this.closing >= 0 || (this.accepting && this.step && this.step.button === "A")) state = "accepting";
    else if (target !== null && max !== null) {
      if (this.stuck) state = "cannot";
      else if (target > max) state = shows === max ? "over" : "going";
      else state = shows === target ? "there" : "going";
    }
    return { typed: this.typed, target, shows, max, state };
  }

  private begin(entry: AmountEntry): void {
    if (this.busy && this.entryId !== entry.id) this.cancel("another amount entry");
    if (!this.busy) {
      this.lastStop = "";
      this.entryId = entry.id;
      this.last = null;
      this.blind = 0;
    }
  }

  private reset(): void {
    this.typed = "";
    this.accepting = false;
    this.step = null;
    this.releaseFrames = 0;
    this.last = null;
    this.heldSince = 0;
    this.blind = 0;
    this.closing = -1;
    this.stuck = "";
  }

  /** Gives up by itself: says why, and drops the typing. */
  private stop(why: string): number {
    this.lastStop = why;
    this.reset();
    this.onNote?.(`Typing stopped: ${why}.`);
    return 0;
  }

  /** The buttons to hold for the frame about to run. Call once before every frame of the game while busy. */
  frame(view: AmountView): number {
    const out = this.busy ? this.next(view) : 0;
    this.heldSince |= out;
    return out;
  }

  private next(view: AmountView): number {
    const e = view.entry && view.entry.id === this.entryId ? view.entry : null;
    // After accepting: the entry must go away and stay away.
    if (this.closing >= 0) {
      this.closing++;
      if (e) return this.closing > AMOUNT_LIMITS.close ? this.stop("the game did not take the amount") : 0;
      if (this.closing >= CLOSED_FRAMES) this.reset();
      return 0;
    }
    if (!e) {
      if (view.entry) return this.stop("another amount entry opened");
      // Accept pressed, and the entry has gone: that is what was wanted.
      if (this.step && this.step.button === "A" && this.heldSince & BITS.A) {
        this.closing = 0;
        return 0;
      }
      // Nothing is held while the entry cannot be read: the game may have left it.
      if (++this.blind > AMOUNT_LIMITS.blind) return this.stop("the amount entry went away");
      return 0;
    }
    this.blind = 0;
    // Whatever changed since the entry was last read must be what the press held since then did.
    if (this.last) {
      if (e.max !== this.last.max) return this.stop("the most the game allows changed");
      if (e.amount !== this.last.amount || e.place !== this.last.place) {
        const s = this.step;
        if (!s || !s.expect || !(this.heldSince & BITS[s.button]) || e.amount !== s.expect.amount || e.place !== s.expect.place)
          return this.stop("the amount changed unexpectedly");
        this.releaseFrames = 0;
        this.step = null;
      }
    }
    this.last = { amount: e.amount, place: e.place, max: e.max };
    this.heldSince = 0;
    const s = this.step;
    if (s) {
      const bit = BITS[s.button];
      // The game has read the button and nothing changed: not what this press does.
      if (s.frames > 0 && view.seen & bit)
        return s.button === "A"
          ? ++s.frames > AMOUNT_LIMITS.close
            ? this.stop("the game did not take the amount")
            : 0
          : this.stop("the game did not take the press");
      if (++s.frames > AMOUNT_LIMITS.press) return this.stop("the game did not take the press");
      return bit;
    }
    // Before the next press the game must have seen every button up (it acts on new presses only).
    if (view.seen & ENTRY_BUTTONS) {
      if (++this.releaseFrames > AMOUNT_LIMITS.clear) return this.stop("the game still sees a button held");
      return 0;
    }
    const target = typedTenths(this.typed);
    if (target === null) return 0;
    const goal = Math.min(target, e.max);
    const plan = planPress(e, goal, e.max, e.places);
    if (plan.button === null) {
      if (plan.why) {
        if (!this.stuck) this.onNote?.(`${plan.why[0].toUpperCase()}${plan.why.slice(1)}.`);
        this.stuck = plan.why;
        this.accepting = false;
        return 0;
      }
      // There. Accept only when asked, only when the game shows exactly what was typed.
      if (!this.accepting) return 0;
      if (e.amount !== target) {
        this.accepting = false;
        this.onNote?.(`The most here is ${showAmount(e.max)}.`);
        return 0;
      }
      this.step = { button: "A", expect: null, frames: 1 };
      return BITS.A;
    }
    this.step = { button: plan.button, expect: pressEffect(e, plan.button, e.max, e.places), frames: 1 };
    return BITS[plan.button];
  }
}
