// Turns one 64 KB work-RAM snapshot into a GameState. Pure function: no I/O, no history. Every value
// carries the confidence of the field it came from, so the UI can flag anything below "confirmed" as
// unverified.

import { followsCall } from "../memory/byteorder.ts";
import { RamView } from "../memory/source.ts";
import {
  CARGO_ELEMENTS,
  CREW_SLOTS,
  FUEL_ELEMENT,
  ITEM_COUNT,
  NAME_LENGTH,
  PLACE_COUNT,
  PLACE_KINDS,
  PLACE_MARKS,
  PLACE_MINERALS,
  RACE_NAMES,
  MAP_REV01,
  mapOf,
  SKILLS,
  STATIONS,
  SYSTEM_OBJECT_MAX,
  SYSTEM_OBJECT_ORBIT,
  SYSTEM_OBJECT_STRIDE,
  type Confidence,
  type FieldDef,
  type FieldName,
  type RevisionMap,
  type StoryFlag,
} from "./map-rev01.ts";
import { decodeCombat, SYSTEM_NAMES, type Combat } from "./combat.ts";
import { holdValue, type Trade } from "./trade.ts";
import { romAddress } from "../../addresses.ts";

export const GAME_STATE_VERSION = 1;

export type LocationClass = "title" | "starport" | "system" | "hyperspace" | "surface" | "unknown";

export interface Stardate {
  hour: number;
  day: number;
  month: number;
  year: number;
  /** Hours since 00:00 on day 1, month 1, 4620. Months have 30 days, years 12 months. */
  hoursElapsed: number;
  /** As the game prints it: HH:DD-MM-YYYY. */
  text: string;
}

export interface CrewMember {
  slot: number; // 1-based, as the game numbers crew files
  name: string;
  race: string;
  raceId: number;
  vitality: number;
  skills: Record<(typeof SKILLS)[number], number>;
  station: (typeof STATIONS)[number] | null;
}

export interface GameState {
  version: number;
  revision: "REV00" | "REV01";
  location: {
    class: LocationClass;
    /** Screen name from the call-stack signature, or null if the stack matched nothing known. */
    screen: string | null;
    /**
     * Where the ship is on the galaxy map, as the HUD coordinate box shows it. In a star system this
     * is the system's own position. Null on the title screen and during an encounter (the game
     * reuses the variable there), so callers should keep the last known value.
     */
    galaxy: { x: number; y: number } | null;
    /** Ship position inside the current star system, in the game's fine units. */
    inSystem: { x: number; y: number } | null;
    /** Ship heading in flight (a system, hyperspace, a meeting), degrees clockwise from "up the screen" (0-359). */
    headingDegrees: number | null;
    /**
     * The star (index 0) and planets of the current system, in the same fine units as inSystem.
     * The in-game mini-map shows these as soon as a system is entered.
     */
    systemObjects: { index: number; x: number; y: number }[];
    /** True while the ship is held in orbit; its in-system position is then the planet's. */
    inOrbit: boolean;
    /** Landing-site cursor on the planet map (cells; the map is 128 by 64), while on or choosing a site. */
    landingSite: { x: number; y: number } | null;
  };
  stardate: Stardate | null;
  ship: {
    name: string;
    captain: string;
    balance: number;
    fuel: number; // cubic metres, one decimal
    engineClass: number;
    shieldClass: number;
    armorClass: number;
    weaponId: number;
    cargoPods: number;
    massTons: number;
    acceleration: number;
    /** Cubic metres in the hold, and how much its pods take. */
    holdUsed: number;
    holdRoom: number;
    armorPoints: number;
    shieldPoints: number;
    /** Efficiency of each system, 0 to 100, named by SYSTEM_NAMES. */
    systems: number[];
  } | null;
  /** The terrain vehicle, on a planet's surface: its fuel in per cent as its gauge shows it, and its hold in cubic metres. */
  vehicle: { fuel: number; cargo: number; room: number } | null;
  /** What the hold sells for at the Trade Depot; null before a game starts or when the ROM's price table is not recognised. */
  trade: Trade | null;
  /** A fight in space: our ship and the enemy ships; null outside an encounter. */
  combat: Combat | null;
  /** Every planet's mineral number now (place word bits 0-6, by place number), and what this landing's digs will take off; null outside a game. */
  minerals: Minerals | null;
  crew: CrewMember[];
  /** Who stands at each station, in the order of STATIONS: a crew member's slot, 0 for nobody. One may hold several. */
  posts: number[];
  text: {
    /** ROM address of the paged text on screen (Operations notices and similar), or null. */
    pagedTextPointer: number | null;
    /** The line most recently composed in the message scratch buffer. */
    currentLine: string | null;
    /** Tile number the print routine currently adds to a glyph (needed to read text off the screen). */
    fontBase: number;
  };
  /** Field name -> confidence, for every field read to build this state. */
  confidence: Record<string, Confidence>;
}

