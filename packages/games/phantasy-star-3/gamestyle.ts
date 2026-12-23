// Phantasy Star III's window look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts).
// The window font is at tile 0 plus the character's ASCII code (the names are kept in plain letters,
// panels.ts), each letter in colour 1 on colour 2 of the window's palette line. Two kinds of window: on
// the field and in towns, plain rounded boxes on plane A (one corner tile, $9B, mirrored with the flip
// bits, the rest filled with tile $1F; white on grey); in battle, boxes on the window plane whose
// corners and sides are mirrored left to right only ($96 to $9A; pale yellow on dark blue, a yellow and
// white edge).

import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameStyleFacts } from "../shared/gamestyle.ts";

/** Marks in the window font at their ASCII codes (drawn as text from video memory). */
const MARKS = new Set("!\"',-./:;?[]");

/** The field's and towns' windows: found by their mirrored corners (shared findFrame). */
export const PS3_STYLE: GameStyleFacts = {
  fontTile: 0,
  lastCode: 0x7a,
  charOf(code) {
    const ch = String.fromCharCode(code);
    return /[0-9A-Za-z]/.test(ch) || MARKS.has(ch) ? ch : "";
  },
  textColour: 1,
  backColour: 2,
};

/** The battle's windows, on the window plane. */
export const PS3_BATTLE_STYLE: GameStyleFacts = {
  ...PS3_STYLE,
  frameTiles: [0x96, 0x97, 0x896, 0x98, 0x1f, 0x898, 0x99, 0x9a, 0x899],
};

/** The facts for the screen now shown: the battle's while the console shows its window plane. */
export function ps3Style(machine: Pick<Genesis, "vdp">): GameStyleFacts {
  const r = machine.vdp.reg;
  return r[17]! & 0x1f || r[18]! & 0x1f ? PS3_BATTLE_STYLE : PS3_STYLE;
}
