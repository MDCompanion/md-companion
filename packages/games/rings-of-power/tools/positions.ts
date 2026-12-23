import { appendFileSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { encodeState, decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";

const dir = process.argv[2];
if (!dir) throw Error("Supply a folder for test states");
mkdirSync(dir, { recursive: true });
const rom = readFileSync(findGames().find((g) => g.known.game.id === game.id)!.path);
const m = new Genesis(rom, { sound: true, cartridge: readCartridge(rom, game.cartridge) });
function run(n: number, b = "") {
  m.setButtons(0, b ? buttonMask(b) : 0);
  while (n-- > 0) m.runFrame();
}
function save(name: string, what: string) {
  const bytes = encodeState(m.snapshot());
  writeFileSync(join(dir, name + ".state"), bytes, { flag: "wx" });
  appendFileSync(join(dir, "README.md"), "\n- " + name + ".state — " + what + " (frame " + m.frame + ", sound on, no Tweaks).\n");
  m.restore(decodeState(bytes) as ReturnType<typeof m.snapshot>);
  console.log(name, m.frame);
}
run(2200);
run(6, "Start");
run(94);
run(6, "Down");
run(30);
run(6, "Start");
run(3620 - m.frame);
save("hill", "Opening message on the hill");
run(70, "Up");
run(30, "Down");
save("return-step", "One step back from the northern trail");
run(30, "Down");
run(48);
save("path", "Back at the starting coordinates");
run(10, "Start");
run(90);
save("travel-menu", "Start pressed after returning to the path");
