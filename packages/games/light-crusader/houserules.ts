import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { patchFits } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

// New-file setup writes one word to the purse. The European routine is earlier.
function purse(at: number): RomPatch {
  // The boot loop sums words through the padded end of the image.
  return balancer(2, 0xffff)("starting-gold", [{ at, expect: bytes("31fc 00c8 f028"), put: bytes("31fc 0190 f028") }], 0x1ffffe);
}
const us = purse(0x22c58),
  eu = purse(0x22bf2);
export const startingGold: HouseRule = {
  id: "starting-gold",
  label: "Starting gold",
  normal: "200 GP",
  changed: "400 GP",
  hint: "Applies to new files only.",
  patch: us,
  patchFor: (rom) => [us, eu].find((p) => patchFits(rom, p)) ?? null,
};
