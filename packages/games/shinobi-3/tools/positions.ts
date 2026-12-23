import { appendFileSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { encodeState, decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";

const dir = process.argv[2];
if (!dir) throw Error("Supply a folder for test states");
mkdirSync(dir, { recursive: true });
const rom = readFileSync(findGames().find((g) => g.known.game.id === game.id)!.path);
const m = new Genesis(rom, { sound: true, cartridge: readCartridge(rom, game.cartridge) });
function save(name: string, what: string) {
  const bytes = encodeState(m.snapshot());
  writeFileSync(join(dir, name + ".state"), bytes, { flag: "wx" });
  appendFileSync(join(dir, "README.md"), "\n- " + name + ".state — " + what + " (frame " + m.frame + ", sound on, no Tweaks).\n");
  m.restore(decodeState(bytes) as ReturnType<typeof m.snapshot>);
  console.log(name, m.frame);
}

import { start, run, approach, cave, toSamurai } from "../bot/play.ts";
import { status } from "../status.ts";
import { bands, inPlay } from "../wideview.ts";
const boot = m.snapshot();
start(m);
save("forest", "First forest before moving");
for (let i = 0; i < 10820; i++) {
  run(m, 1, approach(i));
  if (i === 299 || i === 1999 || i === 10819) {
    console.log(i, status(m.ram), inPlay(m), m.ram[0x37aa], m.read16(0xffe018));
    save(
      i === 299 ? "first-hit" : i === 1999 ? "forest-run" : "cave-approach",
      i === 299 ? "First forest, after damage" : i === 1999 ? "Further along the forest" : "Rocky passage by the torches",
    );
  }
}
for (let i = 0; i < 3151; i++) run(m, 1, cave(i));
if (m.ram[0x37a8] !== 1 || !inPlay(m)) throw Error("Step 4: cave not reached");
console.log("cave", status(m.ram));
save("watery-cave", "Second section of round one before the gap");
for (const buttons of toSamurai()) run(m, 1, buttons);
if (Number(m.ram[0x37a8]) !== 2 || !inPlay(m)) throw Error("Step 5: boss not reached");
save("samurai", "Round one boss entrance, two health and no shuriken");
m.restore(boot);
run(m, 4800);
console.log("demo", status(m.ram), bands(m));
if (!bands(m)) throw Error("Demo not found");
save("round-four-demo", "Attract mode, round four, automatic play");
