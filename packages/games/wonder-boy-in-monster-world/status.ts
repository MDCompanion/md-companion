// Wonder Boy in Monster World's companion logic: work RAM and the ROM in, plain views out. Pure.
//
// Addresses from the public decompilation matthewkris/wbmw-decomp (port/hud.c, port/status.c,
// port/message.c, port/player.c; addresses only), each confirmed by buttons on the US/Europe file.
// The Japanese build keeps most of these $2E
// higher and its tables elsewhere (builds.ts): the panels hand its work RAM over with everything
// where the US/Europe build has it (`westernRam`), and this file reads that.
//
// Things are numbered as the game numbers them: $00-$1F the swords, armour, shields and boots
// (eight of each, best first), $20-$25 the magic, $28-$3B the items. The names on the panels' cards
// are read from the ROM at run time (table 1 of the names whose directory is at $1CC10); the
// Japanese build's are in Japanese.

import { s16 as sw, u16 as w, u32 as l } from "../shared/bytes.ts";
import { musicDoor, pyramidFloor, shionAt } from "./artmap.ts";
import { WESTERN, buildOf, kanaName } from "./builds.ts";

/** Work RAM offsets ($FFxxxx on the bus). */
export const RAM = {
  /** Word: Shion's health; high byte hearts, the top two bits of the low byte quarters. */
  health: 0xda00,
  /** Word: the largest health, $100 a heart. */
  largest: 0x9f00,
  /** Long: gold, binary. */
  gold: 0x962c,
  /** Four bytes, one per kind (sword, armour, shield, boots): bit n owns the kind's thing n. */
  owned: 0x95ca,
  /** Four bytes: the thing worn of each kind, 0-7; bit 7 none. */
  worn: 0x95ce,
  /** Six bytes: magic uses left, by kind; then six bytes at $95BE: the uses when full. */
  usesLeft: 0x95b8,
  usesFull: 0x95be,
  /** Two bytes: the A+left and A+right slots: 0-5 a magic, 8-11 a potion, 12 the Ocarina, $FF none. */
  slots: 0x9f10,
  /** Items: things $30-$3B a count each from $958C, thing $28 at $9598, $29 at $959C, $2A at $959D; the potion's level at $959E ($FF none). */
  items: 0x958c,
  ocarina: 0x9598,
  /** Alsedo conversations, Myconid, Purapril events and the return to the queen. */
  alsedo: 0x9997,
  myconid: 0x99c4,
  purapril: 0x99c5,
  queenReturn: 0x99c9,
  /** Hotta and the Ruins, measured on the button route. */
  hotta: 0x99c6,
  /** Persistent flags shared with Hotta and the Ruins doors. */
  smith: 0x99c7,
  form: 0x9ef1,
  doors: 0x99c8,
  torches: 0x9992,
  ruins: 0x9993,
  chests: 0x99ba,
  /** Room-local bridge switches in the pyramid and chest above the lower conveyor. */
  pyramid: 0x9995,
  pyramidChests: 0x99c9,
  /** The two heads' health words, four bytes apart in the boss room. */
  twins: 0xda40,
  potion: 0x959e,
  /** Byte: bit 4 inside a house or shop; bit 3 while someone talks. */
  place: 0x9659,
  area: 0x9668,
  room: 0x9669,
  /** Byte: bit 7 while the attract demo runs. */
  demo: 0x8a50,
  /** Byte: the house or shop last entered, kept after leaving (1 the old woman's stump, 2 the boots shop by the castle, 4 Alsedo's weapon shop). */
  house: 0x9965,
  /** Byte: nonzero in the towns whose prices are 5/6. */
  cheaper: 0x8a8b,
  /** Byte: the message window; bit 7 open. */
  message: 0x8ca4,
  /** Byte: the thing a shopkeeper is offering; long at $8CB2: its price. */
  offerThing: 0x8cae,
  offerPrice: 0x8cb2,
} as const;

/**
 * ROM places on the US/Europe file: a long price per thing ($1D92 reads it; $60-$65 are $20-$25's),
 * and the gear figures, per kind a word offset from there, then a byte per thing: high nibble, low nibble.
 */
export const ROM = { prices: WESTERN.prices, stats: WESTERN.stats } as const;

export const KINDS = ["Sword", "Armour", "Shield", "Boots"] as const;
const MAGIC_COUNT = 6;

/** Our own labels when the ROM's names cannot be read. */
export function plainName(thing: number): string {
  if (thing < 0x20) return `${KINDS[thing >> 3]} ${8 - (thing & 7)}`;
  if (thing < 0x26) return `Magic ${thing - 0x1f}`;
  return `Item ${thing.toString(16).toUpperCase()}`;
}

