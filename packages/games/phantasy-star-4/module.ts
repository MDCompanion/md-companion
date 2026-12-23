// Phantasy Star IV (Sega Genesis): what is true of this game only: the cartridge, the wide view's
// rules, the panels and the Tweaks. Pure, so the same file runs in Node (server, tools, tests) and in
// the browser page.

import type { GameIdentity, GameModule } from "../../machine/src/game.ts";
import { identifyCartridge } from "../identify.ts";
import { wideViewForBuilds } from "../shared/builds.ts";
import type { CartridgeFacts } from "../identify.ts";
import { wideView } from "./wideview.ts";
import { houseRules } from "./houserules.ts";
import { watch } from "./artmap.ts";

/** The game's product code in the US header's serial field at $180. */
export const PRODUCT_CODE = "MK-1307";
/** The size of the real cartridge image: 3 MB. A longer or shorter file is an overdump, a hack or a translation. */
export const ROM_SIZE = 0x300000;

/**
 * The verified dump: marked "[!]", header checksum valid; the hash is packages/machine/src/hash.ts's.
 */
export const VERIFIED: Record<string, { version: string; crc32: string }> = {
  BC7FF6D6A8408F38562BC610F24645CAD6C42629: { version: "US", crc32: "FE236442" },
};

const TITLE = "Phantasy Star IV";

/**
 * Recognition by the shared rules (identify.ts). The layout samples are the reset and level-6
 * handlers' code. The Japanese release has another product code and moved code.
 */
export const FACTS: CartridgeFacts = {
  title: TITLE,
  productCodes: [PRODUCT_CODE],
  otherCodes: ["5524"],
  romSize: ROM_SIZE,
  verified: VERIFIED,
  builds: [
    { core: "03DDEC4D031BDF88FE9373F1F8FADE1AFA7B31B7", size: ROM_SIZE, name: "US", layout: "same" },
    { core: "ED827FF67A3A5F5E9E9B1831B42A839811D177DF", size: ROM_SIZE, name: "Japan", layout: "other", extras: true },
    // The Japanese build as the Steam collection ships it: changed in places and padded to 4 MB,
    // so the Japan core above does not match it. Its own table was measured.
    {
      core: "5FDFB3459533F6AE9035D18A583242582B115B04",
      size: 0x400000,
      name: "Japan (Sega Mega Drive and Genesis Classics)",
      layout: "other",
      extras: true,
    },
    // A fan retranslation (Working Designs script, v8.5), expanded to 3,213,844 bytes. Its code
    // has moved, so the layout samples are not where the US build has them, but every one of them
    // and every Tweak hook holds the US bytes at a new address (houserules.ts, WD_HOOK). Work RAM
    // is the US build's: the boot route's RAM tests (map, camera, routine, window) passed at every
    // step, and the party and area-map panels read the same values as on the US build at the town
    // (only the hero's name differs, as the script renames him).
    {
      core: "BFD2FB1BD4546DE061C11EE6CDF8DE2C732E305D",
      size: 0x310a14,
      name: "Working Designs retranslation, v8.5",
      layout: "other",
      extras: true,
    },
  ],
  layoutOf: "US",
  layoutSamples: [
    { at: 0x220, hex: "4ab900a1000866064a7900a1000c667c" },
    { at: 0x524, hex: "4a38ef12670000fa31d6ef2208380003" },
    { at: 0x534, hex: "ef23670000ec33fc010000a111000839" },
  ],
  layoutPatches: houseRules.map((r) => r.patch),
};

export function identify(rom: Uint8Array): GameIdentity {
  return identifyCartridge(FACTS, rom);
}

export const game: GameModule = {
  id: "phantasy-star-4",
  title: TITLE,
  identify,
  // A picture bigger than the console's in towns and fields, drawn from the map the game keeps
  // in memory (wideview.ts). The player's View setting chooses it.
  // The Japanese builds keep the US table: the disassembly's region check does not move these
  // addresses, and the boot button list drew the map from them (wide view matched).
  wideView: wideViewForBuilds(FACTS, wideView, [
    "Japan",
    "Japan (Sega Mega Drive and Genesis Classics)",
    "Working Designs retranslation, v8.5",
  ]),
  watch,
  // The player's Tweaks page (houserules.ts).
  houseRules,
};
