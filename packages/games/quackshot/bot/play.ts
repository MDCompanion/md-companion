// Spoilers. Run with <folder> only to remake saved positions for checks.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { MAIN_STATE, mapShown } from "../wideview.ts";

function fly(rom: Uint8Array, save: (name: string, m: Genesis) => void) {
  const m = new Genesis(rom, { sound: true });
  const run = (frames: number, ...keys: string[]) => {
    m.setButtons(0, buttonMask(keys));
    for (let i = 0; i < frames; i++) m.runFrame();
  };
  const press = (key: string, after: number) => {
    run(5, key);
    run(after);
  };
  const state = () => u16(m.ram, MAIN_STATE) & 0x7fff;
  run(600);
  for (let i = 0; i < 4; i++) press("Start", 150);
  run(250);
  if (state() !== 2 || m.ram[0x8f35] !== 1) throw Error("Step 1: no map");
  save("flight", m);
  const map = m.snapshot();
  for (const [i, name] of ["duckburg", "mexico", "transylvania"].entries()) {
    m.restore(map);
    for (let j = 0; j < i; j++) press("Right", 65);
    if (m.ram[0x8f35] !== i + 1) throw Error("Step 2: expected " + name + ", got place " + m.ram[0x8f35]);
    press("Start", 420);
    if (!mapShown(m) || m.ram[0x8f35] !== i + 1) throw Error("Step 2: landing in " + name);
    save(name, m);
    if (!i) {
      for (let f = 0; f < 330; f++) run(1, "Right", ...(f % 50 < 12 ? ["C"] : []), ...(f % 16 < 3 ? ["B"] : []));
      if (!mapShown(m)) throw Error("Step 3: Duckburg walk");
      save("rooftops", m);
    }
  }
}
if (import.meta.main) {
  const file = findGames().find((g) => g.known.game.id === "quackshot" && g.identity.support === "supported");
  if (!file) throw Error("No verified QuackShot ROM");
  const out = process.argv[2];
  if (!out) throw Error("Pass a folder for the test positions");
  mkdirSync(out, { recursive: true });
  fly(cartridgeImage(new Uint8Array(readFileSync(file.path))), (name, m) => {
    writeFileSync(join(out, name + ".state"), encodeState(m.snapshot()), { flag: "wx" });
  });
}
