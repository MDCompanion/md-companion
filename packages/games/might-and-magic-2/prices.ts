// Might and Magic II: what the temples and training grounds charge, read from the game's own
// price routines before the party walks in. Pure (no Node, no browser).
//
// Found by disassembling the routines and checked by running them on the machine with set-up memory
// (the figures below are what they returned):
// - Training (ROM $18E14): the member's level plus one, times 50, times a word of the table at
//   ROM $BF7D4 for the town (area 0 to 4: 1, 5, 2, 3, 2). Free when record byte +$0E is not 0.
//   (The experience a level needs is a different routine, $18C20, and is not shown here.)
// - Restore Condition (ROM $1B304): by the condition byte (+$2B): 1000 when it is $FF, 100 when
//   it is $80 or more, 10 for any other condition, and for a good member 10 only when hit points
//   are below the most (0 when well). Then times record byte +$75 when that is not 0, then times
//   the town's word of the same table.
// - Restore Alignment (ROM $1B278): 100 when the alignment bytes +$12 and +$6E differ, else 0,
//   times +$75 when not 0, times the town's word.
// - The Donation (ROM $1B3E6): a long of the table at ROM $BF6DA for the town (100, 500, 200,
//   300, 200), the same figures the town board gives.

import type { MemberView } from "./panels.ts";

export const TRAIN_TABLE = 0xbf7d4;
export const DONATION_TABLE = 0xbf6da;
const TOWNS = 5;

export interface PriceTables {
  /** The town's multiplier for training and healing (area 0 to 4). */
  scale: number[];
  /** The town's donation. */
  donation: number[];
}

const w16 = (rom: Uint8Array, at: number) => (rom[at] << 8) | rom[at + 1];
const w32 = (rom: Uint8Array, at: number) => (w16(rom, at) * 65536 + w16(rom, at + 2)) >>> 0;

/** The two five-entry tables, or null for a ROM whose entries are not the ones read (a zero multiplier). */
export function readPriceTables(rom: Uint8Array): PriceTables | null {
  if (rom.length < DONATION_TABLE + 4 * TOWNS || rom.length < TRAIN_TABLE + 2 * TOWNS) return null;
  const scale: number[] = [];
  const donation: number[] = [];
  for (let i = 0; i < TOWNS; i++) {
    scale.push(w16(rom, TRAIN_TABLE + 2 * i));
    donation.push(w32(rom, DONATION_TABLE + 4 * i));
  }
  if (scale.some((n) => n < 1 || n > 100) || donation.some((n) => n < 1 || n > 100000)) return null;
  return { scale, donation };
}

type Payer = Pick<MemberView, "level" | "hp" | "hpMax" | "conditionByte" | "alignment" | "alignmentBorn" | "noFee" | "priceFactor">;

/** What the training ground charges for the member's next level in town `area`. */
export function trainingPrice(t: PriceTables, area: number, m: Payer): number {
  if (m.noFee) return 0;
  return t.scale[area] * (Math.min(m.level, 254) + 1) * 50;
}

/** What the temple charges to restore the member's condition (0 when nothing needs it). */
export function healingPrice(t: PriceTables, area: number, m: Payer): number {
  let base: number;
  if (m.conditionByte === 0xff) base = 1000;
  else if (m.conditionByte >= 0x80) base = 100;
  else if (m.conditionByte === 0) base = m.hp === m.hpMax ? 0 : 10;
  else base = 10;
  return base ? base * (m.priceFactor || 1) * t.scale[area] : 0;
}

/** What the temple charges to restore the member's alignment (0 when it is as it should be). */
export function alignmentPrice(t: PriceTables, area: number, m: Payer): number {
  return m.alignment === m.alignmentBorn ? 0 : 100 * (m.priceFactor || 1) * t.scale[area];
}

export interface PriceLine {
  name: string;
  /** The words for each charge, "" for none. */
  training: string;
  healing: string;
  alignment: string;
}

export interface PriceView {
  /** The temple's donation in this town. */
  donation: number;
  lines: PriceLine[];
  /** Said once under the lines. */
  note: string;
}

const gold = (n: number) => `${n} gold`;

/** The prices for each member in a town; null when the area is not one of the five towns. */
export function priceView(t: PriceTables, area: number, party: MemberView[]): PriceView | null {
  if (area < 0 || area >= TOWNS) return null;
  return {
    donation: t.donation[area],
    lines: party.map((m) => {
      const heal = healingPrice(t, area, m);
      const align = alignmentPrice(t, area, m);
      return {
        name: m.name,
        training: m.noFee ? "free" : gold(trainingPrice(t, area, m)),
        healing: heal ? gold(heal) : "none needed",
        alignment: align ? gold(align) : "none needed",
      };
    }),
    note: "Training is the fee once a member has the experience for a level. The game's own price routines, read from this ROM.",
  };
}
