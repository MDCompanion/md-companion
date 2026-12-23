// Local game files for the tests that need them (skipped without them): the verified
// Starflight revision 01 ROM from the ROM folders the library looks in (local/config.json
// romFolders), and this repository's gitignored folders. Nothing here is committed game data.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";

/** This repository's root. */
export const ROOT = resolve(import.meta.dirname, "../../../..");

/** The path of a verified revision 01 file, or null. */
export function ownRomPath(): string | null {
  const found = findGames()
    .filter((g) => g.known.game === game)
    .flatMap((g) => [...(g.copies ?? [g])])
    .filter((c) => c.identity.support === "supported" && !!c.identity.version?.includes("revision 01"));
  return found.length ? found[0].path : null;
}

/** A verified revision 01 file as it is on disk (header and all), or null. */
export function ownRomFile(): Uint8Array | null {
  const path = ownRomPath();
  return path ? new Uint8Array(readFileSync(path)) : null;
}

/** A verified revision 00 file (the cartridge image, an overdump's tail left off), or null. */
export function ownRom00(): Uint8Array | null {
  const found = findGames()
    .filter((g) => g.known.game === game)
    .flatMap((g) => [...(g.copies ?? [g])])
    .filter((c) => c.identity.support === "supported" && !!c.identity.version?.includes("revision 00"));
  return found.length ? new Uint8Array(readFileSync(found[0].path)).subarray(0, 0x100000) : null;
}
