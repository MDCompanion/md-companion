// Text capture: every line the game's text box shows, caught as the game unpacks it. Pure.
//
// The game never holds a line of text in memory. Its text routine unpacks one symbol from the
// cartridge (or takes one letter of a name or number being inserted), acts on it, and goes back
// for the next. So the capture hangs on two places in that routine, both found by the bytes of
// their instructions, never by a fixed address (another version of the game either matches or
// is left alone):
//   1. the routine's first instruction: register d0 holds the message number;
//   2. the instruction after "get next symbol": register d0 holds the symbol, whatever it is
//      (a letter, a control code, or the end mark), names and numbers already inserted.
// Which letter a symbol is comes from the cartridge too: the game's own table that turns ASCII
// (names typed by the player) into symbols, read backwards. Nothing is copied into this file
// except the two quote marks, which that table lacks; they were identified by looking at the
// shapes of font glyphs $46 and $47.
//
// Captured text is game content. Whoever receives it must keep it under local/ only.
// On the US version the two places are $006260 and $0062CE; all 430 lines of the scripted runs began and
// ended there.

import type { Genesis } from "../../machine/src/genesis.ts";
import { MAP } from "./memory-map.ts";
import { stackChain } from "./stack.ts";
import { u32 as long } from "../shared/bytes.ts";

/** Symbols at and above this are control codes, not letters. */
const FIRST_CONTROL = 0xee;
export const SYMBOL = {
  regularTile: 0xee,
  newLine: 0xef,
  pause: 0xf0,
  number: 0xf1,
  name: 0xf2,
  leaderName: 0xf3,
  item: 0xf4,
  spell: 0xf5,
  className: 0xf6,
  waitWithCursor: 0xf7,
  shortPause: 0xf8,
  longPause: 0xf9,
  wait: 0xfa,
  clear: 0xfb,
  nameByNumber: 0xfc,
  colour: 0xfd,
  end: 0xfe,
} as const;

/** Work RAM the capture reads. */
const PORTRAIT_WINDOW = MAP.portraitWindow.addr;
const PORTRAIT = MAP.portrait.addr;
const CURRENT_MAP = 0xf711;
const CURRENT_BATTLE = 0xf712;

export interface TextHooks {
  /** First instruction of the text routine. */
  displayText: number;
  /** The instruction that first looks at each symbol. */
  symbol: number;
  /** The game's 128-entry table from ASCII to symbol. */
  asciiMap: number;
  /** The variable-width font: 32 bytes per glyph; symbol s uses glyph s - 1. */
  font: number;
}

/** Finds a run of bytes given as hex, with ?? for "any byte", on even addresses. Returns -1 if absent or not unique. */
export function findPattern(rom: Uint8Array, pattern: string, from = 0, to = rom.length): number {
  const p = pattern.replace(/\s+/g, "");
  const n = p.length / 2;
  const want = new Int16Array(n);
  for (let i = 0; i < n; i++) want[i] = p.slice(i * 2, i * 2 + 2) === "??" ? -1 : parseInt(p.slice(i * 2, i * 2 + 2), 16);
  let found = -1;
  outer: for (let a = from; a + n <= to; a += 2) {
    for (let i = 0; i < n; i++) if (want[i] >= 0 && rom[a + i] !== want[i]) continue outer;
    if (found >= 0) return -1;
    found = a;
  }
  return found;
}

/** Where the text routine's parts are in this ROM, or null when any of them is not found. */
export function findTextHooks(rom: Uint8Array): TextHooks | null {
  // movem.l d0-a6,-(sp) / move.w d0,-(sp) / bsr.w (make the window) / move.w (sp)+,d0 / move.b #1,(typing flag)
  const displayText = findPattern(rom, "48E7FFFE 3F00 6100???? 301F 11FC0001");
  // cmpi.b #$FE,d0 / beq.s (end) / cmpi.b #$EE,d0 / bcc.w (control codes)
  const symbol = findPattern(rom, "0C0000FE 67?? 0C0000EE 6400");
  // clr.w d0 / move.b (a1)+,d0 / move.b (a1),d1 / move.l a1,(pointer) / lea table(pc),a1 / move.b (a1,d0.w),d0
  const asciiCode = findPattern(rom, "4240 1019 1211 21C9???? 43FA???? 10310000");
  // subq.w #1,d7 / lsl.w #5,d7 / movea.l (font pointer).l,a0
  const fontCode = findPattern(rom, "5347 EB4F 2079");
  if (displayText < 0 || symbol < 0 || asciiCode < 0 || fontCode < 0) return null;
  if (symbol < displayText || symbol > displayText + 0x100) return null;
  const lea = asciiCode + 10;
  const asciiMap = lea + 2 + ((((rom[lea + 2] << 8) | rom[lea + 3]) << 16) >> 16);
  const font = long(rom, long(rom, fontCode + 6));
  if (font >= rom.length) return null;
  return { displayText, symbol, asciiMap, font };
}

/**
 * The letter each symbol stands for, from the game's own ASCII table read backwards. Symbols
 * the table does not name come out as "" (the caller writes them as {hex}).
 */
export function symbolLetters(rom: Uint8Array, hooks: TextHooks): string[] {
  const letters: string[] = new Array(256).fill("");
  // The table sends every character it has no glyph for to the space, so the space is taken
  // from its own entry and the rest from entries that are not that fallback.
  const space = rom[hooks.asciiMap + 32];
  for (let c = 127; c >= 33; c--) {
    const s = rom[hooks.asciiMap + c];
    if (s !== space && s < FIRST_CONTROL) letters[s] = String.fromCharCode(c);
  }
  letters[space] = " ";
  // The two glyphs the table has no ASCII for: opening and closing double quotes (by their shapes).
  if (!letters[0x46]) letters[0x46] = '"';
  if (!letters[0x47]) letters[0x47] = '"';
  return letters;
}