/**
 * The name of thing `thing` from table 1 of the ROM's names (the routine at $1ED0): a directory long
 * at $1CC10, a long per table, a signed word per thing from the table's start, then characters, 0
 * ending. $FE and $FF mark the next character (a sound mark in the Japanese font). Null when the
 * bytes do not read as letters (another ROM).
 */
export function romName(rom: Uint8Array, thing: number): string | null {
  const build = buildOf(rom);
  if (!build) return null;
  const dir = l(rom, build.names[1]);
  if (dir + 8 > rom.length) return null;
  const table = l(rom, dir + 4);
  if (table + 0x100 > rom.length) return null;
  let at = table + sw(rom, table + thing * 2);
  if (build.text === "kana") return kanaName(rom, at);
  let out = "";
  for (let n = 0; n < 24 && at < rom.length; n++) {
    let b = rom[at++];
    if (b === 0) return out.length ? out : null;
    if (b >= 0xfe) b = rom[at++];
    if (b < 0x20 || b > 0x7e) return null;
    out += String.fromCharCode(b);
  }
  return null;
}

/** True for either build: its own code is where it was measured and the names read as letters. */
export function knownLayout(rom: Uint8Array | null): boolean {
  if (!rom || !buildOf(rom)) return false;
  return romName(rom, 0x03) !== null && romName(rom, 0x2b) !== null;
}

/** The names of all things the companion shows, read once from the ROM (our labels where it fails). */
export function thingNames(rom: Uint8Array | null): string[] {
  const names: string[] = [];
  for (let t = 0; t < 0x41; t++) names.push((rom && knownLayout(rom) && romName(rom, t)) || plainName(t));
  return names;
}

/** The ROM's price of a thing (as $1D92: $60-$65 are $20-$25's). */
export function price(rom: Uint8Array, thing: number): number {
  const t = thing >= 0x60 && thing < 0x66 ? thing - 0x40 : thing;
  return l(rom, (buildOf(rom) ?? WESTERN).prices + t * 4);
}

/** As $203A: in the cheaper towns a price times 5, divided by 6. The Japanese build has no such towns. */
export function cheaperPrice(p: number): number {
  return Math.floor((p * 5) / 6) & 0xffff;
}

export interface Stats {
  ap: number;
  dp: number;
  sp: number;
}

/**
 * Attack, defence and speed from the things worn, as the status screen works them out ($76E8): per
 * kind a byte from the table at $77A2; the sword's high nibble is attack and its low nibble speed;
 * the others' high nibble speed and low nibble defence. A spear (swords 4-7 hold both hands) leaves
 * the shield's defence out. (The status screen draws $95B4 as AP, $95B6 as DP, $95B5 as SP: its
 * rows at $779E.) In the small form ($FF9EF1 bit 4) every kind counts as its eighth thing, except in
 * the Japanese build, whose status screen ($7316) counts the things worn.
 */
export function statsOf(rom: Uint8Array, worn: readonly number[], small = false): Stats {
  const s = { ap: 0, dp: 0, sp: 0 };
  const build = buildOf(rom) ?? WESTERN;
  small &&= build.smallGear;
  const twoHands = !small && worn[0] < 0x80 && worn[0] >= 4;
  for (let kind = 0; kind < 4; kind++) {
    const thing = small ? 7 : worn[kind];
    if (thing & 0x80) continue;
    const b = rom[build.stats + sw(rom, build.stats + kind * 2) + thing];
    const hi = b >> 4;
    const lo = b & 15;
    if (kind === 0) {
      s.ap += hi;
      s.sp += lo;
    } else {
      s.sp += hi;
      if (!(kind === 2 && twoHands)) s.dp += lo;
    }
  }
  return s;
}

export interface Slot {
  kind: string;
  /** The names of the things of this kind owned, best first. */
  owned: string[];
  worn: string | null;
}

export interface Offer {
  name: string;
  price: number;
  afford: boolean;
  /** For a sword, armour, shield or boots: the totals if it were worn instead, and now. */
  change?: { now: Stats; then: Stats; owned: boolean };
}

export interface ShopView {
  /** Inside a house or shop. */
  inside: boolean;
  /** The house or shop number (kept by the game after leaving). */
  house: number;
  cheaper: boolean;
  /** What the shopkeeper is offering now, while the talk is open. */
  offer: Offer | null;
  /** What has been offered in this shop so far (any session), with the price and whether it can be paid now. */
  seen: { name: string; price: number; afford: boolean }[];
}

