// Might and Magic II: the quest log. The public quest checklist (the castles and their lords, the
// class quests, time travel, the four planes, the endgame), written in our own words, shown at a
// reveal level (Seen by default), each step ticked when the journal or a known value shows it. Pure
// data and logic (no Node, no browser).
//
// SPOILERS: this file names places, people, items and story steps.
//
// Source: the DungeonCrawl-Classics walkthrough checklist for the PC game
// (https://dungeoncrawl-classics.com/might-and-magic/mm2/might-and-magic-2-walkthrough-checklist/):
// the steps are chosen and worded here, and the squares are its [x,y] (which agree with the game's
// own for every square checked). Nothing is the game's text.
//
// How a step is ticked:
//   square   the journal kept a line on that square (someone spoke, a sign was read, a fight began);
//   item     a member carries or wears the item, found by its name in the ROM's own item names;
//   area     the party has been in that area (the automap's record);
//   century  the calendar has shown a year in those hundreds (time travel);
//   none     nothing the companion can see yet: never ticked, and said so.
// A step may also name one of the game's own story flags (flags.ts). While a party is on screen a
// set flag ticks the step "from the game"; a clear flag leaves it to the sign above ("from signs").
// A step whose sign is "none" but which has a flag is ticked by the flag alone.

import type { NotesLevel } from "./places.ts";
import { placeName } from "./places.ts";
import type { GameFlag } from "./flags.ts";

export type QuestTick =
  | { kind: "square" }
  | { kind: "item"; name: string }
  | { kind: "area" }
  | { kind: "century"; hundreds: number }
  | { kind: "none" };

export interface QuestStep {
  group: string;
  area: number;
  x?: number;
  y?: number;
  /** What to do, in plain words (Full; and Seen once done or once the party stood on or next to the square). */
  what: string;
  /** A nudge without a square (Hints). */
  hint: string;
  tick: QuestTick;
  /** The game's own flag for this step, when one is known (flags.ts). */
  flag?: GameFlag;
}

export const QUEST_GROUPS = ["Castles and their lords", "Class quests", "Time travel", "The four planes", "The end"];

const sq = (
  group: string,
  area: number,
  x: number,
  y: number,
  what: string,
  hint: string,
  tick: QuestTick = { kind: "square" },
): QuestStep => ({ group, area, x, y, what, hint, tick });
const item = (group: string, area: number, name: string, what: string, hint: string, x?: number, y?: number): QuestStep => ({
  group,
  area,
  x,
  y,
  what,
  hint,
  tick: { kind: "item", name },
});

// Areas by the game's own numbers (places.ts).
const MIDDLEGATE = 0,
  ATLANTIUM = 1;
const A1 = 5,
  C1 = 7,
  B2 = 10,
  C2 = 11,
  A3 = 12,
  B3 = 13,
  A4 = 15,
  B4 = 16;
const E1 = 33,
  D2 = 34,
  E2 = 35,
  C4 = 38,
  E4 = 40;
const CORAKS_CAVE = 22,
  SQUARE_LAKE = 23,
  MURRAYS_CAVE = 26,
  FORBIDDEN_FOREST = 28,
  DAWNS_CAVERN = 30;
/** Sherman's place in the game's hireling flags (town.ts HIRELINGS order). */
const SHERMAN = 16;
const PLANE_AIR = 41,
  PLANE_FIRE = 42,
  PLANE_WATER = 43,
  PLANE_EARTH = 44;
const CASTLE_EVIL = 53,
  CASTLE_GOOD = 54,
  HILLSTONE = 55,
  WOODHAVEN = 56,
  PINEHURST = 57,
  LUXUS = 58,
  XABRAN = 59;

const CASTLES = QUEST_GROUPS[0];
const CLASS = QUEST_GROUPS[1];
const TIME = QUEST_GROUPS[2];
const PLANES = QUEST_GROUPS[3];
const END = QUEST_GROUPS[4];