export type TextKind = "dialogue" | "system" | "battle";

export interface CapturedLine {
  /** Frame on which the line began and ended. */
  frame: number;
  endFrame: number;
  /** The game's number for the message (which string of the cartridge). */
  message: number;
  kind: TextKind;
  /** The portrait shown with the line, as an index, or null when none. */
  speaker: number | null;
  map: number;
  /** Battle index, or null outside battles. */
  battle: number | null;
  /** Every symbol in order, control codes included (the end mark is left out). */
  symbols: number[];
  /** The line as text: a line break where the game breaks the line, a blank line where it clears the box. */
  text: string;
  /** The routine that asked for the line (return address), for telling kinds apart. */
  caller: number;
}

/** Where callers of the text routine live, by ROM range (US version). */
const MAIN_BATTLE = 0x0075e0; // the main loop's call into the battle loop
const BATTLE_SCENE_CODE: [number, number] = [0x018000, 0x020000];
const MENU_CODE: [number, number] = [0x010000, 0x018000];
const SERVICE_CODE: [number, number] = [0x020000, 0x022c00]; // shops, church, field menu, storage
const SCRIPT_CODE: [number, number] = [0x044000, 0x048000]; // the engine that runs scripted scenes and talk
const within = (v: number, r: [number, number]) => v >= r[0] && v < r[1];

/**
 * What kind of message a line is, from the routines on the stack when it was asked for:
 * "battle" for the side-view scene's messages and the battle's own (experience, levels, items
 * found); "system" for what menus, shops and the church say; "dialogue" for everything a
 * script says, in or out of battle.
 */
export function kindFromChain(chain: number[]): TextKind {
  if (chain.some((v) => within(v, BATTLE_SCENE_CODE))) return "battle";
  const scripted = chain.some((v) => within(v, SCRIPT_CODE));
  if (chain[0] === MAIN_BATTLE && !scripted) return "battle";
  if (chain.some((v) => within(v, SERVICE_CODE) || within(v, MENU_CODE))) return "system";
  return "dialogue";
}

/** Turns captured symbols into text with the given letters. */
export function symbolsToText(symbols: ArrayLike<number>, letters: string[]): string {
  let text = "";
  for (let i = 0; i < symbols.length; i++) {
    const s = symbols[i];
    if (s < FIRST_CONTROL) text += letters[s] || `{${s.toString(16)}}`;
    else if (s === SYMBOL.newLine) text += "\n";
    else if (s === SYMBOL.clear) text += "\n\n";
  }
  return text.replace(/[ \t]+\n/g, "\n").trim();
}

/**
 * Watches a machine's text routine and hands over each line when the game reaches its end
 * mark. `attached` is false when the routine was not found in this ROM (nothing is captured).
 */
export class TextCapture {
  readonly hooks: TextHooks | null;
  readonly letters: string[];
  readonly attached: boolean;
  /** Lines begun and finished since the machine was made (for reports). */
  started = 0;
  finished = 0;
  /** The line being typed out, if any (its symbols so far). */
  open: {
    frame: number;
    message: number;
    symbols: number[];
    chain: number[];
    speaker: number | null;
    map: number;
    battle: number | null;
  } | null = null;

  constructor(machine: Genesis, onLine: (line: CapturedLine) => void) {
    this.hooks = findTextHooks(machine.rom);
    this.letters = this.hooks ? symbolLetters(machine.rom, this.hooks) : [];
    this.attached = this.hooks !== null;
    if (!this.hooks) return;
    machine.onExec(this.hooks.displayText, (m) => {
      const ram = m.ram;
      this.started++;
      this.open = {
        frame: m.frame,
        message: m.cpu.r[0] & 0xffff,
        symbols: [],
        chain: stackChain(ram, m.rom, m.cpu.r[15]),
        speaker: null,
        map: ram[CURRENT_MAP],
        battle: ram[CURRENT_BATTLE] === 0xff ? null : ram[CURRENT_BATTLE],
      };
    });
    machine.onExec(this.hooks.symbol, (m) => {
      const line = this.open;
      if (!line) return;
      const s = m.cpu.r[0] & 0xff;
      // The portrait, if one is shown, is in place by the time symbols arrive.
      if (line.speaker === null && ((m.ram[PORTRAIT_WINDOW] << 8) | m.ram[PORTRAIT_WINDOW + 1]) !== 0) {
        const portrait = (m.ram[PORTRAIT] << 8) | m.ram[PORTRAIT + 1];
        line.speaker = portrait === 0xffff ? null : portrait;
      }
      if (s !== SYMBOL.end) {
        if (line.symbols.length < 2000) line.symbols.push(s);
        return;
      }
      this.open = null;
      this.finished++;
      onLine({
        frame: line.frame,
        endFrame: m.frame,
        message: line.message,
        kind: kindFromChain(line.chain),
        speaker: line.speaker,
        map: line.map,
        battle: line.battle,
        symbols: line.symbols,
        text: symbolsToText(line.symbols, this.letters),
        caller: line.chain.length ? line.chain[line.chain.length - 1] : 0,
      });
    });
  }

  /** A saved state was loaded or time was rewound: a half-typed line belongs to the time left behind. */
  reset(): void {
    this.open = null;
  }
}
