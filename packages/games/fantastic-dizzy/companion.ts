// Fantastic Dizzy's companion: the status card, the items carried with where each is used, and the
// map: each area visited as its real picture (plane A from the ROM: layout.ts, art.ts) with the
// screens visited. Pure (no browser, no Node): the page host feeds it work RAM (PagePanels.open,
// companion/pagepanels.ts) and keeps what it was given under the game's id. An area's picture is
// kept as "area-N.json" (art.ts, keepArt) once Dizzy is in it, for the panels to draw.
//
// Measured on the running game:
//   $FF8148 word  lives (public Action Replay list at almarsguides.com: "infinite lives")
//   $FF8138 word  the bar under the picture: damage, 0 to 64, Dizzy dies at 64; in the
//                 water it shows the air instead ($FF9126 / 128)
//   $FF8112 word  stars still to find (almarsguides: "all stars collected" is 0); 250 at the start
//   $FF80C2 word  the area Dizzy is in: 21 in the opening house, 1 outside its door
//   $FF8086 word  Dizzy's x in the area, in pixels; $FF808A word his y (152 on the house floor)
//   $FF82A4, $FF82A6, $FF82A8  the three things carried: an object number each, or $FFFF;
//                 the rightmost slot is used first (the drawing code at $3002 reads the three words)
//   $FF8031 byte  1 in play; 0 on the title, the story card and the hidden subgame menu
//   $FF8002 long  frames since power-on (added to by the frame routine at $D76 only): the screens
//                 visited are stamped with it, so the record follows the line of play
//   $FF8044 word  camera x in the area; the picture's left edge shows area pixel camera + 1
//   $FF8048 word  width of the area loaded, in cells (equal to the ROM record's once it is loaded)
// The objects: a table of 62 records of 16 bytes in the ROM at $2B68, copied to $FFAC62 when a game
// starts: area, x, y, kind, number, picture, and a long, the address of the code that runs when
// the thing is used. That code tests the area (`cmpi.w #area,$80C2.w`, or `tst.w $80C2.w` for
// area 0) and then a box round Dizzy (`lea box(pc),a1`: x, y, width, height), so where each thing
// is used is read from the ROM here, not written down. Area $FFFF in the RAM copy means carried.

