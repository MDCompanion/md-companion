// Might and Magic II: the place index (the game's area number to a name), the arrangement of the
// 20 outdoor sectors, the skills the world asks for, and the place notes. Pure data and lookups.
//
// The area number is the byte at $FFF3A2. Measured on the running game, buttons only: 0 in
// Middlegate; 11 after leaving by its gate (5,15), at 7,3 of the sector; 7 after walking north off
// that sector (arriving at y 0), where the game's own Auto-Map screen says "Area C1"; 10 after
// walking west off it (arriving at x 15). So the numbers are the public map list's
// (dungeoncrawl-classics.com, MM2 map details), letters run west to east, and row 1 is the north.
//
// The notes are written in our own words from public sources (dungeoncrawl-classics.com's
// walkthrough checklist and secondary skills pages; the oldgames.sk community maps for
// Middlegate and sector C2). `checked` marks the ones seen at that square on the running game.
// Nothing here is the game's own text.

export type PlaceKind = "town" | "cavern" | "castle" | "dungeon" | "plane" | "sector";

export interface Place {
  name: string;
  kind: PlaceKind;
}

const town = (name: string): Place => ({ name, kind: "town" });
const cavern = (name: string): Place => ({ name, kind: "cavern" });
const castle = (name: string): Place => ({ name, kind: "castle" });
const dungeon = (name: string): Place => ({ name, kind: "dungeon" });
const plane = (name: string): Place => ({ name, kind: "plane" });
const sector = (label: string): Place => ({ name: `Sector ${label}`, kind: "sector" });

/** Every area, by the game's own number (0 to 59). */
export const PLACES: Place[] = [
  town("Middlegate"), // 0
  town("Atlantium"),
  town("Tundara"),
  town("Vulcania"),
  town("Sandsobar"),
  sector("A1"), // 5
  sector("B1"),
  sector("C1"),
  sector("D1"),
  sector("A2"), // 9
  sector("B2"),
  sector("C2"),
  sector("A3"), // 12
  sector("B3"),
  sector("C3"),
  sector("A4"), // 15
  sector("B4"),
  cavern("Cavern under Middlegate"), // 17
  cavern("Cavern under Atlantium"),
  cavern("Cavern under Tundara"),
  cavern("Cavern under Vulcania"),
  cavern("Cavern under Sandsobar"),
  cavern("Corak's Cave"), // 22
  cavern("Square Lake Cave"),
  cavern("Ice Cavern"),
  cavern("Sarakin's Mine"),
  cavern("Murray's Cave"),
  cavern("Druid's Cave"),
  cavern("Forbidden Forest Cavern"),
  cavern("Dragon's Dominion"),
  cavern("Dawn's Cavern"),
  cavern("Gemmaker's Cave"),
  cavern("Nomadic Rift Cave"),
  sector("E1"), // 33
  sector("D2"),
  sector("E2"),
  sector("D3"),
  sector("E3"),
  sector("C4"),
  sector("D4"),
  sector("E4"), // 40
  plane("Plane of Air"),
  plane("Plane of Fire"),
  plane("Plane of Water"),
  plane("Plane of Earth"),
  dungeon("Castle Hillstone, first level below"), // 45
  dungeon("Castle Hillstone, second level below"),
  dungeon("Castle Woodhaven, first level below"),
  dungeon("Castle Woodhaven, second level below"),
  dungeon("Castle Pinehurst, first level below"),
  dungeon("Castle Pinehurst, second level below"),
  dungeon("Luxus Palace Royal, first level below"),
  dungeon("Luxus Palace Royal, second level below"),
  castle("Castle of Evil"), // 53
  castle("Castle of Good"),
  castle("Castle Hillstone"),
  castle("Castle Woodhaven"),
  castle("Castle Pinehurst"),
  castle("Luxus Palace Royal"),
  castle("Castle Xabran"), // 59
];

/** The name of an area, or "Area n" for a number outside the list. */
export function placeName(area: number): string {
  return PLACES[area]?.name ?? `Area ${area}`;
}

export function placeKind(area: number): PlaceKind | null {
  return PLACES[area]?.kind ?? null;
}

/** True for one of the 20 outdoor sectors: there the square bytes are ground, not walls. */
export function isSector(area: number): boolean {
  return PLACES[area]?.kind === "sector";
}

