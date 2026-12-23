// The goal line: what to do next, in our own words, from the game's own records. Pure.
//
// Until Level 2 the steps follow the game's flags (public disassembly ShiningForceCentral/SITDDISASM):
// - $FF1600 bit 0 Milo has joined, bit 1 Pyra has joined (the party card reads the same bits);
// - $FF1608 bits 0 to 3: the trials of Strength, Courage, Truth and Wisdom, each set at its cave's
//   last altar (sitd-03.asm, the chunk at $11B5C: floor 9 sets bit 0, floor 8 bit 2, floor 5 bit 3,
//   the Cave of Courage bit 1); the altar at (12, 10) on Level 1 takes the party to Level 2 only
//   once all four are set (altar check at $107F6).
// Past that no flag is known to us, so each step ends when the next labyrinth level is first walked
// on (the game's own visited squares, $FF1900). The order and places are from the RPGClassics
// walkthrough; stairs from the game's own table at $6144. Nothing marks the end: the last line stays.

import { VISITED_RAM, VISITED_STRIDE, PARTY_FLAGS } from "./panels.ts";

export const TRIALS = 0x1608;

const visitedFloor = (ram: Uint8Array, floor: number): boolean => {
  const at = VISITED_RAM + floor * VISITED_STRIDE;
  for (let i = 0; i < VISITED_STRIDE; i++) if (ram[at + i] !== 0) return true;
  return false;
};
const trial = (ram: Uint8Array, bit: number): boolean => (ram[TRIALS] & (1 << bit)) !== 0;
const anyTrial = (ram: Uint8Array): boolean => (ram[TRIALS] & 0x0f) !== 0;

/** In story order; the line shows the first whose `done` is false. */
export const GOALS: readonly { line: string; done: (ram: Uint8Array) => boolean }[] = [
  {
    line: "Grow to about level 8 on Labyrinth Level 1, beat the Kaiser Krab at (11, 18) for the Royal Tiara, and show it at the castle.",
    done: (ram) => (ram[PARTY_FLAGS] & 3) !== 0 || anyTrial(ram),
  },
  {
    line: "Take Pyra from the tavern and Milo from the shrine, then get the Dwarf's Key from the minister.",
    done: (ram) => (ram[PARTY_FLAGS] & 3) === 3 || anyTrial(ram),
  },
  {
    line: "Trial of Strength: the Cave of Strength's stairs are at (28, 26) on Level 1.",
    done: (ram) => trial(ram, 0),
  },
  {
    line: "Trial of Courage: the Cave of Courage's stairs are at (18, 22) on Level 1; its Tortolyde holds the Orb of Truth.",
    done: (ram) => trial(ram, 1),
  },
  {
    line: "Trial of Truth: the Orb of Truth clears the wall at (16, 20) on Level 1, before the stairs at (28, 1); win the Rune Key there.",
    done: (ram) => trial(ram, 2),
  },
  {
    line: "Trial of Wisdom: the Rune Key opens the door at (8, 12) on Level 1, on the way to the stairs at (6, 8).",
    done: (ram) => trial(ram, 3),
  },
  {
    line: "All four trials passed: the altar at (12, 10) on Level 1 now takes you down to Level 2.",
    done: (ram) => visitedFloor(ram, 1),
  },
  {
    line: "Level 2: find its Gold Fountain, then visit the castle (a Medallion takes you back to fountains); go on down to Level 3.",
    done: (ram) => visitedFloor(ram, 2),
  },
  {
    line: "Level 3: the Mystic Rope at (1, 28) climbs between levels; the Light Helmet is past the north door at (29, 9). On to Level 4.",
    done: (ram) => visitedFloor(ram, 3),
  },
  {
    line: "Level 4: Princess Jessa is in the cell at (5, 16); the Cell Key is near her, and the Dark Knight stands in the way. On to Level 5.",
    done: (ram) => visitedFloor(ram, 4),
  },
  {
    line: "Level 5: the Light Armor is at (9, 5); bring the Vial of Tears from the castle to the Fairy Fountain at (4, 26), then face Dark Sol.",
    done: () => false,
  },
];

export function readGoal(ram: Uint8Array): string {
  return (GOALS.find((g) => !g.done(ram)) ?? GOALS[GOALS.length - 1]).line;
}
