// Starflight (Sega Genesis): recognition, the save memory the header does not declare and the title
// rules, with the wide view (wideview.ts, terrain.ts), the companion's watchers (companion.ts), the
// menu input and the Tweaks joined to them. Pure, so the same file runs in Node and in the browser page.
//
// - Recognition: product code T-50216, the 1 MB image, the verified dumps of revisions 00 and 01; the
//   addresses of both are in addresses.ts.
// - Save memory: 8 KB on the odd bytes of $200001-$203FFF, two slots of 2,048 bytes each written
//   twice; the header declares none, so emulators that trust the header lose the game's own saves.
// - Title rules: the location class at $FFC4A0 is 0 on the title; Start counts as A there.

import type { SaveMemory } from "../../machine/src/cartridge.ts";
import type { GameIdentity, GameModule } from "../../machine/src/game.ts";
import { buttonMask } from "../../machine/src/genesis.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { identifyCartridge } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";
import { REV01, addressesOf, headerRevision } from "./addresses.ts";
import type { Revision } from "./addresses.ts";
import { watch } from "./companion.ts";
import { menuInput } from "./menuinput.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

/** The product code in the header ("GM T-50216 -00" or "-01"). */
export const PRODUCT_CODE = "T-50216";
/** The real cartridge image: 1 MB. The game never sees bytes after it (an overdump's tail). */
export const ROM_SIZE = 0x100000;

/** The verified ("[!]") dumps, by SHA-1 of the whole file. */
export const SHA1_REV01 = "41722D8C0B4865CA8044FB53A818B13EDED758FC";
export const SHA1_REV00 = "24252CA934BE3F005436CDB85671413A9E6B0489";

/**
 * Both verified dumps are "supported": the frame by frame proof on this machine was made with revision
 * 01; revision 00 is the same program at other addresses (addresses.ts), and every extra is tested on
 * it too (test/revision.test.ts). The overdumps of either are recognised by their first megabyte with
 * the header left out (identify.ts) and get the extras of their revision.
 */
export const FACTS: CartridgeFacts = {
  title: "Starflight",
  productCodes: [PRODUCT_CODE],
  romSize: ROM_SIZE,
  verified: {
    [SHA1_REV01]: { version: "US/Europe, revision 01", crc32: "1217DBEA" },
    [SHA1_REV00]: { version: "US/Europe, revision 00", crc32: "D550C928" },
  },
  builds: [
    { core: "B85B4695EC4B9AB260C8A450310E457B09AEC088", size: ROM_SIZE, name: "US/Europe, revision 01", layout: "same" },
    { core: "F486BFE0511761CBC838A91D99C037C5617BB8B8", size: ROM_SIZE, name: "US/Europe, revision 00", layout: "other", extras: true },
  ],
};

/** The revision the header's product code names ("-00" or "-01"), or null. */
export function revisionOf(rom: Uint8Array): Revision | null {
  return rom.length < 0x200 ? null : headerRevision(rom);
}

export function identify(rom: Uint8Array): GameIdentity {
  const id = identifyCartridge(FACTS, rom);
  if (id.support === "not-this-game" || id.version?.includes("revision")) return id;
  // Not a known build: say which revision the header claims.
  const revision = revisionOf(rom);
  const version = revision ? `${id.version}, revision ${revision}` : id.version;
  // The extras have addresses for both revisions; a header that names neither gets none.
  return revision ? { ...id, version } : { ...id, version, extras: false };
}

/**
 * The save memory the game uses and the header does not declare: 8,192 bytes on the odd bytes
 * of $200001-$203FFF, kept by a battery. The ROM is 1 MB, so there is no switch.
 */
export const SAVE_MEMORY: SaveMemory = { start: 0x200001, end: 0x203fff, lane: "odd", battery: true };

/**
 * The game's location class: 0 on the logos, the title, its menu and the name entry. Only its low
 * byte ($FFC4A1) counts: the title menu sets the high byte to $FF when it lists saved games, and a
 * game loaded from a slot keeps it ($FF02 in flight); the game's save holds only the low byte.
 */
export const LOCATION_CLASS = REV01.ram.LOCATION_CLASS;
/** The first return address on the 68000 stack ($FFFFF4) while the title screen's code runs. */
export const TITLE_STACK_TOP = REV01.rom.TITLE;
// Both are revision 01's, kept for its tests; the rules below read the table of the ROM being played.

function word(m: Genesis, at: number): number {
  return (m.ram[at] << 8) | m.ram[at + 1];
}

/** No game in progress: the location class is 0 (logos, opening, title, its menu, name entry). */
export function atTitle(m: Genesis): boolean {
  return m.ram[addressesOf(m.rom).ram.LOCATION_CLASS + 1] === 0;
}

/**
 * The title screen listens for its button: the location class is 0, the title's code is the one running
 * (its return address at the base of the stack), and the game read the controller during the last
 * frame. Measured: the logos read the controller but run from elsewhere; A is answered from the first
 * frame the title reads it.
 */
export function titleReady(m: Genesis, padReadsLastFrame: number): boolean {
  const a = addressesOf(m.rom);
  const stackTop = ((word(m, a.ram.STACK_TOP) << 16) | word(m, a.ram.STACK_TOP + 2)) >>> 0;
  return atTitle(m) && stackTop === a.rom.TITLE && padReadsLastFrame > 0;
}

const START = buttonMask("Start");
const A = buttonMask("A");

/**
 * On the title screen the game answers only to A; Start merely replays the opening, which looks like a
 * reset. Everyone presses Start (Enter) there, so while no game is in progress Start is given to the
 * game as A. Elsewhere buttons are unchanged.
 */
export function mapButtons(m: Genesis, mask: number): number {
  return mask & START && atTitle(m) ? (mask & ~START) | A : mask;
}

export const game: GameModule = {
  id: "starflight",
  title: "Starflight",
  identify,
  cartridge: { save: SAVE_MEMORY },
  atTitle,
  titleReady,
  // Start answers the title too, as A (mapButtons); the hint names the keys for both.
  titleButtons: ["Start", "A"],
  mapButtons,
  // What the game tells the companion: its text routines, text planes and save slots.
  watch,
  // A bigger picture in flight, on a planet's surface and in the starport's corridor.
  wideView,
  // Made for the wide view: Fill at Zoom 4x until the player chooses otherwise.
  settingDefaults: { view: "fill", zoom: "4" },
  // The mouse, a tap and the number keys in the game's own menus: an option, off by default (menuinput.ts).
  menuInput,
  // Tweaks (houserules.ts): a soft landing, off by default.
  houseRules: HOUSE_RULES,
  buttonsHelp:
    "In the game <b>A</b> chooses and <b>C</b> goes back; on the title screen <b>Start</b> works as <b>A</b>. In flight <b>Start</b> opens the menu with the game's two save slots.",
};
