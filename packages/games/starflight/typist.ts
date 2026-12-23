// Typing names with the PC keyboard where the game asks for one with its own row of letters (the
// captain's name on the title screen, a crew member's in Personnel, the ship's in Ship Configuration).
// Pure (no Node, no browser): the PC page feeds it the keys and hands its presses to the player's input
// path. It reads work RAM only and never writes the game's memory. Measured on the running game
// (revision 01, buttons only; revision 00's addresses are in addresses.ts): all three prompts wait with
// the stack at $FFFFE0, so the loop's return address is the long word at $FFFFE0: $377EE, $377F2,
// $377F6 or $377FA for the title's copy of the loop, $1461E, $14622, $14626 or $1462A for the
// starport's (whose caller is $FFFFE4: $1451E from Personnel, $160AE from Ship Configuration). The
// cursor's entry is $FF9984 (0 to 28: A to Z, space, back arrow, forward arrow; the ends joined), the
// place in the name $FF9986 (0 to 7), the name $FF998A (8 capitals or spaces); $FF93AC is 0 while the
// prompt is open. The loop reads the pad every fourth frame; Left and Right act while held, A, B and C
// once per press.

import { REV01, addressesOf } from "./addresses.ts";
import type { Addresses } from "./addresses.ts";
import { calls, rom16 } from "./menus.ts";
import { u16, u32 } from "../shared/bytes.ts";

/** The picker's row, left to right. "<" and ">" stand for the two arrows (back and forward in the name). */
export const PICKER_ROW = "ABCDEFGHIJKLMNOPQRSTUVWXYZ <>";
export const ENTRY_SPACE = 26;
export const ENTRY_BACK = 27;
export const ENTRY_FORWARD = 28;
/** Letters a name can have; the buffer holds 8. */
export const NAME_LENGTH = 8;

/** The two copies of the prompt's loop: the title's and the starport's (their waits: addresses.ts). */
const pickers = (a: Addresses) =>
  [
    { id: "name.title", waits: a.rom.NAME_TITLE_WAITS },
    { id: "name.starport", waits: a.rom.NAME_STARPORT_WAITS },
  ] as const;
/** Where the prompt's loop leaves its return address: 20 bytes under the first one on the stack. */
const returnAt = (a: Addresses) => a.ram.STACK_TOP - 20;

export interface NamePrompt {
  id: "name.title" | "name.starport";
  row: string;
  /** The entry the cursor is on. */
  index: number;
  /** The place in the name the next letter is written to, 0 to NAME_LENGTH - 1. */
  pos: number;
  /** The name as the game holds it, NAME_LENGTH characters, unused places as spaces. */
  text: string;
}

/** True when the ROM is the one the prompts were measured in: each of the loop's four waits calls the frame wait. */
export function promptsKnown(rom: Uint8Array | null): boolean {
  if (!rom || rom.length < 0x40000) return false;
  const a = addressesOf(rom);
  return rom16(rom, a.rom.WAIT_FRAME) === 0x2038 && pickers(a).every((p) => p.waits.every((ret) => calls(rom, ret, a.rom.WAIT_FRAME)));
}

/** The name prompt the game is waiting in, from work RAM alone, or null when there is none we are sure of. */
export function readPrompt(ram: Uint8Array, a: Addresses = REV01): NamePrompt | null {
  if (ram.length < 0x10000) return null;
  const ret = u32(ram, returnAt(a));
  const picker = pickers(a).find((p) => p.waits.includes(ret));
  if (!picker) return null;
  if (picker.id === "name.starport" && ![a.rom.NAME_CREW_CALLER, a.rom.NAME_SHIP_CALLER].includes(promptCaller(ram, a))) return null;
  const index = u16(ram, a.ram.ENTRY_VALUE),
    pos = u16(ram, a.ram.ROW_INDEX);
  if (index >= PICKER_ROW.length || pos >= NAME_LENGTH || u16(ram, a.ram.CANCELLED) !== 0) return null;
  let text = "";
  for (let i = 0; i < NAME_LENGTH; i++) {
    const b = ram[a.ram.NAME_BUFFER + i];
    if (b !== 0x20 && (b < 0x41 || b > 0x5a)) return null;
    text += String.fromCharCode(b);
  }
  return { id: picker.id, row: PICKER_ROW, index, pos, text };
}

