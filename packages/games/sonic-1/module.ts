// Sonic the Hedgehog (the first game, Sega Genesis): what is true of this game only. Pure.
//
// Identification and a wide view that draws the level beyond the console's picture from the
// game's own layout in work RAM (wideview.ts). No rule changes. Panels in pagepanels.ts, in the
// game's own look (gamestyle.ts), and the act checks in bot/play.ts.

import type { GameIdentity, GameModule } from "../../machine/src/game.ts";
import { identifyCartridge } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";
import { sonicStyleWatch } from "./gamestyle.ts";
import { wideView } from "./wideview.ts";

/**
 * The verified dump: revision 01, header serial "GM 00004049-01", region "JUE", header checksum
 * $AFC7 valid, 524,288 bytes, no save memory; the hash is packages/machine/src/hash.ts's.
 */
export const FACTS: CartridgeFacts = {
  title: "Sonic the Hedgehog",
  productCodes: ["00004049"],
  romSize: 0x80000,
  verified: { "69E102855D4389C3FD1A8F3DC7D193F8EEE5FE5B": { version: "Revision 01", crc32: "AFE05EEE" } },
};

export function identify(rom: Uint8Array): GameIdentity {
  return identifyCartridge(FACTS, rom);
}

export const game: GameModule = {
  id: "sonic-1",
  title: FACTS.title,
  identify,
  // The level drawn beyond the picture from the game's layout, in a normal act only.
  wideView,
  // The game look for the second screen, read from the ROM (gamestyle.ts).
  watch: sonicStyleWatch(),
};
