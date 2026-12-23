// Reads the game's amount entry out of the running machine: the box in the starport's Trade Depot
// where the game asks how much to buy or sell, and the player sets a number digit by digit with
// the D-pad. Pure: it only looks, and never writes to the game. amounttypist.ts uses it to let the
// keyboard type an amount by giving the game the presses a player would.
//
// One loop (the routine at $0176BC, two callers: buying and selling) waits one frame, reads the
// controller and acts on a new press: Right and Left move the place (thousands, hundreds, tens,
// then past the decimal point the ones), Up and Down add or take that place's step, clamped to 0
// and to the most the game allows; A or B accept, C cancels. The amount is in tenths and shows as
// "123.4". An entry is reported only when where the game waits (found in work RAM, menus.ts
// `waitingAt`), the loop's own variables and what is on the screen all agree, and only when the
// code is exactly the code these notes were made from. Otherwise: no entry.
//
// The addresses are per revision (addresses.ts; the ones in these notes are revision 01's).
// `AmountEntries` checks the code when it is made, so with any other ROM no entry is ever recognised.

import { calls, cellRect, fontBase, planeOf, u16, u32, waitingAt } from "./menus.ts";
import type { MenuMachine } from "./menus.ts";
import { addressesOf } from "./addresses.ts";
import type { Addresses } from "./addresses.ts";

/** A hash of the ROM's bytes from `from` up to `to`: the code must be the code the addresses were found in. */
export function codeHash(rom: Uint8Array, from: number, to: number): number {
  let h = 0x811c9dc5;
  for (let a = from; a < to && a < rom.length; a++) h = Math.imul(h ^ rom[a], 0x01000193) >>> 0;
  return h >>> 0;
}

/** The places of the amount, left to right: 0 thousands, 1 hundreds, 2 tens, (3 the decimal point, never a place), 4 ones. */
export const PLACE_STEP: Readonly<Record<number, number>> = { 0: 1000, 1: 100, 2: 10, 4: 1 };
/** Places for most goods; for goods counted whole (bit 15 of the record's kind) the ones cannot be set. */
export const ALL_PLACES: readonly number[] = [0, 1, 2, 4];
export const WHOLE_PLACES: readonly number[] = [0, 1, 2];
/** The game never lets the most go above this (999.9 on the screen). */
export const AMOUNT_LIMIT = 9999;

export interface AmountEntry {
  /** Which caller asked: buying or selling. */
  id: "amount.buy" | "amount.sell";
  /** The amount as the game holds it now, in tenths (what shows as "12.5" is 125). */
  amount: number;
  /** The most the game allows here, in tenths; the entry starts at it. */
  max: number;
  /** The place Up and Down act on (a key of PLACE_STEP). */
  place: number;
  /** The places Left and Right move between (ALL_PLACES or WHOLE_PLACES). */
  places: readonly number[];
}

// The addresses are in addresses.ts, per revision: the loop (from setting up its box to its return;
// it waits at AMOUNT_LOOP_WAIT, then reads the pad), the routine that draws the amount and the one
// that turns a number into digits, the two callers (the return addresses of their calls of the
// loop, and the code round each), with a hash of each stretch of code; the amount, the place, the
// most, and which of the room's records the entry is for.
/** The room's records of goods: 14 bytes each; the word at +8 is the kind (bit 15: counted whole). */
const RECORD_SIZE = 14;
/** Video-memory address of the amount's first cell (plane A, 128 cells wide here), and the box's left side. */
const AMOUNT_AT = 0x0310;
const BOX_SIDE_AT = 0x0304;

// Glyph numbers of the font: digits 1-10 ("0"-"9"), space 0, the decimal point, the box's side.
const GLYPH_POINT = 0x32;
const GLYPH_BOX_SIDE = 0x27;
/** The place being changed is drawn in palette 0, the rest of the amount in palette 3. */
const LIT = 0;
const UNLIT = 3;

/**
 * The five cells the game draws for an amount, as glyph numbers: thousands, hundreds and tens
 * (leading zeros blank, but the tens always shown), the decimal point, the ones.
 */
export function amountGlyphs(amount: number): number[] {
  const th = Math.floor(amount / 1000) % 10;
  const h = Math.floor(amount / 100) % 10;
  const t = Math.floor(amount / 10) % 10;
  const o = amount % 10;
  return [th === 0 ? 0 : th + 1, th === 0 && h === 0 ? 0 : h + 1, t + 1, GLYPH_POINT, o + 1];
}