export const QUEST_STEPS: QuestStep[] = [
  // The castles: a key, a lord's quest in each, and four odd devices the end needs.
  {
    group: CASTLES,
    area: ATLANTIUM,
    x: 4,
    y: 7,
    what: "Make the donation at the temple in Atlantium (4,7): its iron coin is given only after one.",
    hint: "A temple far from home wants a gift before it gives one.",
    tick: { kind: "none" },
    flag: { kind: "temple", town: ATLANTIUM },
  },
  item(
    CASTLES,
    ATLANTIUM,
    "Fe Farthing",
    "Take the iron coin from the temple in Atlantium (donate there first).",
    "A temple in the far south-west keeps a coin worth more than it looks.",
    4,
    7,
  ),
  item(
    CASTLES,
    MIDDLEGATE,
    "Castle Key",
    "Toss the iron coin into the fountain in Middlegate's north-east corner: it gives the Castle Key.",
    "A fountain at home answers a coin from far away.",
    15,
    15,
  ),
  sq(
    CASTLES,
    WOODHAVEN,
    9,
    11,
    "Castle Woodhaven (C1, 3,14): Lord Hoardall gives his lord's quest.",
    "The lord of the castle in the north (C1) has a task for the bold.",
  ),
  item(
    CASTLES,
    WOODHAVEN,
    "M-27 Radicon",
    "Castle Woodhaven: pick up the M-27 Radicon (reached from 3,11 going west).",
    "A strange device lies in a side room of Castle Woodhaven.",
    2,
    11,
  ),
  sq(
    CASTLES,
    PINEHURST,
    4,
    3,
    "Castle Pinehurst (A2, 1,1): Lord Peabody asks for his friend Sherman back.",
    "A lord in the west has lost a friend, and owns an unusual machine.",
  ),
  item(
    CASTLES,
    PINEHURST,
    "J-26 Fluxer",
    "Castle Pinehurst: pick up the J-26 Fluxer (reached from 10,7 going west).",
    "Castle Pinehurst hides a device too.",
    7,
    6,
  ),
  {
    ...sq(
      CASTLES,
      B4,
      10,
      1,
      "Sector B4, 10,1: free Sherman (and Nakazawa); they wait at the inn in Atlantium afterwards.",
      "Peabody's friend is held captive somewhere in the south.",
    ),
    flag: { kind: "hireling", index: SHERMAN },
  },
  item(
    CASTLES,
    HILLSTONE,
    "N-19 Capitor",
    "Castle Hillstone (D4, 13,1): pick up the N-19 Capitor in the north-east of the castle.",
    "Castle Hillstone, in the south-east, keeps the third device.",
    3,
    13,
  ),
  sq(
    CASTLES,
    LUXUS,
    7,
    13,
    "Luxus Palace Royal (D2, 14,14): Queen Lamanda; she speaks only to a promoted party.",
    "The queen will not see a party whose members have not been promoted.",
  ),
  item(
    CASTLES,
    LUXUS,
    "A-1 Todilor",
    "Luxus Palace Royal: pick up the A-1 Todilor (from the way in: west, north, west, west).",
    "The palace holds the fourth device.",
  ),
  // Class quests: one per class, each worth a mark at Mount Farview; a party made of that class (and robbers) does it.
  sq(
    CLASS,
    D2,
    7,
    0,
    "Mount Farview (south edge of D2, 7,0): the place where finished class quests are counted and members promoted.",
    "Somewhere on the edge of the east, someone keeps count of great deeds.",
  ),
  sq(CLASS, B3, 5, 14, "Knights: beat the Dread Knight in sector B3 at 5,14.", "A dark knight waits in the middle west of the world."),
  sq(CLASS, B2, 11, 2, "Archers: beat Baron Winfry in sector B2 at 11,2.", "A baron out west troubles the archers."),
  sq(
    CLASS,
    FORBIDDEN_FOREST,
    8,
    8,
    "Paladins: in the Forbidden Forest Cavern (C3, 15,0), follow the paladins' sign at 8,9 and beat the Frost Dragon at 8,8.",
    "A dragon of ice lives under the forest in C3.",
  ),
  sq(CLASS, C4, 0, 15, "Barbarians: beat Brutal Bruno in sector C4 at 0,15.", "A brute in the south calls out the barbarians."),
  item(
    CLASS,
    C1,
    "Corak's Soul",
    "Clerics: get Corak's Soul from the ghosts in sector C1 at 10,15 (the Admit 8 Pass from the cavern under Sandsobar opens the way).",
    "The ghost of an old hero needs his soul back; ghosts in C1 have it.",
    10,
    15,
  ),
  sq(
    CLASS,
    CORAKS_CAVE,
    8,
    0,
    "Clerics: take the soul into Corak's Cave (C2, 5,11) and beat the Crypt Fiend at 8,0.",
    "Corak's Cave, near Middlegate, is where the soul goes.",
  ),
  {
    group: CLASS,
    area: CASTLE_EVIL,
    what: "Sorcerers: in the Castle of Evil (B3, 4,4) beat the Iron Wizards, set the two dials and free Ybmug.",
    hint: "Two castles in the west, one of good and one of evil, each hold a prisoner the sorcerers want.",
    tick: { kind: "area" },
  },
  {
    group: CLASS,
    area: CASTLE_GOOD,
    what: "Sorcerers: in the Castle of Good (B4, 4,10) do the same and free Yekop.",
    hint: "The second castle is in the south-west.",
    tick: { kind: "area" },
  },
  sq(
    CLASS,
    MURRAYS_CAVE,
    1,
    8,
    "Ninjas: in Murray's Cave (B4, 2,2) agree to Murray's deal (no hirelings, someone with the Hero skill), then leave at once.",
    "A man in a cave in the south-west wants someone dealt with.",
  ),
  sq(
    CLASS,
    DAWNS_CAVERN,
    8,
    9,
    "Ninjas: in Dawn's Cavern (D4, 3,7), from 1,14 go east and beat Dawn at 8,9; then back to Murray for the gold.",
    "The one Murray wants gone lives in a cavern in the south-east.",
  ),
  sq(CLASS, A3, 2, 2, "An all-woman party: beat the Sirens in sector A3 at 2,2.", "Sirens in the west lure men; only women can stop them."),
  // Time travel: Peabody's machine, with Sherman in the party.
  sq(
    TIME,
    PINEHURST,
    2,
    5,
    "With Sherman in the party, use the machine behind Lord Peabody in Castle Pinehurst (2,5).",
    "Bring the lord's friend home and his machine will work for you.",
  ),
  {
    group: TIME,
    area: A1,
    what: "Go back to the 600s.",
    hint: "The machine takes you to other centuries.",
    tick: { kind: "century", hundreds: 6 },
  },
  sq(
    TIME,
    A1,
    11,
    3,
    "In the 600s: beat Spaz Twit in sector A1 at 11,3, then rest to come home.",
    "Something in the far north-west of the old world needs dealing with.",
  ),
  { group: TIME, area: E2, what: "Go back to the 700s.", hint: "Another century, another task.", tick: { kind: "century", hundreds: 7 } },
  sq(
    TIME,
    E2,
    5,
    4,
    "In the 700s: beat The Long One in sector E2 at 5,4, then rest to come home.",
    "In the east of an older world, something long waits.",
  ),
  {
    group: TIME,
    area: C2,
    what: "Go back to the 800s.",
    hint: "The third century back holds a castle that is gone in your own time.",
    tick: { kind: "century", hundreds: 8 },
  },
  {
    group: TIME,
    area: XABRAN,
    what: "In the 800s: enter Castle Xabran in sector C2 at 14,8.",
    hint: "Near home, a castle stands only in the past.",
    tick: { kind: "area" },
  },
  item(
    TIME,
    XABRAN,
    "Fire Disc",
    "Castle Xabran: take the Fire Disc at 6,14.",
    "Castle Xabran keeps four discs, one for each element.",
    6,
    14,
  ),
  item(TIME, XABRAN, "Air Disc", "Castle Xabran: take the Air Disc at 15,15.", "Castle Xabran keeps four discs.", 15, 15),
  item(TIME, XABRAN, "Earth Disc", "Castle Xabran: take the Earth Disc at 6,2.", "Castle Xabran keeps four discs.", 6, 2),
  item(TIME, XABRAN, "Water Disc", "Castle Xabran: take the Water Disc at 15,0.", "Castle Xabran keeps four discs.", 15, 0),
  // The four planes: in each corner sector learn the two spells, cast the change, step through.
  sq(
    PLANES,
    A1,
    8,
    8,
    "Sector A1: learn the air spells at 8,8 and 1,14, cast the change and step through at 0,15.",
    "Each corner of the world leads to a plane of one element.",
  ),
  {
    group: PLANES,
    area: PLANE_AIR,
    what: "Enter the Plane of Air.",
    hint: "The plane of air is reached from the north-west corner.",
    tick: { kind: "area" },
  },
  item(PLANES, PLANE_AIR, "Air Talon", "Plane of Air: take the Air Talon at 11,7.", "Each plane keeps a talon.", 11, 7),
  sq(
    PLANES,
    A4,
    8,
    8,
    "Sector A4: learn the water spells at 8,8 and 1,1, and step through at 0,0.",
    "The plane of water is reached from the south-west corner.",
  ),
  {
    group: PLANES,
    area: PLANE_WATER,
    what: "Enter the Plane of Water.",
    hint: "The plane of water is reached from the south-west corner.",
    tick: { kind: "area" },
  },
  item(PLANES, PLANE_WATER, "Water Talon", "Plane of Water: take the Water Talon at 10,10.", "Each plane keeps a talon.", 10, 10),
  sq(
    PLANES,
    E1,
    8,
    8,
    "Sector E1: learn the fire spells at 8,8 and 14,14, and step through at 15,15.",
    "The plane of fire is reached from the north-east corner.",
  ),
  {
    group: PLANES,
    area: PLANE_FIRE,
    what: "Enter the Plane of Fire.",
    hint: "The plane of fire is reached from the north-east corner.",
    tick: { kind: "area" },
  },
  item(PLANES, PLANE_FIRE, "Fire Talon", "Plane of Fire: take the Fire Talon at 4,4.", "Each plane keeps a talon.", 4, 4),
  sq(
    PLANES,
    E4,
    8,
    8,
    "Sector E4: learn the earth spells at 8,8 and 14,1, and step through at 15,0.",
    "The plane of earth is reached from the south-east corner.",
  ),
  {
    group: PLANES,
    area: PLANE_EARTH,
    what: "Enter the Plane of Earth.",
    hint: "The plane of earth is reached from the south-east corner.",
    tick: { kind: "area" },
  },
  item(PLANES, PLANE_EARTH, "Earth Talon", "Plane of Earth: take the Earth Talon at 8,8.", "Each plane keeps a talon.", 8, 8),
  // The end.
  item(
    END,
    DAWNS_CAVERN,
    "Element Orb",
    "Dawn's Cavern: with the four devices carried, beat the Greedy Snitch and the Orb Guardian and take the Element Orb at 10,15 (no magic works there).",
    "The orb that the end needs lies deep in Dawn's Cavern, guarded, where spells fail.",
    10,
    15,
  ),
  sq(
    END,
    C4,
    14,
    5,
    "With the orb, take the machine to the 800s and speak with King Kalohn in sector C4 at 14,5; he gives a word to remember.",
    "A king of the past must be saved, and knows a word you will need.",
  ),
  sq(
    END,
    LUXUS,
    8,
    13,
    "Back home, speak with Queen Lamanda and King Kalohn in Luxus Palace Royal (8,13).",
    "The king and queen meet again in their palace.",
  ),
  {
    group: END,
    area: SQUARE_LAKE,
    what: "Enter Square Lake Cave (sector C2, 10,7) and follow its one path through twelve fights.",
    hint: "The last road starts at a lake near home.",
    tick: { kind: "area" },
  },
  {
    group: END,
    area: SQUARE_LAKE,
    what: "Beat Sheltem, then enter the king's word and the last code.",
    hint: "The enemy waits at the end of the lake's road.",
    tick: { kind: "none" },
  },
];

