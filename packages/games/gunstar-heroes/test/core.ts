// Spoilers. Continue the solo Chaser route from the landing checkpoint.
// node packages/games/gunstar-heroes/test/core.ts <landing.state> [new-state-folder]
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { findGames } from "../../library.ts";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { writePatch } from "../../../machine/src/patch.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { INFINITE_VITALITY } from "../houserules.ts";

import { stageTables } from "../wideview.ts";

import { bossMeter, status } from "../companion/pagepanels.ts";

const file = findGames().find((g) => g.known.game.id === "gunstar-heroes")!;
const rom = new Uint8Array(readFileSync(file.path));
writePatch(rom, INFINITE_VITALITY, true);
const m = new Genesis(rom, { render: false }),
  r = m.ram,
  folder = process.argv[3];
function run(n: number, b = "") {
  m.setButtons(0, b ? buttonMask(b) : 0);
  while (n-- > 0) m.runFrame();
}
function save(name: string) {
  if (!folder) return;
  writeFileSync(join(folder, name + ".state"), encodeState(m.snapshot()), { flag: "wx" });
  appendFileSync(join(folder, "README.md"), "- " + name + ".state - Solo Chaser route with Vitality enabled.\n");
}
m.restore(decodeState(readFileSync(process.argv[2])) as MachineState);

assert.equal(word(r, 0xa204), 20);
assert.equal(word(r, 0xa900), 512);
for (let t = 0; t < 40000 && word(r, 0xa204) === 20; t += 10) {
  const px = word(r, 0xa410) - 128;
  if (t === 4000 || t === 10000 || t === 16000) {
    assert.equal(status(r)?.stage, 6);
    assert.equal(stageTables(m), false);
    assert.ok(bossMeter(r)! > 0);
    save("core-" + t);
  }
  run(10, t < 2000 ? (t % 60 === 0 ? "Right+B+C" : "Right+B") : px > 60 ? "Left+B" : px < 40 ? "Right+B" : t % 60 === 0 ? "C+B" : "Up+B");
}
assert.equal(word(r, 0xa204), 24);
save("after-core");
console.log("Three core fights checked, stage word", word(r, 0xa204));
