// Aladdin's status for the companion panel: work RAM in, a plain view out. Pure.
//
// Addresses from the public Data Crystal RAM map (corrected on this ROM), each confirmed
// by buttons: apples and gems are two ASCII digits each, tens first; lives
// one ASCII digit; health counts down by one a hit from its largest (8 at the start; 8, 7, 6 ... in
// the Market walk, the largest staying 8); continues a plain count (1 at the start, 0 after the
// first game over).

/** Work RAM offsets ($FFxxxx on the bus). */
export const RAM = {
  apples: 0xefe0,
  gems: 0xefe2,
  /** Byte: health now; the next byte its largest. */
  health: 0xeffa,
  largest: 0xeffb,
  lives: 0x7e3c,
  continues: 0x7e3f,
  /** Word: the game state (the low word of the running handler's address). */
  state: 0x7264,
} as const;

/** The game states measured after each level skip, with the place's name (the two after the Rooftops and the two after the Palace by number: not yet matched to a name). */
export const LEVELS: Record<number, string> = {
  0x90d2: "Agrabah Market",
  0x9172: "The Desert",
  0x9052: "Rooftops",
  0x91f2: "Level 4",
  0x9272: "Level 5",
  0x9332: "The Escape",
  0x93b2: "The Escape (carpet)",
  0x9432: "Inside the Lamp",
  0x94b2: "Sultan's Palace",
  0x9632: "Level 9",
  0x9552: "Level 10",
};

export interface AladdinView {
  /** False outside a level (logos, title, level pictures, the game-over screen). */
  on: boolean;
  level: string;
  apples: number;
  gems: number;
  lives: number;
  health: number;
  largest: number;
  continues: number;
}

const OFF: AladdinView = { on: false, level: "", apples: 0, gems: 0, lives: 0, health: 0, largest: 0, continues: 0 };

/** Two ASCII digits, tens first, or -1 when they are not digits. */
function digits(ram: Uint8Array, at: number): number {
  const t = ram[at] - 0x30;
  const o = ram[at + 1] - 0x30;
  return t >= 0 && t <= 9 && o >= 0 && o <= 9 ? t * 10 + o : -1;
}

export function aladdinView(ram: Uint8Array): AladdinView {
  const level = LEVELS[(ram[RAM.state] << 8) | ram[RAM.state + 1]];
  const apples = digits(ram, RAM.apples);
  const gems = digits(ram, RAM.gems);
  const lives = ram[RAM.lives] - 0x30;
  const largest = ram[RAM.largest];
  const health = ram[RAM.health];
  if (!level || apples < 0 || gems < 0 || lives < 0 || lives > 9 || largest === 0 || largest > 16 || health > largest) return OFF;
  return { on: true, level, apples, gems, lives, health, largest, continues: ram[RAM.continues] };
}