export interface WbViews {
  /** False: no game in progress (title, demo) or a version whose memory is not read. */
  on: boolean;
  /** Set when the ROM is another version: the panels say its memory is not read yet. */
  otherVersion?: boolean;
  /** Quarters of a heart. */
  health: number;
  largest: number;
  gold: number;
  goal?: string;
  stats: Stats;
  slots: Slot[];
  magic: { name: string; left: number; full: number }[];
  /** The A+left and A+right slots. */
  quick: (string | null)[];
  items: { name: string; count: number }[];
  shop: ShopView;
  area: number;
  room: number;
  /** Areas visited, each with its rooms, and the current one. */
  visited: { area: number; rooms: number[] }[];
}

/** What is kept between sessions: the rooms visited and what each shop offered. */
export interface WbKept {
  visited: Record<string, number[]>;
  shops: Record<string, number[]>;
}

export function emptyKept(): WbKept {
  return { visited: {}, shops: {} };
}

/** A kept value read back defensively. */
export function readKept(value: unknown): WbKept {
  const k = emptyKept();
  const v = value as Partial<WbKept> | null;
  const nums = (x: unknown): number[] => (Array.isArray(x) ? x.filter((n) => Number.isInteger(n) && n >= 0 && n < 256) : []);
  if (v && typeof v.visited === "object" && v.visited) for (const [a, r] of Object.entries(v.visited)) k.visited[a] = nums(r);
  if (v && typeof v.shops === "object" && v.shops) for (const [a, r] of Object.entries(v.shops)) k.shops[a] = nums(r);
  return k;
}

// The late route follows the inventory, even when Shion returns through an earlier town.
// Its order is that of the walkthroughs at retromaggedon.com and strategywiki.org; the items are
// numbered as at the top of this file.
function endGoal(ram: Uint8Array, area: number, room: number): string {
  const sword = ram[RAM.owned];
  const boots = ram[RAM.owned + 3];
  if (sword & 1) {
    if (ram[RAM.owned + 2] & 1)
      return "Beat the Demon King. Go west from the star building, win four rematches and climb to hit BioMeka's open eye";
    if (ram[RAM.owned + 1] & 1) return "Climb east and ride the first rope up for the Legend Shield";
    if (boots & 1) return "Ride the cart again, jump to the west chain and cross the spikes for Legend Armor";
    return "Enter the star building atop Purapril Tower. Go east to Nightmare Castle and ride the carts for Legend Boots";
  }
  if (ram[RAM.smith] & 0x40) return "Return to Begonia's smith for the Legend Sword";
  if (ram[RAM.smith] & 0x20) return "Speak to the Elder Dragon in Begonia, then return to the smith";
  if (ram[RAM.items + 9]) return "With the Fire Urn, visit Begonia's smith, the elder, then the smith for the Legend Sword";
  if (ram[RAM.items + 8]) {
    if (!(sword & ram[RAM.owned + 1] & ram[RAM.owned + 2] & boots & 0x80))
      return "Complete the Pygmy set. Armor near Alsedo, Sword at sea, Shield in the pyramid, Boots in the Ice Palace";
    if (ram[RAM.form] & 0x10) return "Take the tiny east door. Work the volcano switches and beat Tyrant Dragon for the Fire Urn";
    return "Visit Begonia's elder, then the birdman. Shrink on the rainbow floor and cross the volcano for the Fire Urn";
  }
  // Each socket keeps its own bit after taking the gem, in either order.
  const sockets = ram[RAM.doors] & 0x0c;
  if (sockets === 0x0c) return "Enter the central door and ride the lift to Ice Bomber for the Old Axe";
  const gold = ram[RAM.items + 6];
  const blue = ram[RAM.items + 7];
  if (sockets & 4 && blue) return "Place the Blue Gem in the other dragon socket";
  if (sockets & 8 && gold) return "Place the Gold Gem in the other dragon socket";
  if (gold && blue) return "Use both gems at the dragon sockets. Take the lift and beat Ice Bomber for the Old Axe";
  if (blue || sockets & 8) return "Jump to the ladder, slide down and beat the gorilla for the Gold Gem";
  if (boots & 0x80) return "West of the east tower, beat the bear and climb for the Blue Gem";
  if (ram[RAM.hotta] & 8) return "Recruit Shabo in Childam and beat the east tower gorilla in the Ice Palace for Pygmy Boots";
  if (area === 12 && room === 4) return "Jump up to the left door for Purapril";
  if (area === 12) return "Take the high west door in Begonia back to Purapril";
  if (area === 5 && room === 0) return "Return to the tower and enter the sewers for Childam";
  if (area === 4) return "Head east in the sewer. Cross the shallows and turn west to Childam";
  return "Pass the ice seal, recruit Shabo in Childam and beat the east tower gorilla in the Ice Palace for Pygmy Boots";
}