export type QuestLevel = Exclude<NotesLevel, "off">;
export const QUEST_LEVELS: { value: QuestLevel; label: string }[] = [
  { value: "seen", label: "Seen" },
  { value: "hints", label: "Hints" },
  { value: "full", label: "Full" },
];
/** Seen unless asked otherwise: only what the party has met. */
export function questLevel(text: string | null | undefined): QuestLevel {
  return text === "hints" || text === "full" ? text : "seen";
}

/** What the quest log can see. */
export interface QuestFacts {
  /** A journal line was kept on this square. */
  shownAt(area: number, x: number, y: number): boolean;
  /** The party has stood on or next to this square. */
  near(area: number, x: number, y: number): boolean;
  /** The party has been in this area. */
  visited(area: number): boolean;
  /** The calendar has shown a year in these hundreds. */
  century(hundreds: number): boolean;
  /** A member carries or wears an item of this name (the ROM's names), or null when the names cannot be read. */
  carries(name: string): boolean | null;
  /** The game's own flag, or null when no party is on screen to read it from (optional: null). */
  flag?(flag: GameFlag): boolean | null;
}

/** Whether a step is done: true, false, or null when the companion cannot tell. */
export function stepDone(step: QuestStep, facts: QuestFacts): boolean | null {
  return stepState(step, facts).done;
}

