// Ys III (Sega Genesis): the catalogue line, plus recognition of a translation by the game's
// code rather than the whole file. Pure.
//
// The verified US dump is still recognised by its SHA-1 (identify.ts). A longer
// file with the same product code is the supported build when the decompressor is still the
// one Data Crystal names at ROM $A7A (notes page, address only; the bytes below were read from
// the fan retranslation, which keeps that routine).

import { wideView } from "./wideview.ts";
import type { GameModule } from "../../machine/src/game.ts";
import { ys3 } from "../catalogue/games.ts";
import { identifyCartridge } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";

const facts: CartridgeFacts = {
  title: ys3.title,
  productCodes: ["T-49146"],
  romSize: 0x100000,
  verified: { B3331B41A9A5E2C3F4FB3B64C5B005037A3B6FDD: { version: "US (dump)", crc32: "" } },
  layoutOf: "US",
  // The decompressor at $A7A. Two runs, so a short coincidence is not enough.
  layoutSamples: [
    { at: 0xa7a, hex: "7e0048e7fffe21cf" },
    { at: 0xa82, hex: "e1bc58892c194a87" },
  ],
};

export const game: GameModule = {
  ...ys3,
  wideView,
  identify: (rom) => identifyCartridge(facts, rom),
};
