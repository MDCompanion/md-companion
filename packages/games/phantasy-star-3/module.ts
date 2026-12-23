// Phantasy Star III (Sega Genesis): what is true of this game only. Pure, so the same file runs in
// Node (server, tools, tests) and in the browser page.

import type { GameIdentity, GameModule } from "../../machine/src/game.ts";
import { identifyCartridge } from "../identify.ts";
import { wideViewForBuilds } from "../shared/builds.ts";
import { houseRules } from "./houserules.ts";
import { wideView } from "./wideview.ts";
import type { CartridgeFacts } from "../identify.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import { ps3Style } from "./gamestyle.ts";
import { watch as artWatch } from "./artmap.ts";

/**
 * The verified dump: marked "[!]", US/Europe, header checksum valid, 786,432 bytes; the hash is
 * packages/machine/src/hash.ts's.
 */
export const FACTS: CartridgeFacts = {
  title: "Phantasy Star III",
  productCodes: ["1303"],
  romSize: 0xc0000,
  verified: { "59D4914E652672FD1E453C76B8250D17E8CA154E": { version: "US/Europe", crc32: "" } },
  // Other builds and the layout test (the samples are the level-6
  // handler's code). The Japanese release has another product code and moved code.
  otherCodes: ["5503"],
  builds: [
    { core: "C8EE802699EDB39F1443A0D807E94A78F5D87272", size: 0xc0000, name: "US/Europe", layout: "same" },
    { core: "1D0EB8E5DC354BFC7113E3BB0D4F8C2E9F87481D", size: 0xc0000, name: "Brazil", layout: "same" },
    { core: "BBD19A3D07457A96813D74B7E2F2089F2910E6D3", size: 0xc0000, name: "Japan", layout: "other", extras: true },
  ],
  layoutOf: "US/Europe",
  layoutSamples: [
    { at: 0x382, hex: "48e7ffff08f80007d00408380006d006" },
    { at: 0x392, hex: "663408380003d006662c61006a9c6100" },
    { at: 0x3a2, hex: "6efc61006afa61006dfc343c00a04e71" },
  ],
  layoutPatches: houseRules.map((r) => r.patch),
};

export function identify(rom: Uint8Array): GameIdentity {
  return identifyCartridge(FACTS, rom);
}

export const game: GameModule = {
  id: "phantasy-star-3",
  title: FACTS.title,
  identify,
  // A picture bigger than the console's on map screens (wideview.ts).
  // The Japanese build keeps this table: its region check moves name buffers only, and the
  // boot buttons reached a map the table drew (wide view matched).
  wideView: wideViewForBuilds(FACTS, wideView, ["Japan"]),
  // The player's Tweaks page (houserules.ts).
  houseRules,
  // The game-art map of the map walked for the Map panel (artmap.ts), and the window look for
  // "Second screen theme: Game", the field's or the battle's (gamestyle.ts).
  watch(machine, sink) {
    const art = artWatch(machine, sink);
    const style = gameStyleWatch(ps3Style)(machine, sink);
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
