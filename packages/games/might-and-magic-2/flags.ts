// Might and Magic II: the game's own story flags in work RAM, read for the quest log. Pure (no
// Node, no browser).
//
// SPOILERS: this file names quest steps.
//
// Measured on US/Europe revision 01:
// - The game's event scripts reach their variables through one routine (ROM $165B8) that turns a
//   variable number into an address: numbers 0 to 23 are a 24-byte bank from $FFFEC0, 35 is
//   $FFFE28, 39 to 42 are $FFFE70 to $FFFE73, 43 and 44 are $FFFE30 and $FFFE32, 50 is $FFFEA6, 51
//   is $FFFEAD, 59 to 62 are $FFFEAE to $FFFEB1, 128 to 131 are $FFFEA8 to $FFFEAB. The variable
//   numbers and what the scripts do with them are the public decode of the PC game's event file
//   (github.com/Vairn/MM2 wiki, "Event Loc" pages); the addresses are this version's own.
// - The 24-byte bank is the hirelings' "freed or met" flags, one byte each in the game's roster
//   order (the order of town.ts HIRELINGS): the scripts that free Harry Kari and No Name (Vulcania's
//   cavern), Red Duke and Dead Eye (D1), Sir Kill and Jed I (Sarakin's Mine) and Mr. Wizard (D3) set
//   exactly their slots, and the fight at B4 10,1 asks for Nakazawa's slot (15) before it starts.
// - $FFFE34 holds the temple donations, one bit a town: the temple's code (ROM $1B00C) ORs in the
//   bit for the area number from the table at ROM $BFBEA (1, 2, 4, 8, 16 for Middlegate, Atlantium,
//   Tundara, Vulcania, Sandsobar), and clears the byte once all five are given. Seen by buttons:
//   a donation at Middlegate's temple (7,7) set $FFFE34 from 0 to 1, and nothing else in the block.
// - $FFFE30 and $FFFE32 are the Eagle Eye and Wizard Eye step counts: Middlegate's fountain at 8,4
//   set both to 50 (by buttons), as the PC game's script for it does.

/** The temple donations, one bit a town (bit 0 Middlegate). */
export const TEMPLE_DONATIONS = 0xfe34;
/** The 24 hirelings' flags, one byte each in the roster order (0 not yet freed or met). */
export const HIRELING_FLAGS = 0xfec0;
/** Eagle Eye and Wizard Eye: steps left. */
export const EAGLE_EYE = 0xfe30;
export const WIZARD_EYE = 0xfe32;

/** A story flag the quest log can read. */
export type GameFlag = { kind: "temple"; town: number } | { kind: "hireling"; index: number };

/** True when the game's flag is set. */
export function flagSet(ram: Uint8Array, flag: GameFlag): boolean {
  if (flag.kind === "temple") return flag.town >= 0 && flag.town < 5 && (ram[TEMPLE_DONATIONS] & (1 << flag.town)) !== 0;
  return flag.index >= 0 && flag.index < 24 && ram[HIRELING_FLAGS + flag.index] !== 0;
}
