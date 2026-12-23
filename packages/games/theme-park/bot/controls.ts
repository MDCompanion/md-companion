// Spoilers. The button presses the routes and test/park.test.ts share.
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";

export function press(m: Genesis, key: string, n = 6, after = 42) {
  m.setButtons(0, buttonMask(key));
  for (let i = 0; i < n; i++) m.runFrame();
  m.setButtons(0, 0);
  for (let i = 0; i < after; i++) m.runFrame();
}
export function buttons(m: Genesis, keys: string) {
  for (const key of keys.split(" ")) press(m, key);
  press(m, "", 0, 60);
}
