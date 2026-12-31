// Saved states and the copy of the game they came from. The states of a game are kept together
// whichever copy is played (US, Europe, Japan, a revision), but a state is the console's memory in
// the middle of one copy's code: in another copy it nearly always breaks the game. So each new
// state carries a mark of its copy, and one from another copy is loaded only after a question.
// Plain logic, no page: tested in Node (test/othercopy.test.ts).
//
// States made before there was a mark are told by the last instruction they hold: another copy
// nearly always has a different word at that address. One that cannot be told loads without a word.

import { crc32, hex8 } from "../machine/src/hash.ts";
import { stateHeader } from "../machine/src/state.ts";

const MARK = /^[0-9A-F]{8}-[0-9a-f]+$/;
const marks = new WeakMap<Uint8Array, string>();

/**
 * The mark of a copy, from its plain image as loaded (a Tweak changes only the machine's own copy
 * of it). The header ($100 to $1FF) and the padding at the end are left out: a file that differs
 * only there runs the same code.
 */
export function copyMark(rom: Uint8Array): string {
  let mark = marks.get(rom);
  if (mark === undefined) {
    let end = rom.length;
    while (end > 0 && (rom[end - 1] === 0 || rom[end - 1] === 0xff)) end--;
    const code = rom.slice(0, end);
    code.fill(0, 0x100, 0x200);
    mark = `${hex8(crc32(code))}-${end.toString(16)}`;
    marks.set(rom, mark);
  }
  return mark;
}

/**
 * What a state's file says of its copy: its mark; "@address:word" of its last instruction for one
 * without a mark; "" when it says nothing (not a state, or a damaged one).
 */
export function stateOrigin(bytes: Uint8Array): string {
  try {
    const head = stateHeader(bytes) as { copy?: unknown; machine?: unknown };
    if (typeof head.copy === "string" && MARK.test(head.copy)) return head.copy;
    // The oldest files hold the machine alone.
    const cpu = ((head.machine ?? head) as { cpu?: { opcodePc?: unknown; opcode?: unknown } }).cpu;
    if (!Number.isInteger(cpu?.opcodePc) || !Number.isInteger(cpu?.opcode)) return "";
    return `@${(cpu!.opcodePc as number) >>> 0}:${(cpu!.opcode as number) & 0xffff}`;
  } catch {
    return "";
  }
}

/**
 * True when a state with this origin (stateOrigin) is of another copy than `rom`. `tweaked` says
 * whether a Tweak changes the word at an address: such a word says nothing about the copy.
 */
export function fromOtherCopy(origin: string | undefined, rom: Uint8Array | null, tweaked: (at: number) => boolean): boolean {
  if (!origin || !rom) return false;
  if (origin[0] !== "@") return origin !== copyMark(rom);
  const [at, word] = origin.slice(1).split(":").map(Number);
  // In the console's memory, or past the end of this file: it cannot be told.
  if (!(at + 1 < rom.length) || tweaked(at)) return false;
  return ((rom[at] << 8) | rom[at + 1]) !== word;
}

/** The small tag on such a state in the lists. */
export const OTHER_COPY_TAG = "Other version";

/** The question before such a state is loaded, in the app's own confirmation. */
export const OTHER_COPY_ASK = {
  title: "Load this save state?",
  body: "This save is from another version of the game and would probably break it.",
  yes: "Load anyway",
  no: "Don't load",
} as const;

/** Added to what is said after "Load anyway": until then the autosaves and the Exit state stay as they are. */
export const OTHER_COPY_LOADED = "Autosave is off until you save a state.";
/** On the Autosave page while that lasts, in place of how often. */
export const OTHER_COPY_PAUSED = "Paused: you loaded a save from another version. Save a state to go on.";
/** At start, in place of loading it. */
export const OTHER_COPY_EXIT =
  "The Exit state is from another version of the game. It was not loaded. Find it under All states until you leave the game.";
