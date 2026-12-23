// The two palette ramps use D7 for the divisor and loop count.
// Set both counts to two, keeping the last colour exactly the same.
import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

export const fades: HouseRule = {
  id: "fades",
  label: "Screen fades",
  normal: "Normal",
  changed: "Quick",
  hint: "Shorten the fades between setup screens. The park clock keeps its normal pace.",
  // $1F9A2E adds longs up to the check data at $1F9A00. Use the final
  // padding long immediately before that table to keep the sum unchanged.
  patch: balancer(4, 0xffffffff)(
    "quick-fades",
    [
      // Fade in from level one. Fade out begins one step below full.
      { at: 0x21ac, expect: bytes("3e00 7c01"), put: bytes("7e02 7c01") },
      { at: 0x21ca, expect: bytes("3e00 3c00"), put: bytes("7e02 3c07") },
    ],
    0x1f99fc,
  ),
};
