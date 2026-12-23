// Light Crusader (Sega Genesis / Mega Drive): US and European releases, with a wide view, a
// starting-gold Tweak, a jump helper and a status panel (companion.ts, host.ts, companion/). Pure,
// so the same file runs in Node and in the browser page.
//
// Both verified dumps (US NTSC 60 Hz and Europe PAL 50 Hz) share the same work-RAM layout and ROM
// name tables; Europe runs on the PAL console register ($E0, 50 Hz) via `region()`. The Japanese
// and Korean cartridges carry another product code (G-005545) and are intentionally left out.
// Both cartridge headers declare 8 KB battery-backed SRAM on the odd bytes at $200001-$203FFF,
// which the machine reads directly without a cartridge override.

import { RoomView } from "./wideview.ts";
import { startingGold } from "./houserules.ts";
import { lcStyleWatch } from "./gamestyle.ts";
import type { ConsoleRegion, GameIdentity, GameModule } from "../../machine/src/game.ts";
import { sha1Hex } from "../../machine/src/hash.ts";
import { ascii, coreFingerprint, identifyCartridge } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";

/** The product code in the US and European headers ("GM MK-01187-00"). */
export const PRODUCT_CODE = "MK-01187";
/** The cartridge image size: 2 MB. */
export const ROM_SIZE = 0x200000;

/** The verified ("[!]") dumps, by SHA-1 of the whole file. US is listed first so it ranks ahead of Europe. */
export const SHA1_US = "DF58FBCBEDE4B9659740B5505641D4CC7DD1B7F8";
export const SHA1_EU = "4352AE7BA1316E4384C4632BE80F2FE277443F51";

/** Core fingerprints (SHA-1 of the 2 MB image with the $100-$1FF header zeroed). */
export const CORE_US = "B02876C2CAF60278BE1F74C14BE042F987B60A45";
export const CORE_EU = "4D80D853C3ED9D51C19DCF74B44D36D03F8D929B";

export const FACTS: CartridgeFacts = {
  title: "Light Crusader",
  productCodes: [PRODUCT_CODE],
  romSize: ROM_SIZE,
  verified: {
    [SHA1_US]: { version: "US", crc32: "BEB715DC" },
    [SHA1_EU]: { version: "Europe", crc32: "52C7252B" },
  },
  builds: [
    { core: CORE_US, size: ROM_SIZE, name: "US", layout: "same" },
    { core: CORE_EU, size: ROM_SIZE, name: "Europe", layout: "same" },
  ],
};

/** European timing, matching the catalogue's note for 50 Hz PAL releases. */
const FIFTY_HZ = "Runs at 50 frames a second. A 240-line picture is drawn when the game asks for it.";

/**
 * The European release sets region byte "A" (PAL Europe + Asia) at $1F0, which the default
 * header parser does not map to PAL on its own; name "europe" explicitly for the European build
 * and PAL-only headers so it boots with register $E0 at 50 Hz.
 */
export function region(rom: Uint8Array): ConsoleRegion | undefined {
  if (rom.length === ROM_SIZE && sha1Hex(rom) === SHA1_EU) return "europe";
  if (rom.length >= ROM_SIZE && coreFingerprint(rom, ROM_SIZE) === CORE_EU) return "europe";
  if (rom.length >= 0x200) {
    const code = ascii(rom, 0x1f0, 16).trim();
    if (code === "A" || code === "E" || code === "8") return "europe";
  }
  return undefined;
}

export function identify(rom: Uint8Array): GameIdentity {
  const id = identifyCartridge(FACTS, rom);
  if (id.support === "not-this-game" || id.support === "unsupported") return id;
  if (region(rom) === "europe") return { ...id, message: `${id.message} ${FIFTY_HZ}` };
  return id;
}

export const game: GameModule = {
  id: "light-crusader",
  title: "Light Crusader",
  identify,
  region,
  wideView: (machine) => new RoomView(machine),
  houseRules: [startingGold],
  watch: lcStyleWatch,
  buttonsHelp:
    "In play <b>B</b> attacks and talks, <b>C</b> jumps and confirms, <b>A</b> casts the selected spell, and <b>Start</b> opens the menu and floor map.",
};
