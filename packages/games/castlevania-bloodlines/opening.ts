// Spoilers for the six stage openings.
import { buttonMask } from "../../machine/src/genesis.ts";

export type Press = [number, string];
// Grid symbols in selector order. The pad wraps horizontally in the same row.
const grids = ["", "", ".AB.B.B.J.BAA.AA", "ABJA...JA.B.BAAA", ".B.BB.B.A.B.A.JA", "AAJJ...J.BBJBAJA", "AA.J.B.J.ABJBA.."];

export function opening(stage: number, eric = stage !== 1): Press[] {
  const steps: Press[] = [
    [600, ""],
    [3, "Start"],
    [150, ""],
    [3, "Start"],
    [100, ""],
  ];
  function tap(key: string, rest = 4) {
    steps.push([3, key], [rest, ""]);
  }
  if (stage === 1) {
    steps.push([50, ""]);
    tap("Start", 150);
    if (eric) tap("Down", 8);
    tap("Start", 2200);
  } else {
    tap("Down", 8);
    tap("Start", 140);
    let selected = 0;
    // John takes the lower exits.
    const grid = !eric && stage === 3 ? "AA.JJ.BA.ABJAAJA" : !eric && stage === 5 ? ".B.BA.B.B..A..A." : grids[stage];
    for (const [i, symbol] of [...grid].entries()) {
      if (i) {
        tap("Right");
        if (i % 4 === 0) tap("Down");
      }
      if (symbol === ".") continue;
      while (selected !== ".BAJ".indexOf(symbol)) {
        tap("C");
        selected = (selected + 1) % 4;
      }
      tap("A");
    }
    tap("Start", 1260);
  }
  return steps;
}
export function* buttons(steps: Press[]) {
  for (const [n, keys] of steps) {
    const mask = keys ? keys.split("+").reduce((a, k) => a | buttonMask(k), 0) : 0;
    for (let i = 0; i < n; i++) yield mask;
  }
}
