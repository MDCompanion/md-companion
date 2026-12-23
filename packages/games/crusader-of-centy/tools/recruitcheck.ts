// Spoilers: US opening, from the town to the school's beginner course, after RPGClassics' walkthrough
// (shrines.rpgclassics.com/genesis/centy/walk1.shtml). Run with the cartridge and its town state as arguments.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { u16 } from "../../shared/bytes.ts";
import { press } from "../test/visit.ts";
import { openCompanion } from "../animals.ts";
import { identify } from "../builds.ts";

const [file, town] = process.argv.slice(2);
if (!file || !town) throw Error("Supply US cartridge and town state");
const rom = new Uint8Array(readFileSync(file));
assert.equal(identify(rom).crc32, "41858F6F");
const m = new Genesis(rom, { version: 0xa0, sound: true, battery: true });
m.restore(decodeState(new Uint8Array(readFileSync(town))) as MachineState);
const panel = openCompanion({ rom, kept: {}, keep() {} });
function step(keys: string, frames: number, rest = 0) {
  press(m, keys, frames, rest);
  const view = panel.observe(m.ram);
  assert.equal(view.current, null);
  assert.deepEqual(view.choices, []);
  assert.equal(view.selected, "");
}
function talk(count: number) {
  for (let i = 0; i < count; i++) step("C", 3, 33);
}
step("Down", 65);
step("Left", 300, 60);
step("Up", 65);
step("Left", 60, 30);
step("Up", 200, 120);
assert.equal(u16(m.ram, 0xfe76), 38);
step("Up", 155, 100);
talk(45);
step("Up", 115);
step("A", 3, 75);
talk(16);
step("Down", 245, 90);
step("Down", 300);
step("Right", 54);
step("Down", 98);
step("Left", 70);
step("Down", 240, 90);
step("Up", 14);
step("Left", 53);
step("Down", 25);
step("Left", 17);
step("Down", 220, 110);
assert.equal(u16(m.ram, 0xfe76), 0);
step("Left", 150, 50);
step("Up", 110, 30);
step("A", 2, 120);
step("Up", 64);
step("A", 3, 55);
talk(12);
step("Up", 130);
step("Left", 22);
step("Up", 110);
assert.equal(u16(m.ram, 0xfe76), 4);
assert.equal(u16(m.ram, 0xa4f6), 1600);
console.log("US town, ceremony, king, world road and school guard passed without partner disclosures.");
