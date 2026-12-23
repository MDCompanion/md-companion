// Aladdin by buttons: the presses that reach play from power-on and the level skip, for the
// tests and the positions tool. Pure.
//
// From power-on, Start every second through the logos and the title reaches the Market (game
// state $90D2) at frame 961. The level skip is the public one: pause with Start, then A B B A A B B
// A, and Start again; the next level loads in about ten seconds (with Start pressed now and then to
// pass its picture). From the Market, two skips reach the Desert ($9172).

import { buttonMask } from "../../machine/src/genesis.ts";

/** Frames and the button held (empty: none), in order. */
export type Step = [frames: number, button: string];

/** Power-on to the Market, about 1,000 frames. */
export const TO_PLAY: Step[] = [
  [200, ""],
  ...Array.from({ length: 13 }, (): Step[] => [
    [4, "Start"],
    [56, ""],
  ]).flat(),
  [40, ""],
];

/** One level skip from play, about 720 frames. */
export const LEVEL_SKIP: Step[] = [
  ...["Start", "A", "B", "B", "A", "A", "B", "B", "A", "Start"].flatMap((k): Step[] => [
    [6, k],
    [6, ""],
  ]),
  [300, ""],
  ...Array.from({ length: 5 }, (): Step[] => [
    [4, "Start"],
    [56, ""],
  ]).flat(),
];

export function frames(steps: Step[]): number[] {
  const out: number[] = [];
  for (const [n, b] of steps) for (let i = 0; i < n; i++) out.push(b ? buttonMask(b) : 0);
  return out;
}

/** Walking right, jumping every 40 frames. */
export function walkRight(n: number): number[] {
  return Array.from({ length: n }, (_, f) => buttonMask(f % 40 < 10 ? ["Right", "C"] : ["Right"]));
}