// Read ownership on every observation. The same beaches and sewer rooms
// are crossed in both directions, and the chest contents survive a return trip.
function seaGoal(rom: Uint8Array, ram: Uint8Array, area: number, room: number): string | undefined {
  const [x, y] = shionAt(ram);
  const armor = ram[RAM.owned + 1] & 0x80;
  const sword = ram[RAM.owned] & 0x80;
  const amulet = ram[RAM.items + 2];
  const oasis = ram[RAM.owned + 3] & 4;
  if (oasis && ram[RAM.purapril] & 0x20) {
    if (area === 6 && room === 1) return "Take the stump shortcut back to Purapril for the desert";
    if (area === 5 && room === 0 && y > 160) return "Climb the right ladder, then the left ladder to the shop";
    const sun = ram[RAM.items + 3];
    if (ram[RAM.items + 5]) {
      const shield = ram[RAM.owned + 2] & 0x80;
      if (area === 12) {
        if (room === 6 || room <= 1) return "Go right uphill past the rolling rocks to Begonia";
        if (room === 4) return "Jump up to the left door for Purapril";
        if (room === 2 || room === 3) {
          if (room === 3) return "Talk to the Elder Dragon on the right for the Bracelet";
          return w(ram, RAM.health) < w(ram, RAM.largest)
            ? "Rest at the inn left of the middle ladder, then take the southeast door"
            : "Use the southeast door to visit the Elder Dragon";
        }
      }
      if (area === 10 && room === 3) {
        return shield ? "Use the western door for the ropes up to the bird" : "Enter the eastern door for the Pygmy Shield";
      }
      if (area === 11) {
        if (room === 8 && x > 336) return "Go back through the door on the right";
        if (room === 8) return "Jump up the middle platforms and press Up on the bird";
        if (room === 3) {
          if (y < 96 && x < 560) return ram[RAM.usesFull + 3] ? "Exit on the right and ride the lift" : "Open the magic chest on the left";
          return ram[RAM.usesFull + 3]
            ? "Ride the lift and jump right at the top"
            : "Press Up at the right wall beside the lift for a hidden chest";
        }
        if (room === 0 && x > 1248) return shield ? "Go back outside and head west" : "Open the chest on the left for the Pygmy Shield";
        if ((room === 0 && x < 272) || room === 1 || room === 2) return "Climb the ropes, jumping right to the next rope";
        if (room === 0) return "Go east to the exit and wear Oasis Boots outside";
      }
    }
    if (area === 10 && (room === 2 || room === 7)) {
      if (room === 7)
        return sun
          ? "Swim back under the wall and up the left shaft to the ladder"
          : "Swim down the right shaft, left above the spikes and up for the Sun Key";
      if (sun) return "Climb both ladders and put the Oasis Boots back on for the desert";
      if (!ram[RAM.usesFull + 4] && y < 160) return "Jump left from high on the ladder for the Shield chest";
      if (ram[RAM.worn] !== 5 || ram[RAM.worn + 3] !== 3) return "Equip the Trident and Marine Boots for the water below";
      return "Go down the well and dive into the opening on the left";
    }
    if (area === 10 && room === 3 && !sun) return "Climb down the ladder in the well for Shield magic and the Sun Key";
    if (area === 10 && room === 3 && sun) return "Head east to the pyramid and use the middle door on this screen";
    if (area === 11 && sun) {
      if (!ram[RAM.items + 4]) {
        if (room === 0 || room === 1) return "Climb the rope above the door past the arrows";
        if (room === 2) return "Go left at the top of the rope for the Moon Key";
      } else if (room === 2) {
        if (ram[RAM.pyramid] & 1) return "Cross the bridge to the left and drop down";
        if (y > 210) return "Go left and jump onto the switch to make a bridge";
        return "Jump right over the rope, cross the conveyor and drop down";
      } else if (room === 1) {
        if (y < 190 && !(ram[RAM.pyramid] & 2)) {
          return ram[RAM.pyramidChests] & 1
            ? "Head right against the conveyor to the next switch"
            : "Ride the conveyor to the chest on the left";
        }
        if (y < 190) return "Cross the bridge east and drop at the far end";
        if (!(ram[RAM.pyramid] & 1)) return "Go west past the mummies and jump on the third switch";
        return "Cross left over the spikes and drop down";
      }
      // Room 11/0 also contains the other pyramid entrances. Plane A walls flank the shaft at columns 16 and 26.
      if (room === 0 && x >= 17 * 16 && x < 26 * 16)
        return pyramidFloor(rom, ram) === 0 ? "Drop down the open shaft" : "Jump on the switch and drop down the shaft";
      if (room === 3) return "Jump up the step and go right to the falling ceiling";
      if (room === 4) return "Duck under the ceiling and jump right as it rises";
      if (room === 5) return "Crouch and strike the guards' feet, then use the right door";
      if (room === 6) return "Read the choices each time. Get four of five right to pass";
      if (room === 8) return "Open the chest to the left for the Star Key";
    }
    if ((area === 5 && [0, 1, 3].includes(room)) || (area === 10 && [0, 1, 5].includes(room))) {
      if (ram[RAM.worn + 3] !== 2) return "Put on the Oasis Boots before crossing the desert";
      if (area === 5) return "Go right past the inn and out to Maugham Desert";
      if (room === 5) return "Head east past the scorpions to the moving sand";
      if (room === 0)
        return x < 660 && !ram[RAM.usesFull + 1]
          ? "Follow the slope down into the sand pit"
          : "Go east to the well and climb down the ladder";
      if (room === 1) {
        if (x < 384) return "Strike the bats in the shaft and climb the moving platforms";
        if (ram[RAM.usesFull + 1]) return "Go back left across the belts to the bat shaft";
        return "Ride the lift and jump right across two short conveyors for Quake";
      }
    }
  }
  if (area === 1 && armor && [3, 4, 6, 7].includes(room)) return "Dive right of the chest and retrace the tunnel east to Alsedo";
  if (area === 1 && room === 3 && x >= 1072 && x < 1232 && y >= 96) return "Clear the monkey and open the Pygmy Armor chest under the roof";
  if (area === 1 && room === 7) return "Swim up over the barrier, then take the low tunnel one shelf above the seabed";
  if (area === 1 && room === 6) {
    if (x >= 1488 && y >= 320) return "Backtrack east, then cross one shelf higher for the guarded chest";
    if (x >= 1280) return "Follow the sloping wood down and swim west along the seabed";
    if (x >= 1040) return "Rise one shelf, turn right and swim up to the Pygmy Armor";
  }
  if (area === 2 && armor) {
    if (room === 0) return "Press Up between the statues in Alsedo";
    if (room === 1) return "Jump left to the tree ladder";
    if (room === 3) return "Take the door at the foot of the ladder";
    if (room === 4) return "Go west into the sewers";
  }
  if (area === 4 && [0, 8, 6, 7].includes(room)) {
    if (room === 6) return "Climb the staggered platforms on the left";
    if (room === 7) return "Dive under the little platform in the western pool with the Trident";
    return "Go west through the sewers to the pool near the knight";
  }
  if (area === 8) {
    if (room === 0) return "Swim east past the spiked balls to the open sea";
    if (!sword && (room === 3 || room === 1)) return "Surface near the west wall and jump left across the platforms";
    if (!sword && room === 7) return "Defeat the crabs and open the Pygmy Sword chest on the left";
    if (amulet) {
      if (room === 8) return x >= 384 ? "Press Up left of the chest to return to the palms" : "Go left to the sea with the Amulet";
      return "Dive at the east end of the sea and go right along the bottom into the shrine";
    }
    if (room === 8) return x >= 384 ? "Open the Amulet chest on the right" : "Press Up between the two pairs of palms";
    return "Head east past the hut to the four palms for the Amulet";
  }
  if (area === 9) {
    if (room === 1) return "Swim right into the shrine and stay in the top passage";
    const globes = ram[RAM.ruins];
    if (room === 2) {
      if (!(globes & 1)) return "Pass the first shaft and strike the red globe in the upper passage";
      if (!(globes & 2)) return "Sink to the lowest passage and strike the globe near the ceiling";
      if (!(ram[RAM.chests] & 0x20)) return "Take the middle passage east for a heart";
      return "Swim over the wall to the first shaft, sink past the fans and go left";
    }
    if (room === 3) {
      if (!(globes & 4)) return "Break the red globe above the junction";
      if (!(globes & 8)) return "Go down at the junction and right for the lower globe";
      if (!ram[RAM.usesFull + 5]) return "Swim west and take the upper passage to the Return chest";
      return "Backtrack to the junction and descend past the stopped fans";
    }
    if (room === 4) return "Follow the long passage right past the fans";
    if (room === 7) return "Follow the winding passage and swim up the left shaft";
    if (room === 6) return "Go right and dive at the end of the dry passage";
    if (room === 5 || room === 8) {
      if (oasis) return "Cast Return to go back to the last inn";
      if (ram[RAM.purapril] & 0x20)
        return room === 8
          ? "Go left and swim back up for the Oasis Boots"
          : "Climb back to the high shaft and take the next passage down for the Oasis Boots chest";
      if (room === 8) return "Go right to Poseidon";
      if (globes & 0x10) return "Drop through the opening on the left for Poseidon";
      if (x < 320 && y >= 336) return "Defeat the giant fish to open the floor";
      return "Take the bottom passage left and follow the bends past the squids";
    }
  }
}