const bcd = (b: number) => (b >> 4) * 10 + (b & 15);
const isBcd = (b: number) => b >> 4 < 10 && (b & 15) < 10;

function text(view: RamView, addr: number, len: number): string {
  let s = "";
  for (let i = 0; i < len; i++) {
    const b = view.u8(addr + i);
    // Game text is upper case only; bytes from $60 up are control codes (for example $72 = line break).
    if (b === 0 || b === 0xff || b >= 0x60) break;
    s += b >= 32 ? String.fromCharCode(b) : "?";
  }
  return s.trimEnd();
}

/** Return addresses found on the stack, bottom frame first. Needs the ROM to tell addresses from data. */
export function stackChain(view: RamView, rom: Uint8Array, max = 6, map: RevisionMap = mapOf(rom)): number[] {
  const chain: number[] = [];
  for (let addr = map.fields.stackBase.addr; addr > 0xffff80 && chain.length < max; addr -= 2) {
    const v = view.u32(addr);
    if (v < rom.length && followsCall(rom, v)) chain.push(v);
  }
  return chain;
}

export function screenFromStack(chain: number[], map: RevisionMap = MAP_REV01): string | null {
  for (const sig of map.stackSignatures) {
    let at = 0;
    const ok = sig.chain.every((want, i) => {
      const hit = (v: number) => (typeof want === "number" ? v === want : v >= want[0] && v <= want[1]);
      if (i === 0) return chain.length > 0 && hit(chain[0]);
      // Allow one stale or non-address entry between frames.
      for (let k = at + 1; k <= Math.min(at + 2, chain.length - 1); k++)
        if (hit(chain[k])) {
          at = k;
          return true;
        }
      return false;
    });
    if (ok) return sig.screen;
  }
  return null;
}

/** Reads the current system's object table. Returns [] if the count or any position looks wrong. */
export function systemObjects(view: RamView, map: RevisionMap = MAP_REV01): { index: number; x: number; y: number }[] {
  const count = view.u16(map.fields.systemObjectCount.addr);
  if (count < 1 || count > SYSTEM_OBJECT_MAX) return [];
  const out: { index: number; x: number; y: number }[] = [];
  for (let i = 0; i < count; i++) {
    const a = map.fields.systemObjects.addr + i * SYSTEM_OBJECT_STRIDE;
    const cx = view.u16(a),
      cy = view.u16(a + 2);
    if (cx === 0 || cx > 255 || cy > 255) return [];
    out.push({ index: i, x: cx * 32 - 118, y: (150 - cy) * 32 - 80 });
  }
  return out;
}

export function decodeStardate(view: RamView, map: RevisionMap = MAP_REV01): Stardate | null {
  const [h, d, m, y] = [map.fields.dateHourBcd, map.fields.dateDayBcd, map.fields.dateMonthBcd, map.fields.dateYearBcd].map((f) =>
    view.u8(f.addr),
  );
  if (![h, d, m, y].every(isBcd) || bcd(d) < 1 || bcd(d) > 30 || bcd(m) < 1 || bcd(m) > 12 || bcd(h) > 23) return null;
  const hour = bcd(h),
    day = bcd(d),
    month = bcd(m),
    year = 4600 + bcd(y);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    hour,
    day,
    month,
    year,
    hoursElapsed: (year - 4620) * 8640 + (month - 1) * 720 + (day - 1) * 24 + hour,
    text: `${pad(hour)}:${pad(day)}-${pad(month)}-${year}`,
  };
}

