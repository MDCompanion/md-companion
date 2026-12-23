// Places from the public disassembly (xmen2disasm: function and table names below) and the
// published Game Genie codes for this game, decoded against this ROM. The start-up code is Sega's
// standard one and sums nothing; `npm run tweakcheck` boots every patch from power-on.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

const word = (n: number) => bytes(n.toString(16).padStart(4, "0"));

/**
 * Walking speed: each character's record (Tbl_<name>CharRecord) holds its top walking speed at +$1C
 * (8.8 pixels a frame). Faster walking raises each by a quarter. The clones met later use the same
 * records (the disassembly: "shared with EVIL<name>"), so they walk faster too.
 */
const WALK: [number, number][] = [
  [0x182a32, 0x0384], // Beast
  [0x1e2a6e, 0x036e], // Cyclops
  [0x1cee80, 0x03be], // Gambit
  [0x1a619c, 0x0414], // Nightcrawler
  [0x1b901e, 0x038c], // Psylocke
  [0x196510, 0x0400], // Wolverine
  [0x1cd9b8, 0x02c2], // Magneto
];
export const FASTER_WALKING: RomPatch = {
  id: "faster-walking",
  edits: WALK.map(([at, speed]) => ({ at, expect: word(speed), put: word(Math.round(speed * 1.25)) })),
};

/**
 * Starting lives: Game_ResetPlayers sets each player's lives with `move.w #9,lives(a5)`; the word
 * at $5C96 is player 1's 9, $5CAE player 2's. The first life is spent as play starts, so 9 shows
 * as 8. No other code sets the count except the game's own 99-lives pause cheat; five places take
 * one ($5D7E, $62D4, $68022, $680D0, $681AC for player 1), each `subq.w #1`.
 */
function startingLives(n: number): RomPatch {
  return {
    id: `starting-lives-${n}`,
    edits: [
      { at: 0x5c96, expect: word(9), put: word(n) },
      { at: 0x5cae, expect: word(9), put: word(n) },
    ],
  };
}

/**
 * Full health each life: a new life gets $700 (seven of the HUD's nine bars) at Game_SceneLoop
 * ($5D84 player 1, $5DB6 player 2), Player1_StartLife ($628A), Player2_StartLife ($632C) and the
 * player select for a player coming in ($65C2C, $65CE4). Each immediate becomes $900, the HUD's
 * most. Players_PlaceAtStart's raise to $700 at a stage's start is left as it is.
 */
export const FULL_HEALTH: RomPatch = {
  id: "full-health-each-life",
  edits: [0x5d84, 0x5db6, 0x628a, 0x632c, 0x65c2c, 0x65ce4].map((at) => ({ at, expect: word(0x700), put: word(0x900) })),
};

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "walk",
    label: "Walking",
    normal: "Normal",
    changed: "Faster",
    hint: "Every X-Man walks a quarter faster. The clones met later share their records and walk faster too.",
    patch: FASTER_WALKING,
  },
  {
    id: "lives",
    label: "Starting lives",
    normal: "9",
    changed: "15",
    hint: "A new game starts with this many lives for each player; the first is spent as play starts.",
    patch: startingLives(15),
    more: [
      { value: "30", label: "30", patch: startingLives(30) },
      { value: "99", label: "99", patch: startingLives(99) },
    ],
  },
  {
    id: "health",
    label: "Health each life",
    normal: "7 bars",
    changed: "9 bars",
    hint: "Each new life starts with all nine bars of health, which also gives the stronger mutant powers.",
    patch: FULL_HEALTH,
  },
];
