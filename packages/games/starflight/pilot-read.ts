import { REV01, addressesOf } from "./addresses.ts";
import type { Addresses } from "./addresses.ts";
import { numberSystemObjects } from "./core/session/travel.ts";
import { calls, rom16 } from "./menus.ts";
import { u16, u32 } from "../shared/bytes.ts";

/** Buttons in the machine's bit order (and the game's own, $FF8332). */
export const BTN = { Up: 1, Down: 2, Left: 4, Right: 8, B: 16, C: 32, A: 64 } as const;

const OBJECT_STRIDE = 38;

export const CREW_ROWS = 5;
/** Rows of each station's list (its draw routine and the return address that says it is waiting: addresses.ts STATION_DRAWS, STATION_WAITS). */
export const STATION_ROWS = [4, 4, 2, 2, 1] as const;
export const STATION_NAMES = ["Science", "Navigation", "Engineering", "Communications", "Doctor"] as const;

/** True when the ROM is the one these addresses were measured in: the frame wait is where it was and the loops call it. */
export function pilotKnows(rom: Uint8Array | null): boolean {
  if (!rom || rom.length < 0x40000) return false;
  const a = addressesOf(rom);
  const wait = a.rom.WAIT_FRAME;
  return (
    rom16(rom, wait) === 0x2038 &&
    rom16(rom, wait + 2) === 0x8006 &&
    calls(rom, a.rom.FLIGHT_IDLE, wait) &&
    calls(rom, a.rom.LIST_WAIT, wait)
  );
}

/** One command of a station's list, by our own name. */
export interface BridgeCommand {
  id: string;
  station: number;
  row: number;
  label: string;
  /** Where it does something: anywhere in flight, or only in orbit round a planet. */
  needs: "flight" | "orbit";
}

/** The commands offered (the distress call is left to the player's own hands). */
export const COMMANDS: readonly BridgeCommand[] = [
  { id: "scan", station: 0, row: 0, label: "Scan", needs: "orbit" },
  { id: "analyse", station: 0, row: 1, label: "Analyse", needs: "orbit" },
  { id: "logplanet", station: 0, row: 3, label: "Log planet", needs: "orbit" },
  { id: "land", station: 1, row: 0, label: "Land", needs: "orbit" },
  { id: "starmap", station: 1, row: 1, label: "Starmap", needs: "flight" },
  { id: "shields", station: 1, row: 2, label: "Shields", needs: "flight" },
  { id: "weapons", station: 1, row: 3, label: "Weapons", needs: "flight" },
  { id: "cargo", station: 2, row: 0, label: "Cargo", needs: "flight" },
  { id: "repair", station: 2, row: 1, label: "Repair", needs: "flight" },
  { id: "hail", station: 3, row: 0, label: "Hail", needs: "flight" },
  { id: "treat", station: 4, row: 0, label: "Treat", needs: "flight" },
];

export type BridgeAt =
  | { where: "flight" }
  | { where: "crew"; row: number }
  | { where: "station"; station: number; row: number }
  | { where: "other"; why: string };

/** Where the game is waiting, as far as the bridge goes. Anything not surely known is "other". */
export function bridgeOf(ram: Uint8Array, a: Addresses = REV01): BridgeAt {
  const loc = ram[a.ram.LOCATION_CLASS + 1];
  if (loc !== 2 && loc !== 3)
    return { where: "other", why: loc === 4 ? "the ship is on a planet" : loc === 1 ? "the ship is in the starport" : "no game in flight" };
  const top = a.ram.STACK_TOP;
  const bottom = u32(ram, top);
  if (bottom === a.rom.FLIGHT_IDLE) return { where: "flight" };
  if (bottom === a.rom.MESSAGE) return { where: "other", why: "the game is showing a message" };
  if (bottom === a.rom.ENCOUNTER) return { where: "other", why: "another ship is here" };
  if (bottom !== a.rom.BRIDGE) return { where: "other", why: "the game is busy" };
  const row = u16(ram, a.ram.LIST_ROW),
    last = u16(ram, a.ram.LIST_LAST),
    draw = u32(ram, a.ram.LIST_DRAW);
  const listed = ram[a.ram.LIST_OPEN] === 1 && !(row & 7) && row <= last;
  if (
    listed &&
    u32(ram, top - 12) === a.rom.CREW_CALL &&
    u32(ram, top - 16) === a.rom.LIST_WAIT &&
    draw === a.rom.CREW_DRAW &&
    last === 8 * (CREW_ROWS - 1)
  )
    return { where: "crew", row: row >> 3 };
  if (listed && u32(ram, top - 12) === a.rom.STATION_CALL && u32(ram, top - 24) === a.rom.LIST_WAIT) {
    const station = (u32(ram, top - 16) - a.rom.STATION_FIRST) / 16;
    const rows = STATION_ROWS[station];
    if (rows && u32(ram, top - 20) === a.rom.STATION_WAITS[station] && draw === a.rom.STATION_DRAWS[station] && last === 8 * (rows - 1))
      return { where: "station", station, row: row >> 3 };
  }
  return { where: "other", why: "a command or another menu is open" };
}

/** The station whose command is running (its own window is open, not the list), or -1. */
export function stationAtWork(ram: Uint8Array, a: Addresses = REV01): number {
  const top = a.ram.STACK_TOP;
  if (u32(ram, top) !== a.rom.BRIDGE || u32(ram, top - 12) !== a.rom.STATION_CALL || bridgeOf(ram, a).where !== "other") return -1;
  const station = (u32(ram, top - 16) - a.rom.STATION_FIRST) / 16;
  return STATION_ROWS[station] ? station : -1;
}