/**
 * The game's own story state, as numbers only: the 17 item words, the places
 * that carry mark "a" (bit 15) or "b" (bit 14), the three single flags, the place last landed on and
 * the fuel element in the hold and in the vehicle.
 */
export interface StoryState {
  items: number[];
  a: number[];
  b: number[];
  flags: Record<StoryFlag, number>;
  /** `$FFBA46`: meaningful only on the snapshot where the location class has just become 4. */
  placeLanded: number;
  /** Cargo element FUEL_ELEMENT, tenths: in the hold and in the vehicle. */
  fuel: { hold: number; vehicle: number };
}

/** The stores as they are, with no check that they mean anything now (the battery reader uses this too). */
export function readStoryStores(ram: Uint8Array, map: RevisionMap = MAP_REV01): StoryState {
  const view = new RamView(ram);
  const items: number[] = [];
  for (let n = 0; n < ITEM_COUNT; n++) items.push(view.u16(map.fields.specialItems.addr + 2 * n));
  const a: number[] = [],
    b: number[] = [];
  for (let p = 0; p < PLACE_COUNT; p++) {
    const w = view.u16(map.fields.places.addr + 2 * p);
    if (w & PLACE_MARKS.a) a.push(p);
    if (w & PLACE_MARKS.b) b.push(p);
  }
  return {
    items,
    a,
    b,
    flags: { f1: view.u8(map.fields.storyFlag1.addr), f2: view.u8(map.fields.storyFlag2.addr), f3: view.u8(map.fields.storyFlag3.addr) },
    placeLanded: view.u16(map.fields.placeLanded.addr),
    fuel: {
      hold: view.u16(map.fields.cargoHold.addr + 2 * FUEL_ELEMENT),
      vehicle: view.u16(map.fields.cargoVehicle.addr + 2 * FUEL_ELEMENT),
    },
  };
}

export interface Minerals {
  numbers: number[];
  /** Every planet's number for life (places word bits 7-13, the sensor screen's "Bio"). */
  bio: number[];
  /** Tens of digs on this landing (`$BAF6`): the game takes them off the landed planet's number when the ship leaves. */
  digTens: number;
  landedPlace: number;
}

/** A planet's richness as it will be once the ship has left: its mineral number less this landing's digs, at least 0 (ROM `$199CC`). */
export function richnessNow(m: Minerals, place: number, onSurface: boolean): number | null {
  if (!(place >= 0 && place < m.numbers.length)) return null;
  return Math.max(0, m.numbers[place] - (onSurface && place === m.landedPlace ? m.digTens : 0));
}

/**
 * The place number and four elements of the planet at `index` in the current system's table, as the
 * game works them out (ROM `$1990A`, `$1B6C8`): null unless that planet is the one
 * the game last worked out (its scan), or when anything looks wrong.
 */
export function planetMinerals(
  ram: Uint8Array,
  rom: Uint8Array,
  index: number,
  map: RevisionMap = mapOf(rom),
): { place: number; elements: number[] } | null {
  const view = new RamView(ram);
  const record = map.fields.systemObjects.addr + index * SYSTEM_OBJECT_STRIDE;
  if (((view.u32(map.fields.planetRecord.addr) ^ record) & 0xffff) !== 0) return null;
  const orbit = view.u16(record + SYSTEM_OBJECT_ORBIT);
  const table = romAddress(map.revision === "REV00" ? "00" : "01", PLACE_KINDS);
  const n = view.u16(map.fields.starNumber.addr) * 8 + orbit - 1;
  if (orbit < 1 || orbit > 8 || table < 0 || table + n > rom.length) return null;
  let place = 0;
  for (let i = 0; i < n; i++) if (rom[table + i]) place++;
  const elements = Array.from({ length: 4 }, (_, i) => view.u8(map.fields.planetElements.addr + i));
  return place < PLACE_COUNT && elements.every((e) => e < CARGO_ELEMENTS) ? { place, elements } : null;
}

