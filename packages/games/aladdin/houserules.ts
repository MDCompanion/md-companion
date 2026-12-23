// The places come from the public Game Genie codes for this game (almarsguides.com), decoded to ROM
// addresses and read here instruction by instruction on the USA file. The sum the start-up code at
// $200 makes does not stop a patched ROM: the module test boots each patched ROM and plays it by
// buttons until the Tweak is shown to work.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * Lives (one ASCII digit at $FF7E3C): losing one runs `move.b $FF7E3C,d0`, `subq.b #1,d0`,
 * `move.b d0,$FF7E3C` at $1A90B8; the `subq` at $1A90BE becomes `nop`, so the digit is written back
 * unchanged.
 */
export const INFINITE_LIVES: RomPatch = { id: "infinite-lives", edits: [{ at: 0x1a90be, expect: bytes("5300"), put: bytes("4e71") }] };

/**
 * Apples (two ASCII digits at $FFEFE0): a throw runs `subq.b #1,$FFEFE1` at $1B036A, then carries
 * into the tens. It becomes `tst.b $FFEFE1` (same length), and the carry test after it
 * (`cmpi.b #'0'` / `bcc`) then always skips the carry.
 */
export const INFINITE_APPLES: RomPatch = {
  id: "infinite-apples",
  edits: [{ at: 0x1b036a, expect: bytes("5339 00ff efe1"), put: bytes("4a39 00ff efe1") }],
};

/**
 * Health (the byte at $FFEFFA, its largest at $FFEFFB): a hit runs `subq.b #1,$FFEFFA` at $1B041A,
 * then starts the flashing time after a hit. It becomes `tst.b $FFEFFA`: the hit still knocks and
 * flashes, and health stays.
 */
export const INFINITE_HEALTH: RomPatch = {
  id: "infinite-health",
  edits: [{ at: 0x1b041a, expect: bytes("5339 00ff effa"), put: bytes("4a39 00ff effa") }],
};

/**
 * Continues (the byte at $FF7E3F): taking one at the game-over screen runs `subq.b #1,$FF7E3F` at
 * $1B0A1C. It becomes `tst.b $FF7E3F`, so the count stays.
 */
export const INFINITE_CONTINUES: RomPatch = {
  id: "infinite-continues",
  edits: [{ at: 0x1b0a1c, expect: bytes("5339 00ff 7e3f"), put: bytes("4a39 00ff 7e3f") }],
};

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
    id: "apples",
    label: "Apples",
    normal: "Normal",
    changed: "Infinite",
    hint: "Throwing an apple does not use one up.",
    patch: INFINITE_APPLES,
  },
  {
    id: "health",
    label: "Health",
    normal: "Normal",
    changed: "No damage",
    hint: "A hit still knocks Aladdin back but takes no health.",
    patch: INFINITE_HEALTH,
  },
  {
    id: "continues",
    label: "Continues",
    normal: "Normal",
    changed: "Infinite",
    hint: "Continuing after the game is over does not use one up.",
    patch: INFINITE_CONTINUES,
  },
];
