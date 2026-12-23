// The game checks itself at start: the routine at $3E2 adds up the ROM as 16-bit words from $200
// to the end given in the header ($1A4) and compares the total with the header word at $18E; a
// mismatch (the `bne` at $40A, which the public "master code" turns into a `bra`) never reaches the
// title. Each Tweak therefore also sets one word of the $FF padding at the end of the ROM
// ($7FF36-$7FFFF, after the last code, never read) to take away what its edits add to that sum.
// Each Tweak has its own word, so all can be on together.
//
// The places come from the public Game Genie codes for this game (almarsguides.com), decoded and
// read here instruction by instruction.

import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * The patch with one more edit at `spare` (an even address holding $FFFF) that takes away what the
 * edits add to the ROM's 16-bit sum of words, so the game's start-up check still passes.
 */
export const balancedWords = balancer(2, 0xffff);

/**
 * Lives (the word at $FF8F98): losing one runs `subq.w #1,$8F98.w` at $481E, and the `beq` after it
 * is the game over. It becomes `tst.w $8F98.w`, so the count stays and is never zero there. (The
 * public code instead points the subtraction at address 0.)
 */
export const INFINITE_LIVES = balancedWords(
  "infinite-lives",
  [{ at: 0x481e, expect: bytes("5378 8f98"), put: bytes("4a78 8f98") }],
  0x7fff0,
);

/**
 * The map: the plane's map has two forms, chosen by a story flag (the byte at $FFEEF3): three places
 * at first, then every place with its routes. Two checks of that flag decide which: `tst.b $EEF3.w`
 * then `beq.s` at $9C88 (which picture of the map is unpacked) and at $9F26 (which table of places
 * and cursor moves is used). Each `beq.s` becomes `nop`, so the full map is offered from the start;
 * the flag itself, which other parts of the game read, is left alone. (The public code `A4TA-ATCY`
 * only changes one cursor move in the first table, to a place not drawn on it.)
 */
export const ALL_PLACES = balancedWords(
  "all-places",
  [
    { at: 0x9c88, expect: bytes("671c"), put: bytes("4e71") },
    { at: 0x9f26, expect: bytes("6706"), put: bytes("4e71") },
  ],
  0x7fff2,
);

/**
 * The plunger (the byte at $FFEE48: 0 the first, 1 red, 2 green): the routine at $5052 sets it from
 * what has been found, `moveq #0,d0`, then `tst.b $EEED.w` / `beq.s` past `moveq #2,d0`; that `beq.s`
 * at $5058 becomes `nop`, so the green plunger is always the one held.
 */
export const GREEN_PLUNGER = balancedWords("green-plunger", [{ at: 0x5058, expect: bytes("6704"), put: bytes("4e71") }], 0x7fff4);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "lives",
    label: "Lives",
    normal: "Normal",
    changed: "Infinite",
    hint: "You keep all your lives when you die.",
    patch: INFINITE_LIVES,
  },
  {
    id: "all-places",
    label: "Places on the map",
    normal: "Three at first",
    changed: "All from the start",
    hint: "The plane's map shows every place and route from the start.",
    patch: ALL_PLACES,
  },
  {
    id: "plunger",
    label: "Plunger",
    normal: "Normal",
    changed: "Green from the start",
    hint: "Donald always holds the green plunger.",
    patch: GREEN_PLUNGER,
  },
];
