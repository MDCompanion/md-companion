// Makes the lines of data in games.ts into game modules. Pure, so the same file runs in Node and in
// the browser page.
//
// A catalogued game is recognised by the same shared rules as the games with modules
// (identify.ts): a verified file by its SHA-1, another copy by its product code, size and header
// checksum. On its own it gets every generic feature of the player (play, the cartridge's own
// saves, saved states, rewind, speed, filters, key and pad remapping, its own saves and settings
// folder) and nothing game-specific: no wide view, no Tweaks, no companion. Titles are product
// names.

import type { ConsoleRegion, GameIdentity, GameModule } from "../../machine/src/game.ts";
import { computeChecksum } from "../../machine/src/cartridge.ts";
import type { SaveMemory } from "../../machine/src/cartridge.ts";
import { crc32, hex8, sha1Hex } from "../../machine/src/hash.ts";
import { identifyCartridge } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";

/**
 * What the machine can do for the game, as checked by running it:
 * "runs": boots and plays, nothing unhandled seen;
 * "warnings": boots and plays, but something the cartridge has is not built (`needs` says what);
 * "no": does not run here (`needs` says why); the library does not list it.
 */
export type CatalogueRuns = "runs" | "warnings" | "no";

export interface CatalogueEntry {
  /** Folder-safe name: saves under local/runtime-save/<id>, settings under "<id>.". */
  id: string;
  title: string;
  /** Product codes as written in the header's serial field (the number part). Empty: known by `files` only. */
  codes: string[];
  /** The cartridge's size in bytes. */
  size: number;
  /** Files checked here: SHA-1 (upper case) to a word for the version and the file it came from. */
  files: Record<string, string>;
  /** The save memory the cartridge has: none, battery RAM (described by the header) or a serial EEPROM. */
  save: "none" | "ram" | "eeprom";
  /** Which wires a serial EEPROM uses. Absent unless `save` is "eeprom". */
  eeprom?: "sega" | "ea";
  /**
   * Battery memory the header does not declare but the cartridge has (8 KB on the odd bytes at
   * $200001 for every game here that needs it); given to the machine in place of the header's.
   */
  undeclaredSave?: SaveMemory;
  /** Files of the game this player cannot run (SHA-1 to the missing hardware), refused with the reason. */
  refused?: Record<string, string>;
  /**
   * Files that need another console than "overseas, 60 Hz" (SHA-1 to the region). Only the
   * files checked here: another copy, or a cartridge made for several regions, keeps the default.
   */
  regions?: Record<string, ConsoleRegion>;
  /** True when the header declares the 6-button pad. */
  sixButton?: boolean;
  runs: CatalogueRuns;
  /** For "warnings" and "no": the missing hardware, in a few plain words. */
  needs?: string;
}

export function factsOf(e: CatalogueEntry): CartridgeFacts {
  const verified: CartridgeFacts["verified"] = {};
  for (const [sha1, version] of Object.entries(e.files)) verified[sha1] = { version, crc32: "" };
  return { title: e.title, productCodes: e.codes, romSize: e.size, verified };
}

/** For a game with no usable product code in its header: its checked files only. */
function byFileOnly(e: CatalogueEntry, rom: Uint8Array): GameIdentity {
  const base = { size: rom.length, crc32: "", sha1: "", checksumValid: false };
  if (rom.length !== e.size) return { ...base, support: "not-this-game", version: null, message: `This is not a ${e.title} cartridge.` };
  const sha1 = sha1Hex(rom);
  const version = e.files[sha1];
  if (!version) return { ...base, support: "not-this-game", version: null, message: `This is not a ${e.title} cartridge.` };
  const checksumValid = computeChecksum(rom) === ((rom[0x18e] << 8) | rom[0x18f]);
  return {
    size: rom.length,
    crc32: hex8(crc32(rom)),
    sha1,
    checksumValid,
    support: "supported",
    version,
    message: `${e.title}, ${version} version, verified dump.`,
  };
}

/** European timing, including the taller picture when the game switches it on. */
const FIFTY_HZ = "Runs at 50 frames a second. A 240-line picture is drawn when the game asks for it.";

export function catalogued(e: CatalogueEntry): GameModule {
  const facts = factsOf(e);
  const identify = (rom: Uint8Array): GameIdentity => {
    const id = e.codes.length ? identifyCartridge(facts, rom) : byFileOnly(e, rom);
    const refusal = id.sha1 ? e.refused?.[id.sha1] : undefined;
    if (refusal && id.support !== "not-this-game")
      return {
        ...id,
        support: "unsupported",
        cannotRun: true,
        message: `${e.title}: this player cannot run this version yet (it needs ${refusal}).`,
      };
    if (id.support === "not-this-game" || id.support === "unsupported") return id;
    if (e.runs === "no")
      return {
        ...id,
        support: "unsupported",
        cannotRun: true,
        message: `${e.title}: this player cannot run it yet (it needs ${e.needs}).`,
      };
    if (e.runs === "warnings") return { ...id, message: `${id.message} Not built in this player: ${e.needs}.` };
    if (e.regions?.[id.sha1] === "europe") return { ...id, message: `${id.message} ${FIFTY_HZ}` };
    return id;
  };
  const game: GameModule = { id: e.id, title: e.title, identify };
  if (e.eeprom) game.cartridge = { save: null, eeprom: { lines: e.eeprom } };
  else if (e.undeclaredSave) game.cartridge = { save: e.undeclaredSave };
  if (e.sixButton) game.sixButton = true;
  const regions = e.regions;
  if (regions) game.region = (rom) => regions[sha1Hex(rom)];
  return game;
}
