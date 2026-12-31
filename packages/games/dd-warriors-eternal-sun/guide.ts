// Spoilers. Warriors of the Eternal Sun: the player's two choices for the Map panel, the names of the
// floors and people, the guide notes and the goals, all in our own words. Pure.
//
// Only floors walked in the running game are here, square by square, every side tried; each note's
// square was stepped on and what the game shows or says there compared with the note.
// A floor that is not here has no name, no notes and no full layout.

import type { PanelDisplaySetting } from "../../companion-kit/src/pagepanels.ts";
import type { Line } from "./record.ts";

export type Layer = "explored" | "full";
export type NoteLevel = "off" | "seen" | "hints" | "full";

/** Two settings, each by itself; the player's menu keeps them. */
export const choices: { map: Layer; notes: NoteLevel } = { map: "explored", notes: "off" };

export const mapSettings: readonly PanelDisplaySetting[] = [
  {
    key: "dd-warriors-eternal-sun.map",
    label: "Map",
    normal: "explored",
    choices: [
      { value: "explored", label: "Explored" },
      { value: "full", label: "Full" },
    ],
    hint: () => "Explored tracks your steps. Full reveals the current castle or cellar where available, without marking it visited.",
    changed: (v) => {
      choices.map = v === "full" ? "full" : "explored";
    },
  },
  {
    key: "dd-warriors-eternal-sun.notes",
    label: "Guide notes",
    normal: "off",
    choices: [
      { value: "off", label: "Off" },
      { value: "seen", label: "Seen" },
      { value: "hints", label: "Hints" },
      { value: "full", label: "Full" },
    ],
    hint: () => "Seen covers places you visited. Choose Hints for clues or Full for locations and hidden paths (spoilers).",
    changed: (v) => {
      choices.notes = v === "seen" || v === "hints" || v === "full" ? v : "off";
    },
  },
];

interface Note {
  /** Column and row on the floor. */
  x: number;
  y: number;
  text: string;
}
interface Floor {
  name: string;
  /** Where its paper begins on the sheet it shares with other floors. */
  paper: [x: number, y: number];
  hint: string;
  notes: Note[];
}

const HATCH = "A hatch to the roof, bolted from the other side.";

/** The eight places below or inside the castle's walls, by the game's own floor number. */
export const FLOORS: Record<number, Floor> = {
  18: {
    name: "Magic laboratory",
    paper: [0, 0],
    hint: "One wall here is not what it seems.",
    notes: [
      { x: 1, y: 2, text: "The secret panel from the magic shop." },
      { x: 4, y: 2, text: "A wall marked by fire and acid." },
      { x: 3, y: 2, text: "A Sleep spell to pick up." },
      { x: 2, y: 0, text: "A Wand of Lightning, through the wall north of column 2, row 1." },
    ],
  },
  19: {
    name: "Dusty cellar",
    paper: [0, 2],
    hint: "Test the walls at the far end.",
    notes: [
      { x: 2, y: 5, text: "The hidden door you came in by." },
      { x: 2, y: 4, text: "A Potion of Healing." },
      { x: 3, y: 4, text: "A Potion of Healing." },
      { x: 4, y: 6, text: "A Staff of Healing, through the wall east of column 3, row 6." },
    ],
  },
  20: {
    name: "Castle dungeon",
    paper: [0, 8],
    hint: "Two of the cells are not empty. Go in healthy.",
    notes: [
      { x: 5, y: 8, text: "Worn steps up to the hall." },
      { x: 4, y: 8, text: "Keys on the wall for the door to the west." },
      { x: 2, y: 8, text: "A small cell with a grass mat." },
      { x: 6, y: 12, text: "The room where prisoners were questioned." },
      { x: 4, y: 11, text: "Gauntlets of Ogre Power, through the wall west of column 5, row 11." },
      { x: 1, y: 10, text: "Monsters in this cell." },
      { x: 1, y: 12, text: "Monsters in this cell." },
    ],
  },
  21: {
    name: "North-east tower",
    paper: [4, 0],
    hint: "Something good is walled up near the stairs.",
    notes: [
      { x: 7, y: 3, text: "The door of the guard tower." },
      { x: 6, y: 2, text: HATCH },
      { x: 7, y: 2, text: "A +1 sword, through the wall south of column 7, row 1." },
    ],
  },
  22: {
    name: "South tower",
    paper: [4, 3],
    hint: "A guard tower with nothing hidden in it.",
    notes: [
      { x: 7, y: 7, text: "The door of the guard tower." },
      { x: 6, y: 6, text: HATCH },
    ],
  },
  23: {
    name: "Damp cellar",
    paper: [8, 0],
    hint: "Try the walls by the rotten wood.",
    notes: [
      { x: 11, y: 2, text: "The trap door you came in by." },
      { x: 13, y: 2, text: "Rotten wood trodden into the floor." },
      { x: 10, y: 2, text: "Spilt flour and rice." },
      { x: 14, y: 3, text: "A +1 axe, through the wall east of column 13, row 3." },
    ],
  },
  24: {
    name: "Silver rooms",
    paper: [8, 3],
    hint: "There is nothing to fight here.",
    notes: [
      { x: 10, y: 7, text: "A passage with silver carvings." },
      { x: 11, y: 5, text: "The air smells of incense." },
      { x: 14, y: 5, text: "A cherry-wood door to the south." },
      { x: 12, y: 8, text: "A small privy." },
    ],
  },
  25: {
    name: "Crypt tower",
    paper: [7, 8],
    hint: "One of the dead lies behind a wall in the north-west.",
    notes: [
      { x: 13, y: 12, text: "The door of the tower that became a crypt." },
      { x: 11, y: 11, text: "The remains of a king." },
      { x: 11, y: 13, text: "A noble family's crypt." },
      { x: 10, y: 12, text: "A wizard's resting place." },
      { x: 8, y: 9, text: "A fighter's remains lie to the west." },
      { x: 7, y: 9, text: "+1 chain mail, past the wall north of column 9, row 10." },
      { x: 8, y: 11, text: "An empty crypt, kept for later." },
      { x: 8, y: 13, text: "A knight's crypt." },
    ],
  },
};

