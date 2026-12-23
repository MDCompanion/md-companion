// SPOILERS. Continue from the cave visit
// in opening.ts, before any other frames. No Tweaks.
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
export function toVillage(m: Genesis, frame: () => void) {
  function hold(n: number, keys = "") {
    m.setButtons(0, buttonMask(keys));
    for (let i = 0; i < n; i++) {
      m.runFrame();
      frame();
    }
  }
  const nw = "Up+Left",
    ne = "Up+Right",
    sw = "Down+Left",
    se = "Down+Right";
  function stairs(dir: string, n: number, air = 32, walk = 7) {
    for (let i = 0; i < n; i++) {
      hold(air, dir + "+B");
      hold(walk, dir);
    }
  }
  // Low wall, southwest gap and three steps.
  hold(48, "Up+Left");
  hold(45, "Up+Left+B");
  hold(20, "Up+Left");
  hold(39, "Down+Left");
  hold(65, "Up+Left");
  hold(37, "Up+Left+B");
  hold(60, "Up+Left");
  hold(42, "Up+Left+B");
  hold(50, "Up+Left");
  hold(26, "Up+Right");
  hold(43, "Up+Left+B");
  hold(9, "Up+Left");
  hold(42, "Up+Left+B");
  hold(6, "Up+Left");
  hold(40, "Up+Left+B");
  hold(155, "Up+Left");
  hold(35, "Down+Left");
  hold(99, "Up+Left");
  // Climb beside the chest, then cross the trenches.
  stairs(nw, 5, 33, 8);
  hold(106, nw);
  stairs(nw, 1, 39, 0);
  hold(9, ne);
  hold(20, nw);
  stairs(nw, 1, 48, 8);
  stairs(nw, 1, 37, 12);
  hold(20, nw + "+B");
  hold(33, sw);
  stairs(sw, 1, 45, 10);
  stairs(sw, 1, 46, 138);
  hold(152, sw);
  // Pick up the box, carry it up two steps and put it against the ledge.
  hold(56, sw);
  hold(8, "A");
  hold(40);
  hold(20, nw);
  stairs(nw, 2, 32, 8);
  hold(10, se);
  hold(2, nw);
  hold(8, "A");
  hold(35);
  stairs(nw, 5);
  stairs(ne, 5);
  // Follow the passage round to the long slope and jump towards the raft.
  hold(267, ne);
  stairs(ne, 1, 68, 120);
  hold(56, se);
  hold(178, sw);
  hold(45, sw);
  stairs(sw, 1, 51, 107);
  stairs(sw, 1, 49, 110);
  hold(2100);
  for (let i = 0; i < 30; i++) {
    hold(12, "C");
    hold(88);
  }
}