export const WORLD_COLS = 5;
export const WORLD_ROWS = 4;
/** The sectors as they lie: SECTOR_GRID[row][col], row 0 the north (row "1"), col 0 the west ("A"). */
export const SECTOR_GRID: number[][] = [
  [5, 6, 7, 8, 33],
  [9, 10, 11, 34, 35],
  [12, 13, 14, 36, 37],
  [15, 16, 38, 39, 40],
];

/** Where a sector lies (col 0 west, row 0 north) and its label, or null for an area that is not a sector. */
export function sectorAt(area: number): { col: number; row: number; label: string } | null {
  for (let row = 0; row < WORLD_ROWS; row++) {
    const col = SECTOR_GRID[row].indexOf(area);
    if (col >= 0) return { col, row, label: "ABCDE"[col] + String(row + 1) };
  }
  return null;
}

/**
 * The sector next to one on a side. North and west were walked (C2 to C1, C2 to B2); the wrap at
 * the world's edges is from public notes only.
 */
export function sectorNeighbour(area: number, side: "N" | "E" | "S" | "W"): number | null {
  const at = sectorAt(area);
  if (!at) return null;
  const col = (at.col + (side === "E" ? 1 : side === "W" ? WORLD_COLS - 1 : 0)) % WORLD_COLS;
  const row = (at.row + (side === "S" ? 1 : side === "N" ? WORLD_ROWS - 1 : 0)) % WORLD_ROWS;
  return SECTOR_GRID[row][col];
}

export interface WorldSkill {
  /** The skill's number in a party record (panels.ts, SKILLS_BY_NUMBER). */
  number: number;
  name: string;
  /** How many members must have it before it works for the party. */
  need: number;
  /** One line on where it matters. */
  matters: string;
  /** Where it is taught (shown at Hints and Full). */
  taught: string;
}

/** The skills the world asks for first, then the ones that only help their owner. */
export const WORLD_SKILLS: WorldSkill[] = [
  { number: 3, name: "Cartographer", need: 1, matters: "Fills the game's own Auto-Map.", taught: "Middlegate 0,15, 10 gold" },
  {
    number: 11,
    name: "Mountaineer",
    need: 2,
    matters: "Mountain squares outdoors cannot be crossed without two.",
    taught: "Middlegate 3,12, 2000 gold",
  },
  {
    number: 13,
    name: "Pathfinder",
    need: 2,
    matters: "Dense forest squares outdoors are impassable without two.",
    taught: "Middlegate 1,9, 2000 gold",
  },
  {
    number: 12,
    name: "Navigator",
    need: 1,
    matters: "Keeps the party from getting lost in wide open ground.",
    taught: "Tundara 8,13, 750 gold",
  },
  {
    number: 4,
    name: "Crusader",
    need: 1,
    matters: "The lords of the castles give their quests only to a party with one.",
    taught: "Tundara 2,14, 250 gold",
  },
  {
    number: 8,
    name: "Hero",
    need: 1,
    matters: "Some quests ask for one; also raises every statistic by one.",
    taught: "Atlantium 9,2, 1000 gold",
  },
  { number: 9, name: "Linguist", need: 1, matters: "Needed to read some finds; also raises intellect.", taught: "Atlantium 8,4, 500 gold" },
  { number: 10, name: "Merchant", need: 1, matters: "Better prices when buying and selling.", taught: "Tundara 5,13, 1000 gold" },
  { number: 1, name: "Arms Master", need: 0, matters: "Its owner hits more often.", taught: "Vulcania 15,3, 500 gold" },
  { number: 2, name: "Athlete", need: 0, matters: "Its owner is faster.", taught: "Atlantium 6,2, 500 gold" },
  { number: 5, name: "Diplomat", need: 0, matters: "Raises its owner's personality.", taught: "Sandsobar 3,4, 500 gold" },
  { number: 6, name: "Gambler", need: 0, matters: "Raises its owner's luck.", taught: "Sandsobar 3,0, 200 gold" },
  { number: 7, name: "Gladiator", need: 0, matters: "Raises its owner's might.", taught: "Vulcania, 500 gold" },
  { number: 14, name: "Pickpocket", need: 0, matters: "Raises its owner's thieving.", taught: "Sandsobar 0,5, 300 gold" },
  { number: 15, name: "Soldier", need: 0, matters: "Raises its owner's endurance.", taught: "Vulcania 0,3, 500 gold" },
];

