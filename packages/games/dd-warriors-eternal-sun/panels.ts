// Warriors of the Eternal Sun's party panel: the four characters from one work-RAM snapshot.
//
// Checked against the game's own inventory screen, with the places
// the public Action Replay list names (gamegenie.53lu.com) as the start: four records $96 bytes
// apart from $FF912C. In a record: +$00 the class in the low three bits (1 to 7 in the order of the
// game's own list), +$02 the name (ASCII, ended by 0), +$20 and +$22 the place (words; pixels
// outdoors, eighths of a square in a dungeon), +$26 the level in the low four bits, +$27 hit
// points, +$28 the most hit points, +$2A gold (word), +$52 to +$57 the six attributes, +$58
// experience (long).
//
// In a first-person dungeon the leader's place is also at $FFDC5E (x) and $FFDC60 (y), 8 to a
// square with 3 added (square = (value - 3) / 8, y growing southwards), and the facing is the
// word $FFDC62: 0 north, 1 east, 2 south, 3 west. Read by the Map panel.

import { u16 as word } from "../shared/bytes.ts";

export const PARTY = 0x912c;
export const RECORD_BYTES = 0x96;
export const MEMBERS = 4;
export const CLASS = 0x00;
export const NAME = 0x02;
export const LEVEL = 0x26;
export const HP = 0x27;
export const HP_MAX = 0x28;
export const GOLD = 0x2a;
export const ATTRIBUTES = 0x52;
export const EXPERIENCE = 0x58;
export const DUNGEON_X = 0xdc5e;
export const DUNGEON_Y = 0xdc60;
export const DUNGEON_FACING = 0xdc62;

/** The classes by number, in the order of the game's own list. */
export const CLASSES = ["", "Cleric", "Fighter", "Magic-User", "Thief", "Dwarf", "Elf", "Halfling"];
/** The six attributes in the record's order. */
export const ATTRIBUTE_NAMES = ["STR", "INT", "WIS", "DEX", "CON", "CHA"];

export interface MemberView {
  name: string;
  job: string;
  level: number;
  hp: number;
  hpMax: number;
  /** Strength, intelligence, wisdom, dexterity, constitution, charisma. */
  attributes: number[];
  experience: number;
  gold: number;
}

/** The party from one work-RAM snapshot: a record with no name or no class is left out. */
export function partyView(ram: Uint8Array): MemberView[] {
  const out: MemberView[] = [];
  for (let i = 0; i < MEMBERS; i++) {
    const base = PARTY + i * RECORD_BYTES;
    const job = CLASSES[ram[base + CLASS] & 7];
    let name = "";
    for (let k = 0; k < 16; k++) {
      const b = ram[base + NAME + k];
      if (b === 0) break;
      if (b < 32 || b > 126) {
        name = "";
        break;
      }
      name += String.fromCharCode(b);
    }
    name = name.trim();
    const hpMax = ram[base + HP_MAX];
    if (!name || !job || hpMax === 0) continue;
    out.push({
      name,
      job,
      level: ram[base + LEVEL] & 15,
      hp: ram[base + HP],
      hpMax,
      attributes: Array.from(ram.subarray(base + ATTRIBUTES, base + ATTRIBUTES + 6)),
      experience: ((word(ram, base + EXPERIENCE) << 16) | word(ram, base + EXPERIENCE + 2)) >>> 0,
      gold: word(ram, base + GOLD),
    });
  }
  return out;
}
