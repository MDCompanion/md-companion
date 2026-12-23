// Aerobiz Supersonic's work RAM and city names, read for the panels. Pure. Addresses
// are 16-bit offsets into work RAM ($FF0000 + offset), each checked on the running game.

/** Word: quarters since January 1955 in every scenario (scenario 1 starts at 1, April 1955; scenario 2 at 61, April 1970). */
export const TURN = 0x0006;
/** Word: the skill level, 0 for Glider; the goal is the number one share in level + 4 regions, at most 7. */
export const LEVEL = 0x0004;
/** Four airline records of $24 bytes. */
export const AIRLINES = 0x0018;
export const AIRLINE_SIZE = 0x24;
/** Four airline names of 16 bytes, ASCII, ending in a zero. */
export const NAMES = 0x00a8;
/** Each airline's 40 route slots of $14 bytes, $320 apart; a slot whose first city is $FF is empty. */
export const ROUTES = 0x9a20;
export const ROUTE_SIZE = 0x14;
export const ROUTE_SLOTS = 40;
/** Word: the turn the scenario ends on (80 in scenario 1, 140 in scenario 2). */
export const TURN_LIMIT = 0xa6b2;
/** Each airline's rank in each of the seven regions, a word each, 16 bytes an airline (1 = first). */
export const RANKS = 0xbe00;
/** Each airline's fleet, $20 bytes an airline: 16 pairs of bytes (planes owned, planes on no route), pair k for aircraft k of AIRCRAFT. */
export const FLEET = 0xb9e8;
/**
 * The scenario's 16 aircraft, 12 bytes each: maker and seats / 10, range in miles, price in $10K,
 * first and last year built (1900 +; 200 for no end), 100 less the fuel and maintenance ratings,
 * and a word not read. A route's plane byte names one by its high four bits.
 */
export const AIRCRAFT = 0xa6b8;
export const AIRCRAFT_COUNT = 16;
export const AIRCRAFT_SIZE = 12;
/** ROM: the 53 aircraft models' name pointers, and their figures in the same order and layout (range in km there). */
export const AIRCRAFT_NAME_POINTERS = 0x5ecfc;
export const AIRCRAFT_TABLE = 0x5edd0;
export const MODEL_COUNT = 53;
/** ROM: 89 pointers to the cities' short names, in the game's city order (Rome is 4). */
export const CITY_NAME_POINTERS = 0x5e7e4;
export const CITY_COUNT = 89;
/** Each city's landing slots, 8 bytes a city: per airline the slots held and the slots used (flights a week). */
export const CITY_SLOTS = 0xba80;
/** Each city's spot on its region's map, x then y in pixels (the top left of its marker), 2 bytes a city. */
export const CITY_POINTS = 0x5e9fa;
/** The cities of each region (REGIONS order): two runs each, the large cities and the others, as the game's region maps show them. */
export const REGION_CITIES: [number, number][][] = [
  [
    [0, 6],
    [32, 48],
  ],
  [
    [7, 8],
    [49, 53],
  ],
  [
    [9, 11],
    [54, 58],
  ],
  [
    [12, 18],
    [59, 68],
  ],
  [
    [19, 21],
    [69, 74],
  ],
  [
    [22, 28],
    [75, 83],
  ],
  [
    [29, 31],
    [84, 88],
  ],
];
export const regionOf = (city: number) => REGION_CITIES.findIndex((runs) => runs.some(([a, b]) => city >= a && city <= b));
export const citiesOf = (region: number) => REGION_CITIES[region].flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));

/** Each city's spot on its region map, or null when the ROM is not this game's. */
export function readCityPoints(rom: Uint8Array | null): [number, number][] | null {
  if (!rom || rom.length < CITY_POINTS + CITY_COUNT * 2) return null;
  const points: [number, number][] = [];
  for (let c = 0; c < CITY_COUNT; c++) points.push([rom[CITY_POINTS + c * 2], rom[CITY_POINTS + c * 2 + 1]]);
  return points.every(([, y]) => y < 144) ? points : null;
}

/** The regions in the order the game lists them (and keeps their ranks). */
export const REGIONS = ["Europe", "Africa", "Middle East", "Southeast Asia", "Oceania", "North America", "South America"];

const MONTHS = ["JAN", "APR", "JUL", "OCT"];

const u16 = (ram: Uint8Array, a: number) => (ram[a] << 8) | ram[a + 1];
const u32 = (ram: Uint8Array, a: number) => ((ram[a] << 24) | (ram[a + 1] << 16) | (ram[a + 2] << 8) | ram[a + 3]) >>> 0;

