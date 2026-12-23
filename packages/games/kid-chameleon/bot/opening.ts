// Spoilers. Reaches game positions only for checks.
// Default controls, from power, all Tweaks off.
import { type Genesis, buttonMask } from "../../../machine/src/genesis.ts";

type Step = [frames: number, ...buttons: string[]];
const run = (n: number): Step => [n, "Right", "A"];
const jump = (n: number): Step => [n, "Right", "A", "B"];
const advance: Step[] = [[2000], [6, "Start"], [160]];
const strike: Step[] = [[12, "B"], [22]];
const column = [...strike, ...strike, ...strike];
const across: Step[] = [[12, "Left", "A"], [15], ...column];

export const opening = {
  woods: [[749], [12, "Start"], [838], [12, "Start"], [488], [12, "Start"], [488], [12, "Start"], [488], [12, "Start"], [89]],
  slope: [run(27), jump(28), run(384)],
  bridge: [jump(32), run(310), jump(40), run(88), jump(42)],
  firstFlag: [run(253), jump(35), run(56)],
  well: advance,
  stealth: [run(18), [25, "B"], [20], [10, "Left", "A"], [18], jump(22), [58]],
  cave: [run(33), jump(32), run(225)],
  wall: [run(62), jump(34), run(74), jump(34), run(40), jump(34), run(130)],
  // Open five columns so the last jump has a running start.
  cleared: [...column, ...across, ...across, ...across, ...across],
  pad: [run(28), jump(50), run(202)],
  surface: [jump(22), run(33), [80, "Down"], [240]],
  secondFlag: [run(10), jump(27), run(165), jump(34), run(90), jump(35), run(199), jump(36), run(189), jump(31), run(80)],
  highwater: advance,
  berzerker: [run(24), [27, "B"], [18], [30, "B"], [82]],
  passage: [run(168)],
} satisfies Record<string, Step[]>;

export function play(machine: Genesis, steps: Step[], frame = () => machine.runFrame()) {
  for (const [n, ...buttons] of steps) {
    machine.setButtons(0, buttonMask(buttons));
    for (let i = 0; i < n; i++) frame();
  }
}

// Separate branch of step 10, starting at the surface beyond the cave.
// The last jump must remain held while adding the special and directions.
export const warp: Step[] = [
  ...opening.secondFlag.slice(0, -3),
  run(118),
  jump(64),
  run(2),
  ...[18, 42, 26].flatMap((n): Step[] => [[n, "Right", "B"], [44 - n, "Left", "B"], [3]]),
  [34, "Right", "B"],
  [16, "Left", "B"],
  [4, "B"],
  [30, "Down", "Right", "B", "C"],
  [2000],
  [6, "Start"],
  [180],
];