/** The buttons the game saw held when it last read the pad. */
export const seenHeld = (ram: Uint8Array, a: Addresses = REV01) => ram[a.ram.PAD_HELD];

/** Who called the starport's name prompt (a return address: NAME_CREW_CALLER or NAME_SHIP_CALLER). */
export const promptCaller = (ram: Uint8Array, a: Addresses = REV01) => u32(ram, returnAt(a) + 4);

/** The name and the place in it, as the game keeps them. */
export interface NameState {
  pos: number;
  text: string;
}

/**
 * What choosing entry `entry` of the row does to the name, exactly as the game's code does it:
 * a letter or the space is written at the place and the place moves on, but never past the last
 * (so at the last place a letter replaces the one there); the back arrow moves the place back
 * one, the forward arrow forward one, each stopping at the ends. Nothing is ever shifted.
 */
export function chooseEntry(row: string, state: NameState, entry: number): NameState {
  const ch = row[entry];
  if (ch === "<") return { pos: Math.max(0, state.pos - 1), text: state.text };
  if (ch === ">") return { pos: Math.min(NAME_LENGTH - 1, state.pos + 1), text: state.text };
  const text = state.text.slice(0, state.pos) + ch + state.text.slice(state.pos + 1);
  return { pos: Math.min(NAME_LENGTH - 1, state.pos + 1), text };
}

/** The fewest presses of Left or Right that take the cursor from `from` to `to` along a row of `count` whose ends are joined. */
export function planWalk(count: number, from: number, to: number): string[] {
  const right = (to - from + count) % count;
  const left = (from - to + count) % count;
  return right <= left ? Array(right).fill("Right") : Array(left).fill("Left");
}

/** The entry of the row a typed character is, or -1. Lower-case letters are their capitals: the game has only capitals. */
export function entryFor(row: string, ch: string): number {
  if (ch.length !== 1 || ch === "<" || ch === ">") return -1;
  return row.indexOf(ch.toUpperCase());
}

/** True when every place of the name is a space: the game will not take it as done. */
export const nameEmpty = (text: string) => text.trim() === "";
/** True when the name has a letter in its last place: another letter would replace it, not be added. */
export const nameFull = (state: NameState) => state.pos === NAME_LENGTH - 1 && state.text[NAME_LENGTH - 1] !== " ";

/**
 * The game's own way of taking back the letter before the place: there is no delete entry and
 * no button for it, so it is the back arrow, the space (which blanks that letter and moves the
 * place on again) and the back arrow once more. That leaves the name exactly as it was before
 * the letter was typed. When the name is full the place is already on its last letter (the game
 * does not move past it), so the space alone blanks it. Null when there is nothing before the place.
 */
export function deletePlan(state: NameState): number[] | null {
  if (nameFull(state)) return [ENTRY_SPACE];
  if (state.pos === 0) return null;
  return [ENTRY_BACK, ENTRY_SPACE, ENTRY_BACK];
}

const BITS: Record<string, number> = { Left: 4, Right: 8, B: 16, C: 32, A: 64 };
const DIRECTIONS = BITS.Left | BITS.Right;

/** What the typist is shown of the game before each frame. */
export interface PromptView {
  /** The name prompt the game is waiting in, if we are sure of one (readPrompt). */
  prompt: NamePrompt | null;
  /** The buttons the game saw held when it last read the controller ($FF8332). */
  seen: number;
}

