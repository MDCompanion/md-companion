// Opening from https://shrines.rpgclassics.com/genesis/centy/walk1.shtml
// Choose a file and a name, talk to mother and each guest, then take the south door.
// Save / confirm as in the Sega Genesis Mini manual page 9. Disposable machines only.
import { type Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { u16 } from "../../shared/bytes.ts";

export function press(m: Genesis, b: string, n = 1, release = 0) {
  m.setButtons(0, buttonMask(b));
  for (let i = 0; i < n; i++) m.runFrame();
  m.setButtons(0, 0);
  for (let i = 0; i < release; i++) m.runFrame();
}
function repeat(m: Genesis, b: string, n: number, release: number, times: number) {
  for (let i = 0; i < times; i++) press(m, b, n, release);
}
export function files(m: Genesis) {
  press(m, "", 240);
  for (const wait of [480, 970, 120, 80]) press(m, "Start", 1, wait);
}
export function birthday(m: Genesis) {
  files(m);
  press(m, "C", 1, 150);
  press(m, "C", 1, 20);
  press(m, "Start", 1, 300);
  press(m, "C", 1, 60);
  press(m, "Start", 1, 70);
  repeat(m, "C", 1, 55, 10);
  press(m, "Start", 1, 80);
  repeat(m, "C", 1, 55, 12);
}
export function goOutside(m: Genesis) {
  repeat(m, "C", 6, 75, 6);
  press(m, "A", 6, 70);
  repeat(m, "C", 6, 70, 6);
  press(m, "Down", 14);
  press(m, "Right", 18);
  press(m, "A", 5, 55);
  repeat(m, "C", 6, 60, 7);
  press(m, "Down", 26);
  press(m, "Right", 25);
  press(m, "Up", 4);
  press(m, "A", 5, 60);
  repeat(m, "C", 6, 60, 8);
  press(m, "Right", 28);
  press(m, "Up", 21);
  press(m, "Left", 4);
  press(m, "A", 5, 60);
  repeat(m, "C", 6, 60, 15);
  repeat(m, "B", 5, 55, 13);
  press(m, "Down", 22);
  press(m, "Left", 59);
  press(m, "Down", 26, 85);
}
export function visit(m: Genesis) {
  birthday(m);
  goOutside(m);
}
export function inTown(m: Genesis) {
  return u16(m.ram, 0xfe76) === 1 && u16(m.ram, 0xac00) !== 0 && u16(m.ram, 0xa4de) === 0 && u16(m.ram, 0xa518) === 256;
}
export function saveGame(m: Genesis) {
  press(m, "Start", 1, 100);
  press(m, "C", 1, 55);
  press(m, "C", 1, 130);
}
