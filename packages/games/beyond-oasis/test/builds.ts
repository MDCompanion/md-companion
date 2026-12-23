// For the tests: the builds of the game on this computer, and a made-up ROM that is taken for one.
import { readFileSync } from "node:fs";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { BUILDS, signature } from "../builds.ts";
import type { Build } from "../builds.ts";

const found = findGames().find((g) => g.known.game.id === "beyond-oasis");
const paths = new Map((found?.copies ?? []).map((c) => [c.identity.sha1, c.path]));

/** The ROM of a build, or null when it is not here. */
export function romOf(build: Build): Uint8Array | null {
  const path = paths.get(build.sha1);
  return path ? cartridgeImage(new Uint8Array(readFileSync(path))) : null;
}

/** Writes what a build is recognised by into a made-up ROM. */
export function stamp(rom: Uint8Array, build: Build = BUILDS[0]): Uint8Array {
  const view = new DataView(rom.buffer);
  for (const [at, size, value] of signature(build)) size === 4 ? view.setUint32(at, value) : view.setUint16(at, value);
  return rom;
}