// The Ruins switches reset on exit. Base later journeys on the actual equipment.
function ruinsGoal(rom: Uint8Array, ram: Uint8Array, area: number, room: number): string | undefined {
  if (ram[RAM.owned] & 0x20) {
    const next = seaGoal(rom, ram, area, room);
    if (next) return next;
    if (area === 7 && room === 10) return "With the Trident, take the middle door";
    if (area === 7 && room === 11) return "Take the right door out of the Ruins";
    if (area === 6 && room === 4) return "Jump up to the right door to Purapril";
    if (area === 5 && room === 0) return "Climb to the inn level and leave town on the left";
    if (area === 5 && room === 2) return "Go west across the bridge to the castle gate";
    if (area === 1 && room === 1) return "Go right to the beach";
    if (area === 1 && room === 2) {
      if (ram[RAM.worn] !== 5) return "Equip the Trident to swim";
      if (ram[RAM.worn + 3] !== 3) return "Put on Marine Boots for the sea";
      return "Enter the water to the right";
    }
    if (area === 1 && room === 5) return "Swim east under the wooden platforms towards Alsedo";
    if (area === 1 && room === 6) return "Swim east and surface through the gap between the islands";
    if (area === 1 && room === 3) return "Jump east over the wooden roof towards Alsedo";
    if (area === 1 && room === 4) return "Dive on the Alsedo side for the Pygmy Armor";
    if (area === 6 && room === 2) return "Go west to Lilypad for the beach trip";
    if (area === 6 && room === 1) {
      if (!(ram[RAM.owned + 3] & 8)) return "Buy Marine Boots for 300 gold at the east shop";
      if (!(ram[RAM.place] & 0x10)) return "Take the stump shortcut to Purapril for the beach";
    }
    return;
  }
  if (area === 6) {
    if ([5, 6, 8].includes(room)) return "Return east to Lilypad and rest at the inn";
    if (room !== 1 && room !== 2) return;
    if (!(ram[RAM.hotta] & 0x20)) return "Rest in Lilypad and speak to Hotta's sister by the east exit";
    if (room === 1) return "Leave Lilypad to the right with Hotta";
    return ram[RAM.purapril] & 0x10 ? "Press Up at the Ruins door" : "Wait for Hotta to break the wall east of Lilypad";
  }
  if (area !== 7) return;
  const switches = ram[RAM.ruins];
  const heart = ram[RAM.chests] & 8;
  const shield = ram[RAM.owned + 2] & 0x10;
  switch (room) {
    case 0:
      if (!(switches & 1)) return "Jump onto the raised switch to the left in the dark";
      if (!ram[RAM.items + 1]) return "Go left through the opening to the giant bat";
      if (heart || switches & 8) return "Go right to the silver blocks";
      return shionAt(ram)[0] > 640 ? "Jump on the upper switch on the right" : "Go right and descend the ladder beside the switch";
    case 2:
      return ram[RAM.items + 1]
        ? "Take the Lamp back to the right and descend the ladder"
        : "Fight the giant bat for the Lamp. Use Fire Storm if available";
    case 1:
      return heart ? "Head left and jump onto the ladder over the pit" : "Follow the boulder slope down and take the low path right";
    case 4:
      if (heart) return "Head left on the lower floor to the boulder slope";
      if (!(switches & 8)) return "Climb the right ladder, then go left to the upper switch";
      return ram[RAM.doors] & 0x10
        ? "Enter Hotta's door before the weak floor"
        : "Cut the silver blocks and wait for Hotta to open the wall";
    case 13:
      return heart ? "Go back and drop through the floor right of the door" : "Open the chest on the left for another heart";
    case 7:
      return "Climb between arrow volleys and enter the top left door";
    case 8:
      if (shield) return "Go right past the spears towards the torches";
      if (ram[RAM.doors] & 2) return "Press Up at the hidden door for the Hard Shield";
      if (!(ram[RAM.myconid] & 0x10)) return "Climb the steps on the right to the chest above the skulls";
      if (!(switches & 4)) return "Ride the left platforms to the right half of the crumbling pillar";
      return shionAt(ram)[1] >= 288 ? "Jump on the last blocks and go left with Hotta" : "Climb again, cut the silver blocks and go right";
    case 9:
      return "Drop below the high exit door to the spears";
    case 5:
      return shield ? "Jump onto the narrow switch beyond the ceiling spears" : "Go left past the spears for the Hard Shield";
    case 12:
      if (!shield) return "Open the Hard Shield chest to the left";
      return ram[RAM.worn + 2] === 4 ? "Return east past the traps with the shield" : "Equip the Hard Shield before going back";
    case 6:
      return ram[RAM.torches] & 0x80
        ? "Drop into the pit right of the fourth torch"
        : "From the left, press the torch switches in order 2, 3, 1, 4";
    case 10:
      if (!w(ram, RAM.twins) && !w(ram, RAM.twins + 4)) return "Open the Trident chest on the left";
      return "Block small stones, jump the boulders and strike both heads";
  }
}