export type NoteMark = "town" | "castle" | "cave";

export interface PlaceNote {
  area: number;
  /** The square, when the note is about one. */
  x?: number;
  y?: number;
  /** What is there, in plain words (Full; and Seen once the party has stood on or next to it). */
  what: string;
  /** A nudge with no square (Hints, while the party has not stood next to it). */
  hint?: string;
  /** A way into another place: drawn on the world map once seen. */
  mark?: NoteMark;
  /** Seen at this square on the running game. */
  checked?: boolean;
}

const at = (area: number, x: number, y: number, what: string, hint?: string, more: Partial<PlaceNote> = {}): PlaceNote => ({
  area,
  x,
  y,
  what,
  hint,
  ...more,
});
const about = (area: number, what: string, hint?: string): PlaceNote => ({ area, what, hint });

export const PLACE_NOTES: PlaceNote[] = [
  // Middlegate (0)
  at(0, 5, 15, "The city gate: the way out to sector C2.", "The way out of town is on the north wall.", { checked: true }),
  at(0, 0, 15, "A teacher of the Cartographer skill, 10 gold.", "Someone in the north-west corner teaches map-making for very little.", {
    checked: true,
  }),
  at(0, 7, 3, "The inn: the party gathers here and the game is saved here.", "The inn is in the south of town."),
  at(0, 7, 7, "The temple: healing and blessings for gold.", "A temple stands near the middle of town."),
  at(0, 4, 6, "The tavern: food for the road, and talk worth hearing.", "Buy food before leaving; a tavern is west of the middle."),
  at(0, 4, 4, "The blacksmith: weapons, armour and other gear.", "A blacksmith trades in the south-west."),
  at(
    0,
    10,
    7,
    "The training ground: members with enough experience gain a level here, for gold.",
    "Levels are not gained in the field; look for a training ground.",
  ),
  at(0, 7, 14, "The mage guild: spells for sale to members.", "Spells are sold in the north, to members only."),
  at(0, 1, 12, "Guild membership is sold here, 20 gold a member.", "Guild membership is sold somewhere in the west."),
  at(0, 3, 12, "A teacher of the Mountaineer skill, 2000 gold.", "Two costly outdoor skills are taught in the west of town."),
  at(0, 1, 9, "A teacher of the Pathfinder skill, 2000 gold."),
  at(
    0,
    12,
    10,
    "Someone who takes away a member's skills, 100 gold, so that others can be learned.",
    "A member holds two skills at most; someone in town can clear them.",
  ),
  at(0, 1, 8, "A locksmith's key for sale, 500 gold."),
  at(0, 13, 2, "The arena: a fight for a prize.", "There is an arena in the south-east."),
  at(0, 8, 0, "Stairs down to the cavern under Middlegate.", "The town has a cavern under it; the way down is on the south wall.", {
    mark: "cave",
  }),
  at(0, 0, 5, "A portal to Sandsobar, for a small fee.", "A town can be reached without walking: look along the west wall."),
  at(0, 14, 8, "A travel agent: a far journey for 5000 gold."),
  at(0, 8, 4, "A fountain."),
  at(0, 15, 15, "A fountain in the north-east corner."),
  // Atlantium (1)
  about(1, "Atlantium lies in sector A4, the south-west corner of the world.", "This town is in a corner of the world."),
  at(1, 6, 2, "A teacher of the Athlete skill, 500 gold.", "Three skills are taught in the south of town."),
  at(1, 9, 2, "A teacher of the Hero skill, 1000 gold."),
  at(1, 8, 4, "A teacher of the Linguist skill, 500 gold."),
  at(1, 0, 15, "Stairs down to the cavern under Atlantium.", "The way down to the cavern is in a corner.", { mark: "cave" }),
  // Tundara (2)
  about(2, "Tundara lies in sector A1, the north-west corner of the world.", "This town is in a corner of the world."),
  at(2, 15, 11, "The city gate.", "The way out is on the east wall."),
  at(
    2,
    2,
    14,
    "A teacher of the Crusader skill, 250 gold: the castle lords want one in the party.",
    "Three skills are taught along the north of town; one opens the castles' quests.",
  ),
  at(2, 5, 13, "A teacher of the Merchant skill, 1000 gold."),
  at(2, 8, 13, "A teacher of the Navigator skill, 750 gold."),
  // Vulcania (3)
  about(
    3,
    "Vulcania lies in sector E1, the north-east corner of the world. A Gladiator teacher is in town too (500 gold).",
    "This town is in a corner of the world; fighting skills are taught here.",
  ),
  at(3, 15, 3, "A teacher of the Arms Master skill, 500 gold."),
  at(3, 0, 3, "A teacher of the Soldier skill, 500 gold."),
  at(3, 10, 0, "Stairs down to the cavern under Vulcania.", "The way down to the cavern is on the south wall.", { mark: "cave" }),
  // Sandsobar (4)
  about(
    4,
    "Sandsobar lies in sector E4, the south-east corner of the world.",
    "This town is in a corner of the world; a portal in Middlegate leads here.",
  ),
  at(4, 3, 4, "A teacher of the Diplomat skill, 500 gold.", "Three skills of a less honest kind are taught in the south-west."),
  at(4, 3, 0, "A teacher of the Gambler skill, 200 gold."),
  at(4, 0, 5, "A teacher of the Pickpocket skill, 300 gold."),
  at(4, 10, 0, "Stairs down to the cavern under Sandsobar, reached from 11,0.", "The way down to the cavern is on the south wall.", {
    mark: "cave",
  }),
  // The 20 sectors, row by row from the north-west.
  about(5, "Sector A1: the frozen north-west. Tundara is here.", "A town stands in this sector."),
  at(5, 12, 3, "Tundara (the square is from a community map, not checked).", undefined, { mark: "town" }),
  about(6, "Sector B1: no named place in our notes yet.", "Nothing is recorded here yet."),
  about(7, "Sector C1: north of Middlegate's sector; the road from C2 comes in at 3,0.", "A castle stands in this sector."),
  at(7, 3, 14, "Castle Woodhaven, at the north end of the road.", "Follow the road north.", { mark: "castle" }),
  about(8, "Sector D1.", "A dragon's lair is in this sector."),
  at(8, 12, 14, "The way into Dragon's Dominion.", undefined, { mark: "cave" }),
  about(9, "Sector A2.", "A castle stands in this sector."),
  at(9, 1, 1, "Castle Pinehurst.", undefined, { mark: "castle" }),
  about(10, "Sector B2: west of Middlegate's sector; the road from C2 comes in at 15,7.", "The road west leads on towards a castle."),
  about(
    11,
    "Sector C2: the middle of the world, around Middlegate. Roads leave it north at 3,15 and west at 0,7. The circus is said to set up in this sector on days 140 to 170.",
    "Middlegate's own sector: signposts stand where the roads meet.",
  ),
  at(11, 7, 3, "Middlegate: stepping south from this square offers the way in.", undefined, { mark: "town", checked: true }),
  at(
    11,
    7,
    4,
    "The Guardian Pegasus greets the party here: it helps once a year, once its name is known.",
    "Something greets the party just north of town.",
    { checked: true },
  ),
  at(11, 7, 7, "A signpost: Castle Pinehurst lies west.", undefined, { checked: true }),
  at(11, 7, 12, "A signpost: Vulcania lies east.", undefined, { checked: true }),
  at(11, 3, 13, "A signpost: Tundara and Castle Woodhaven lie north.", undefined, { checked: true }),
  at(11, 5, 11, "The half-fallen way into Corak's Cave.", "A cave lies in the woods north-west of town.", { mark: "cave" }),
  at(
    11,
    10,
    7,
    "Square Lake Cave, in the lake: a sign says it is for the chosen only, and a force keeps others out.",
    "Something stands in the middle of the square lake.",
    { mark: "cave" },
  ),
  at(11, 14, 8, "The ruins of Castle Xabran.", "Ruins lie east of the lake.", { mark: "castle" }),
  at(11, 11, 1, "A man who teaches the Walk on Water spell, 50 gold.", "Someone by the river south-east of town sells a way across water."),
  at(11, 10, 4, "A ferry across the water, for a fare (also at 12,4, 10,12 and 12,12).", "Ferries cross the lake for gold."),
  at(11, 4, 4, "A pit of monsters: the party is asked whether to jump in.", "West of town is a pit best left until the party is strong."),
  at(11, 1, 14, "A fountain that sharpens accuracy for a while."),
  at(11, 14, 10, "A three-tiered fountain."),
  about(34, "Sector D2.", "A palace stands in this sector."),
  at(34, 14, 14, "Luxus Palace Royal.", undefined, { mark: "castle" }),
  about(35, "Sector E2: no named place in our notes yet.", "Nothing is recorded here yet."),
  about(12, "Sector A3: no named place in our notes yet.", "Nothing is recorded here yet."),
  about(13, "Sector B3.", "A dark castle stands in this sector."),
  at(13, 4, 4, "The Castle of Evil.", undefined, { mark: "castle" }),
  about(14, "Sector C3: south of Middlegate's sector. Druid's Cave is somewhere in it.", "Two caves are in this sector."),
  at(14, 15, 0, "The way into the Forbidden Forest Cavern.", undefined, { mark: "cave" }),
  about(36, "Sector D3.", "A cave with a rift is in this sector."),
  at(36, 13, 7, "The Nomadic Rift Cave.", undefined, { mark: "cave" }),
  about(37, "Sector E3: no named place in our notes yet.", "Nothing is recorded here yet."),
  about(15, "Sector A4: the south-west corner. Atlantium is here.", "A town stands in this sector."),
  at(15, 13, 10, "Atlantium (the square is from a community map, not checked).", undefined, { mark: "town" }),
  about(16, "Sector B4.", "A bright castle and a cave are in this sector."),
  at(16, 4, 10, "The Castle of Good.", undefined, { mark: "castle" }),
  at(16, 2, 2, "Murray's Cave.", undefined, { mark: "cave" }),
  about(38, "Sector C4: no named place in our notes yet.", "Nothing is recorded here yet."),
  about(39, "Sector D4.", "A castle and a cavern are in this sector."),
  at(39, 13, 1, "Castle Hillstone.", undefined, { mark: "castle" }),
  at(39, 3, 7, "Dawn's Cavern.", undefined, { mark: "cave" }),
  about(
    33,
    "Sector E1: the north-east corner. Vulcania is here; Gemmaker's Cave is one square east and three north of the town.",
    "A town stands in this sector, and a cave close to it.",
  ),
  about(40, "Sector E4: the south-east corner. Sandsobar is here.", "A town stands in this sector."),
];

