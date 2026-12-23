// Phantasy Star II (Sega Genesis): the cartridge's facts, its wide view (wideview.ts), its Tweaks
// (houserules.ts) and the map panel. Pure, so the same file runs in Node (server, tools, tests) and in
// the browser page. The map panel is a companion beside the picture: a dungeon floor as the floor map
// (dungeon.ts), a town or the field as the game's own art (artmap.ts). It keeps the last map through a
// battle.

import type { GameIdentity, GameModule } from "../../machine/src/game.ts";
import { identifyCartridge } from "../identify.ts";
import { wideViewForBuilds } from "../shared/builds.ts";
import { houseRules } from "./houserules.ts";
import { wideView } from "./wideview.ts";
import { watch as artWatch } from "./artmap.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import { PS2_STYLE } from "./gamestyle.ts";
import type { CartridgeFacts } from "../identify.ts";

/**
 * The verified dump: revision 02, header checksum valid, 786,432 bytes, hashed with
 * packages/machine/src/hash.ts. Other builds and the layout test (core fingerprints of the other
 * builds; the samples are the reset, level-4 and level-6 handlers' code).
 */
export const FACTS: CartridgeFacts = {
  title: "Phantasy Star II",
  productCodes: ["00005501"],
  romSize: 0xc0000,
  verified: { "0711080E968490A6B8C5FAFBB9DB3E62BA597231": { version: "US/Europe, revision 02", crc32: "" } },
  builds: [
    { core: "FBBD0295C926560E1A28E10F88BB2A0E8CA7F298", size: 0xc0000, name: "US/Europe, revision 02", layout: "same" },
    { core: "349E6E6636AE059F41425B4082EFC9D6E1E8F786", size: 0xc0000, name: "US/Europe, revision 01", layout: "same" },
    { core: "AF9C07B3C4091BD6E0631A404A7E3EEB77DE8ACE", size: 0xc0000, name: "Brazil, revision 01", layout: "same" },
    { core: "4747E457FEEA9BD5468D8475ED0EAAA8A1F78B29", size: 0xc0000, name: "Japan", layout: "other" },
  ],
  layoutOf: "US/Europe, revision 02",
  layoutSamples: [
    { at: 0x206, hex: "103900a100010200000f670a" },
    { at: 0x5c6a, hex: "4e73704013c000a1000913c000a1000b" },
    { at: 0x5a90, hex: "48e7fffe4a38f62a676c303900c00004" },
  ],
  layoutPatches: houseRules.map((r) => r.patch),
};

export function identify(rom: Uint8Array): GameIdentity {
  return identifyCartridge(FACTS, rom);
}

export const game: GameModule = {
  id: "phantasy-star-2",
  title: FACTS.title,
  identify,
  // A picture bigger than the console's on map screens (wideview.ts). No Japanese build is named: the
  // boot button list stays in mode $18 and never reaches a map, so none of its addresses was confirmed
  // and the wide view stays off.
  wideView: wideViewForBuilds(FACTS, wideView, []),
  houseRules,
  watch(machine, sink) {
    const art = artWatch(machine, sink);
    const style = gameStyleWatch(PS2_STYLE)(machine, sink);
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
