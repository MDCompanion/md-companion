// Ecco the Dolphin's Status panel values: air, health and the level. Pure. Read from one work-RAM
// snapshot:
// - Ecco's record is at $FFB610: air the word at +$26 ($FFB636), full at $380 (the surface fills it
//   to that, ROM $4EC0C), and health the word at +$24 ($FFB634), full at $38 (the surface adds one
//   up to that, ROM $4EC1C). The game's hidden cheat writes one more to each ($381, $39);
// - the level's own number is the byte at $FFA61C. It indexes the ROM's table of level-card names
//   at $5F88 (28 long pointers); ids 9, 10, 11 and 19 point at empty cards. The first bay after the
//   title reads 255, the title 254: air never runs down while it is not above 0 (ROM $4EB68).

import type { EccoStatus } from "../shared/eccostatuspanel.ts";

export const LEVEL = 0xa61c;
export const AIR = 0xb636;
export const HEALTH = 0xb634;
export const AIR_FULL = 0x380;
export const HEALTH_FULL = 0x38;

/** The level cards' names by the level's number, in the ROM table's order ("" where the card is empty). */
const NAMES = [
  "Home Bay",
  "Undercaves",
  "The Vents",
  "The Lagoon",
  "Island Zone",
  "Ridge Water",
  "Deep Water",
  "Medusa Bay",
  "Open Ocean",
  "",
  "",
  "",
  "Jurassic Beach",
  "Pteranodon Pond",
  "Origin Beach",
  "Trilobite Circle",
  "Dark Water",
  "Welcome to the Machine",
  "The Tube",
  "",
  "Deep City",
  "The Marble Sea",
  "The Library",
  "City of Forever",
  "Cold Water",
  "Hard Water",
  "Ice Zone",
  "The Last Fight",
];

const word = (ram: Uint8Array, at: number) => (ram[at] << 8) | ram[at + 1];
const part = (v: number, full: number) => Math.max(0, Math.min(1, v / full));

/** The level's name: the card's, or Home Bay for the first bay after the title (255). */
export function levelName(level: number): string {
  return level === 255 ? NAMES[0] : (NAMES[level] ?? "");
}

export function statusOf(ram: Uint8Array): EccoStatus {
  const level = ram[LEVEL];
  return { level, name: levelName(level), air: part(word(ram, AIR), AIR_FULL), health: part(word(ram, HEALTH), HEALTH_FULL) };
}
