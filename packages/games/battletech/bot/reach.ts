// Spoilers. Reaches game positions only for checks.
// From power-on, type the mission password on the grid and continue through the briefing
// and armoury. A plain list of [frames, button] holds, as the tests take them.
//
// The title wants three Starts 300 frames apart, then Down
// twice and Start for Options, A on Password. The grid's cursor starts on 0 and moves one letter a
// press (6 frames held, 6 released is enough); A takes the letter under it and the cursor stays
// there. After the sixth letter the cursor jumps to Enter by itself, so A once more
// enters it and the game goes back to the title, where Start, Start (the briefing) and A (out of
// the armoury) begin the mission. Play is running about 300 frames after the A.

import { MISSIONS as GAME_MISSIONS } from "../status.ts";

/** One hold: `frames` frames with `button` held ("" for none). */
type Hold = [number, string];

/** The password grid, row by row (no vowels; the last row is Z, ? and Enter). */
export const GRID = ["0123456789", "BCDFGHJKLM", "NPQRSTVWXY", "Z?"];

/** The game's own passwords (public guides), in the order played. */
const PASSWORDS = ["BLLTCH", "STJNNN", "GRBCHV", "BBYLND", "BMBRMN"];

/** The five missions in the order played: the password, and the planet and word at $FFCB36 from status.ts. */
export const MISSIONS = PASSWORDS.map((password, i) => {
  const word = GAME_MISSIONS.findIndex((m) => m.order === i + 1);
  return { n: i + 1, planet: GAME_MISSIONS[word].planet, password, word };
});

/** The presses that type `password` on the grid from its first square, ending on the last letter. */
export function typePassword(password: string): Hold[] {
  const out: Hold[] = [];
  let r = 0;
  let c = 0;
  const press = (b: string) => out.push([6, b], [6, ""]);
  for (const ch of password.toUpperCase()) {
    const tr = GRID.findIndex((row) => row.includes(ch));
    if (tr < 0) throw new Error(`"${ch}" is not on the password grid`);
    const tc = GRID[tr].indexOf(ch);
    for (; r < tr; r++) press("Down");
    for (; r > tr; r--) press("Up");
    for (; c < tc; c++) press("Right");
    for (; c > tc; c--) press("Left");
    out.push([6, "A"], [12, ""]);
  }
  return out;
}

/** From power-on to play on mission `n` (1 to 5), by its password. */
export function reachMission(n: number): Hold[] {
  const m = MISSIONS.find((x) => x.n === n);
  if (!m) throw new Error(`no mission ${n}`);
  const starts: Hold[] = [0, 1, 2].flatMap((): Hold[] => [
    [20, "Start"],
    [280, ""],
  ]);
  return [
    [600, ""],
    ...starts,
    [10, "Down"],
    [20, ""],
    [10, "Down"],
    [20, ""],
    [10, "Start"],
    [100, ""], // Options
    [10, "A"],
    [100, ""], // Password
    ...typePassword(m.password),
    [6, "A"],
    [200, ""], // Enter (the cursor is on it by itself): back to the title
    [10, "Start"],
    [300, ""],
    [10, "Start"],
    [300, ""], // the briefing
    [10, "A"],
    [600, ""], // out of the armoury, into play
  ];
}

export function frames(list: Hold[]): number {
  return list.reduce((s, [f]) => s + f, 0);
}
