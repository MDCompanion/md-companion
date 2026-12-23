// Spoilers for Fantastic Dizzy. The way from the village on follows Nash's walkthrough
// (dogecandy.com/walkthroughs/fantastic-dizzy).
// Run with the absolute path to a saved state in the village (your own; none is supplied) and an
// empty output folder.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { u16 } from "../../shared/bytes.ts";
import { AREA, CARRIED, DIZZY_X, DIZZY_Y, STARS_LEFT, OBJECTS_RAM } from "../companion.ts";

const [, , start, out] = process.argv;
const found = findGames().find((g) => g.known.game.id === "fantastic-dizzy");
if (!found || !start || !out) throw new Error("Need the game, opening village state and output directory.");
const rom = new Uint8Array(readFileSync(found.path));
const m = new Genesis(rom);
m.restore(decodeState(readFileSync(start)) as MachineState);
const word = (at: number) => u16(m.ram, at);
const inventory = () =>
  CARRIED.map(word)
    .filter((i) => i !== 0xffff)
    .join(",");
function check(step: number, area: number, items: string, name?: string) {
  console.log(step, word(AREA), word(DIZZY_X), word(DIZZY_Y), word(STARS_LEFT), inventory());
  if (word(AREA) !== area || inventory() !== items) throw new Error(`Stopped at step ${step}`);
  if (name) writeFileSync(join(out, name + ".state"), encodeState(m.snapshot()), { flag: "wx" });
}
function play(...holds: [number, string?][]) {
  for (const [n, buttons] of holds) {
    m.setButtons(0, buttons ? buttonMask(buttons.split("+")) : 0);
    for (let i = 0; i < n; i++) m.runFrame();
  }
}
check(5, 1, "1");
play([98, "Left"], [20], [6, "B"], [60], [418, "Right"], [44, "Left"], [150]);
check(6, 0, "13,1");
play([20, "Left"], [8, "Left+C"], [50, "Left"], [40], [135, "Left"], [30], [6, "B"], [65]);
check(7, 0, "2,13,1", "forest-keys");
play([276, "Right"], [20], [6, "B"], [80], [202, "Right"], [20], [6, "B"], [70]);
if (word(OBJECTS_RAM + 16) !== 100) throw new Error("Step 8: bridge missing");
check(8, 0, "3,2,13", "across-spikes");
// Drop Denzil's key, pick it back up, then use the ground key now at the right.
play([348, "Left"], [20], [6, "B"], [80], [6, "B"], [80], [6, "B"], [290], [251, "Right"], [6, "B"], [100], [22, "Right"], [30]);
check(9, 1, "13");
play([47, "Right"], [10], [5, "Left+C"], [37, "Left"], [35], [6, "B"], [70], [110, "Left"], [15], [433, "Right"], [25], [6, "B"], [80]);
check(9, 0, "4,8,13");
play([200, "Right"], [5], [6, "Left+C"], [230, "Left"], [100]);
check(10, 2, "4,8,13", "upper-village");