/** Longest waits, in frames of the game. Past any of them the typist gives up. The game reads the controller once every four frames here. */
export const TYPIST_LIMITS = {
  /** for the cursor to move one step while a direction is held */
  step: 30,
  /** for the game to see a held button */
  press: 30,
  /** for the game to see that a button is up, before it can be pressed again */
  clear: 30,
  /** frames in a row in which the prompt cannot be read */
  blind: 12,
  /** for the prompt to close after done or cancel */
  close: 40,
};
/** Frames the prompt must stay away after done or cancel before that counts as having worked. */
const CLOSED_FRAMES = 6;
/** Characters and other actions that may wait their turn; more are dropped. */
export const MAX_QUEUED = 32;

type Action =
  | { kind: "char"; entry: number; ch: string }
  | { kind: "put"; entry: number }
  | { kind: "home" }
  | { kind: "delete" }
  | { kind: "done" }
  | { kind: "cancel" };

/**
 * The whole name a typing box asks for, as the game holds names: capitals and spaces,
 * NAME_LENGTH places. Lower case counts as upper; characters the row lacks are dropped, and so is
 * anything past the last place. Pure.
 */
export function nameFromText(row: string, text: string): { name: string; dropped: string } {
  let name = "";
  let dropped = "";
  for (const ch of text) {
    const entry = entryFor(row, ch);
    if (entry < 0 || name.length >= NAME_LENGTH) dropped += ch;
    else name += row[entry];
  }
  return { name, dropped };
}

/**
 * The places of the name to write so that it reads `name` (padded with spaces): from the first
 * place to the last one that differs. Empty when the game already holds it. Pure.
 */
export function placesToWrite(current: string, name: string): number {
  const want = name.padEnd(NAME_LENGTH, " ").slice(0, NAME_LENGTH);
  for (let i = NAME_LENGTH - 1; i >= 0; i--) if (current[i] !== want[i]) return i + 1;
  return 0;
}

interface Step {
  /** The entry to walk the cursor to first, or null to press where it is. */
  entry: number | null;
  button: "A" | "B" | "C";
  /** The name before and after; after is null where the press closes the prompt (done, cancel). */
  before: NameState;
  after: NameState | null;
  pressed: boolean;
  frames: number;
}

export class Typist {
  /** Why the last piece of work ended early ("" when it ran to its end). */
  lastStop = "";
  /** Told why the typist gave up by itself (not when it was cancelled), and of characters it refused. */
  onNote: ((text: string) => void) | null = null;
  private queue: Action[] = [];
  private steps: Step[] = [];
  private promptId = "";
  private blind = 0;
  private closing = -1;
  private last: { index: number; pos: number; text: string } | null = null;
  /** The buttons held in the frames since the prompt was last read. */
  private heldSince = 0;
  private walked = 0;

  /** True while there is anything still to press. */
  get busy(): boolean {
    return this.queue.length > 0 || this.steps.length > 0;
  }

  /** Characters still waiting to be typed. */
  get pending(): number {
    return this.queue.filter((a) => a.kind === "char").length;
  }

  /** Drops everything: nothing more is pressed. */
  cancel(why = "cancelled"): void {
    if (this.busy) this.lastStop = why;
    this.reset();
  }

  /**
   * Queues the characters of `text` for `prompt`. Characters the row does not have are not
   * typed, and are returned (lower case counts as upper case). Typing for another prompt than
   * the one being typed into starts afresh.
   */
  type(prompt: NamePrompt, text: string): { queued: string; dropped: string } {
    this.begin(prompt);
    let queued = "";
    let dropped = "";
    for (const ch of text) {
      const entry = entryFor(prompt.row, ch);
      if (entry < 0 || this.queue.length >= MAX_QUEUED || this.ending()) dropped += ch;
      else {
        this.queue.push({ kind: "char", entry, ch: prompt.row[entry] });
        queued += prompt.row[entry];
      }
    }
    return { queued, dropped };
  }

