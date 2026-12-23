// Spoilers. Run with --save [folder] only to remake saved positions for checks.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { encodeState, decodeState } from "../../../machine/src/state.ts";
import { u16 } from "../../shared/bytes.ts";
import { MAIN, localPath } from "../../shared/localdata.ts";
export const file = join(MAIN, "genesis-roms/CrackDown_USA.SGD");
export const first = localPath("states/crack-down/crackdown_act1.state");

export function play(m: Genesis, visit: (name: string) => void, afterFrame?: () => void) {
  const r = m.ram;
  function hold(k: string, n: number) {
    m.setButtons(0, k ? buttonMask(k.split("+")) : 0);
    for (let i = 0; i < n; i++) {
      m.runFrame();
      afterFrame?.();
    }
  }
  function go(k: string, goal: number, fire = false) {
    const axis = k === "Right" ? 0x3006 : 0x3008;
    const dir = k === "Up" ? -1 : 1;
    for (let f = 0; f < 650; f++) {
      if ((goal - u16(r, axis)) * dir <= 0) return;
      hold(k + (fire && f % 80 === 3 ? "+B" : ""), 1);
    }
    throw Error("Step 3 or 4 stopped going " + k + " to " + goal);
  }
  hold("Right", 48);
  hold("Down", 76);
  hold("C", 5);
  hold("Right", 250);
  hold("C", 4);
  hold("Right", 132);
  visit("approach");
  hold("Down", 60);
  hold("", 90);
  if (u16(r, 0xe1c2) !== 2) throw Error("Step 2: first mark");
  visit("first-mark");
  go("Up", 9, true);
  go("Right", 304, true);
  go("Down", 76, true);
  go("Right", 352, true);
  go("Down", 120);
  hold("", 140);
  if (u16(r, 0xe1c2) !== 1) throw Error("Step 3: second mark");
  go("Right", 400, true);
  go("Down", 128);
  go("Right", 472, true);
  hold("", 100);
  if (u16(r, 0xe1c2) !== 0) throw Error("Step 3: last mark");
  visit("exit");
  go("Up", 48, true);
  go("Right", 490);
  hold("", 600);
  if (u16(r, 0xe012) !== 1) throw Error("Step 4: next act");
  visit("act-two");
}

if (import.meta.main && process.argv.includes("--save")) {
  const out = process.argv[process.argv.indexOf("--save") + 1] ?? localPath("states/crack-down");
  mkdirSync(out, { recursive: true });
  const m = new Genesis(new Uint8Array(readFileSync(file)));
  m.restore(decodeState(readFileSync(first)) as MachineState);
  play(m, (name) => {
    if (name === "act-two") writeFileSync(join(out, "act-two.state"), encodeState(m.snapshot()), { flag: "wx" });
  });
}