/** The setting "Place notes": off as the original game, or one of three reveal levels. */
export type NotesLevel = "off" | "seen" | "hints" | "full";
export const NOTES_LEVELS: { value: NotesLevel; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "seen", label: "Seen" },
  { value: "hints", label: "Hints" },
  { value: "full", label: "Full" },
];
export function notesLevel(text: string | null | undefined): NotesLevel {
  return text === "seen" || text === "hints" || text === "full" ? text : "off";
}

export interface HereLine {
  text: string;
  /** The square, when the line names one. */
  x?: number;
  y?: number;
  /** True when the party has stood on or next to the square. */
  seen: boolean;
}

/**
 * The notes on one area at a reveal level. `near(x, y)` says whether the party has stood on or
 * next to a square. Seen: only squares stood next to. Hints: those, and a nudge (no square) for
 * the rest. Full: everything, with its square.
 */
export function placeNotes(area: number, level: NotesLevel, near: (x: number, y: number) => boolean): HereLine[] {
  if (level === "off") return [];
  const out: HereLine[] = [];
  for (const n of PLACE_NOTES) {
    if (n.area !== area) continue;
    const square = n.x !== undefined && n.y !== undefined;
    const seen = square && near(n.x!, n.y!);
    if (seen || (level === "full" && square)) out.push({ text: n.what, x: n.x, y: n.y, seen });
    else if (level === "full") out.push({ text: n.what, seen: false });
    else if (level === "hints" && n.hint) out.push({ text: n.hint, seen: false });
  }
  return out;
}

