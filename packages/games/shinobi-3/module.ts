// Shinobi III (Sega Genesis): what is true of this game only. Pure.
//
// Identification and a wide view that continues the scroll planes sideways as far as the game keeps
// them true (wideview.ts). The standalone panels read the running round and recent movement.
// The catalogue also has a line for this game (id "shinobi-3"); this module is asked first.

import type { GameIdentity, GameModule } from "../../machine/src/game.ts";
import { identifyCartridge } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";
import { foreground } from "./foreground.ts";
import { s16 } from "../shared/bytes.ts";
import { stripWatch } from "./gamestyle.ts";
import { wideView } from "./wideview.ts";

/**
 * The verified dump: a Steam release file, header serial "MK-1136", region "U", header checksum
 * $0C42 valid, 1,048,576 bytes, no save memory; the hash is packages/machine/src/hash.ts's.
 */
export const FACTS: CartridgeFacts = {
  title: "Shinobi III: Return of the Ninja Master",
  productCodes: ["MK-1136"],
  romSize: 0x100000,
  verified: { "1E07D7998E3048FCFBA4238AE96496460E91B3A5": { version: "US", crc32: "5381506F" } },
};

export function identify(rom: Uint8Array): GameIdentity {
  return identifyCartridge(FACTS, rom);
}

export const game: GameModule = {
  // Not "shinobi-3": the catalogue's line has that id, and the library lists one game per id.
  id: "shinobi-iii",
  title: FACTS.title,
  identify,
  // The planes continued left and right while a round is in play (wideview.ts).
  wideView,
  watch(m, feed) {
    const strip = stripWatch(m, feed);
    let fresh = true;
    return {
      reset() {
        strip.reset();
        fresh = true;
      },
      afterFrame() {
        strip.afterFrame();
        if (feed.holding || (!fresh && m.frame % 6)) return;
        const data = foreground(m);
        if (data) {
          fresh = false;
          feed.push(
            "shinobi-ground",
            { x: String(s16(m.ram, 0xe000)), y: String(s16(m.ram, 0xe004)), section: String(m.ram[0x37a8]) },
            data,
          );
        }
      },
    };
  },
};
