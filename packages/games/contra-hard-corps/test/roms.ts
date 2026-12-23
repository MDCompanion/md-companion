// The local files of this game's builds, for the tests, and the console each is played on.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { readConfig } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { MAIN } from "../../shared/localdata.ts";
import { game } from "../module.ts";

/** The verified file of this version ("US", "Europe"), or null. */
export function localRom(version: string): Uint8Array | null {
  for (const folder of [...(readConfig().romFolders ?? []), join(MAIN, "genesis-roms")]) {
    let names: string[];
    try {
      names = readdirSync(folder);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!/contra|probotector/i.test(name)) continue;
      try {
        const rom = cartridgeImage(new Uint8Array(readFileSync(join(folder, name))));
        const id = game.identify(rom);
        if (id.support === "supported" && id.version?.startsWith(version)) return rom;
      } catch {
        // not a cartridge file
      }
    }
  }
  return null;
}

/** The console the player would choose for it: the European build locks itself to a European one. */
export const consoleFor = (rom: Uint8Array): number =>
  versionRegister(resolveConsole(game.region?.(rom), readCartridge(rom, game.cartridge).regions, undefined));