// The public map list (dungeoncrawl-classics.com, MM2 map details) marks the maps where
// Teleport, Etherealize and Surface do not work. Every other map allows all three.
const NO_TELEPORT = [22, 23, 26, 29, 30, 31, 41, 42, 43, 44, 48, 49, 50, 51, 53, 54];
const NO_ETHEREALIZE = [23, 26, 29, 30, 41, 42, 43, 44, 48, 49, 51, 53, 54];
const NO_SURFACE = [23, 26, 29, 30, 41, 42, 43, 44, 53, 54, 59];

/** Which of the three travel spells an area forbids (true is forbidden). */
export function bansOf(area: number): { teleport: boolean; etherealize: boolean; surface: boolean } {
  return { teleport: NO_TELEPORT.includes(area), etherealize: NO_ETHEREALIZE.includes(area), surface: NO_SURFACE.includes(area) };
}

export type ServiceKind =
  | "inn"
  | "blacksmith"
  | "tavern"
  | "temple"
  | "training"
  | "mage guild"
  | "guild membership"
  | "skill"
  | "portal"
  | "locksmith"
  | "arena"
  | "other";

export interface Service {
  area: number;
  kind: ServiceKind;
  /** The square, when the public sources give one. */
  x?: number;
  y?: number;
  /** What it offers and what it costs, in our own words. */
  what: string;
  /** A nudge with no square (Hints). */
  hint?: string;
}