/** Whether a step is done, and what said so: the game's own flag, or a sign (the journal, an item, an area, the calendar). */
export function stepState(step: QuestStep, facts: QuestFacts): { done: boolean | null; source: "game" | "signs" | "" } {
  const game = step.flag && facts.flag ? facts.flag(step.flag) : null;
  if (game) return { done: true, source: "game" };
  const signs = signDone(step, facts);
  if (signs) return { done: true, source: "signs" };
  if (signs === null && game === false) return { done: false, source: "" };
  return { done: signs, source: "" };
}

function signDone(step: QuestStep, facts: QuestFacts): boolean | null {
  const t = step.tick;
  if (t.kind === "square") return step.x !== undefined && step.y !== undefined ? facts.shownAt(step.area, step.x, step.y) : null;
  if (t.kind === "item") return facts.carries(t.name);
  if (t.kind === "area") return facts.visited(step.area);
  if (t.kind === "century") return facts.century(t.hundreds);
  return null;
}

export interface QuestLine {
  text: string;
  /** "Castle Pinehurst, 4,3", or "" at Hints and below for a step not met. */
  where: string;
  done: boolean;
  /** What ticked it: "game" (the game's own flag), "signs" (the journal, an item, an area, the calendar), "" when not done. */
  source: "game" | "signs" | "";
  /** The companion cannot tick this step. */
  untracked: boolean;
  /** True at Hints for a step not met: the line is the nudge. */
  hint: boolean;
}