/** The 89 short city names from the ROM, or null when this ROM does not hold them there. */
export function readCityNames(rom: Uint8Array | null): string[] | null {
  if (!rom || rom.length < CITY_NAME_POINTERS + CITY_COUNT * 4) return null;
  const names: string[] = [];
  for (let i = 0; i < CITY_COUNT; i++) {
    const p = u32(rom, CITY_NAME_POINTERS + i * 4);
    let s = "";
    for (let a = p; a < rom.length && rom[a] !== 0 && s.length < 16; a++) s += String.fromCharCode(rom[a]);
    if (!/^[A-Za-z. ]{3,}$/.test(s)) return null;
    names.push(s);
  }
  return names;
}

/** An aircraft's figures as the scenario holds them (key: maker and seats, price and years, the bytes the ROM's own table shares). */
const aircraftKey = (b: Uint8Array, a: number) => Array.from([0, 1, 4, 5, 6, 7], (i) => b[a + i]).join(",");

/** The 53 aircraft names from the ROM, by aircraftKey; null when this ROM does not hold them there. */
export function aircraftNames(rom: Uint8Array | null): Map<string, string> | null {
  if (!rom || rom.length < AIRCRAFT_TABLE + MODEL_COUNT * AIRCRAFT_SIZE) return null;
  const names = new Map<string, string>();
  for (let i = 0; i < MODEL_COUNT; i++) {
    const p = u32(rom, AIRCRAFT_NAME_POINTERS + i * 4);
    let s = "";
    for (let a = p; a < rom.length && rom[a] !== 0 && s.length < 12; a++) s += String.fromCharCode(rom[a]);
    if (!/^[A-Z][A-Za-z0-9-]{1,11}$/.test(s)) return null;
    names.set(aircraftKey(rom, AIRCRAFT_TABLE + i * AIRCRAFT_SIZE), s);
  }
  return names;
}

export interface Aircraft {
  /** The model's name, or "Model n" without the ROM's names. */
  name: string;
  seats: number;
  /** Range in miles, as the game shows it. */
  range: number;
  /** List price in $10K units. */
  price: number;
  /** First and last year built; last is null for no end. */
  first: number;
  last: number | null;
}

/** The scenario's 16 aircraft, in the game's order (a route's and a fleet's aircraft number). */
export function readAircraft(ram: Uint8Array, names: Map<string, string> | null): Aircraft[] {
  return Array.from({ length: AIRCRAFT_COUNT }, (_, i) => {
    const a = AIRCRAFT + i * AIRCRAFT_SIZE;
    return {
      name: names?.get(aircraftKey(ram, a)) ?? `Model ${i + 1}`,
      seats: ram[a + 1] * 10,
      range: u16(ram, a + 2),
      price: u16(ram, a + 4),
      first: 1900 + ram[a + 6],
      last: ram[a + 7] >= 200 ? null : 1900 + ram[a + 7],
    };
  });
}

export function readDate(ram: Uint8Array): { month: string; year: number; turn: number } {
  const turn = u16(ram, TURN);
  return { month: MONTHS[turn % 4], year: 1955 + Math.floor(turn / 4), turn };
}

export interface Route {
  from: number;
  to: number;
  planes: number;
  /** The plane's model ("DC6"), or null when the aircraft list is not there. */
  model: string | null;
  flights: number;
  fare: number;
  /** Last quarter's sales, in $10K units. */
  sales: number;
  /** Last quarter's seats filled, in percent, as the route screen's "Load". */
  load: number | null;
}

export interface Airline {
  name: string;
  human: boolean;
  home: number;
  /** In $10K units, as the game counts it (104,000 is shown "$1040000K"). */
  cash: number;
  /** Last quarter's sales, in $10K units. */
  sales: number;
  /** Last quarter's flight costs ("Airline Costs" on the finance screen), in $10K units. */
  costs: number;
  /** Passengers carried last quarter. */
  passengers: number;
  routes: Route[];
  /** Landing slots at each city where the airline holds any: held, and used by its flights. */
  slots: { city: number; held: number; used: number }[];
  /** Cities served: the home city and every city a route reaches. */
  cities: number;
  planes: number;
  /** Rank in each region (REGIONS order); 1 is first. */
  ranks: number[];
}

