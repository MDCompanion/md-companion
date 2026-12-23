// Ecco: The Tides of Time's Status panel values: air, health and the level. Pure. Read from one
// work-RAM snapshot and the ROM:
// - Ecco's record is at $FFA9D4: health the word at +$42 ($FFAA16), full at $38 (ROM $9BB2E adds one
//   at a time up to that), and air the word at +$44 ($FFAA18), full at $380 (the meter routine
//   fills it to that, ROM $90058). The game's hidden cheat writes one more to each ($39, $381);
// - the level's number is the byte at $FFA7D0, and the long at $FFA7D2 points at the level's record
//   in the ROM, whose name is a string at +$20, mostly lower case ("crystal springs"). The bay after
//   the title, where a new game or a password is chosen, is level 8 and reads "selection scr".

import type { EccoStatus } from "../shared/eccostatuspanel.ts";

export const LEVEL = 0xa7d0;
export const RECORD = 0xa7d2;
export const AIR = 0xaa18;
export const HEALTH = 0xaa16;
export const AIR_FULL = 0x380;
export const HEALTH_FULL = 0x38;
/** Where the name sits in the level's record, and its longest. */
const NAME_AT = 0x20;
const NAME_MAX = 32;
/** Names in the ROM that are not the level's name as a player knows it. */
const SHOWN: Record<string, string> = { "selection scr": "Opening bay" };
/** Words kept lower case inside a name. */
const SMALL = new Set(["of", "to", "the"]);

const word = (ram: Uint8Array, at: number) => (ram[at] << 8) | ram[at + 1];
const part = (v: number, full: number) => Math.max(0, Math.min(1, v / full));

/** The level's name from its ROM record, in title case; "" when the pointer or text is not a name. */
export function levelName(rom: Uint8Array, record: number): string {
  const at = record + NAME_AT;
  let text = "";
  for (let i = 0; i < NAME_MAX; i++) {
    const c = rom[at + i];
    if (c === 0) break;
    if (c === undefined || !((c >= 0x61 && c <= 0x7a) || (c >= 0x41 && c <= 0x5a) || c === 0x20 || c === 0x27)) return "";
    text += String.fromCharCode(c);
  }
  if (SHOWN[text]) return SHOWN[text];
  return text
    .split(" ")
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

export function statusOf(ram: Uint8Array, rom: Uint8Array): EccoStatus {
  const record = ((ram[RECORD] << 24) | (ram[RECORD + 1] << 16) | (ram[RECORD + 2] << 8) | ram[RECORD + 3]) >>> 0;
  return {
    level: ram[LEVEL],
    name: levelName(rom, record),
    air: part(word(ram, AIR), AIR_FULL),
    health: part(word(ram, HEALTH), HEALTH_FULL),
  };
}
