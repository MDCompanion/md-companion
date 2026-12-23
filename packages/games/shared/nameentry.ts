import type { MenuInput, MenuInputSession, TypingPrompt } from "../../machine/src/game.ts";
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import { u32 } from "./bytes.ts";

export interface NameGrid {
  rows: string[];
  limit: number;
  wrap?: number;
  accept: "A" | "B" | "C";
  erase: "B" | "C";
  end: { x: number; y: number } | null;
  read(m: Genesis): { x: number; y: number; text: string } | null;
}

export function letters(ram: Uint8Array, start: number, limit: number): string {
  let name = "";
  for (let i = 0; i < limit && ram[start + i]; i++) name += String.fromCharCode(ram[start + i]);
  return name;
}

export function nameMenu(verified: (rom: Uint8Array) => boolean, grid: NameGrid): MenuInput {
  return {
    typingOnly: true,
    label: "Type a name",
    hint: "Select the box on the naming screen to use a keyboard. Done enters the name with the game’s buttons. Cancel leaves it alone.",
    controls: "Select the name box and type. Use the pad at any time to take over.",
    open: (rom) => (verified(rom) ? new NameEntry(grid) : null),
  };
}

// The two Force games use the same grid. The bottom row skips over the wide Delete and End keys.
export function forceGrid(cursor: number, buffer: number, limit: number, stack: number, wait: number): NameGrid {
  return {
    rows: ["ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz", "0123456789"],
    limit,
    wrap: 26,
    accept: "C",
    erase: "B",
    end: { x: 23, y: 2 },
    read({ cpu, ram }) {
      if ((cpu.r[15] & 0xffff) !== stack || u32(ram, stack) !== wait) return null;
      return { x: ram[cursor], y: ram[cursor + 1] / 2, text: letters(ram, buffer, limit) };
    },
  };
}

export class NameEntry implements MenuInputSession {
  private grid: NameGrid;
  private target = "";
  private nextFrame = 0;
  private rest = 0;
  private remaining = 0;
  private last = "";
  private attempts = 0;
  private notes: string[] = [];

  constructor(grid: NameGrid) {
    this.grid = grid;
  }

  typingPrompt(m: Genesis): TypingPrompt | null {
    const cursor = this.grid.read(m);
    if (!cursor) return null;
    const maxLength = this.grid.limit;
    return {
      id: "name",
      label: "Your name",
      kind: "name",
      chars: this.grid.rows.join(""),
      maxLength,
      text: cursor.text,
      hint: "Up to " + maxLength + " characters",
    };
  }

  typeText(m: Genesis, text: string) {
    this.cancel();
    const prompt = this.typingPrompt(m);
    if (!prompt) {
      this.notes.push("The name screen has closed.");
      return { dropped: "" };
    }
    let dropped = "";
    for (const ch of text) {
      if (prompt.chars.includes(ch) && this.target.length < prompt.maxLength) this.target += ch;
      else dropped += ch;
    }
    if (!this.target.trim()) {
      this.cancel();
      this.notes.push("Type a name first.");
    }
    this.nextFrame = m.frame;
    this.remaining = 30 * prompt.maxLength;
    return { dropped };
  }

  pad(m: Genesis, held: { buttons: number; any: boolean }): number {
    if (!this.target) return 0;
    if (held.any || held.buttons || m.frame !== this.nextFrame++) {
      this.cancel();
      return 0;
    }
    if (this.rest > 0) {
      this.rest--;
      return 0;
    }
    const g = this.grid;
    const cursor = g.read(m);
    if (!cursor) {
      this.notes.push("Name entry stopped. Check the name before continuing.");
      this.cancel();
      return 0;
    }
    const { x, y, text } = cursor;
    // Wait for each move to register. A missed press must never shift the rest of the name.
    const state = x + "," + y + ":" + text;
    if (state !== this.last) this.attempts = 0;
    this.last = state;
    if (++this.attempts > 3 || --this.remaining < 0) {
      this.notes.push("Name entry stopped. Use the pad to finish.");
      this.cancel();
      return 0;
    }
    this.rest = 4;
    if (!this.target.startsWith(text)) return buttonMask(g.erase);
    const done = text === this.target;
    const ch = this.target[text.length];
    const row = done ? g.end?.y : g.rows.findIndex((r) => r.includes(ch));
    if (row === undefined) {
      this.cancel();
      return 0;
    }
    if (row !== y) return buttonMask(row < y ? "Up" : "Down");
    const col = done ? g.end!.x : g.rows[row].indexOf(ch);
    if (col !== x) {
      const diff = col - x;
      const wrap = g.wrap !== undefined && Math.abs(diff) > g.wrap / 2;
      const right = wrap ? diff < 0 : diff > 0;
      return buttonMask(right ? "Right" : "Left");
    }
    if (done) this.cancel();
    return buttonMask(g.accept);
  }

  cancel() {
    this.target = "";
    this.rest = 0;
    this.last = "";
    this.attempts = 0;
  }
  tap() {
    return false;
  }
  key() {
    return false;
  }
  takeNotes() {
    return this.notes.splice(0);
  }
}
