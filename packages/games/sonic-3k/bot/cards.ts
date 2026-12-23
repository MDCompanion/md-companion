// Spoilers. Visits every row of the level select and writes its title cards as one picture. From
// the checkout root, run this file with Node. Pictures stay local.
import { file, visitRows } from "./play.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { game } from "../module.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../../shared/localdata.ts";
import { encodePng } from "../../../machine/src/cli/png.ts";
import { ZONE, GAME_MODE } from "../wideview.ts";
const rom = new Uint8Array(readFileSync(file));
const width = 3 * 280,
  height = 9 * 106,
  pixels = new Uint32Array(width * height);
const a = new Genesis(rom, { render: true, cartridge: readCartridge(rom, game.cartridge) });
visitRows(rom, (row, m) => {
  a.restore(m.snapshot());
  a.runFrame();
  for (let j = 0; j < 106; j++)
    pixels.set(
      a.renderer!.pixels.subarray((j + 94) * 320 + 24, (j + 94) * 320 + 304),
      (Math.floor(row / 3) * 106 + j) * width + (row % 3) * 280,
    );
  for (let i = 0; i < 185; i++) m.runFrame();
  console.log(row, m.ram[ZONE], m.ram[ZONE + 1], m.ram[GAME_MODE]);
});
const dir = join(ROOT, "local", "panelcheck");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "titles.png"), encodePng({ width, height, rgba: new Uint8Array(pixels.buffer) }));