/** Why a snapshot's story state is not read ("title": not in a game; "mirror": the places table disagrees with its mirror). */
export type StoryUnreadable = "title" | "mirror";

/**
 * The story state of a live snapshot, or why it cannot be trusted: read only in a game (location class
 * 1-4: at the title the places table is a work buffer), and only when bits 14-15 of every place word
 * agree with the game's mirror at `$FFF000`.
 */
export function decodeStoryState(ram: Uint8Array, map: RevisionMap = MAP_REV01): StoryState | StoryUnreadable {
  const view = new RamView(ram);
  const cls = view.u8(map.fields.locationClass.addr + 1); // the low byte only (map-rev01.ts)
  if (cls < 1 || cls > 4) return "title";
  for (let p = 0; p < PLACE_COUNT; p++) {
    if ((view.u16(map.fields.places.addr + 2 * p) ^ view.u16(map.fields.placesMirror.addr + 2 * p)) & (PLACE_MARKS.a | PLACE_MARKS.b))
      return "mirror";
  }
  return readStoryStores(ram, map);
}

/** Cubic metres a cargo pod takes. */
const POD_ROOM = 50;

function decodeVehicle(view: RamView, use: (name: FieldName) => FieldDef): GameState["vehicle"] {
  const at = use("vehicleFuel").addr,
    high = view.u8(at),
    low = view.u8(at + 1),
    room = view.u16(use("vehicleRoom").addr) / 10;
  if (!isBcd(high) || !isBcd(low) || !room) return null; // before the vehicle is first set up
  const fuel = (bcd(high) * 100 + bcd(low) - 100) / 10;
  return { fuel: Math.max(0, Math.min(100, fuel)), cargo: view.u16(use("vehicleCargo").addr) / 10, room };
}

