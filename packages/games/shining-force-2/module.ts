// Shining Force II (Sega Genesis): the catalogue line, with this game's own recognition.
// Pure, so the same file runs in Node and in the browser page.
//
// The id, title and save facts come from the catalogue line (catalogue/games.ts), so saves and
// settings stay under the same id. Recognition is this game's own: the name in the header and the
// Japan product code, which the shared helper does not have. View: Fill uses this game's map
// (wideview.ts). The companion feed is on (companion.ts); the server serves this game's page only
// while it is the one playing. Tweaks (houserules.ts) are off by default.

import { forceGrid, nameMenu } from "../shared/nameentry.ts";
import { computeChecksum } from "../../machine/src/cartridge.ts";
import type { GameIdentity, GameModule } from "../../machine/src/game.ts";
import { crc32, hex8, sha1Hex } from "../../machine/src/hash.ts";
import { shiningForce2 } from "../catalogue/games.ts";
import { watch } from "./companion.ts";
import { houseRules } from "./houserules.ts";
import { atTitle } from "./scene.ts";
import { wideView } from "./wideview.ts";

/** The game's product code in the US header ("GM MK-1315 -00"), and the Japanese version's ("GM G-5521 ..."). */
export const PRODUCT_CODE = "MK-1315";
export const PRODUCT_CODE_JAPAN = "G-5521";
/** The size of the real cartridge image: 2 MB. A longer file is an overdump, a hack or a translation. */
export const ROM_SIZE = 0x200000;

// Dumps checked byte for byte: the dump marked as verified ("[!]"), header checksum valid.
const US_SHA1 = "22DEFC2E8E6C1DBB20421B906796538725B3D893";
export const VERIFIED: Record<string, { version: string; crc32: string }> = {
  [US_SHA1]: { version: "US", crc32: "4815E075" },
};

function ascii(data: Uint8Array, start: number, length: number): string {
  let s = "";
  for (let i = start; i < start + length; i++) s += data[i] >= 32 && data[i] < 127 ? String.fromCharCode(data[i]) : ".";
  return s.trimEnd();
}

/** Which version a header claims to be, from its region letters. */
function versionOf(regions: string): string {
  if (regions.includes("U") || regions === "4") return "US";
  if (regions.includes("E") || regions === "8") return "Europe";
  if (regions.includes("J") || regions === "1") return "Japan";
  return "unknown region";
}

export function identify(rom: Uint8Array): GameIdentity {
  const base = { size: rom.length, crc32: "", sha1: "", checksumValid: false };
  if (rom.length < 0x200)
    return { ...base, support: "not-this-game", version: null, message: "This file is too short to be a Genesis cartridge." };
  const serial = ascii(rom, 0x180, 14);
  const names = `${ascii(rom, 0x120, 48)} ${ascii(rom, 0x150, 48)}`;
  const named = /SHINING FORCE\s*(2|II)\b/.test(names);
  const coded = serial.includes(PRODUCT_CODE) || serial.includes(PRODUCT_CODE_JAPAN);
  if (!ascii(rom, 0x100, 16).startsWith("SEGA") || (!coded && !named)) {
    return {
      ...base,
      support: "not-this-game",
      version: null,
      message: "This is not a Shining Force II cartridge (neither its product code nor its name is in the header).",
    };
  }
  const sha1 = sha1Hex(rom);
  const checksumValid = computeChecksum(rom) === ((rom[0x18e] << 8) | rom[0x18f]);
  const found = { size: rom.length, crc32: hex8(crc32(rom)), sha1, checksumValid };
  const verified = VERIFIED[sha1];
  if (verified)
    return {
      ...found,
      support: "supported",
      version: verified.version,
      message: `Shining Force II, ${verified.version} version, verified dump.`,
    };
  // Other versions are unverified, so the version is what the header claims.
  const version = serial.includes(PRODUCT_CODE_JAPAN) ? "Japan" : versionOf(ascii(rom, 0x1f0, 3));
  if (rom.length !== ROM_SIZE) {
    return {
      ...found,
      support: "unsupported",
      version,
      message: `Not supported: this file is ${rom.length} bytes, and the cartridge is ${ROM_SIZE}. It is an overdump, a hack or a translation.`,
    };
  }
  if (!checksumValid) {
    return {
      ...found,
      support: "unsupported",
      version,
      message: "Not supported: the contents do not match the checksum in the header, so this is a bad dump, a hack or a translation.",
    };
  }
  return {
    ...found,
    support: "known-unverified",
    version,
    message: `Shining Force II, ${version} version: not yet checked here, so it may misbehave.`,
  };
}

export const game: GameModule = {
  ...shiningForce2,
  menuInput: nameMenu((rom) => identify(rom).sha1 === US_SHA1, forceGrid(0xaf90, 0x8805, 7, 0xffa4, 0x15d2a)),
  identify,
  // The header declares the save memory correctly (8 KB on the odd bytes of $200001-$203FFF,
  // battery-backed), so nothing about the cartridge needs overruling.
  buttonsHelp: "In the game <b>A</b> and <b>C</b> choose and <b>B</b> goes back.",
  // No game in progress: the logos, the opening, the title and the starting menus (scene.ts).
  atTitle,
  // View: Fill uses this game's map (wideview.ts).
  wideView,
  // Text lines, scene changes, map copies and save slots, for this game's panels.
  watch,
  // Tweaks: changes to the game, each off by default (houserules.ts).
  houseRules,
};