/** Every one of them fits on paper this many squares wide and high: one size for all, so the paper gives nothing away. */
export const PAPER = 8;

const floorOf = (place: string): Floor | undefined => (place === "land" ? undefined : FLOORS[Number(place)]);
export const isChecked = (place: string): boolean => floorOf(place) !== undefined;

/** The corner of a checked floor's paper; null for a floor drawn on its whole sheet. */
export const paperOf = (place: string): [x: number, y: number] | null => floorOf(place)?.paper ?? null;

export function placeName(place: string, land: number | null = null): string {
  if (place !== "land") return floorOf(place)?.name ?? "A place not checked yet";
  return land === 0 ? "The castle" : land === 1 ? "The valley" : "Above ground";
}

export interface ShownNote {
  x: number;
  y: number;
  text: string;
  walked: boolean;
}

/** The notes of a floor the chosen level lets the player read. */
export function notesFor(place: string, w: number, walked: ReadonlySet<number>, level: NoteLevel): { notes: ShownNote[]; hint: string } {
  const floor = floorOf(place);
  if (!floor || level === "off") return { notes: [], hint: "" };
  const notes = floor.notes.map((n) => ({ ...n, walked: walked.has(n.y * w + n.x) })).filter((n) => level === "full" || n.walked);
  return { notes, hint: level === "hints" ? floor.hint : "" };
}

/** Who speaks, by the game's own number; the others are left out until they have been met in the running game. */
export const KING = "5";
const PEOPLE: Record<string, string> = {
  [KING]: "The king asked the party to explore the new land and bring him allies.",
  "2": "Found the magic shop.",
};

export interface JournalLine {
  text: string;
  place: string;
}

/** The journal, oldest first: a line for each thing that happened, gains one after another in one line. */
export function journalOf(line: Line, item: (type: number) => string): JournalLine[] {
  const out: JournalLine[] = [];
  let gain = 0;
  for (const e of line.events) {
    if (e.id === "gained") {
      const more = gain > 0 && out.at(-1)?.place === e.place;
      gain = (more ? gain : 0) + Number(e.what);
      if (more) out.pop();
      out.push({ text: `Gained ${gain} experience.`, place: e.place });
      continue;
    }
    gain = 0;
    let text = "";
    if (e.id === "floor") text = isChecked(e.what) ? `Entered the ${placeName(e.what)}.` : "Went below ground to a place not checked yet.";
    else if (e.id === "land") text = e.what === "1" ? "Went out into the valley." : "";
    else if (e.id === "heard") text = PEOPLE[e.what] ?? "";
    else if (e.id === "took") text = `Picked up: ${item(Number(e.what.split(":")[0]))}.`;
    else if (e.id === "level")
      text = `${e.what.slice(0, e.what.lastIndexOf(":"))} reached level ${e.what.slice(e.what.lastIndexOf(":") + 1)}.`;
    else if (e.id === "fell") text = `${e.what} fell.`;
    if (text) out.push({ text, place: e.place });
  }
  return out;
}

export interface Goal {
  text: string;
  done: boolean;
}

/** Goals open when the player's own game has shown them, and close the same way. */
export function goalsOf(line: Line): Goal[] {
  const has = (id: string, what: string) => line.events.some((e) => e.id === id && e.what === what);
  const goals: Goal[] = [];
  const rooms = Object.keys(FLOORS).filter((n) => has("floor", n)).length;
  const all = Object.keys(FLOORS).length;
  if (has("heard", KING)) {
    goals.push({ text: "Leave the castle and explore the valley.", done: has("land", "1") });
    goals.push({ text: "Bring the king allies.", done: false });
  }
  if (rooms) goals.push({ text: `Look inside the castle's towers and cellars: ${rooms} of ${all}.`, done: rooms === all });
  return goals;
}
