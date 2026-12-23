// Gauntlet IV (Sega Genesis): the cartridge's facts, a wide view drawn from the maze in work RAM
// (wideview.ts), one Tweak (houserules.ts), the Exit pointer (wideview.ts) and Map and Status
// panels. Pure,
// so the same file runs in Node (server, tools, tests) and in the browser page.
//
// The panels run in the standalone page (panels.ts, status.ts, artmap.ts, companion/pagepanels.ts).
// The map is the maze in the game's own art (built by `watch`) or a simple one; there is no Node
// companion host.

import type { GameIdentity, GameModule } from "../../machine/src/game.ts";
import { identifyCartridge } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";
import { watch as artWatch } from "./artmap.ts";
import { gauntletStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

/**
 * The verified dump: US/Europe, September 1993 revision, header serial "GM T-48123 -00", region
 * "UE", header checksum valid, 1,048,576 bytes, no save memory, hashed with
 * packages/machine/src/hash.ts.
 */
export const FACTS: CartridgeFacts = {
  title: "Gauntlet IV",
  productCodes: ["T-48123"],
  romSize: 0x100000,
  verified: { D28E22207121F0E2980DD409B4FB24F9FB8967AE: { version: "US/Europe", crc32: "F9D60510" } },
};

export function identify(rom: Uint8Array): GameIdentity {
  return identifyCartridge(FACTS, rom);
}

export const game: GameModule = {
  id: "gauntlet-4",
  title: FACTS.title,
  identify,
  wideView,
  houseRules: HOUSE_RULES,
  watch(machine, feed) {
    const art = artWatch(machine, feed),
      style = gauntletStyleWatch(machine, feed);
    return {
      afterFrame() {
        art.afterFrame();
        style.afterFrame();
      },
      reset() {
        art.reset();
        style.reset();
      },
    };
  },
};