const svc = (area: number, kind: ServiceKind, x: number | null, y: number | null, what: string, hint?: string): Service => ({
  area,
  kind,
  ...(x !== null && y !== null ? { x, y } : {}),
  what,
  ...(hint ? { hint } : {}),
});

/**
 * The services of the five towns, from the public walkthrough checklist and skills page
 * (dungeoncrawl-classics.com; written for the PC game, in our own words). Prices are gold. Where
 * the sources disagree on a square, both are given. Not in any source read: the inns' and the
 * temples' healing prices and the training grounds' fees (they depend on level).
 */
export const SERVICES: Service[] = [
  // Middlegate (0)
  svc(
    0,
    "inn",
    7,
    3,
    "Inn: the party gathers, rests and is saved here; hirelings who wait in Middlegate are hired here.",
    "The inn is in the south of town.",
  ),
  svc(
    0,
    "blacksmith",
    4,
    4,
    "Blacksmith: weapons, armour, other gear, and a few better pieces each day.",
    "The blacksmith is in the south-west.",
  ),
  svc(0, "tavern", 4, 6, "Tavern: three meals at 10, 50 and 100; food for the road; rumours.", "A tavern stands west of the middle."),
  svc(
    0,
    "temple",
    7,
    7,
    "Temple: healing; a donation of 100; cleric spells for sale (two at 10, one at 1000).",
    "A temple stands near the middle.",
  ),
  svc(
    0,
    "training",
    10,
    7,
    "Training ground: a level for a member with the experience, for a fee.",
    "Levels are bought, not earned in the field.",
  ),
  svc(
    0,
    "mage guild",
    7,
    14,
    "Mage guild: sorcerer spells for members (10, 50, 100 and 1000).",
    "Spells are sold in the north, to members only.",
  ),
  svc(0, "guild membership", 1, 12, "Guild membership: 20 a member.", "Membership is sold in the west."),
  svc(0, "skill", 0, 15, "Cartographer skill: 10."),
  svc(0, "skill", 3, 12, "Mountaineer skill: 2000."),
  svc(0, "skill", 1, 9, "Pathfinder skill: 2000."),
  svc(0, "skill", 12, 10, "Takes away a member's skills: 100."),
  svc(0, "locksmith", 1, 8, "Locksmith: a key for 500."),
  svc(0, "arena", 13, 2, "Arena: a fight for a prize.", "There is an arena in the south-east."),
  svc(0, "portal", 0, 5, "Portal to Sandsobar: 10.", "A portal stands by the west wall."),
  svc(0, "other", 14, 8, "Travel agent: a far journey for 5000."),
  // Atlantium (1)
  svc(1, "inn", 9, 13, "Inn: hirelings who wait in Atlantium are hired here.", "The inn is in the north."),
  svc(1, "blacksmith", 6, 13, "Blacksmith: the dearest gear of the five towns.", "The blacksmith is in the north."),
  svc(1, "tavern", 12, 10, "Tavern: three meals at 1000, 2000 and 3000.", "A tavern stands in the east."),
  svc(1, "temple", 4, 7, "Temple: healing; a donation of 500; cleric spells at 20000, 50000 and 100000.", "A temple stands in the west."),
  svc(1, "mage guild", 5, 4, "Mage guild (one source says 0,8): sorcerer spells at 50000 and 100000.", "The guild is in the south-west."),
  svc(1, "guild membership", 11, 7, "Guild membership: 50000 a member."),
  svc(1, "skill", 6, 2, "Athlete skill: 500."),
  svc(1, "skill", 9, 2, "Hero skill: 1000."),
  svc(1, "skill", 8, 4, "Linguist skill: 500."),
  svc(1, "arena", 7, 9, "Arena: a fight for a prize.", "There is an arena near the middle."),
  svc(1, "other", 3, 13, "The town jail."),
  // Tundara (2)
  svc(2, "inn", 7, 11, "Inn: hirelings who wait in Tundara are hired here.", "The inn is north of the middle."),
  svc(2, "blacksmith", 11, 10, "Blacksmith.", "The blacksmith is in the east."),
  svc(2, "tavern", 7, 9, "Tavern: three meals at 100, 200 and 1000."),
  svc(2, "temple", 11, 13, "Temple: healing; a donation of 200; cleric spells at 100, 400 and 500.", "A temple stands in the north-east."),
  svc(2, "mage guild", 14, 13, "Mage guild: sorcerer spells at 600, 2000 and 3000.", "The guild is in the north-east corner."),
  svc(2, "guild membership", 9, 7, "Guild membership: 2000 a member."),
  svc(2, "skill", 2, 14, "Crusader skill: 250."),
  svc(2, "skill", 5, 13, "Merchant skill: 1000."),
  svc(2, "skill", 8, 13, "Navigator skill: 750."),
  svc(2, "portal", 6, 9, "Portal to Vulcania: 50."),
  // Vulcania (3)
  svc(3, "inn", 7, 0, "Inn: hirelings who wait in Vulcania are hired here.", "The inn is on the south wall."),
  svc(3, "blacksmith", 15, 8, "Blacksmith.", "The blacksmith is on the east wall."),
  svc(3, "tavern", 3, 2, "Tavern: three meals at 500, 1000 and 5000."),
  svc(
    3,
    "temple",
    11,
    8,
    "Temple: healing; a donation of 300; cleric spells at 2000, 3000 and 10000.",
    "A temple stands east of the middle.",
  ),
  svc(3, "mage guild", 11, 15, "Mage guild (one source says 11,5): sorcerer spells at 5000 and 25000."),
  svc(3, "guild membership", 3, 7, "Guild membership: 10000 a member."),
  svc(3, "skill", 15, 3, "Arms Master and Gladiator skills: 500 each."),
  svc(3, "skill", 0, 3, "Soldier skill: 500."),
  // Sandsobar (4)
  svc(4, "inn", 3, 10, "Inn: hirelings who wait in Sandsobar are hired here.", "The inn is in the west."),
  svc(4, "blacksmith", null, null, "Blacksmith (no square in the sources read)."),
  svc(4, "tavern", 4, 11, "Tavern: three meals at 20, 50 and 250."),
  svc(4, "temple", 6, 11, "Temple: healing; a donation of 200; cleric spells at 200, 250 and 300.", "A temple stands north of the middle."),
  svc(4, "mage guild", 6, 7, "Mage guild: sorcerer spells at 200, 400, 500 and 1000."),
  svc(4, "guild membership", 0, 12, "Guild membership: 200 a member."),
  svc(4, "skill", 3, 4, "Diplomat skill: 500."),
  svc(4, "skill", 3, 0, "Gambler skill: 200."),
  svc(4, "skill", 0, 5, "Pickpocket skill: 300."),
  svc(4, "skill", 7, 4, "Sells the Wizard Eye spell: 100."),
  svc(4, "locksmith", 6, 2, "Locksmith: a key for 1000."),
  svc(4, "arena", 13, 8, "Arena: a fight for a prize."),
  svc(4, "portal", 8, 1, "Portal to Middlegate: 20."),
];

/** True for one of the five towns. */
export function isTown(area: number): boolean {
  return PLACES[area]?.kind === "town";
}

/** The service on a square of a town, or null. */
export function serviceAt(area: number, x: number, y: number): Service | null {
  return SERVICES.find((s) => s.area === area && s.x === x && s.y === y) ?? null;
}
