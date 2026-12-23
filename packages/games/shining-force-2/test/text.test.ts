// Text capture and the text-box reader on made-up data: an invented font and invented symbol
// lists, never the game's. The check against the real game is the positions test and the
// sweep tool.

import { test } from "node:test";
import assert from "node:assert/strict";
import { CANVAS, boxMatchesCapture, readBox, readFont, readLine, recogniseLine } from "../screen-text.ts";
import { hashBytes as symbolHash } from "../../shared/fog.ts";
import { SYMBOL, findPattern, findTextHooks, kindFromChain, symbolLetters, symbolsToText } from "../text.ts";

const hexBytes = (hex: string) =>
  hex
    .replace(/\s+/g, "")
    .match(/../g)!
    .map((h) => parseInt(h, 16));

test("a byte pattern with wildcards is found once, on even addresses, or not at all", () => {
  const rom = new Uint8Array(64);
  rom.set(hexBytes("0C0000FE 6712 0C0000EE 6400"), 20);
  assert.equal(findPattern(rom, "0C0000FE 67?? 0C0000EE 6400"), 20);
  assert.equal(findPattern(rom, "0C0000FE 68?? 0C0000EE"), -1);
  rom.set(hexBytes("0C0000FE 6734 0C0000EE 6400"), 40);
  assert.equal(findPattern(rom, "0C0000FE 67?? 0C0000EE 6400"), -1, "two matches are not an answer");
});

/** A made-up ROM with the four pieces of code the capture looks for, and a font and letter table of its own. */
function madeUpRom(): Uint8Array {
  const rom = new Uint8Array(0x2000);
  rom.set(hexBytes("48E7FFFE 3F00 61000100 301F 11FC0001"), 0x400); // the text routine's first instructions
  rom.set(hexBytes("0C0000FE 6710 0C0000EE 6400"), 0x440); // the instruction that looks at each symbol
  // The letter lookup: ... lea table(pc),a1 / move.b (a1,d0.w),d0, with the table at $800.
  rom.set(hexBytes("4240 1019 1211 21C91234 43FA"), 0x500);
  const lea = 0x50a;
  const displacement = 0x800 - (lea + 2);
  rom[lea + 2] = displacement >> 8;
  rom[lea + 3] = displacement & 0xff;
  rom.set(hexBytes("10310000"), 0x50e);
  // subq.w #1,d7 / lsl.w #5,d7 / movea.l (pointer).l,a0, the pointer at $600 naming the font at $1000.
  rom.set(hexBytes("5347 EB4F 2079 00000600"), 0x540);
  rom.set([0x00, 0x00, 0x10, 0x00], 0x600);
  // Letter table: everything to the blank (symbol 1), except A, B and "!".
  rom.fill(1, 0x800, 0x880);
  rom[0x800 + 65] = 2;
  rom[0x800 + 66] = 3;
  rom[0x800 + 33] = 4;
  // Font: glyph for symbol s at $1000 + (s - 1) * 32: width in the low nibble of the first word, then 15 rows.
  const glyph = (symbol: number, width: number, rows: number[]) => {
    const at = 0x1000 + (symbol - 1) * 32;
    rom[at + 1] = width;
    rows.forEach((v, r) => {
      rom[at + 2 + r * 2] = v >> 8;
      rom[at + 3 + r * 2] = v & 0xff;
    });
  };
  glyph(1, 4, []); // blank
  glyph(2, 3, [0, 0x6000, 0x9000, 0xf000, 0x9000, 0x9000]); // a small "A"
  glyph(3, 3, [0, 0xe000, 0x9000, 0xe000, 0x9000, 0xe000]); // a small "B"
  glyph(4, 2, [0, 0x3000, 0x6000, 0xc000, 0, 0x8000]); // a slanted mark, wider than its advance
  return rom;
}

