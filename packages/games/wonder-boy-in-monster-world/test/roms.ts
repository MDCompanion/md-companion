// The local files of this game's two builds, for the tests (null when not there).

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { readConfig } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { MAIN } from "../../shared/localdata.ts";
import { game } from "../module.ts";

function roms(): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  for (const folder of [...(readConfig().romFolders ?? []), join(MAIN, "genesis-roms")]) {
    let names: string[];
    try {
      names = readdirSync(folder);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!/monster|wonder/i.test(name)) continue;
      let rom: Uint8Array;
      try {
        rom = cartridgeImage(new Uint8Array(readFileSync(join(folder, name))));
      } catch {
        continue;
      }
      const id = game.identify(rom);
      if (id.support === "supported" && id.version) out.set(id.version.includes("Japan") ? "jp" : "us", rom);
    }
  }
  return out;
}

const ROMS = roms();
export const us = ROMS.get("us") ?? null;
export const jp = ROMS.get("jp") ?? null;

/** Both builds, for a test that must hold on each. */
export const BOTH = [
  ["US/Europe", us],
  ["Japan", jp],
] as const;
export const missingRom = (version: string, rom: Uint8Array | null) =>
  rom ? false : `no ${version} Wonder Boy in Monster World ROM found`;