/** An amount in tenths as the game shows it, without its leading blanks: 125 is "12.5", 0 is "0.0". */
export const showAmount = (tenths: number): string => `${Math.floor(tenths / 10)}.${tenths % 10}`;

export class AmountEntries {
  /** False when the ROM is not the one these addresses were found in: then nothing is ever recognised. */
  readonly known: boolean;
  private readonly a: Addresses;
  private readonly callers: { ret: number; id: AmountEntry["id"]; code: number[]; hash: number }[];

  constructor(rom: Uint8Array) {
    const a = (this.a = addressesOf(rom));
    const r = a.rom;
    this.callers = [
      { ret: r.AMOUNT_BUY_RETURN, id: "amount.buy", code: r.AMOUNT_BUY_CODE, hash: a.AMOUNT_BUY_HASH },
      { ret: r.AMOUNT_SELL_RETURN, id: "amount.sell", code: r.AMOUNT_SELL_CODE, hash: a.AMOUNT_SELL_HASH },
    ];
    this.known =
      rom.length > 0x40000 &&
      codeHash(rom, r.AMOUNT_LOOP[0], r.AMOUNT_LOOP[1]) === a.AMOUNT_LOOP_HASH &&
      codeHash(rom, r.AMOUNT_DRAW[0], r.AMOUNT_DRAW[1]) === a.AMOUNT_DRAW_HASH &&
      codeHash(rom, r.AMOUNT_DIGITS[0], r.AMOUNT_DIGITS[1]) === a.AMOUNT_DIGITS_HASH &&
      calls(rom, r.AMOUNT_LOOP_WAIT, r.WAIT_FRAME) &&
      calls(rom, r.AMOUNT_LOOP_WAIT + 4, r.READ_PAD) &&
      this.callers.every((c) => codeHash(rom, c.code[0], c.code[1]) === c.hash && calls(rom, c.ret, r.AMOUNT_LOOP[0]));
  }

  /** The amount entry the game is showing and waiting in, or null when there is none we are sure of. */
  read(m: MenuMachine): AmountEntry | null {
    if (!this.known) return null;
    const wait = waitingAt(m.rom, m.ram);
    if (!wait || wait.ret !== this.a.rom.AMOUNT_LOOP_WAIT) return null;
    // Above the wait's return: the place saved by the loop (a word), then the caller's return.
    const caller = this.callers.find((c) => c.ret === u32(m, wait.slot + 6));
    if (!caller) return null;
    const ram = this.a.ram;
    const amount = u16(m, ram.ENTRY_VALUE);
    const max = u16(m, ram.AMOUNT_MAX);
    const place = u16(m, ram.ROW_INDEX);
    const index = u16(m, ram.AMOUNT_RECORD);
    if (max > AMOUNT_LIMIT || amount > max || index >= this.a.TRADE_RECORDS_MAX) return null;
    const record = ram.TRADE_RECORDS + RECORD_SIZE * index;
    const places = u16(m, record + 8) & 0x8000 ? WHOLE_PLACES : ALL_PLACES;
    if (!places.includes(place)) return null;
    // The screen: the box's side, then the amount's five cells exactly as the game draws them,
    // the place in palette 0 and the rest in palette 3, and on the screen, not scrolled away.
    const font = fontBase(m);
    const word = (addr: number) => (m.vdp.vram[addr & 0xffff] << 8) | m.vdp.vram[(addr + 1) & 0xffff];
    if ((word(BOX_SIDE_AT) & 0x7ff) - font !== GLYPH_BOX_SIDE) return null;
    const glyphs = amountGlyphs(amount);
    for (let i = 0; i < glyphs.length; i++) {
      const w = word(AMOUNT_AT + 2 * i);
      if ((w & 0x7ff) - font !== glyphs[i]) return null;
      if (((w >> 13) & 3) !== (i === place ? LIT : UNLIT)) return null;
    }
    const at = planeOf(m, AMOUNT_AT);
    if (!at || !cellRect(m, at.plane, at.col, at.row, glyphs.length, 1)) return null;
    return { id: caller.id, amount, max, place, places };
  }
}
