// Spoilers. Buttons across the first stage's rooftops, for test/panels.test.ts.
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { inPlay } from "../wideview.ts";

export function rooftop(rom: Uint8Array, visit: (m: Genesis, name: string) => void) {
  const m = new Genesis(rom, { sound: true });
  function press(n: number, button = "") {
    m.setButtons(0, buttonMask(button));
    for (let i = 0; i < n; i++) m.runFrame();
  }
  function reach(name: string) {
    if (!inPlay(m) || m.ram[0xfc0a] !== 0) throw Error("Step 2: off the roof at " + name);
    visit(m, name);
  }
  press(500);
  for (let i = 0; i < 4; i++) {
    press(5, "Start");
    press(153);
  }
  press(563);
  press(24, "Right");
  press(12, "Right+C");
  reach("cartwheel");
  press(72, "Right");
  reach("roof");
  press(140, "Right");
  reach("advance");
}