  /**
   * Queues writing the whole name (a typing box): the back arrow to the first place,
   * then each place up to the last that changes, unused places as spaces, with the game's own
   * letter row. Nothing past NAME_LENGTH, and characters the row lacks, are typed: they are returned.
   */
  replace(prompt: NamePrompt, text: string): { queued: string; dropped: string } {
    this.reset();
    this.begin(prompt);
    const { name, dropped } = nameFromText(prompt.row, text);
    const want = name.padEnd(NAME_LENGTH, " ");
    const count = placesToWrite(prompt.text, name);
    if (count) {
      this.queue.push({ kind: "home" });
      for (let i = 0; i < count; i++) this.queue.push({ kind: "put", entry: entryFor(prompt.row, want[i]) });
    }
    return { queued: name, dropped };
  }

  /** Queues taking back the letter before the place in the name (see deletePlan). */
  backspace(prompt: NamePrompt): boolean {
    this.begin(prompt);
    if (this.queue.length >= MAX_QUEUED || this.ending()) return false;
    this.queue.push({ kind: "delete" });
    return true;
  }

  /** Queues the game's "done" (B), pressed once when everything before it has been typed. */
  done(prompt: NamePrompt): boolean {
    this.begin(prompt);
    if (this.ending()) return false;
    this.queue.push({ kind: "done" });
    return true;
  }

  /** True once done or cancel is waiting: nothing typed after it can reach this prompt. */
  private ending(): boolean {
    return this.queue.some((a) => a.kind === "done" || a.kind === "cancel");
  }

  /** Drops what is waiting and presses the game's "cancel" (C) once. */
  abandon(prompt: NamePrompt): void {
    this.reset();
    this.begin(prompt);
    this.queue.push({ kind: "cancel" });
  }

  private begin(prompt: NamePrompt): void {
    if (this.busy && this.promptId !== prompt.id) this.cancel("another prompt");
    if (!this.busy) {
      this.lastStop = "";
      this.promptId = prompt.id;
      this.last = null;
      this.blind = 0;
    }
  }

  private reset(): void {
    this.queue = [];
    this.steps = [];
    this.closing = -1;
    this.last = null;
    this.blind = 0;
    this.heldSince = 0;
  }

  /** Gives up by itself: says why, and drops everything. */
  private stop(why: string): number {
    this.lastStop = why;
    this.reset();
    if (this.onNote) this.onNote(`Typing stopped: ${why}.`);
    return 0;
  }

  /** The buttons to hold for the frame about to run. Call once before every frame of the game while busy. */
  frame(view: PromptView): number {
    const out = this.busy ? this.next(view) : 0;
    this.heldSince |= out;
    return out;
  }