import { AREA_HEIGHT, PALETTE_RAM, areaArt, artFromKept, artName, artRecord, keepArt } from "./art.ts";
import { QUEST_NOTES, errands, starGoal } from "./quest.ts";
import { readRecord, stillThere, type Drop } from "./journal.ts";
import { Explored } from "../shared/explored.ts";
import { pickups, remains } from "./pickups.ts";
import { AREA_COUNT, areaRecord } from "./layout.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";
import { type GameStyleView, gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";

/** Work RAM offsets (from $FF0000). */
export const LIVES = 0x8148;
export const DAMAGE = 0x8138;
export const STARS_LEFT = 0x8112;
export const AREA = 0x80c2;
export const DIZZY_X = 0x8086;
export const DIZZY_Y = 0x808a;
export const CARRIED = [0x82a4, 0x82a6, 0x82a8];
/** The counters at $31A4 and $31D6 run until a slide in either direction settles. */
export const sliding = (r: Uint8Array) => word(r, 0x80ce) !== 0 || word(r, 0x80d0) !== 0;
export const IN_PLAY = 0x8031;
/** Frames since power-on (long). */
export const FRAMES = 0x8002;
/** Camera x in the area, pixels; the picture's left edge is one pixel right of it. */
export const CAMERA_X = 0x8044;
/** Width of the area loaded, in cells. */
export const LOADED_WIDTH = 0x8048;
/** The RAM copy of the object table (OBJECTS_AT): each thing's area, x and y as the game moves them. */
export const OBJECTS_RAM = 0xac62;
/** The area word of a thing carried; a thing used up gets an area no place has (100 for Dizzy's door key once used). */
export const CARRIED_AREA = 0xffff;
/** The bar's top: at this much damage Dizzy dies (the compare at $3F08). */
export const DAMAGE_MAX = 64;
/** Stars in the game (the count at $FF8112 when a game starts). */
export const STARS_TOTAL = 250;
/** One screen of the picture, in area pixels: 320 wide and 192 high above the status bar. */
export const SCREEN = { width: 320, height: 192 };

/** The object table in the ROM. */
export const OBJECTS_AT = 0x2b68;
export const OBJECT_COUNT = 62;

/** Where a thing is used: the area and the box Dizzy must stand in. */
export interface UseSpot {
  area: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One object from the ROM's table: where it starts (area $FFFF and x $FFF0: given by someone later) and where it is used. */
export interface DizzyObject {
  index: number;
  area: number;
  x: number;
  y: number;
  kind: number;
  uses: UseSpot[];
}

/**
 * The object table read from the ROM, or [] when the ROM is not this game's (the first record is
 * Dizzy's door key: area 21 at 108, 40).
 */
export function readObjects(rom: Uint8Array | null): DizzyObject[] {
  if (!rom || rom.length < OBJECTS_AT + OBJECT_COUNT * 16) return [];
  if (word(rom, OBJECTS_AT) !== 0x15 || word(rom, OBJECTS_AT + 2) !== 108 || word(rom, OBJECTS_AT + 4) !== 40) return [];
  const out: DizzyObject[] = [];
  for (let i = 0; i < OBJECT_COUNT; i++) {
    const at = OBJECTS_AT + i * 16;
    const code = ((word(rom, at + 12) << 16) | word(rom, at + 14)) >>> 0;
    out.push({
      index: i,
      area: word(rom, at),
      x: word(rom, at + 2),
      y: word(rom, at + 4),
      kind: word(rom, at + 6),
      uses: useSpots(rom, code),
    });
  }
  return out;
}

/** The areas and boxes a use routine tests, read up to its first `rts`. */
export function useSpots(rom: Uint8Array, code: number): UseSpot[] {
  const spots: UseSpot[] = [];
  let area: number | null = null;
  for (let a = code, n = 0; n < 400 && a + 8 <= rom.length; n++) {
    const op = word(rom, a);
    if (op === 0x4e75) break; // rts
    if (op === 0x0c78 && word(rom, a + 4) === 0x80c2) {
      area = word(rom, a + 2); // cmpi.w #area,$80C2.w
      a += 6;
    } else if (op === 0x4a78 && word(rom, a + 2) === 0x80c2) {
      area = 0; // tst.w $80C2.w
      a += 4;
    } else if (op === 0x43fa && area !== null) {
      const d = word(rom, a + 2);
      const box = a + 2 + (d & 0x8000 ? d - 0x10000 : d); // lea box(pc),a1
      if (box >= 0 && box + 8 <= rom.length)
        spots.push({ area, x: word(rom, box), y: word(rom, box + 2), width: word(rom, box + 4), height: word(rom, box + 6) });
      a += 4;
    } else a += 2;
  }
  return spots;
}

/** Short labels keyed by the area descriptions selected at $553A (record +$32). */
export const AREA_NAMES: Record<number, string> = {
  0: "Forest floor",
  1: "Treehouse village",
  2: "Treehouse village",
  3: "Treehouse village",
  4: "Treehouse village",
  5: "Treehouse village",
  6: "Treehouse village",
  7: "Treehouse village",
  21: "Dizzy's house",
  23: "Daisy's house",
  24: "Meeting hall",
  26: "Grand Dizzy's house",
  8: "Countryside",
  9: "Crystal Falls",
  10: "Grasslands",
  11: "Carber Bay",
  12: "Sea",
  13: "Shipwreck",
  14: "Undersea cave",
  17: "Lower mines",
  19: "Keldor",
  20: "Dock Street",
  30: "Pirate ship rigging",
  31: "Pirate ship deck",
  32: "Below deck",
  33: "Pirate ship hull",
  35: "Dock Street passage",
  36: "Castle Street tunnel",
  37: "Bridge Street passage",
  38: "Bridge Street tunnel",
  39: "Dock Street tunnel",
  40: "Docks to Bridge Street",
  41: "Cloud castle",
  42: "Clouds",
  45: "Castle entrance",
  46: "Castle",
  49: "Tower approach",
  15: "Diamond mines",
  16: "Dragon's lair (mines)",
  18: "The town (merchant)",
  22: "Dylan's house",
  25: "Dora's house",
  27: "Dozy's house",
  28: "Denzil’s house",
  29: "Graveyard",
  34: "Tunnel to Bridge Street",
  43: "Cavern",
  47: "Lower castle",
  48: "Zak's fortress",
};

export function areaName(area: number): string {
  const name = AREA_NAMES[area];
  return name ? `${name} (area ${area})` : `Area ${area}`;
}

/** What we say about one object: its name and, at two reveal levels, where it is used. Our own words. */
export interface ItemNote {
  name: string;
  hint: string;
  full: string;
}

/** The opening guide and its related trades. The remaining items are in quest.ts. */
export const ITEM_NOTES: Record<number, ItemNote> = {
  0: {
    name: "Dizzy's door key",
    hint: "It opens a door in this house.",
    full: "Stand at the door of Dizzy's house, at its right end, and press B.",
  },
  1: {
    name: "Wooden plank",
    hint: "Look for a dangerous gap below the village.",
    full: "Put it across the spiked gap on the forest floor below the village.",
  },
  2: {
    name: "Lift key (forest floor)",
    hint: "Look for a platform on the lowest level.",
    full: "Stand on the lift on the forest floor and press B.",
  },
  3: {
    name: "Weedkiller",
    hint: "Something growing in the village is in the way.",
    full: "Use it on the giant weed in the treehouse village.",
  },
  4: { name: "Denzil's door key", hint: "It opens a house in the village.", full: "It opens Denzil's house in the treehouse village." },
  6: {
    name: "Animal cage",
    hint: "Something small runs past Dizzy's house.",
    full: "Set the cage by Dizzy's house as Pogie runs past.",
  },
  7: { name: "Dozy's door key", hint: "It opens a house in the village.", full: "It opens Dozy's house in the treehouse village." },
  8: {
    name: "Rope",
    hint: "Look above the gap for something to catch a loop.",
    full: "Swing across from a hook. You can use the rope again.",
  },
  5: {
    name: "Daisy's door key",
    hint: "It opens a house in the village.",
    full: "Unlock Daisy's house in the treehouse village.",
  },
  9: {
    name: "Grand Dizzy's door key",
    hint: "It opens a house in the village.",
    full: "It opens Grand Dizzy's house in the treehouse village.",
  },
  10: {
    name: "Mushroom",
    hint: "What might you cook up with this?",
    full: "One of the three things for Grand Dizzy's cauldron: drop it in the pot in his house.",
  },
  11: {
    name: "Wrench",
    hint: "A machine in the mines is stuck.",
    full: "Use it on the machine in the diamond mines; it starts the mine lifts.",
  },
  13: {
    name: "Lift key (Denzil's lift)",
    hint: "Try the platform above the treehouses.",
    full: "Stand on Denzil's lift in the treehouse village and press B.",
  },
  14: { name: "Dora's door key", hint: "It opens a house in the village.", full: "It opens Dora's house in the treehouse village." },
  15: { name: "Dylan's door key", hint: "It opens a house in the village.", full: "It opens Dylan's house in the treehouse village." },
  16: {
    name: "Lift key (Grand Dizzy's lift)",
    hint: "Look for a platform leading to the higher houses.",
    full: "It starts Grand Dizzy's lift: stand on the lift and press B.",
  },
  17: {
    name: "Lift key (Dylan's lift)",
    hint: "Look for a platform above the village.",
    full: "It starts Dylan's lift in the treehouse village: stand on the lift and press B.",
  },
  25: {
    name: "Frog",
    hint: "Try the west end of the forest floor.",
    full: "Give the frog to the prince at the west end of the forest floor.",
  },
  26: {
    name: "Crossbow",
    hint: "Guards stand at the town gate.",
    full: "It is used in the shooting game at the town gate, which gives an extra life.",
  },
  27: { name: "Jigsaw", hint: "Pick it up to play a timed puzzle.", full: "A timed jigsaw: finish the picture in time for an extra life." },
  31: {
    name: "Magic star plant",
    hint: "Check the ingredients of a remedy.",
    full: "One of the three things for Grand Dizzy's cauldron: drop it in the pot in his house.",
  },
  33: {
    name: "Gold clover",
    hint: "Look for someone guarding a planting spot in the grasslands.",
    full: "Give the clover to the leprechaun in the grasslands.",
  },
  35: {
    name: "Axe",
    hint: "A bridge in the countryside hides something.",
    full: "Chop through the bridge in the countryside.",
  },
  36: { name: "Jigsaw", hint: "Pick it up to play a timed puzzle.", full: "A timed jigsaw: finish the picture in time for an extra life." },
  42: {
    name: "Medicine bottle",
    hint: "A remedy can take several ingredients.",
    full: "One of the three things for Grand Dizzy's cauldron: drop it in the pot in his house.",
  },
  45: { name: "Jigsaw", hint: "Pick it up to play a timed puzzle.", full: "A timed jigsaw: finish the picture in time for an extra life." },
  46: {
    name: "Medicine recipe",
    hint: "Read it in the list of things carried.",
    full: "It names what goes in Grand Dizzy's cauldron; it is not used anywhere.",
  },
  47: { name: "Medicine", hint: "Someone in this house is ill.", full: "Take the medicine to Grand Dizzy." },
  48: {
    name: "Golden egg",
    hint: "Something in the mines guards its own.",
    full: "Put it down for the dragon in the mines; it lets Dizzy by.",
  },
  49: {
    name: "Magic bean",
    hint: "A sign in the grasslands marks a place to plant.",
    full: "Plant it by the bean sign in the grasslands once the leprechaun has gone; a beanstalk grows.",
  },
  52: { name: "Cow", hint: "Someone in town trades.", full: "Trade the cow with the merchant in town." },
  53: { name: "Caged Pogie", hint: "Someone in the village wants a pet.", full: "Take Pogie to Dylan in his house." },
  55: { name: "Water bucket", hint: "Keep the water for the castle.", full: "Extinguish the fire on the lower floor of the castle." },
  56: {
    name: "Persian rug",
    hint: "Look for a dangerous stretch of floor.",
    full: "Lay it over the spikes in Zak's fortress to cross them.",
  },
  57: { name: "Jigsaw", hint: "Pick it up to play a timed puzzle.", full: "A timed jigsaw: finish the picture in time for an extra life." },
  58: {
    name: "Golden egg (with the dragon)",
    hint: "Watch what happens near the egg.",
    full: "The egg as it lies under the dragon; the gold clover beside it can be taken.",
  },
  59: { name: "Jigsaw", hint: "Pick it up to play a timed puzzle.", full: "A timed jigsaw: finish the picture in time for an extra life." },
  60: { name: "Prince’s sign", hint: "Try it in the cavern.", full: "Use the sign at either marked spot in the cavern." },
};

/** Reveal levels for the item helper: off as the original game, hints, or the whole answer. */
export type RevealLevel = "off" | "hints" | "full";
export const REVEAL_LEVELS: { value: RevealLevel; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "hints", label: "Hints" },
  { value: "full", label: "Full" },
];
export const revealFrom = (v: unknown): RevealLevel => (v === "hints" || v === "full" ? v : "off");

/** One thing carried, as the status card shows it. */
export interface CarriedView {
  slot: number;
  picture?: string;
  index: number;
  name: string;
  /** The help at the reveal level chosen ("" when off). */
  help: string;
  /** True when it is used in the area Dizzy is in. */
  here: boolean;
}

export interface MapView {
  area: number;
  name: string;
  /** Dizzy's place in the area, in pixels. */
  x: number;
  y: number;
  /** The area's size in pixels (from the ROM; 0 when there is no ROM or no record). */
  width: number;
  height: number;
  /** The area pixel at the left edge of the game's picture, or null while the area is loading. */
  screenX: number | null;
  /** The kept record holding the area's picture ("area-N.json"), or null while there is none. */
  picture: string | null;
  /** The screens of this area visited, as [column, row] (one screen is SCREEN pixels). */
  cells: [number, number][];
  /** Where the things carried are used in this area (Full only). */
  spots: { name: string; x: number; y: number; width: number; height: number }[];
  /** Remaining room stars and loose items on visible screens at Full. */
  stars?: { x: number; y: number }[];
  lying: { index: number; name: string; x: number; y: number }[];
}

// $12F16 sets the practice flag. $13064 reads the highlighted row and
// $13070 selects a challenge. Keep the advice visible during the choice.
// The bubble game selects track 9 at $F0AC, the menu restores 11 at $130BC.
const practiceTips = [
  ["Sliding puzzle", "Slide a neighbouring piece into the empty space. Watch the hourglass."],
  ["Swap puzzle", "Swap misplaced pieces to finish the picture before the hourglass runs out."],
  ["Bubbles", "Ride the larger bubbles for longer. Head to the far right to surface."],
  ["Minecart", "Steer at the forks. To collect stars, take the first three rights and stay on track for the next three forks."],
  ["Archery", "Duck with B when a rock comes your way. Aim for eight lights."],
  ["Tower", "Jump between platforms to climb the tower. Wait for a gap between rolling obstacles."],
] as const;

function practiceTip(ram: Uint8Array, full: boolean): string | undefined {
  if (ram[0x90ac] !== 0xff || word(ram, AREA) !== 50) return;
  const row = word(ram, 0x90ae);
  const tip = practiceTips[row];
  if (!tip) return;
  const air = row === 2 && word(ram, 0x8020) === 9 ? "Air " + Math.round((100 * Math.min(word(ram, 0x9126), 8192)) / 8192) + "%. " : "";
  const advice = row === 3 && !full ? "Steer at the forks and remember which tracks you have tried." : tip[1];
  return tip[0] + ". " + air + advice;
}

export interface Pin extends Drop {
  kind: "drop" | "star";
  name: string;
}

export interface DizzyViews {
  moving: boolean;
  air: boolean;
  pins: Pin[];
  focus?: Pin;
  picked?: number;
  revision: number;
  on: boolean;
  lives: number;
  damage: number;
  damageMax: number;
  starsLeft: number;
  starsTotal: number;
  carried: CarriedView[];
  goal?: string;
  practice?: string;
  quests?: { name: string; place: string; help: string }[];
  reveal: RevealLevel;
  map: MapView | null;
  /** Every area visited, with its screens counted, in area order, for looking back at it. */
  areas: AreaVisited[];
  /** The map's "Unexplored areas": shown (the default) or hidden (only the screens visited are drawn). */
  unexplored: Unexplored;
  /** The game's lettering and colours for the Game theme, once read (gamestyle.ts). */
  gameStyle?: GameStyleView | null;
}

export interface AreaVisited {
  area: number;
  name: string;
  screens: number;
  /** The screens visited, as [column, row]. */
  cells: [number, number][];
  /** Size in pixels (0 without the ROM). */
  width: number;
  height: number;
  picture: string | null;
}

/** The map's "Unexplored areas" setting: Shown by default; Hidden draws only the screens visited. */
export type Unexplored = "shown" | "hidden";
export const unexploredFrom = (v: unknown): Unexplored => (v === "hidden" ? "hidden" : "shown");

/**
 * The record kept between sessions: the screens visited, by area, as "column,row", and for each the
 * frame since power-on ($FF8002) it was first visited on, in the same order. When the frame count
 * goes back (rewind, an earlier saved state, a new game) the screens visited after it are dropped,
 * so the record follows the line of play; a screen with no frame counts as visited at frame 0.
 */
export interface KeptVisits {
  areas: Record<string, string[]>;
  frames?: Record<string, number[]>;
}
export const VISITS_NAME = "visited.json";
export const SETTINGS_NAME = "settings.json";

export type DizzyAction =
  | { type: "locate"; kind: Pin["kind"]; index: number }
  | { type: "centre" }
  | { type: "reveal"; level: RevealLevel }
  | { type: "unexplored"; value: Unexplored };

/** The screen a place is on. */
export const cellOf = (x: number, y: number): [number, number] => [Math.floor(x / SCREEN.width), Math.floor(y / SCREEN.height)];

/** The help for one object at a reveal level; objects we cannot name get what the ROM says. */
export function helpFor(
  index: number,
  objects: DizzyObject[],
  area: number,
  level: RevealLevel,
): { name: string; help: string; here: boolean } {
  const note = ITEM_NOTES[index] ?? QUEST_NOTES[index];
  const uses = objects[index]?.uses ?? [];
  const here = uses.some((u) => u.area === area);
  const name = note?.name ?? `Object ${index}`;
  if (level === "off") return { name, help: "", here: false };
  const where =
    uses.length === 0
      ? ""
      : here
        ? "It is used in this area."
        : `It is used in ${[...new Set(uses.map((u) => areaName(u.area)))].join(" or ")}.`;
  if (level === "hints") return { name, help: note?.hint ?? "", here: false };
  const at = uses.length ? ` ${where.slice(0, -1)}, about ${uses.map((u) => `x ${u.x + (u.width >> 1)}`).join(" or ")}.` : "";
  return {
    name,
    help:
      (note?.full ?? (uses.length ? "" : "No use of its own: it may be given to someone, or the game tests it by kind (a lift key).")) + at,
    here,
  };
}

// Follow the opening route only as far as the item records prove it.
// Past that, point to the right-hand item's nearest use in this area.
function objective(
  v: DizzyViews,
  objects: DizzyObject[],
  area: number,
  x: number,
  ram: Uint8Array,
  remainingStar: () => string | undefined,
): string {
  if (v.starsLeft === 0 || v.reveal === "hints") return starGoal(v.starsLeft, v.reveal === "full");
  const has = (i: number) => v.carried.some((c) => c.index === i);
  const used = (i: number) => word(ram, OBJECTS_RAM + i * 16) === 100;
  if (v.moving) return "Wait for the pack to settle.";
  const atStart = (i: number) => {
    const o = objects[i],
      p = OBJECTS_RAM + i * 16;
    return o && !has(i) && o.area === word(ram, p) && o.x === word(ram, p + 2) && o.y === word(ram, p + 4);
  };
  if (area === 21 && !used(0) && (has(0) || atStart(0))) return has(0) ? "Unlock the door on the right" : "Climb the dresser for the key";
  if (area === 0 && has(2) && used(1) && has(3)) {
    const lift = v.unexplored === "hidden" ? "the ground lift" : "the lift at x 1036";
    return v.carried.some((i) => i.slot === 2 && i.index === 2)
      ? "The ground key is ready for " + lift
      : "Return to " + lift + " and move the ground key to the right";
  }
  if (area === 1 && has(3)) return "Clear the weed east of the house";
  if (area === 1 && used(3) && atStart(8)) return "Take the rope above the weed";
  if (area === 2 && has(4) && has(13)) return "Climb toward Denzil’s lift past Daisy’s key";
  if (area === 1 && has(1) && has(13)) return "Head east past home and drop to the forest floor";
  if (area === 1 && has(1) && atStart(13)) return "Go west for Denzil’s lift key, then east past home";
  if (area === 0 && has(1) && atStart(2)) return "Go left for the ground lift key";
  if (area === 0 && used(1) && has(2) && atStart(3)) return "Cross the bridge for the weedkiller";
  if (area === 1 && has(8) && atStart(4)) return "Climb the left slope and take the lower right fork for Denzil’s key";
  if (area === 0 && has(8) && has(4) && has(13)) return "Jump left to the upper fork and climb past the spider";

  // A reward at x $FFF0 is still waiting. A spent object no longer lies
  // in a room. Recompute on each observation, including after a restore.
  const available = (i: number) => {
    const p = OBJECTS_RAM + 16 * i;
    return has(i) || (word(ram, p) < AREA_COUNT && word(ram, p + 2) < 0xff00 && word(ram, p + 4) < SCREEN.height);
  };
  const next = errands.find(([i]) => available(i));
  const left = v.pins.find((p) => p.kind === "drop" && next?.[0] === p.index);
  if (left) return "You left " + left.name + " in " + areaName(left.area) + ". Open Finds to look back.";
  const active = v.carried.find((c) => c.slot === 2);
  const target =
    active &&
    objects[active.index]?.uses
      .filter((t) => t.area === area)
      .map((t) => t.x + (t.width >> 1))
      .sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0];
  const step = next?.[1] ?? remainingStar() ?? "Check the minecart forks and bubble climb for missing stars";
  if (!active) return step;
  if (target !== undefined) {
    const direction = Math.abs(x - target) < 12 ? "nearby" : target < x ? "left" : "right";
    return active.name + " · " + direction + " at x " + target + (next?.[0] === active.index ? "" : " · " + step);
  }
  if (next?.[0] === active.index) return step;
  const note = ITEM_NOTES[active.index] ?? QUEST_NOTES[active.index];
  return note ? step + " · " + active.name + " — " + note.full : step;
}