/** Why a command cannot be asked for now, or ""; `closes` when the window that is open is one C closes first. */
export function commandRefusal(ram: Uint8Array, command: BridgeCommand, a: Addresses = REV01, closes = false): string {
  const at: BridgeAt = closes ? { where: "flight" } : bridgeOf(ram, a);
  if (at.where === "other") return at.why;
  if (at.where === "station" && at.station !== command.station) return "another station's list is open";
  if (command.needs === "orbit" && ram[a.ram.IN_ORBIT] !== 1) return "only in orbit round a planet";
  return "";
}

/** The starport's doors, by our own names: the middle of each door's stretch of the corridor. */
export const DOORS = [
  { id: "operations", label: "Operations", x: 168 },
  { id: "personnel", label: "Personnel", x: 276 },
  { id: "shipyard", label: "Ship Configuration", x: 392 },
  { id: "trade", label: "Trade Depot", x: 514 },
  { id: "dock", label: "Docking Bay", x: 646 },
] as const;

/** The crew's place along the starport corridor (144 to 719), or null when the game is not waiting in the corridor. */
export function corridorPlace(ram: Uint8Array, a: Addresses = REV01): number | null {
  if (
    ram[a.ram.LOCATION_CLASS + 1] !== 1 ||
    u32(ram, a.ram.STACK_TOP) !== a.rom.STARPORT ||
    u32(ram, a.ram.STACK_TOP - 4) !== a.rom.CORRIDOR
  )
    return null;
  return u16(ram, a.ram.WALKER_X) - ((u16(ram, a.ram.CORRIDOR_SCROLL) << 16) >> 16);
}

/** Why the doors cannot be walked to now, or "". */
export function doorRefusal(ram: Uint8Array, a: Addresses = REV01): string {
  if (corridorPlace(ram, a) !== null) return "";
  return ram[a.ram.LOCATION_CLASS + 1] === 1 ? "only in the starport's corridor" : "only in the starport";
}

/** The star (index 0) and planets of the system the ship is in, in the table's own units; empty outside one. */
export function systemTable(ram: Uint8Array, a: Addresses = REV01): { index: number; x: number; y: number }[] {
  const count = u16(ram, a.ram.OBJECT_COUNT);
  if (ram[a.ram.LOCATION_CLASS + 1] !== 2 || count < 1 || count > 12) return [];
  const out: { index: number; x: number; y: number }[] = [];
  for (let i = 0; i < count; i++) {
    const x = u16(ram, a.ram.OBJECTS + i * OBJECT_STRIDE),
      y = u16(ram, a.ram.OBJECTS + i * OBJECT_STRIDE + 2);
    if (x === 0 || x > 255 || y > 255) return [];
    out.push({ index: i, x, y });
  }
  return out;
}

/** The planets numbered outward from the star by the Systems panel's and the map's own rule, each with its table index. */
export function planetsOutward(ram: Uint8Array, a: Addresses = REV01): { index: number; number: number; x: number; y: number }[] {
  const all = systemTable(ram, a);
  if (all.length < 2) return [];
  // In the units the travel log numbers them in (decode.ts systemObjects), so the numbers agree.
  const numbers = numberSystemObjects(all.map((o) => ({ index: o.index, x: o.x * 32 - 118, y: (150 - o.y) * 32 - 80 })));
  return all
    .slice(1)
    .flatMap((o) => (numbers.has(o.index) ? [{ index: o.index, number: numbers.get(o.index)!, x: o.x, y: o.y }] : []))
    .sort((a, b) => a.number - b.number);
}

/** Why a flight inside the system (to a planet or out of it) cannot be asked for now, or "". */
export function localRefusal(ram: Uint8Array, a: Addresses = REV01): string {
  if (ram[a.ram.LOCATION_CLASS + 1] === 3) return "the ship is in hyperspace";
  const why = flyRefusal(ram, a);
  if (why === "the fuel is nearly gone") return "";
  return why || (systemTable(ram, a).length < 2 ? "the system's table is not readable" : "");
}

/** Fuel (tenths) below which a flight is not started or carried on. */
export const FUEL_FLOOR = 20;

/** True while the starport's loop is in a room (Personnel, the Trade Depot, the Docking Bay...): its call of a room is on the stack. */
export function inRoom(ram: Uint8Array, a: Addresses = REV01): boolean {
  return (
    ram[a.ram.LOCATION_CLASS + 1] === 1 && u32(ram, a.ram.STACK_TOP) === a.rom.STARPORT && u32(ram, a.ram.STACK_TOP - 4) === a.rom.ROOM
  );
}

export function busy(bottom: number, a: Addresses): string {
  return bottom === a.rom.MESSAGE
    ? "the game is showing a message"
    : bottom === a.rom.ENCOUNTER
      ? "another ship is here"
      : bottom === a.rom.BRIDGE
        ? "a menu is open"
        : "the game is doing something else";
}

/** Why a flight cannot be asked for now, or "". */
export function flyRefusal(ram: Uint8Array, a: Addresses = REV01): string {
  const loc = ram[a.ram.LOCATION_CLASS + 1];
  if (loc !== 2 && loc !== 3)
    return loc === 4 ? "the ship is on a planet" : loc === 1 ? "the ship is in the starport" : "no game in flight";
  const bottom = u32(ram, a.ram.STACK_TOP);
  if (bottom !== a.rom.FLIGHT_IDLE) return busy(bottom, a);
  if (u16(ram, a.ram.FUEL) <= FUEL_FLOOR) return "the fuel is nearly gone";
  return "";
}