// The hints give the notes each door asks for. Read the current
// door each time so loading an earlier position restores its hint.
/** Read the story anew on every observation, including a load or rewind. */
export function routeGoal(rom: Uint8Array, ram: Uint8Array): string | undefined {
  const area = ram[RAM.area];
  const room = ram[RAM.room];
  if (
    ram[RAM.items + 10] ||
    ram[RAM.hotta] & 8 ||
    ram[RAM.owned + 3] & 0x80 ||
    ram[RAM.doors] & 0x0c ||
    ram[RAM.items + 8] ||
    ram[RAM.items + 9] ||
    ram[RAM.smith] & 0x60 ||
    ram[RAM.owned] & 1
  )
    return endGoal(ram, area, room);
  if (ram[RAM.purapril] & 8) {
    if (ram[RAM.purapril] & 1) return ruinsGoal(rom, ram, area, room);
    if (area === 4 && room === 2) return "Visit the princess on the right, then return to the tower";
    if (area === 4 && room === 5) return "Descend to the left door above the sewer entrance";
    if (area === 5 && room === 1) return "Walk left into Purapril";
    if (area === 5 && room === 0) return "East inn for rest. Take the ladder to the southwest exit";
    if (area === 6) {
      if (room === 1) return "Leave Lilypad to the left to find Hotta";
      if (room === 8 || room === 6) return "Go west past the axe throwers to Hotta";
      if (room === 5) return "Drop down and fight the captors around the fire";
      if ([0, 3, 7, 2].includes(room)) return "Cross the jungle to the left for Lilypad";
    }
    return;
  }
  if (ram[RAM.purapril] & 2) {
    if (area !== 4) return;
    if (room === 1) return "Jump up the step and take the left door";
    if (room === 5) return "Climb the tower. Jump and hold Up at the last ladder";
    if (room === 2) return "Speak to the first woman on the right to open the town door";
    return;
  }
  if (ram[RAM.queenReturn] & 0x40) {
    if (area === 2) return "Descend the tree ladder and enter the door below";
    if (area === 4) return room === 1 ? "Crouch and strike the knight's feet" : "Head west through the sewers to the knight";
    return;
  }
  if (ram[RAM.myconid] & 0x80) {
    if (area === 3 && room === 1) return "Leave by the entrance";
    if (area === 3 && room === 2) return "Take the right door back to the forest";
    if (area === 2) return "Return to the queen in Alsedo";
    return;
  }
  if (area === 2) {
    if (!(ram[RAM.alsedo] & 0x40)) return "Go through the statues and speak to the queen";
    if (!(ram[RAM.alsedo] & 0x20)) return "Visit Sonia in the house east of the statues";
    return "Head east through the forest to Alsedo Cave";
  }
  if (area === 3 && room === 1) return "Strike the Myconid as it lands, then open the chest";
  if (area === 0 || (area === 1 && room === 0 && !ram[RAM.usesFull]))
    return "Visit the old woman in the first stump to the right for Fire Storm";
  if (area === 1) return "Head right past the castle gate and cross the beach to Alsedo";
  const door = musicDoor(rom, ram);
  if (door === null) return;
  if (door === 0) return "Boss door at the lower left";
  if (!ram[RAM.ocarina]) return "Find the Ocarina below the first door";
  if (ram[RAM.slots] !== 12 && ram[RAM.slots + 1] !== 12) return "Equip the Ocarina under Item";
  const notes = ["B A B A B C B", "A B C B C A B", "A C C A B A B"];
  return "Door " + door + "   " + notes[door - 1];
}

