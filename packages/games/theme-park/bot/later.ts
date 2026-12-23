// Spoilers. Buttons to the later questions and the Query screen, for test/park.test.ts.
import type { Genesis } from "../../../machine/src/genesis.ts";
import { u16 } from "../../shared/bytes.ts";
import { press } from "./controls.ts";

export function nextQuestion(m: Genesis) {
  m.setButtons(0, 0);
  for (let i = 0; i < 2500; i++) {
    m.runFrame();
    if (u16(m.ram, 0x26)) {
      if (u16(m.ram, 0x26) !== 0x56) throw Error("Step 8: unexpected screen");
      press(m, "", 0, 100);
      return i + 1;
    }
  }
  throw Error("Step 8: no question");
}
export function query(m: Genesis) {
  for (const key of ["Start", "Right", "Down"]) press(m, key, 5, 32);
  press(m, "A", 8, 65);
  press(m, "A", 6, 45);
  press(m, "Start", 8, 85);
}