export interface QuestView {
  level: QuestLevel;
  groups: { title: string; lines: QuestLine[] }[];
  done: number;
  /** Of those done, how many the game's own flags ticked. */
  fromGame: number;
  total: number;
}

/**
 * The quest log at a reveal level. Seen: steps done, and steps whose square the party has stood
 * on or next to. Hints: those, and a nudge (no square) for the rest. Full: every step with its square.
 */
export function questView(level: QuestLevel, facts: QuestFacts): QuestView {
  const groups = QUEST_GROUPS.map((title) => ({ title, lines: [] as QuestLine[] }));
  let done = 0;
  let fromGame = 0;
  for (const step of QUEST_STEPS) {
    const { done: state, source } = stepState(step, facts);
    if (state) done++;
    if (source === "game") fromGame++;
    const met = !!state || (step.x !== undefined && step.y !== undefined && facts.near(step.area, step.x, step.y));
    const where = step.x !== undefined && step.y !== undefined ? `${placeName(step.area)}, ${step.x},${step.y}` : placeName(step.area);
    const group = groups[QUEST_GROUPS.indexOf(step.group)] ?? groups[0];
    if (met || level === "full")
      group.lines.push({ text: step.what, where, done: !!state, source, untracked: state === null, hint: false });
    else if (level === "hints")
      group.lines.push({ text: step.hint, where: "", done: false, source: "", untracked: state === null, hint: true });
  }
  return { level, groups: groups.filter((g) => g.lines.length), done, fromGame, total: QUEST_STEPS.length };
}