/** True while a game is being played (not the title, not the demo). */
export function inGame(ram: Uint8Array): boolean {
  const largest = w(ram, RAM.largest);
  return !(ram[RAM.demo] & 0x80) && largest >= 0x100 && largest <= 0x1000 && (largest & 0xff) === 0;
}

/** Quarters of a heart in a health word ($DA00, $9F00). */
export function quarters(word: number): number {
  return (word >> 8) * 4 + ((word & 0xff) >> 6);
}

const OFF: Omit<WbViews, "on"> = {
  health: 0,
  largest: 0,
  gold: 0,
  stats: { ap: 0, dp: 0, sp: 0 },
  slots: [],
  magic: [],
  quick: [],
  items: [],
  shop: { inside: false, house: 0, cheaper: false, offer: null, seen: [] },
  area: 0,
  room: 0,
  visited: [],
};

/**
 * The observer: snapshots in (as `westernRam` gives them), views out. `kept` is changed in place as rooms are visited and shops
 * offer things; `changed` is called when it was (to keep it).
 */
export function wbObserver(rom: Uint8Array | null, kept: WbKept, changed: () => void = () => {}): (ram: Uint8Array) => WbViews {
  const known = knownLayout(rom);
  const names = thingNames(rom);
  return (ram) => {
    if (!known || !rom) return { on: false, otherVersion: !!rom, ...OFF };
    if (!inGame(ram)) return { on: false, ...OFF };
    const gold = l(ram, RAM.gold);
    const worn = [0, 1, 2, 3].map((k) => ram[RAM.worn + k]);
    const slots: Slot[] = KINDS.map((kind, k) => {
      const owned: string[] = [];
      for (let i = 0; i < 8; i++) if (ram[RAM.owned + k] & (1 << i)) owned.push(names[k * 8 + i]);
      return { kind, owned, worn: worn[k] & 0x80 ? null : names[k * 8 + (worn[k] & 7)] };
    });
    const magic: WbViews["magic"] = [];
    for (let k = 0; k < MAGIC_COUNT; k++) {
      const full = ram[RAM.usesFull + k];
      const left = ram[RAM.usesLeft + k];
      if (full || left) magic.push({ name: names[0x20 + k], left, full });
    }
    const potionLevel = ram[RAM.potion];
    const quick = [0, 1].map((i) => {
      const v = ram[RAM.slots + i];
      if (v === 12) return names[0x28];
      if (v < MAGIC_COUNT) return names[0x20 + v];
      if (v >= 8 && v < 12) return names[0x2b + v - 8];
      return null;
    });
    const items: WbViews["items"] = [];
    const add = (thing: number, count: number) => {
      if (count > 0 && count < 0x80) items.push({ name: names[thing], count });
    };
    add(0x28, ram[RAM.ocarina]);
    add(0x29, ram[0x959c]);
    add(0x2a, ram[0x959d]);
    if (potionLevel < 4) add(0x2b + potionLevel, 1);
    for (let i = 0; i < 12; i++) add(0x30 + i, ram[RAM.items + i]);

    // Rooms visited.
    const area = ram[RAM.area];
    const room = ram[RAM.room];
    const rooms = (kept.visited[area] ??= []);
    if (!rooms.includes(room)) {
      rooms.push(room);
      rooms.sort((a, b) => a - b);
      changed();
    }

    // The shop: an offer is believed only while the talk is open and its price is the ROM's
    // (or 5/6 of it in a cheaper town), so a figure left from an earlier talk is never shown.
    const inside = !!(ram[RAM.place] & 0x10);
    const house = ram[RAM.house];
    const cheaper = ram[RAM.cheaper] !== 0;
    const stats = statsOf(rom, worn, !!(ram[RAM.form] & 0x10));
    let offer: Offer | null = null;
    if (inside && ram[RAM.message] & 0x80 && ram[RAM.place] & 0x08) {
      const thing = ram[RAM.offerThing];
      const t = thing >= 0x60 && thing < 0x66 ? thing - 0x40 : thing;
      const asked = l(ram, RAM.offerPrice);
      const full = t < 0x41 ? price(rom, t) : -1;
      if (t < 0x41 && asked > 0 && (asked === full || asked === cheaperPrice(full))) {
        offer = { name: names[t], price: asked, afford: gold >= asked };
        if (t < 0x20) {
          const kind = t >> 3;
          const then = worn.slice();
          then[kind] = t & 7;
          // biome-ignore lint/suspicious/noThenProperty: a plain data field named for what came before, never awaited
          offer.change = { now: stats, then: statsOf(rom, then), owned: !!(ram[RAM.owned + kind] & (1 << (t & 7))) };
        }
        const list = (kept.shops[house] ??= []);
        if (!list.includes(t)) {
          list.push(t);
          changed();
        }
      }
    }
    const seen = (kept.shops[house] ?? []).map((t) => {
      const p = cheaper ? cheaperPrice(price(rom, t)) : price(rom, t);
      return { name: names[t], price: p, afford: gold >= p };
    });
    const visited = Object.entries(kept.visited)
      .map(([a, r]) => ({ area: Number(a), rooms: r.slice() }))
      .sort((a, b) => a.area - b.area);
    return {
      on: true,
      health: quarters(w(ram, RAM.health)),
      largest: quarters(w(ram, RAM.largest)),
      gold,
      goal: routeGoal(rom, ram),
      stats,
      slots,
      magic,
      quick,
      items,
      shop: { inside, house, cheaper, offer, seen: inside ? seen : [] },
      area,
      room,
      visited,
    };
  };
}