export function readRoutes(ram: Uint8Array, n: number, aircraft: Aircraft[] = []): Route[] {
  const routes: Route[] = [];
  for (let i = 0; i < ROUTE_SLOTS; i++) {
    const a = ROUTES + n * ROUTE_SLOTS * ROUTE_SIZE + i * ROUTE_SIZE;
    if (ram[a] === 0xff) continue;
    const plane = aircraft[ram[a + 2] >> 4];
    routes.push({
      from: ram[a],
      to: ram[a + 1],
      planes: ram[a + 2] & 0x0f,
      model: plane?.name ?? null,
      flights: ram[a + 3],
      fare: u16(ram, a + 4),
      sales: u16(ram, a + 0x0e),
      // Passengers a flight against the model's seats: 49 of a DC6's 80 showed "61%", 80 showed "100%".
      load: plane?.seats ? Math.round((100 * u16(ram, a + 0x10)) / plane.seats) : null,
    });
  }
  return routes;
}

export function airline(ram: Uint8Array, n: number, aircraft: Aircraft[] = []): Airline {
  const a = AIRLINES + n * AIRLINE_SIZE;
  let name = "";
  for (let i = 0; i < 16 && ram[NAMES + n * 16 + i] !== 0; i++) name += String.fromCharCode(ram[NAMES + n * 16 + i]);
  const routes = readRoutes(ram, n, aircraft);
  const cities = new Set([ram[a + 1], ...routes.flatMap((r) => [r.from, r.to])]);
  return {
    name,
    human: ram[a] === 1,
    home: ram[a + 1],
    cash: u32(ram, a + 6) | 0,
    sales: u32(ram, a + 0x0a) | 0,
    costs: u32(ram, a + 0x0e) | 0,
    passengers: u32(ram, a + 0x12) | 0,
    routes,
    slots: Array.from({ length: CITY_COUNT }, (_, c) => ({
      city: c,
      held: ram[CITY_SLOTS + c * 8 + n * 2],
      used: ram[CITY_SLOTS + c * 8 + n * 2 + 1],
    })).filter((x) => x.held > 0),
    cities: cities.size,
    planes: routes.reduce((sum, r) => sum + r.planes, 0),
    ranks: REGIONS.map((_, r) => u16(ram, RANKS + n * 16 + r * 2)),
  };
}

/** Money in the game's $10K units, short: "$310K", "$1,029M". */
export function money(tenK: number): string {
  if (tenK === 0) return "$0";
  const k = tenK * 10;
  const sign = k < 0 ? "-" : "";
  const abs = Math.abs(k);
  return abs >= 100000 ? `${sign}$${Math.floor(abs / 1000).toLocaleString("en-US")}M` : `${sign}$${abs.toLocaleString("en-US")}K`;
}

export interface Goal {
  /** Regions where the player's airline is first, and how many the goal needs. */
  firsts: number;
  needed: number;
  ranks: number[];
  quartersLeft: number;
  date: string;
  endYear: number;
}

export interface AeroViews {
  on: boolean;
  airlines: Airline[];
  aircraft: Aircraft[];
  cities: string[] | null;
  goal: Goal | null;
  /** Cash change over each turn seen, newest last, for the player's airline (session only). */
  cashSteps: number[];
}

export const OFF: AeroViews = { on: false, airlines: [], aircraft: [], cities: null, goal: null, cashSteps: [] };

/** The game is in a scenario: a sensible turn and limit, and a player's airline. */
export function inGame(ram: Uint8Array): boolean {
  const turn = u16(ram, TURN);
  const limit = u16(ram, TURN_LIMIT);
  return limit >= 80 && limit <= 260 && turn >= 1 && turn <= limit && [0, 1, 2, 3].some((n) => ram[AIRLINES + n * AIRLINE_SIZE] === 1);
}

export function readGoal(ram: Uint8Array, player: Airline): Goal {
  const date = readDate(ram);
  const limit = u16(ram, TURN_LIMIT);
  return {
    firsts: player.ranks.filter((r) => r === 1).length,
    needed: Math.min(u16(ram, LEVEL) + 4, 7),
    ranks: player.ranks,
    quartersLeft: Math.max(0, limit - date.turn),
    date: `${date.month} ${date.year}`,
    endYear: 1955 + Math.floor(limit / 4),
  };
}

export function readViews(
  ram: Uint8Array,
  cities: string[] | null,
  cashSteps: number[],
  models: Map<string, string> | null = null,
): AeroViews {
  if (!inGame(ram)) return OFF;
  const aircraft = readAircraft(ram, models);
  const airlines = [0, 1, 2, 3].map((n) => airline(ram, n, aircraft));
  const player = airlines.find((a) => a.human) ?? airlines[0];
  return { on: true, airlines, aircraft, cities, goal: readGoal(ram, player), cashSteps };
}
