// REV01. The HUD writers at $4A18, $4C54 and $4D20 supply the field widths.
// Scores, the clock, remaining goals and inventory counts are packed decimal.
// Goals and the role of the family are described in SubSane's Genesis guide
// (GameFAQs, sections 2 and 3). The labels here are our own.
import { u16, u32 } from "../shared/bytes.ts";

const goals = ["", "Cover purple objects", "Collect hats", "Collect balloons", "Collect exit signs", "Return the rods"];
const family = ["", "Maggie", "Marge", "Lisa", "Homer"];
const items = [
  "X-ray glasses",
  "Coins",
  "Spray paint",
  "Cherry bombs",
  "Rockets",
  "Wrench",
  "Magnet",
  "Whistle",
  "Donuts",
  "Slingshot",
  "Dart gun",
  "Next level",
  "Previous level",
  "Key",
];

function decimal(value: number): number {
  return Number(value.toString(16));
}

/** The four-cell meter. Spray uses bits 3..7 of the supply ($4AEA).
 * The other two meters show a group of four, refilling after the last mark ($4C36). */
export function meter(ram: Uint8Array, level: number): string {
  if (level === 1) return ram[0x1a6] && u16(ram, 0x2c8) ? `${1 + ((u16(ram, 0x2c8) >> 3) & 31)}/32` : "0/32";
  if (level === 3 || level === 4) {
    const amount = ram[level === 3 ? 0x1b4 : 0x1b3];
    return `${amount ? 1 + ((amount - 1) % 4) : 0}/4`;
  }
  return "";
}

export function status(ram: Uint8Array) {
  const level = u16(ram, 0x1b8);
  const selected = u16(ram, 0x1e2);
  // The card before the level has a level number too. $257B8 tests byte 5
  // before emitting the status masks. Pause keeps them and the inventory.
  if (ram[5] || level < 1 || level > 5 || !u32(ram, 0x32c) || !ram[0x1b6] || selected >= items.length) return null;
  const letters = Array.from(ram.subarray(0x264, 0x26a)).filter((c) => c >= 65 && c <= 90).length;
  return {
    level,
    goal: goals[level],
    remaining: decimal(ram[0x1c6]),
    score: decimal(u32(ram, 0x1ba) & 0xffffff),
    lives: ram[0x1b6],
    hits: ram[0x1b7],
    time: decimal(u16(ram, 0x1c4)),
    item: items[selected],
    count: selected ? decimal(ram[0x1a4 + selected]) : null,
    meter: meter(ram, level),
    family: family[level] ?? "",
    progress: level === 5 ? ram[0x1b2] : letters,
  };
}
