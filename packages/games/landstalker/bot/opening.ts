// SPOILERS. The opening as far as the first cave, after RPGClassics' walkthrough
// (shrines.rpgclassics.com/genesis/landstalker/walkthroughs/walk01.shtml).
// From power-on with the ordinary pad and no Tweaks.
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readFileSync } from "node:fs";
import { findGames } from "../../library.ts";
import { u16 } from "../../shared/bytes.ts";
import { ROOM } from "../wideview.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodeState } from "../../../machine/src/state.ts";

function keep(m: Genesis, name: string) {
  const dir = process.argv[2];
  if (!dir) throw Error("Pass a folder for the test positions");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name + ".state"), encodeState(m.snapshot()), { flag: "wx" });
}

export function opening(rom: Uint8Array, visit: (m: Genesis, name: string) => void) {
  const m = new Genesis(rom, { sound: true });
  function press(n: number, button = "") {
    m.setButtons(0, buttonMask(button));
    for (let i = 0; i < n; i++) m.runFrame();
  }
  function reach(room: number, name: string) {
    if (u16(m.ram, ROOM) !== room) throw Error("Opening stopped before " + name + " at frame " + m.frame);
    visit(m, name);
  }
  press(1500);
  press(8, "Start");
  press(300);
  press(8, "Down");
  press(80);
  press(8, "Start");
  press(400);
  press(8, "C");
  press(400);
  press(8, "Start");
  press(500);
  for (let i = 1; i <= 128; i++) {
    press(15, "C");
    press(105);
    if (i === 16) reach(141, "ruins-chest");
    if (i === 32) reach(142, "town");
  }
  reach(148, "landing");
  press(36, "Up");
  press(36, "Up+Left");
  press(180);
  reach(148, "cave-door");
  press(12, "C");
  press(108);
  press(36, "Up+Left");
  press(180);
  reach(149, "cave");
}
if (import.meta.main) {
  const file = findGames().find((g) => g.known.game.id === "landstalker");
  if (!file) throw Error("No Landstalker ROM");
  opening(new Uint8Array(readFileSync(file.path)), (m, name) => {
    keep(m, name);
    console.log(name, m.frame, u16(m.ram, ROOM));
  });
}
