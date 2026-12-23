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

import { controls } from "../bot/play.ts";
import { status } from "../companion/pagepanels.ts";
const pad = controls(m);
pad.start(false);
save("outback", "Level 1 before running");
pad.travel(3);
save("first-run", "Level 1 after three short jumps");
pad.travel(4);
save("after-hit", "Level 1 near the first hit");
console.log(status(m.ram));
const other = new Genesis(rom, { sound: true, cartridge: readCartridge(rom, game.cartridge) });
controls(other).start(true);
for (const n of [2, 4]) {
  m.restore(other.snapshot());
  pad.choose(n);
  pad.travel(7);
  const v = status(m.ram);
  console.log(v);
  if (v?.level !== n) throw Error("Level select failed");
  save("level-" + n, "Level " + n + " in motion via the two-pad code");
}
