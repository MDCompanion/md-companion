// What the cargo hold is worth at the starport's Trade Depot. The depot sells and buys every
// element at one price per cubic metre; the prices are a table of words in the ROM (element 0 to
// 20), and the fuel's (element 21) is set by the game's date: a routine copies the table into work
// RAM and then picks the fuel's price. The depot's own list reads those prices (confirmed on the
// running game, revision 01: selling 80.0 of the first element and 20.0 of the fuel changed the
// balance by exactly amount times the price shown, and buying and selling the same element
// changed it by the same sum). Pure: it only reads the ROM and the numbers it is given.
//
// The table's place and the routine round it are per revision; the routine's first words say where
// the table is, and the table is used only when it looks like the table (rising prices).

import { headerRevision, romAddress } from "../../addresses.ts";
import { CARGO_ELEMENTS, FUEL_ELEMENT } from "./map-rev01.ts";

/** The elements in the order of the hold (and of the depot's list); the last is the ship's fuel. */
export const ELEMENT_NAMES: readonly string[] = [
  "Lead",
  "Iron",
  "Cobalt",
  "Nickel",
  "Copper",
  "Zinc",
  "Molybdenum",
  "Tin",
  "Magnesium",
  "Aluminum",
  "Titanium",
  "Chromium",
  "Antimony",
  "Promethium",
  "Mercury",
  "Tungsten",
  "Silver",
  "Gold",
  "Platinum",
  "Plutonium",
  "Rodnium",
  "Endurium",
];

/** Revision 01's address of the routine that sets the prices: `lea table,a0` is its first instruction. */
const PRICE_ROUTINE = 0x038a2a;
const LEA_ABSOLUTE_A0 = 0x41f9;

export interface TradeInputs {
  /** The ship's hold, tenths of a cubic metre per element (22 words). */
  hold: readonly number[];
  /** The game's date, as the status line shows it; null when it cannot be read. */
  month: number | null;
  day: number | null;
}

export interface Trade {
  /** Tenths of a cubic metre in the hold, per element. */
  hold: number[];
  /** Price in MU per cubic metre per element; null where it cannot be known (the fuel, with no date). */
  prices: (number | null)[];
  /** What the whole hold sells for, in MU, over the elements whose price is known. */
  value: number;
  /** True when every element in the hold has a known price. */
  complete: boolean;
}

const u16 = (rom: Uint8Array, at: number) => (rom[at] << 8) | rom[at + 1];

/** The prices of elements 0 to 20 from the ROM, or null when this ROM's table is not found. */
export function tablePrices(rom: Uint8Array): number[] | null {
  const rev = headerRevision(rom);
  if (!rev) return null;
  const routine = romAddress(rev, PRICE_ROUTINE);
  if (routine < 0 || routine + 6 > rom.length || u16(rom, routine) !== LEA_ABSOLUTE_A0) return null;
  const table = (u16(rom, routine + 2) << 16) | u16(rom, routine + 4);
  const count = FUEL_ELEMENT;
  if (table + 2 * count > rom.length) return null;
  const prices: number[] = [];
  for (let i = 0; i < count; i++) prices.push(u16(rom, table + 2 * i));
  for (let i = 1; i < count; i++) if (prices[i] <= prices[i - 1]) return null;
  return prices;
}

/**
 * The fuel's price per cubic metre for a date, as the game's routine picks it: 1000 until the
 * 19th of the 2nd month, 1500 from there until the 14th of the 5th month, then 2000. Null with no date.
 */
export function fuelPrice(month: number | null, day: number | null): number | null {
  if (month === null || day === null) return null;
  if (month > 5) return 2000;
  if (month === 5) return day >= 15 ? 2000 : 1500;
  if (month > 2) return 1500;
  if (month === 2) return day >= 20 ? 1500 : 1000;
  return 1000;
}

/** The hold's worth, or null when this ROM's price table is not recognised. */
export function holdValue(rom: Uint8Array, input: TradeInputs): Trade | null {
  const table = tablePrices(rom);
  if (!table || input.hold.length !== CARGO_ELEMENTS) return null;
  const prices: (number | null)[] = [...table, fuelPrice(input.month, input.day)];
  let value = 0;
  let complete = true;
  for (let i = 0; i < CARGO_ELEMENTS; i++) {
    const price = prices[i];
    if (price === null) complete &&= input.hold[i] === 0;
    else value += Math.round((input.hold[i] * price) / 10);
  }
  return { hold: [...input.hold], prices, value, complete };
}
