// The Goals line: what to do next, the gist of what the party's Talk command would say.
//
// Story flags are 256 bits from $F100 in work RAM (flag n is byte $F100 + (n >> 3), bit 7 - (n & 7),
// top bit first). Talk walks a table of (flag, entry) byte pairs in the ROM, latest story point
// first, ended by $FFFF; the first row whose flag is set gives the entry, none gives entry 0. On map
// $FE (Anger Tower, second floor) the entry is 50 until flag $E7 is set. The table is found in the
// player's own ROM by the routine's code bytes (US ROM $5DF2A), never copied here, so another copy
// of the game either matches or shows nothing. The lines are our own words, never the game's text.

import { findBytes } from "../../machine/src/game.ts";
import { MAP_INDEX } from "./map.ts";
import { u16 } from "../shared/bytes.ts";

export const STORY_FLAGS = 0xf100;
const ANGER_TOWER_MAP = 0xfe;
const ANGER_TOWER_END = 0xe7;
const ANGER_TOWER_ENTRY = 50;

/** After `lea (table).l,a0`: cmpi.w #$FFFF,(a0); beq; move.b (a0),d0; jsr (story flag test).l */
const TALK_CODE = [0x0c, 0x50, 0xff, 0xff, 0x67, 0x18, 0x10, 0x10, 0x4e, 0xb9];

export function storyFlag(ram: Uint8Array, n: number): boolean {
  return (ram[STORY_FLAGS + (n >> 3)] & (0x80 >> (n & 7))) !== 0;
}

/** Where Talk's (flag, entry) table starts in this ROM, or -1 when its routine is not there. */
export function talkTable(rom: Uint8Array | null | undefined): number {
  if (!rom) return -1;
  for (let at = findBytes(rom, TALK_CODE, 6); at >= 0; at = findBytes(rom, TALK_CODE, at + 2)) {
    if (u16(rom, at - 6) !== 0x41f9) continue;
    const table = ((u16(rom, at - 4) << 16) | u16(rom, at - 2)) >>> 0;
    if (table + 2 <= rom.length) return table;
  }
  return -1;
}

/** The Talk entry for this work RAM, walking the table at `table` in `rom`. */
export function talkEntry(ram: Uint8Array, rom: Uint8Array, table: number): number {
  if (u16(ram, MAP_INDEX) === ANGER_TOWER_MAP && !storyFlag(ram, ANGER_TOWER_END)) return ANGER_TOWER_ENTRY;
  for (let at = table; at + 1 < rom.length && u16(rom, at) !== 0xffff; at += 2) {
    if (storyFlag(ram, rom[at])) return rom[at + 1];
  }
  return 0;
}

/** One line per Talk entry, in our own words. Entry 35 has no flag in the game's table; its line is kept for completeness. */
export const GOALS: readonly string[] = [
  "Find Alys in the academy.",
  "Find the academy principal and ask about the job.",
  "Go down to the academy basement, where the monsters are.",
  "Search the academy basement with Hahn.",
  "Make the principal explain the capsules in the basement.",
  "Rescue Professor Holt in Birth Valley, north-east of Piata.",
  "Professor Holt is stone: get the Alshline cure in Molcum, south of Zema.",
  "Molcum is lost: get the Alshline in Tonoe, north of Krup.",
  "Find the Alshline in Tonoe's underground warehouse.",
  "Take the Alshline to Zema and cure the professor's team.",
  "Follow Professor Holt into the depths of Birth Valley.",
  "Rescue the android Demi from Zio's Fort, past the quicksand near Mile (go round by the north).",
  "Find Rune for Alys; first get the Land Rover from the Machine Center, south of Krup.",
  "Take the Land Rover from inside the Machine Center.",
  "Cross the quicksand to Ladea Tower and find Rune.",
  "Climb Ladea Tower for the Psycho-wand, to break Zio's barrier.",
  "Get the Psycho-wand before more of Zio's servants come.",
  "Take the Psycho-wand to Nurvus, under Zio's Fort.",
  "The barrier is down: reach Nurvus and stop it.",
  "Go to the satellite Zelan to restart the climate system; Wren is there.",
  "The trouble comes from the satellite Kuran: find a way there.",
  "Find the spaceship: go to Tyler, north-west of Raja's temple (the Ryuon inn is on the way).",
  "The spaceship is under Tyler: look into the grave there.",
  "Fly the Landale to the satellite Kuran and find what is wrong.",
  "Dezolis is still failing: look into the Garuberk Tower.",
  "Kyra went to the Garuberk Tower alone: go after her.",
  "Ask Lutz how to beat the trees: the Esper Mansion is south-east of Meese.",
  "Go into the Esper Mansion and meet Lutz.",
  "Get the Eclipse Torch from Gumbious Temple, west of the Esper Mansion.",
  "The Torch was stolen: go back to the spaceport and find the Air Castle with the Landale.",
  "Explore the Air Castle.",
  "The trio is beaten: find their boss in the Air Castle and take back the Torch.",
  "The Eclipse Torch is back: head for the Garuberk Tower.",
  "The trees are burnt away: enter the Garuberk Tower.",
  "Dark Force is beaten; go and see the pillars of fire towards Gumbious Temple.",
  "Find the Aero-Prism in the Soldiers' Temple; you need a way across the water from Krup.",
  "Take the Hydrofoil from Krup across to the Soldiers' Temple.",
  "With Seth along, hurry to the Soldiers' Temple.",
  "Use the Aero-Prism to find where Rykros is.",
  "Hurry on to Rykros.",
  "Meet the guardians of the Courage Tower and the Strength Tower so Le Roof will speak.",
  "Follow Rune to the Esper Mansion.",
  "Find Elsydeon, the sword waiting in its cave.",
  "An urgent call from Motavia: go there at once.",
  "Everyone is back together: pick who comes along, then face the Profound Darkness.",
  "Final battle (Hahn with you): go and face the Profound Darkness.",
  "Final battle (Gryz with you): go and face the Profound Darkness.",
  "Final battle (Demi with you): go and face the Profound Darkness.",
  "Final battle (Raja with you): go and face the Profound Darkness.",
  "Final battle (Kyra with you): go and face the Profound Darkness.",
  "Chaz is on his own: climb the Anger Tower alone.",
];

/** A reader of the goal line for one ROM; null when this ROM has no Talk table we know. */
export function goalReader(rom: Uint8Array | null | undefined): ((ram: Uint8Array) => string | undefined) | null {
  const table = talkTable(rom);
  if (!rom || table < 0) return null;
  return (ram) => GOALS[talkEntry(ram, rom, table)];
}

/** Where the ending's entries part (who comes along): all follow the one that picks. */
const LAST_SHARED = 44;
/** The steps of the story behind entry `n`, the latest first: what had to be done to get here. */
export function goalsBefore(n: number, count = 2): string[] {
  const out: string[] = [];
  // The Anger Tower's entry is listed last but comes in the middle of the story.
  if (n === 50) return out;
  for (let i = n > LAST_SHARED ? LAST_SHARED : n - 1; i >= 0 && out.length < count; i--) out.push(GOALS[i]!);
  return out;
}
