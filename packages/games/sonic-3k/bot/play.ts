// Spoilers. Buttons to the Sound Test menu and from there to each act, for cards.ts and the tests.
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { MAIN } from "../../shared/localdata.ts";
import { game } from "../module.ts";
import { GAME_MODE } from "../wideview.ts";

export const file = join(MAIN, "genesis-roms/Sonic_Knuckles_wSonic3.bin");
// The Sound Test menu by buttons from power-on (the vine code); its font is the Game theme's (gamestyle.ts).
export function soundTest(rom: Uint8Array, visit: (name: string, m: Genesis) => void = () => {}) {
  const m = new Genesis(rom, { cartridge: readCartridge(rom, game.cartridge) });
  function hold(keys: string[], frames: number) {
    m.setButtons(0, buttonMask(keys));
    for (let i = 0; i < frames; i++) m.runFrame();
  }
  function tap(key: string, wait = 6) {
    hold([key], 3);
    hold([], wait);
  }
  for (let f = 0; f <= 2499; f++) {
    const keys = m.ram[GAME_MODE] === 12 ? (f % 90 < 20 && f > 2200 ? ["Right", "C"] : ["Right"]) : f > 300 && f % 60 < 4 ? ["Start"] : [];
    hold(keys, 1);
    if (f === 2160) visit("beach", m);
  }
  hold(["Right"], 108);
  hold(["Right", "C"], 20);
  hold(["Right"], 44);
  hold(["Right", "C"], 16);
  hold(["Right"], 51);
  hold([], 15);
  if (m.ram[0xb02e] !== 3) throw Error("Step 2: missed the vine");
  visit("vine", m);
  for (const key of ["Left", "Right", "Up"]) for (let i = 0; i < 3; i++) tap(key);
  tap("Start");
  tap("A", 380);
  tap("Down", 14);
  tap("Down", 14);
  tap("Start", 330);
  tap("Start", 230);
  if (m.ram[GAME_MODE] !== 40) throw Error("Step 3: no Sound Test");
  return { m, tap };
}

export function selectActs(rom: Uint8Array, visit: (name: string, m: Genesis) => void) {
  const { m, tap } = soundTest(rom, visit);
  const menu = m.snapshot();
  for (const [name, down] of [
    ["island-two", 1],
    ["hydrocity", 2],
    ["marble", 4],
  ] as const) {
    m.restore(menu);
    for (let i = 0; i < down; i++) tap("Down");
    tap("Start", 300);
    if (Number(m.ram[GAME_MODE]) !== 12) throw Error("Step 4: " + name);
    visit(name, m);
  }
}

// The menu has two columns. Use the first line in the right column
// as a new origin. Reload the same menu between selections.
export function visitRows(rom: Uint8Array, visit: (row: number, m: Genesis) => void) {
  const { m, tap } = soundTest(rom);
  const menu = m.snapshot();
  for (let row = 0; row < 27; row++) {
    m.restore(menu);
    if (row >= 18) tap("Right");
    for (let i = 0; i < row % 18; i++) tap("Down");
    tap("Start", 115);
    visit(row, m);
  }
}