test("the text routine's parts are found by their bytes, and the letters come from the cartridge's own table", () => {
  const rom = madeUpRom();
  const hooks = findTextHooks(rom);
  assert.deepEqual(hooks, { displayText: 0x400, symbol: 0x440, asciiMap: 0x800, font: 0x1000 });
  const letters = symbolLetters(rom, hooks!);
  assert.equal(letters[1], " ");
  assert.equal(letters[2], "A");
  assert.equal(letters[3], "B");
  assert.equal(letters[4], "!");
  assert.equal(
    symbolsToText([2, 3, 1, 3, SYMBOL.newLine, 2, 4, SYMBOL.waitWithCursor, SYMBOL.clear, 3, 0x30], letters),
    "AB B\nA!\n\nB{30}",
  );
  assert.equal(findTextHooks(new Uint8Array(0x2000)), null);
});

test("hashes tell lines apart without holding their text", () => {
  assert.equal(symbolHash([2, 3]), symbolHash([2, 3]));
  assert.notEqual(symbolHash([2, 3]), symbolHash([3, 2]));
  assert.match(symbolHash([]), /^[0-9a-f]{8}$/);
});

test("the kind of a line comes from the routines that asked for it", () => {
  assert.equal(kindFromChain([0x0075ea, 0x02587c, 0x025a92, 0x04756c, 0x000574]), "dialogue");
  assert.equal(kindFromChain([0x0075e0, 0x023b58, 0x0241ce, 0x019200]), "battle");
  assert.equal(kindFromChain([0x0075e0, 0x023b58, 0x024212, 0x000574]), "battle");
  assert.equal(kindFromChain([0x0075ea, 0x025886, 0x051042, 0x020a36, 0x000574]), "system");
  assert.equal(kindFromChain([0x0075ea, 0x025886, 0x025bbc, 0x0476b2, 0x000574]), "dialogue");
  assert.equal(kindFromChain([0x0075e0, 0x023acc, 0x047a80, 0x047282]), "dialogue", "a script speaking during a battle");
});

/** Draws symbols into the text canvas of an invented work RAM the way the game does (plain font). */
function draw(ram: Uint8Array, rom: Uint8Array, line: number, symbols: number[], x = 2): void {
  const font = readFont(rom, 0x1000, 4);
  for (const s of symbols) {
    const g = font.plain.find((v) => v.symbol === s)!;
    for (let r = 0; r < 15; r++) {
      for (let c = 0; c < 12; c++) {
        if (!(g.rows[r] & (0x8000 >> c))) continue;
        const px = x + c;
        const py = line * 16 + r;
        const at = CANVAS + (py >> 3) * 0x400 + (px >> 3) * 32 + (py & 7) * 4 + ((px & 7) >> 1);
        ram[at] |= px & 1 ? 0x0f : 0xf0;
      }
    }
    x += g.advance;
  }
}

test("the text box is read back from its pixels, slanted glyphs and all", () => {
  const rom = madeUpRom();
  const font = readFont(rom, 0x1000, 4);
  assert.equal(font.plain.length, 4);
  const ram = new Uint8Array(0x10000);
  draw(ram, rom, 0, [2, 4, 3, 1, 1, 3, 2]);
  draw(ram, rom, 1, [3, 3, 4, 4]);
  assert.deepEqual(recogniseLine(readLine(ram, 0), font.plain), [2, 4, 3, 3, 2]);
  const box = readBox(ram, font);
  assert.equal(box.unreadable, 0);
  assert.deepEqual(box.lines, [[2, 4, 3, 3, 2], [3, 3, 4, 4], []]);
  const blank = (s: number) => s === 1 || s >= 0xee;
  // What was captured: an earlier line that has scrolled away, then the two lines in the box.
  const captured = [3, 3, 3, SYMBOL.newLine, 2, 4, 3, 1, 1, 3, 2, SYMBOL.newLine, 3, 3, 4, 4, SYMBOL.waitWithCursor];
  assert.ok(boxMatchesCapture(box.lines, captured, blank));
  // The box's lines may be in rotated order in memory.
  assert.ok(boxMatchesCapture([box.lines[1], box.lines[0], []], captured, blank));
  assert.ok(!boxMatchesCapture(box.lines, [...captured, 2], blank));
  // Pixels that are no glyph of the font are reported as unreadable, not guessed at.
  ram[CANVAS + 0x400 * 4 + 3] = 0xff;
  assert.equal(readBox(ram, font).unreadable, 1);
});