  private next(view: PromptView): number {
    const p = view.prompt && view.prompt.id === this.promptId ? view.prompt : null;
    // After done or cancel: the prompt must go away and stay away.
    if (this.closing >= 0) {
      this.closing++;
      if (p) return this.closing > TYPIST_LIMITS.close ? this.stop("the game did not take the name") : 0;
      if (this.closing >= CLOSED_FRAMES) {
        this.queue = [];
        this.steps = [];
        this.closing = -1;
      }
      return 0;
    }
    if (!p) {
      if (view.prompt) return this.stop("another prompt opened");
      // Done or cancel pressed, and the prompt has gone: that is what was wanted.
      if (this.steps.length && this.steps[0].pressed && this.steps[0].after === null) {
        this.closing = 0;
        return 0;
      }
      // Nothing is held while the prompt cannot be read: the game may have left it.
      if (++this.blind > TYPIST_LIMITS.blind) return this.stop("the name prompt went away");
      return 0;
    }
    this.blind = 0;
    // Whatever changed since the prompt was last read must be what the buttons held since then
    // did: one step of the cursor in the direction held, or the name changed by A. (Nothing is
    // held while the prompt cannot be read, so at most one read of the controller saw them.)
    if (this.last) {
      if (p.index !== this.last.index) {
        const dir = this.heldSince & DIRECTIONS;
        const want =
          dir === BITS.Right
            ? (this.last.index + 1) % p.row.length
            : dir === BITS.Left
              ? (this.last.index - 1 + p.row.length) % p.row.length
              : -1;
        if (p.index !== want) return this.stop("the cursor moved unexpectedly");
        this.walked = 0;
      }
      if ((p.pos !== this.last.pos || p.text !== this.last.text) && !(this.heldSince & BITS.A))
        return this.stop("the name changed unexpectedly");
    }
    this.last = { index: p.index, pos: p.pos, text: p.text };
    this.heldSince = 0;
    for (let guard = 0; guard < 8; guard++) {
      if (!this.steps.length) {
        if (!this.queue.length) return 0;
        this.steps = this.plan(this.queue[0], p);
        if (!this.steps.length) {
          this.queue.shift();
          continue;
        }
        this.walked = 0;
      }
      const s = this.steps[0];
      const bit = BITS[s.button];
      if (s.pressed) {
        if (!(view.seen & bit)) {
          if (++s.frames > TYPIST_LIMITS.press) return this.stop("the game did not take the press");
          return bit;
        }
        // The game has read the button in the frame just run, and acted on it.
        if (s.after === null) {
          this.closing = 0;
          return 0;
        }
        if (p.index !== s.entry || p.pos !== s.after.pos || p.text !== s.after.text)
          return this.stop("the game did not take the letter as expected");
        this.steps.shift();
        if (!this.steps.length) this.queue.shift();
        this.walked = 0;
        continue;
      }
      // The name must still be what this step was planned from.
      if (p.pos !== s.before.pos || p.text !== s.before.text) return this.stop("the name changed unexpectedly");
      if (s.entry !== null && p.index !== s.entry) {
        if (++this.walked > TYPIST_LIMITS.step) return this.stop("the cursor did not move");
        return BITS[planWalk(p.row.length, p.index, s.entry)[0]];
      }
      // On the entry, nothing else held: the button goes down once the game has seen it up.
      if (view.seen & bit) {
        if (++s.frames > TYPIST_LIMITS.clear) return this.stop("the game still sees the button held");
        return 0;
      }
      s.pressed = true;
      s.frames = 0;
      return bit;
    }
    return 0;
  }

  /** The presses for one action, planned from the name as it is now. Empty: nothing to do (and a note says why, where it matters). */
  private plan(action: Action, p: NamePrompt): Step[] {
    const steps: Step[] = [];
    let state: NameState = { pos: p.pos, text: p.text };
    const pick = (entry: number) => {
      const after = chooseEntry(p.row, state, entry);
      steps.push({ entry, button: "A", before: state, after, pressed: false, frames: 0 });
      state = after;
    };
    if (action.kind === "char") {
      if (nameFull(state)) {
        this.onNote?.(`The name is full: ${NAME_LENGTH} letters.`);
        return [];
      }
      pick(action.entry);
    } else if (action.kind === "put") {
      // Written at the place whatever is there (the last place is replaced: the game does not move past it).
      pick(action.entry);
    } else if (action.kind === "home") {
      while (state.pos > 0) pick(ENTRY_BACK);
    } else if (action.kind === "delete") {
      for (const entry of deletePlan(state) ?? []) pick(entry);
    } else if (action.kind === "done") {
      if (nameEmpty(state.text)) {
        this.onNote?.("Type a name first.");
        return [];
      }
      steps.push({ entry: null, button: "B", before: state, after: null, pressed: false, frames: 0 });
    } else {
      steps.push({ entry: null, button: "C", before: state, after: null, pressed: false, frames: 0 });
    }
    return steps;
  }
}

/**
 * One frame of typing, as the player's input path asks for it: the buttons to hold. The player's
 * own press on the pad (or a key the page did not take for typing) drops whatever was waiting.
 */
export function typistPad(typist: Typist, ram: Uint8Array, held: { buttons: number; any: boolean }, a: Addresses = REV01): number {
  if (!typist.busy) return 0;
  if (held.buttons || held.any) {
    typist.cancel("you pressed a button or a key");
    typist.onNote?.("Typing stopped: you pressed a button or a key.");
    return 0;
  }
  return typist.frame({ prompt: readPrompt(ram, a), seen: seenHeld(ram, a) });
}
