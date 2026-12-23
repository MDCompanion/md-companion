// Beyond Oasis's opening as buttons: from power-on to Ali
// walking on the first beach, on a new diary with a one-letter name. Frames and buttons only; the same on
// the three- and six-button pads.
//
// On the US cartridge the publisher's logo waits for Start and does not take it
// in its first few hundred frames; the name screen moves its cursor once per press, with a pause
// between presses; B types the letter under the cursor or, on END, finishes; A and C rub out.
// The other builds take the same steps, the Japanese one with A for B (stepsFor).

import type { Build } from "./builds.ts";

export type Step = [frames: number, button: string];

/** The same steps where another button chooses in the menus: the Japanese build has A for the B written here. */
export function stepsFor(steps: Step[], build: Build): Step[] {
  return steps.map(([frames, buttons]) => [frames, buttons.replace(/B$/, build.confirm)]);
}

/** A press of `button` for 8 frames, then 30 frames with none. */
const tap = (button: string): Step[] => [
  [8, button],
  [30, ""],
];

export const OPENING: Step[] = [
  // 1. The publisher's logo, then Start.
  [800, ""],
  [20, "Start"],
  // 2. The title screen, then Start.
  [200, ""],
  [20, "Start"],
  // 3. The four diaries: Start on the first (New Data) begins a new game.
  [120, ""],
  [20, "Start"],
  // 4. The opening scene runs by itself to the name screen.
  [2400, ""],
  // 5. The name: B types "A" (the cursor starts there), then down three rows and right six to END, B.
  ...tap("B"),
  ...tap("Down"),
  ...tap("Down"),
  ...tap("Down"),
  ...tap("Right"),
  ...tap("Right"),
  ...tap("Right"),
  ...tap("Right"),
  ...tap("Right"),
  ...tap("Right"),
  ...tap("B"),
  // 6. The scene on the shore runs by itself; Ali can walk on the beach.
  [2400, ""],
];

/** The room the opening ends in (page 0, entry $1B) and Ali's place there, in world pixels. */
export const BEACH = { room: 0x001b, x: 256, y: 120 };

/**
 * The same opening with the title's own button code: Up+Right+A+Y
 * held, then Start with them, on the first diary. Ali lands with full supplies, every weapon, item
 * and spirit, and the game's area list is switched on (areaList below). For tests and saved
 * positions: a way to reach any room by buttons.
 */
export const OPENING_WITH_CODE: Step[] = [
  ...OPENING.slice(0, 5),
  [20, "Up+Right+A+Y"],
  [20, "Up+Right+A+Y+Start"],
  ...OPENING.slice(6),
  [600, ""],
];

/**
 * The game's area list, from play in room `from` to room (page, entry): pause, down
 * to SAVE, hold Mode and press B; up to entry 0, right once per page, down to the entry, B. The
 * last step waits for the new room to settle.
 */
export function areaList(from: number, page: number, entry: number): Step[] {
  const press = (button: string, times: number): Step[] =>
    Array.from({ length: times }, (): Step[] => [
      [6, button],
      [14, ""],
    ]).flat();
  const pages = (page - (from >> 8) + 32) % 32;
  return [
    [8, "Start"],
    [60, ""],
    ...press("Down", 4),
    [20, "Mode"],
    [10, "Mode+B"],
    [40, "Mode"],
    [30, ""],
    ...press("Up", from & 0xff),
    ...press(pages <= 16 ? "Right" : "Left", Math.min(pages, 32 - pages)),
    ...press("Down", entry),
    [8, "B"],
    [600, ""],
  ];
}

export function frames(steps: Step[]): number {
  return steps.reduce((n, [f]) => n + f, 0);
}
