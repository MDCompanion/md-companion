// Spoilers. Buttons to the start of each act, for sweep.ts and test/acts.test.ts.
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { inAct } from "../wideview.ts";

export function starts(rom: Uint8Array, visit: (m: Genesis, index: number) => void) {
  const m = new Genesis(rom, { sound: true });
  const hold = (frames: number, ...keys: string[]) => {
    m.setButtons(0, buttonMask(keys));
    for (let i = 0; i < frames; i++) m.runFrame();
  };
  const tap = (key: string) => {
    hold(2, key);
    hold(6);
  };
  hold(750);
  if (m.ram[0xf600] !== 4) throw Error("Step 1: title");
  for (const key of ["Up", "Down", "Left", "Right"]) tap(key);
  hold(8);
  if (m.ram[0xffe0] !== 1) throw Error("Step 1: title code");
  hold(3, "A");
  hold(2, "A", "Start");
  hold(25);
  const menu = m.snapshot();
  for (let i = 0; i < 19; i++) {
    m.restore(menu);
    for (let j = 0; j < i; j++) tap("Down");
    hold(3, "Start");
    for (let j = 0; j < 1800 && !inAct(m); j++) hold(1);
    if (!inAct(m)) throw Error("Step 2: row " + (i + 1));
    hold(320);
    if (!inAct(m)) throw Error("Step 3: row " + (i + 1));
    visit(m, i);
    if (i === 0) {
      for (let f = 0; f < 220; f++) hold(1, "Right", ...(f % 90 < 20 ? ["C"] : []));
      visit(m, 19);
    } else if (i === 9) {
      for (let f = 0; f < 159; f++) hold(1, "Right", ...(f % 90 < 20 ? ["C"] : []));
      if (!(m.ram[0xd022] & 64)) throw Error("Step 4: no water");
      visit(m, 20);
    }
  }
}
