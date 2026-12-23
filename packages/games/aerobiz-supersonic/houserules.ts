// No ROM sum to keep: the only sum routine ($F552) checks a save slot in battery memory, not the
// ROM. The game's own Message speed setting (Fast, Medium, Slow; the word at $FF0008, read by the
// timed message wait at $1E2F4) already shortens messages, so no Tweak repeats it.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * Fades. Every screen change fades out ($4CB6) and in ($4D04) over eight palette levels, waiting
 * the caller's frame count after each: about 24 frames a fade on the screens measured, some fifteen
 * fades a turn. The level now moves by seven ($4CF8 `subq.w #1,d2` and $4D46 `addq.w #1,d2`
 * become #7), so each fade shows only its first and last level and the loops still end where they
 * did: about 6 frames a fade.
 */
export const QUICK_FADES: RomPatch = {
  id: "quick-fades",
  edits: [
    { at: 0x4cf8, expect: bytes("5342 4a42"), put: bytes("5f42 4a42") },
    { at: 0x4d46, expect: bytes("5242 0c42"), put: bytes("5e42 0c42") },
  ],
};

/**
 * Prices. Each is the airline's cash (the long at +6 of its record, $FF0018 + $24 per airline)
 * losing the price: a new route at $37F3E, new planes at $2DD56, a business venture at $D8DC. The
 * public Game Genie codes AK9T-GA38, AMRT-EA40 and AMNA-AA86 branch over these; here each
 * `sub.l d0,6(aN)` becomes the same-size `tst.l 6(aN)`, and the next instruction does not use the
 * flags.
 */
export const FREE_ROUTES: RomPatch = {
  id: "free-routes",
  edits: [{ at: 0x37f3e, expect: bytes("91ab 0006"), put: bytes("4aab 0006") }],
};
export const FREE_PLANES: RomPatch = {
  id: "free-planes",
  edits: [{ at: 0x2dd56, expect: bytes("91ac 0006"), put: bytes("4aac 0006") }],
};
export const FREE_VENTURES: RomPatch = {
  id: "free-ventures",
  edits: [{ at: 0xd8dc, expect: bytes("91ac 0006"), put: bytes("4aac 0006") }],
};

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "fades",
    label: "Screen fades",
    normal: "Normal",
    changed: "Quick",
    hint: "Screens fade in and out at once (about a tenth of a second instead of 0.4). For shorter messages, set Message speed to Fast in the game's own settings.",
    patch: QUICK_FADES,
  },
  {
    id: "routes",
    label: "New routes",
    normal: "Normal",
    changed: "Free",
    hint: "Opening a route costs nothing. Other costs are unchanged.",
    patch: FREE_ROUTES,
  },
  {
    id: "planes",
    label: "New planes",
    normal: "Normal",
    changed: "Free",
    hint: "Buying planes costs nothing. Other costs are unchanged.",
    patch: FREE_PLANES,
  },
  {
    id: "ventures",
    label: "Business ventures",
    normal: "Normal",
    changed: "Free",
    hint: "Starting a business venture costs nothing.",
    patch: FREE_VENTURES,
  },
];
