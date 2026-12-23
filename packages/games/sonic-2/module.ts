// Sonic the Hedgehog 2 (Sega Genesis): what is true of this game only. Pure.
//
// Identification and a wide view that draws the level beyond the console's picture from the
// game's own layout in work RAM (wideview.ts), by the rules Sonic the Hedgehog's wide view uses.
// Status and the local map run in the page, in the game's own look (gamestyle.ts).

import type { GameIdentity, GameModule } from "../../machine/src/game.ts";
import { identifyCartridge } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";
import { sonic2StyleWatch } from "./gamestyle.ts";
import { wideView } from "./wideview.ts";

/**
 * The verified dump: revision 01 (the disassembly's default build), header serial "GM 00001051-01",
 * header checksum $D951 valid, 1,048,576 bytes, no save memory.
 */
export const FACTS: CartridgeFacts = {
  title: "Sonic the Hedgehog 2",
  productCodes: ["00001051"],
  romSize: 0x100000,
  verified: { "8BCA5DCEF1AF3E00098666FD892DC1C2A76333F9": { version: "Revision 01", crc32: "7B905383" } },
};

export function identify(rom: Uint8Array): GameIdentity {
  return identifyCartridge(FACTS, rom);
}

export const game: GameModule = {
  id: "sonic-2",
  title: FACTS.title,
  identify,
  // The level drawn beyond the picture from the game's layout, in a one-player act only.
  wideView,
  // The game look for the second screen, read from the ROM (gamestyle.ts).
  watch: sonic2StyleWatch(),
};