export function decodeGameState(ram: Uint8Array, rom?: Uint8Array, map: RevisionMap = mapOf(rom)): GameState {
  const view = new RamView(ram);
  const confidence: Record<string, Confidence> = {};
  const use = (name: FieldName): FieldDef => {
    confidence[name] = map.fields[name].confidence;
    return map.fields[name];
  };

  const classId = view.u8(use("locationClass").addr + 1); // the low byte only (map-rev01.ts)
  const locClass: LocationClass = (["title", "starport", "system", "hyperspace", "surface"] as const).at(classId) ?? "unknown";
  const started = locClass !== "title" && locClass !== "unknown";
  const screen = rom ? screenFromStack(stackChain(view, rom, 6, map), map) : null;
  if (rom) use("stackBase");

  const crew: CrewMember[] = [];
  const count = Math.min(view.u8(use("crewCount").addr), CREW_SLOTS);
  if (started) {
    use("crewSkills");
    use("crewVitality");
    use("crewRace");
    use("crewNames");
    use("stationAssignments");
    for (let i = 0; i < count; i++) {
      const raceId = view.u8(map.fields.crewRace.addr + i);
      const skills = Object.fromEntries(
        SKILLS.map((s, k) => [s, view.u8(map.fields.crewSkills.addr + i * SKILLS.length + k)]),
      ) as CrewMember["skills"];
      const stationIdx = STATIONS.findIndex((_, k) => view.u8(map.fields.stationAssignments.addr + k) === i + 1);
      crew.push({
        slot: i + 1,
        name: text(view, map.fields.crewNames.addr + i * NAME_LENGTH, NAME_LENGTH),
        race: RACE_NAMES[raceId] ?? `race ${raceId}`,
        raceId,
        vitality: view.u8(map.fields.crewVitality.addr + i),
        skills,
        station: stationIdx >= 0 ? STATIONS[stationIdx] : null,
      });
    }
  }

  const stardate = started ? (use("dateHourBcd"), decodeStardate(view, map)) : null;
  const hold: number[] = [];
  if (rom && started) {
    use("cargoHold");
    for (let i = 0; i < CARGO_ELEMENTS; i++) hold.push(view.u16(map.fields.cargoHold.addr + 2 * i));
  }

  const pointer = view.u32(use("pagedTextPointer").addr);
  const line = text(view, use("lineBuffer").addr, map.fields.lineBuffer.length ?? 0);

  return {
    version: GAME_STATE_VERSION,
    revision: map.revision,
    location: {
      class: locClass,
      screen,
      galaxy:
        locClass === "hyperspace"
          ? screen === "encounter"
            ? null
            : { x: view.u16(use("coordX").addr), y: view.u16(use("coordY").addr) }
          : locClass === "system" || locClass === "surface"
            ? { x: view.u16(use("systemX").addr), y: view.u16(use("systemY").addr) }
            : null,
      inSystem: locClass === "system" ? { x: view.u16(use("inSystemX").addr), y: view.u16(use("inSystemY").addr) } : null,
      headingDegrees:
        locClass === "system" || locClass === "hyperspace"
          ? (use("heading"), (((((view.u16(map.fields.heading.addr) & 127) - 8) * 2.8125) % 360) + 360) % 360)
          : null,
      systemObjects: locClass === "system" ? (use("systemObjects"), systemObjects(view, map)) : [],
      inOrbit: locClass === "system" && view.u8(use("inOrbit").addr) === 1,
      landingSite: locClass === "surface" ? { x: view.u16(use("landingX").addr), y: view.u16(use("landingY").addr) } : null,
    },
    stardate,
    ship: started
      ? {
          name: text(view, use("shipName").addr, NAME_LENGTH),
          captain: text(view, use("captainName").addr, NAME_LENGTH),
          balance: view.u32(use("balance").addr),
          fuel: view.u16(use("fuelTenths").addr) / 10,
          engineClass: view.u8(use("engineClass").addr),
          shieldClass: view.u8(use("shieldClass").addr),
          armorClass: view.u8(use("armorClass").addr),
          weaponId: view.u8(use("weaponId").addr),
          cargoPods: view.u16(use("cargoPods").addr),
          massTons: view.u16(use("massTons").addr),
          acceleration: view.u16(use("acceleration").addr),
          holdUsed: view.u16(use("holdUsed").addr) / 10,
          holdRoom: view.u16(map.fields.cargoPods.addr) * POD_ROOM,
          armorPoints: view.u16(use("armorPoints").addr),
          shieldPoints: view.u16(use("shieldPoints").addr),
          systems: SYSTEM_NAMES.map((_, i) => view.u8(use("systemEfficiency").addr + i)),
        }
      : null,
    vehicle: started && locClass === "surface" ? decodeVehicle(view, use) : null,
    trade: rom && started ? holdValue(rom, { hold, month: stardate?.month ?? null, day: stardate?.day ?? null }) : null,
    combat: started && locClass !== "surface" ? (use("inEncounter"), decodeCombat(view, map, rom)) : null,
    minerals: started
      ? {
          numbers: Array.from({ length: PLACE_COUNT }, (_, p) => view.u16(use("places").addr + 2 * p) & PLACE_MINERALS),
          bio: Array.from({ length: PLACE_COUNT }, (_, p) => (view.u16(map.fields.places.addr + 2 * p) >> 7) & 127),
          digTens: view.u16(use("digTens").addr),
          landedPlace: view.u16(use("placeLanded").addr),
        }
      : null,
    crew,
    posts: started ? STATIONS.map((_, k) => view.u8(map.fields.stationAssignments.addr + k)) : [],
    text: {
      pagedTextPointer: pointer >= 0x200 && pointer < 0x100000 ? pointer : null,
      currentLine: line.length ? line : null,
      fontBase: (view.u16(use("fontAttr").addr) + view.u16(use("fontBase").addr) + view.u16(use("fontExtra").addr)) & 0x7ff,
    },
    confidence,
  };
}
