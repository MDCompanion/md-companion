// Spoilers. Reaches game positions only for checks.
// Start on frame 3164 for John or after the full password opening for Eric.
// No controller input depends on a Tweak being enabled.
import { buttonMask } from "../../../machine/src/genesis.ts";
import { buttons } from "../opening.ts";
import type { Press } from "../opening.ts";

function repeat(frames: number, direction: string, key: string, every: number, hold: number): Press[] {
  const presses: Press[] = [];
  for (let i = 0; i < frames; i += every) {
    const n = Math.min(every, frames - i);
    presses.push([Math.min(n, hold), direction + "+" + key]);
    if (n > hold) presses.push([n - hold, direction]);
  }
  return presses;
}

export const bridge: Press[] = [
  [8, "Right+B"],
  [5, "Right+A"],
  [50, "Right"],
  ...repeat(145, "Right", "A", 45, 4),
  [85, "Right"],
  [10, "Right+B"],
  [5, "Right+A"],
  [26, "Right"],
];

export function* stageWalk(stage: number) {
  if (stage === 2) {
    yield* buttons([...bridge, [4, "C"], [90, ""]]);
    return;
  }
  if (stage === 3) {
    yield* buttons([
      [4000, "Right"],
      [94, "Up"],
    ]);
    return;
  }
  if (stage === 4) {
    yield* buttons([[2300, "Right"]]);
    return;
  }
  if (stage === 5) {
    yield* buttons([
      [330, "Right"],
      [30, "Right+B"],
      [170, "Right"],
    ]);
    return;
  }
  if (stage === 6) {
    yield* buttons([[820, "Right"], ...repeat(864, "Right", "B", 56, 20)]);
    return;
  }
  if (stage !== 1) throw Error("Unknown stage");

  // Gate and hall. Turn back once to line up the steps.
  const jumps = [90, 1529, 1931, 2333, 4423, 4704];
  for (let f = 0; f < 4836; f++) {
    let mask = buttonMask(f >= 1840 && f < 2242 ? "Left" : "Right");
    if (f % 16 < 3) mask |= buttonMask("A");
    if (f % 300 < 20) mask |= buttonMask("Up");
    if (jumps.some((t) => f >= t && f < t + 25)) mask |= buttonMask("B");
    yield mask;
  }

  const right = "Right",
    left = "Left",
    jump = "Right+B",
    up = "Up";
  yield* buttons([
    // Descend past the eye. Cross the three gaps and take the stairs back up.
    [260, right],
    [150, "Left+Down"],
    [29, left],
    [400, "Down"],
    [88, left],
    [260, "Down"],
    [205, right],
    [30, jump],
    [25, right],
    [30, jump],
    [25, right],
    [25, jump],
    ...repeat(440, "Right+Up", "A", 24, 4),
    [450, up],
    ...repeat(500, "Right+Up", "A", 24, 4),
    [50, right],
    [166, up],
    [30, jump],
    [660, right],
    // Hound, skeletons and bone pillar.
    ...repeat(860, right, "A", 24, 4),
    [360, right],
    ...repeat(1680, right, "A", 24, 4),
    [500, right],
    [260, up],
    [63, left],
    [220, up],
    [55, right],
    [230, up],
    [820, right],
    [30, jump],
    [390, right],
    [30, jump],
    [70, right],
    [330, up],
    [112, right],
    [27, left],
    [320, up],
    // Turning platforms, stairs, then the last three spiked platforms.
    [190, right],
    [25, jump],
    [22, right],
    [25, jump],
    [150, right],
    [30, jump],
    [33, right],
    [30, jump],
    [40, right],
    ...repeat(200, left, "A", 24, 4),
    [35, left],
    [46, "B"],
    [27, left],
    [27, "B"],
    [3, right],
    [33, jump],
    [9, right],
    [31, jump],
    [17, left],
    [90, up],
    [30, "Left+B"],
    [54, left],
    [200, up],
    [21, left],
    [150, up],
    [74, right],
    [32, jump],
    [12, right],
    [32, jump],
    [145, right],
    [33, jump],
    [350, right],
    [31, "B"],
    [16, right],
    [195, up],
    [8, left],
    [160, up],
    [16, right],
    [29, jump],
    [23, right],
    [29, jump],
    [109, right],
    [30, jump],
    [12, right],
    [30, jump],
    [15, right],
    [28, jump],
    [31, right],
    [280, up],
    // Pendulum, collapsing spine, dragon, then the knight.
    [860, right],
    ...repeat(840, right, "B", 56, 20),
    ...repeat(520, right, "A", 45, 4),
    [33, jump],
    [18, right],
    [340, up],
    [6, right],
    [360, up],
    [610, right],
    [26, jump],
    ...repeat(525, right, "A", 45, 4),
  ]);
}