function questList(
  ram: Uint8Array,
  objects: DizzyObject[],
  area: number,
  inventory: CarriedView[],
  visible: (a: number, x: number) => boolean,
) {
  const quests: NonNullable<DizzyViews["quests"]> = [];
  const held = new Set(inventory.map((c) => c.index));
  // Carried and nearby items first, then the other rooms in area order.
  const rank = (i: number) => (held.has(i) ? -2 : word(ram, OBJECTS_RAM + 16 * i) === area ? -1 : word(ram, OBJECTS_RAM + 16 * i));
  for (const o of [...objects].sort((a, b) => rank(a.index) - rank(b.index))) {
    const p = OBJECTS_RAM + 16 * o.index;
    const where = word(ram, p),
      sx = word(ram, p + 2);
    if (!held.has(o.index) && (where >= 50 || sx >= 0xff00 || word(ram, p + 4) >= SCREEN.height || !visible(where, sx))) continue;
    const { name, help } = helpFor(o.index, objects, area, "full");
    quests.push({ name, place: held.has(o.index) ? "Carried" : areaName(where) + " · x " + sx, help });
  }
  return quests;
}

/** The things lying in an area now: the RAM copy of the object table, read as the game keeps it (a thing given later waits at x $FFF0). */
export function lyingIn(ram: Uint8Array, area: number): { index: number; x: number; y: number }[] {
  const out: { index: number; x: number; y: number }[] = [];
  for (let i = 0; i < OBJECT_COUNT; i++) {
    const at = OBJECTS_RAM + i * 16;
    if (word(ram, at) !== area || area === CARRIED_AREA) continue;
    const x = word(ram, at + 2);
    if (x >= 0xff00 || word(ram, at + 4) >= SCREEN.height) continue;
    out.push({ index: i, x, y: word(ram, at + 4) });
  }
  return out;
}

