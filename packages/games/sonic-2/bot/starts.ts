// Spoilers. Buttons to the start of each act through the level select, for sweep.ts and
// test/act.test.ts.
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { u16 } from "../../shared/bytes.ts";
import { GAME_MODE, inAct, ZONE } from "../wideview.ts";

// s2disasm LevelSelect_Order and s2.constants.asm. Metropolis 3 has its own zone byte.
export const order = [
  0, 1, 0xd00, 0xd01, 0xf00, 0xf01, 0xc00, 0xc01, 0x700, 0x701, 0xb00, 0xb01, 0xa00, 0xa01, 0x400, 0x401, 0x500, 0x1000, 0x600, 0xe00,
];
export function select(rom: Uint8Array, rows: number[], visit: (m: Genesis, row: number) => void) {
  const m = new Genesis(rom, { sound: true });
  function press(n: number, button = "") {
    m.setButtons(0, buttonMask(button));
    for (let i = 0; i < n; i++) m.runFrame();
  }
  function tap(b: string) {
    press(3, b);
    press(6);
  }
  press(900);
  tap("Down");
  tap("Down");
  tap("Start");
  press(60);
  tap("Down");
  tap("Down");
  let sound = 0;
  for (const next of [0x19, 0x65, 0x09, 0x17]) {
    while (sound !== next) {
      tap(sound < next ? "Right" : "Left");
      sound += Math.sign(next - sound);
    }
    tap("C");
    press(12);
  }
  tap("Start");
  press(120);
  for (let n = 0; n < 800 && m.ram[GAME_MODE] !== 4; n++) press(1);
  press(500);
  press(10, "A");
  press(5, "A+Start");
  press(20, "A");
  press(60);
  const menu = m.snapshot();
  for (const row of rows) {
    m.restore(menu);
    for (let i = 0; i < row; i++) tap("Down");
    tap("Start");
    if (row === order.length) {
      for (let i = 0; i < 900 && m.ram[GAME_MODE] !== 0x10; i++) press(1);
      if (m.ram[GAME_MODE] !== 0x10) throw Error("Step 4: special stage");
      press(240);
      visit(m, row);
      continue;
    }
    for (let i = 0; i < 600 && !inAct(m); i++) press(1);
    if (!inAct(m) || u16(m.ram, ZONE) !== order[row]) throw Error("Menu row " + row + " got " + u16(m.ram, ZONE));
    press(240);
    visit(m, row);
  }
}

export function starts(rom: Uint8Array, visit: (m: Genesis, name: string) => void) {
  const names = ["hill-1", "hill-2", "plant-1", "plant-2", "ruin-1"];
  select(rom, [...names.keys()], (m, row) => {
    for (let i = 0; i < 270; i++) {
      m.setButtons(0, buttonMask(i % 90 < 20 ? "Right+C" : "Right"));
      m.runFrame();
    }
    visit(m, names[row]);
  });
}
