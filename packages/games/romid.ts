// Says what a ROM file is: the configured one, or every path given on the command line.
//
//   node packages/games/romid.ts [file-or-folder ...]
//   node packages/games/romid.ts --found
//
// Prints the game module's verdict, sizes, hashes and the header's save-memory declaration.
// Nothing from inside the game is shown.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readCartridge } from "../machine/src/cartridge.ts";
import { gameFor } from "./index.ts";
import { findGames, readConfig } from "./library.ts";
import { cartridgeImage } from "./romfile.ts";
// --found lists the games the player would offer (library.ts): one line each, id and file.
if (process.argv.includes("--found")) {
  for (const g of findGames()) console.log(`${g.known.game.id}	${g.identity.support}	${g.path}`);
  process.exit(0);
}
let paths = process.argv.slice(2);
if (!paths.length) {
  const romPath = readConfig().romPath;
  if (!romPath) {
    console.log("No file given and no romPath in local/config.json.");
    process.exit(2);
  }
  paths = [romPath];
}
const files: string[] = [];
for (const p of paths) {
  if (statSync(p).isDirectory()) for (const f of readdirSync(p).sort()) files.push(join(p, f));
  else files.push(p);
}
let worst = 0;
for (const file of files) {
  const rom = cartridgeImage(new Uint8Array(readFileSync(file)));
  const { known, identity } = gameFor(rom);
  const cart = readCartridge(rom, known.game.cartridge);
  const save = cart.save
    ? `$${cart.save.start.toString(16).toUpperCase()}-$${cart.save.end.toString(16).toUpperCase()}, ${cart.save.lane} bytes, ${cart.save.battery ? "battery" : "no battery"}`
    : "none";
  console.log(file);
  console.log(`  ${identity.support}: ${identity.message}`);
  console.log(
    `  size ${identity.size}   CRC32 ${identity.crc32 || "-"}   SHA-1 ${identity.sha1 || "-"}   header checksum ${identity.checksumValid ? "valid" : "not valid"}`,
  );
  console.log(`  header: "${cart.serial}", region "${cart.regions}", save memory ${save}`);
  if (identity.support !== "supported") worst = 2;
}
process.exitCode = worst;