/** The screens the game's picture covers with its left edge at area pixel `left` (row 0: an area is one screen high). */
export const screensSeen = (left: number): [number, number][] => {
  const a = Math.floor(Math.max(0, left) / SCREEN.width);
  const b = Math.floor((Math.max(0, left) + SCREEN.width - 1) / SCREEN.width);
  return a === b
    ? [[a, 0]]
    : [
        [a, 0],
        [b, 0],
      ];
};

/** The companion's logic for one game page. */
export function openCompanion(setup: { rom: Uint8Array | null; kept: Record<string, unknown>; keep(name: string, value: unknown): void }) {
  const rom = setup.rom;
  const objects = readObjects(rom);
  const dizzy = objects.length > 0;
  const lists = new Map<number, ReturnType<typeof pickups>>();
  /** By area: each screen visited ("column,row") and the frame it was first visited on. */
  const visits = new Map<number, Map<string, number>>();
  const kept = setup.kept[VISITS_NAME] as KeptVisits | undefined;
  function readLegacy() {
    if (kept && typeof kept === "object" && kept.areas) {
      for (const [k, cells] of Object.entries(kept.areas)) {
        if (!Array.isArray(cells)) continue;
        const frames = Array.isArray(kept.frames?.[k]) ? kept.frames![k] : [];
        const m = new Map<string, number>();
        cells.forEach((c, i) => {
          typeof c === "string" && m.set(c, typeof frames[i] === "number" ? frames[i] : 0);
        });
        visits.set(Number(k), m);
      }
    }
  }
  readLegacy();
  const settings = setup.kept[SETTINGS_NAME] as { reveal?: unknown; unexplored?: unknown } | undefined;
  let reveal = revealFrom(settings?.reveal);
  let unexplored = unexploredFrom(settings?.unexplored);
  const keepSettings = () => setup.keep(SETTINGS_NAME, { reveal, unexplored });
  const keepVisits = () => {
    const areas: Record<string, string[]> = {};
    const frames: Record<string, number[]> = {};
    for (const [a, cells] of [...visits].sort((p, q) => p[0] - q[0])) {
      if (cells.size === 0) continue;
      const sorted = [...cells].sort((p, q) => (p[0] < q[0] ? -1 : 1));
      areas[String(a)] = sorted.map((c) => c[0]);
      frames[String(a)] = sorted.map((c) => c[1]);
    }
    setup.keep(VISITS_NAME, { areas, frames } satisfies KeptVisits);
  };
  /** Pictures kept already (this session or an earlier one), by area. */
  const pictures = new Set<number>();
  for (const [name, value] of Object.entries(setup.kept)) {
    const m = /^area-(\d+)\.json$/.exec(name);
    if (m && artFromKept(value)) pictures.add(Number(m[1]));
  }
  /** Areas whose picture could not be made (area 44): not tried again. */
  const failed = new Set<number>();
  const makePicture = (area: number, ram: Uint8Array | null): void => {
    if (!rom || !dizzy || pictures.has(area) || failed.has(area)) return;
    const art = areaArt(rom, area, ram ?? undefined);
    if (!art) {
      failed.add(area);
      return;
    }
    setup.keep(artName(area), keepArt(art));
    pictures.add(area);
  };
  const sizeOf = (area: number) => {
    const rec = rom && dizzy ? areaRecord(rom, area) : null;
    return rec && rec.width ? { width: rec.width * 32, height: AREA_HEIGHT, cells: rec.width } : { width: 0, height: 0, cells: 0 };
  };
  const cellsOf = (m: Map<string, number>) =>
    [...m.keys()].map((c) => c.split(",").map(Number) as [number, number]).sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  /** The frame count last seen; a drop below it is a step back in time. */
  let lastFrame = Infinity;
  let book = readRecord(null),
    seen = new Explored();
  let icons: Record<string, string> = {};
  let air = false,
    restoring = false;
  let revision = 0;
  let inspect: Pick<Pin, "kind" | "index"> | undefined;
  function forget() {
    book = readRecord(null);
    seen = new Explored();
    icons = {};
    inspect = undefined;
    air = false;
    revision++;
  }
  let gameStyle: GameStyleView | null = null;
  return {
    objects,
    event(ev: HookEvent) {
      if (ev.kind === "jump") {
        forget();
        restoring = true;
        lastFrame = Infinity;
      }
      if (ev.kind === "dizzy_icons") icons = ev.fields;
      if (ev.kind === "dizzy_bar") air = ev.fields.air === "1";
      if (ev.kind === "dizzy_record") {
        const fresh = ev.fields.fresh === "1";
        if (fresh) forget();
        book = readRecord(ev.fields.text);
        seen = Explored.decode(book.seen);
        // Restore the state's visits too. Old saves have only the original
        // frame-stamped visit file, which is pruned by observe below.
        if (fresh || restoring) visits.clear();
        if (!fresh && restoring && ev.fields.old === "1") readLegacy();
        restoring = false;
        for (const room of seen.mapNumbers()) {
          const grid = seen.grid(room)!;
          if (!visits.has(room)) visits.set(room, new Map());
          for (let x = 0; x < grid.width; x++)
            if (seen.has(room, x, 0)) {
              const key = x + ",0";
              if (!visits.get(room)!.has(key)) visits.get(room)!.set(key, Number(ev.fields.at));
            }
        }
        keepVisits();
      }
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
    },
    observe(ram: Uint8Array): DizzyViews {
      const on = ram[IN_PLAY] === 1 && word(ram, AREA) < 0x40;
      const frame = long(ram, FRAMES);
      if (on && lastFrame !== Infinity && frame < lastFrame) forget();
      const views: DizzyViews = {
        moving: sliding(ram),
        air,
        pins: [],
        revision,
        on,
        lives: word(ram, LIVES),
        damage: Math.min(word(ram, DAMAGE), DAMAGE_MAX),
        damageMax: DAMAGE_MAX,
        starsLeft: word(ram, STARS_LEFT),
        starsTotal: STARS_TOTAL,
        carried: [],
        reveal,
        map: null,
        areas: [],
        unexplored,
        gameStyle,
      };
      if (!on) {
        views.practice = practiceTip(ram, reveal === "full");
        return views;
      }
      const area = word(ram, AREA);
      const x = word(ram, DIZZY_X);
      const y = word(ram, DIZZY_Y);
      let changed = false;
      if (frame < lastFrame) {
        // Back in time: what was visited after this frame is not on this line of play.
        for (const cells of visits.values()) for (const [c, at] of cells) if (at > frame) cells.delete(c), (changed = true);
      }
      lastFrame = frame;
      const size = sizeOf(area);
      const loaded = size.cells > 0 && word(ram, LOADED_WIDTH) === size.cells;
      const screenX = loaded ? word(ram, CAMERA_X) + 1 : null;
      let cells = visits.get(area);
      if (!cells) visits.set(area, (cells = new Map()));
      for (const [col, row] of [cellOf(x, y), ...(screenX === null ? [] : screensSeen(screenX))]) {
        const key = `${col},${row}`;
        if (!cells.has(key)) cells.set(key, frame), (changed = true);
      }
      if (changed) keepVisits();
      // The picture: made once the area is loaded and its colours are not fading (line 0 in the RAM
      // copy equals the ROM's); one area visited earlier without a picture is made on each look.
      if (loaded && rom && !pictures.has(area)) {
        const rec = artRecord(rom, area);
        let steady = !!rec;
        for (let i = 0; rec && i < 16; i++)
          if ((word(ram, PALETTE_RAM + i * 2) & 0xeee) !== (word(rom, rec.paletteAt + i * 2) & 0xeee)) steady = false;
        if (steady) makePicture(area, ram);
      } else {
        const waiting = [...visits.keys()].find((a) => a !== area && !pictures.has(a) && !failed.has(a) && (visits.get(a)?.size ?? 0) > 0);
        if (waiting !== undefined) makePicture(waiting, null);
      }
      const known = (a: number, x: number) => visits.get(a)?.has(cellOf(x, 0).join(","));
      const guide =
        reveal === "full" && unexplored === "hidden"
          ? objects.map((o) => ({ ...o, uses: o.uses.filter((u) => known(u.area, u.x)) }))
          : objects;
      for (const [slot, at] of CARRIED.entries()) {
        const index = word(ram, at);
        if (index === 0xffff || index >= OBJECT_COUNT) continue;
        views.carried.push({ index, slot, picture: icons[index], ...helpFor(index, guide, area, reveal) });
      }
      const visible = (x: number) => unexplored === "shown" || cells.has(cellOf(x, 0).join(","));
      for (const d of book.drops) {
        if (!stillThere(ram, d) || !known(d.area, d.x) || views.carried.some((c) => c.index === d.index)) continue;
        views.pins.push({ ...d, kind: "drop", name: helpFor(d.index, objects, area, "off").name });
      }
      const picked = views.carried.find((c) => c.index === book.picked);
      if (picked) views.picked = picked.index;
      if (rom && seen.factCount && views.starsLeft > 0)
        for (const a of seen.mapNumbers()) {
          if (!lists.has(a)) lists.set(a, pickups(rom, a));
          for (const p of lists.get(a)!) {
            if (p.kind !== 2 || !seen.knows(p.id) || !remains(ram, p.id) || !known(a, p.x)) continue;
            views.pins.push({ index: p.id, area: a, x: p.x, y: p.y, name: "Star", kind: "star" });
          }
        }
      views.focus = views.pins.find((p) => p.kind === inspect?.kind && p.index === inspect.index);
      if (!views.focus) inspect = undefined;
      const spots: MapView["spots"] = [];
      if (reveal === "full")
        for (const c of views.carried)
          for (const u of objects[c.index]?.uses ?? [])
            if (u.area === area && visible(u.x)) spots.push({ name: c.name, x: u.x, y: u.y, width: u.width, height: u.height });
      const lying: MapView["lying"] = [];
      if (reveal === "full")
        for (const it of lyingIn(ram, area))
          if (visible(it.x)) lying.push({ ...it, name: (ITEM_NOTES[it.index] ?? QUEST_NOTES[it.index])?.name ?? `Object ${it.index}` });
      if (rom && loaded && !lists.has(area)) lists.set(area, pickups(rom, area));
      const stars = (lists.get(area) ?? []).filter((p) => p.kind === 2 && remains(ram, p.id)).map(({ x, y }) => ({ x, y }));
      if (reveal !== "off")
        views.goal = objective(views, guide, area, x, ram, () => {
          if (!rom || unexplored === "hidden") return starGoal(views.starsLeft, false);
          // Look here first, then in other rooms. Challenge stars are absent from these lists.
          for (let offset = 0; offset < AREA_COUNT; offset++) {
            const room = (area + offset) % AREA_COUNT;
            if (!lists.has(room)) lists.set(room, pickups(rom, room));
            const star = lists.get(room)!.find((p) => p.kind === 2 && remains(ram, p.id));
            if (star) return "Star in " + areaName(room) + " at x " + star.x;
          }
        });
      if (reveal === "full" && loaded) {
        views.quests = questList(
          ram,
          guide,
          area,
          views.carried,
          (a, x) => unexplored === "shown" || !!visits.get(a)?.has(cellOf(x, 0).join(",")),
        );
      }
      views.map = {
        area,
        name: areaName(area),
        x,
        y,
        width: size.width,
        height: size.height,
        screenX,
        picture: pictures.has(area) ? artName(area) : null,
        cells: cellsOf(cells),
        spots,
        lying,
        stars: reveal === "full" ? stars.filter((p) => visible(p.x)) : undefined,
      };
      views.areas = [...visits]
        .filter(([, c]) => c.size > 0)
        .sort((p, q) => p[0] - q[0])
        .map(([a, c]) => {
          const { width, height } = sizeOf(a);
          return {
            area: a,
            name: areaName(a),
            screens: c.size,
            cells: cellsOf(c),
            width,
            height,
            picture: pictures.has(a) ? artName(a) : null,
          };
        });
      return views;
    },
    act(action: unknown) {
      const a = action as DizzyAction;
      if (a?.type === "locate") inspect = { kind: a.kind, index: a.index };
      else if (a?.type === "centre") inspect = undefined;
      else if (a && a.type === "reveal") {
        reveal = revealFrom(a.level);
        keepSettings();
      } else if (a && a.type === "unexplored") {
        unexplored = unexploredFrom(a.value);
        keepSettings();
      }
    },
  };
}
