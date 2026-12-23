// Save states the way other emulators do them: Save state and Load state act on the
// current slot in one press, the slot is changed beside them, and one level of undo for each
// stands in for any "are you sure". Plain logic, no browser: tested in Node (test/states.test.ts).

/** How many numbered slots there are (0 to 11); autosaves are apart from them (autosave.ts). */
export const SLOT_COUNT = 12;

/** A slot's name as files and settings hold it: "0" to "11". */
export const SLOT_NAME = /^(?:[0-9]|1[01])$/;
/** The save routes' files: a slot's state and picture (state0-11, thumb0-11), the cartridge's save, the Exit state. */
export const SAVE_FILE = /^\/save\/(state(?:[0-9]|1[01])|thumb(?:[0-9]|1[01])|battery|exit|exitthumb)$/;

/** The slot `step` places on from `slot`, going round from the last to 0 and back. */
export function stepSlot(slot: string | number, step: number): string {
  const n = Number(slot);
  const at = Number.isInteger(n) && n >= 0 && n < SLOT_COUNT ? n : 0;
  return String((((at + step) % SLOT_COUNT) + SLOT_COUNT) % SLOT_COUNT);
}

/** The short lines on the picture, and in the Saves panel's line: the same words in both places. */
export const stateText = {
  saved: (slot: string | number) => `Saved to slot ${slot}`,
  loaded: (slot: string | number) => `Loaded slot ${slot}`,
  empty: (slot: string | number) => `Slot ${slot} is empty`,
  loadUndone: "Load undone",
  saveUndone: "Save undone",
  noUndoLoad: "No load to undo",
  noUndoSave: "No save to undo",
  saveFailed: "Could not save the state. Check free space, then try again.",
  loadFailed: (slot: string | number) => `Could not load slot ${slot}`,
  /** After the slot is changed by a key or a button: which slot, and what it holds. */
  slot: (slot: string | number, when: string | null) => `State slot ${slot}: ${when ?? "Empty"}`,
};

/** Saved numbers in slot order and one empty choice. A shortcut can select any free
 * number, even on an older or sparse shelf. This list never changes the current slot. */
export function gallerySlots(slots: readonly { slot: number; savedAt: number | null }[], current: number): number[] {
  const saved = new Set(slots.filter((s) => s.savedAt !== null).map((s) => s.slot));
  const numbers = Array.from({ length: SLOT_COUNT }, (_, i) => i);
  const shown = numbers.filter((n) => saved.has(n));
  const empty = numbers.includes(current) && !saved.has(current) ? current : numbers.find((n) => !saved.has(n));
  if (empty !== undefined) shown.push(empty);
  return shown;
}

/** The slot that was saved most recently, or null when none is. */
export function newestSlot(slots: readonly { slot: number; savedAt: number | null }[]): number | null {
  let best: { slot: number; savedAt: number } | null = null;
  for (const s of slots) if (s.savedAt !== null && (!best || s.savedAt > best.savedAt)) best = { slot: s.slot, savedAt: s.savedAt };
  return best ? best.slot : null;
}

/** What a save replaced: the slot's file and picture as they were, to put back. */
export interface Overwritten {
  slot: string;
  state: Uint8Array<ArrayBuffer>;
  thumb: Uint8Array<ArrayBuffer> | null;
}

/**
 * One level of undo for each, kept in memory only (gone when the page closes), as RetroArch keeps
 * it. A load keeps the play it left; a save that replaced a state keeps what it replaced. A save
 * into an empty slot has nothing to undo (putting it back would mean deleting the new file).
 */
export class StateUndo {
  private beforeLoad: Uint8Array | null = null;
  private overwritten: Overwritten | null = null;
  /** Which was done last, for a menu with room for one undo row. */
  last: "load" | "save" | null = null;

  get canUndoLoad(): boolean {
    return this.beforeLoad !== null;
  }
  get canUndoSave(): boolean {
    return this.overwritten !== null;
  }
  /** A load is about to happen: `play` is the game as it is now. */
  loading(play: Uint8Array): void {
    this.beforeLoad = play;
    this.last = "load";
  }
  /** A save went over a slot; `before` is what it held (null for an empty slot: nothing to undo). */
  saved(before: Overwritten | null): void {
    this.overwritten = before;
    this.last = "save";
  }
  /** The play to go back to, once; null when there is none. */
  takeLoad(): Uint8Array | null {
    const play = this.beforeLoad;
    this.beforeLoad = null;
    return play;
  }
  /** What to put back in its slot, once; null when there is none. */
  takeSave(): Overwritten | null {
    const before = this.overwritten;
    this.overwritten = null;
    return before;
  }
  /** The undo for the last load or save, else the other one there is, else null. */
  latest(): "load" | "save" | null {
    if (this.last === "load" && this.canUndoLoad) return "load";
    if (this.canUndoSave) return "save";
    return this.canUndoLoad ? "load" : null;
  }
  /** Forget both (a new game). */
  clear(): void {
    this.beforeLoad = null;
    this.overwritten = null;
    this.last = null;
  }
}
