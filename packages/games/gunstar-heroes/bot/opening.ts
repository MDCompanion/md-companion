// Spoilers. Reaches game positions only for checks.
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
function press(m: Genesis, key: string, duration: number, both = false) {
  m.setButtons(0, buttonMask(key));
  if (both) m.setButtons(1, buttonMask(key));
  for (let i = 0; i < duration; i++) {
    if (i === 5) {
      m.setButtons(0, 0);
      if (both) m.setButtons(1, 0);
    }
    m.runFrame();
  }
}
// `harder` presses Right that many times on the options screen's difficulty: 0 Normal, 1 Hard, 2 Expert, -1 (Left) Easy.
export function select(m: Genesis, players: "one" | "both" | "second" = "one", chaser = false, harder = 0) {
  for (let i = 0; i < 700; i++) m.runFrame();
  for (let i = 0; i < 5; i++) {
    if (harder && i === 3) {
      press(m, "Down", 42);
      press(m, "Down", 42);
      press(m, "Start", 206);
      for (let n = 0; n < Math.abs(harder); n++) press(m, harder > 0 ? "Right" : "Left", 100);
      press(m, "Start", 206);
    }
    if (players === "both" && i === 3) press(m, "Down", 42);
    press(m, "Start", 206, players !== "one" && i >= 3);
  }
  for (let i = 0; i < 300; i++) m.runFrame();
  if (chaser) {
    press(m, "Right", 42);
    press(m, "Right", 42);
  }
  press(m, "A", 206, players !== "one");
}
export function enter(m: Genesis, number: number, both = false) {
  for (let i = 1; i < number; i++) press(m, "Right", 42, both);
  for (let i = 0; i < 4; i++) press(m, "A", 206, both);
}

// The second default weapon stops its user while shooting. Run between bursts.
// On the ship the first player rejoins after falling, using the other pad's remaining vitality.
export function advancePair(m: Genesis, stage: number, i: number) {
  m.setButtons(0, buttonMask(stage === 3 && i >= 800 && i < 805 ? "Start" : "Right+B"));
  m.setButtons(1, buttonMask(i % 120 < 90 ? "Right" : "Right+B"));
  m.runFrame();
}
