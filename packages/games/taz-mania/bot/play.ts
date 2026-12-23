// Spoilers. Buttons to a chosen level through the level select, for test/display.test.ts and the
// tools.
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
export function controls(m: Genesis) {
  function run(n: number, b = "") {
    m.setButtons(0, buttonMask(b));
    while (n-- > 0) m.runFrame();
  }
  const tap = (b: string) => {
    run(6, b);
    run(16);
  };
  function start(select: boolean) {
    run(600);
    if (select) m.setButtons(1, buttonMask("A+B+C"));
    run(5, select ? "A+B+C+Start" : "Start");
    run(205, select ? "A+B+C" : "");
    m.setButtons(1, 0);
    run(5, "Start");
    run(205);
    run(5, "Start");
    run(405);
    run(5, "Start");
    run(265);
  }
  function choose(n: number) {
    tap("Start");
    tap("C");
    for (let i = 1; i < n; i++) tap("Right");
    tap("Start");
    run(420);
  }
  function travel(n: number) {
    for (let i = 0; i < n; i++) {
      run(6, "Right+B");
      run(44, "Right");
    }
  }
  return { start, choose, travel };
}
