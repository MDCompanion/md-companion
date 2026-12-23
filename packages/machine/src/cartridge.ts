// What is on a cartridge besides the ROM, read from the ROM's own header. Pure.
//
// A Genesis ROM starts with a 512-byte header. Besides names and a checksum it can declare
// "save memory": a small memory chip on the cartridge, usually kept alive by a battery, where
// the game stores its saved games. The header gives the address range and says whether the chip
// is wired to every byte of that range or only to the odd or the even ones (an 8-bit chip on a
// 16-bit bus answers on one half of each word).
//
// The $A130F1 switch that cartridges bigger than 2 MB use to swap ROM for save memory is in
// genesis.ts (`saveSwitch`): it is there whenever the ROM covers the save memory's addresses.
// A serial EEPROM, when a game module says the cartridge has one, is in eeprom.ts.
// Not modelled: bank-switching mappers.

import type { EepromLines } from "./eeprom.ts";

export type SaveLane = "odd" | "even" | "both";

export interface SaveMemory {
  /** First and last bus address, as the header gives them. */
  start: number;
  end: number;
  /** Which bytes of the range the chip answers on. */
  lane: SaveLane;
  /** True when a battery keeps the contents while the console is off. */
  battery: boolean;
}

export interface Cartridge {
  /** "SEGA GENESIS" or "SEGA MEGA DRIVE". */
  console: string;
  /** Product code and version, for example "GM MK-0000 -00". */
  serial: string;
  /** Region letters as written in the header (J, U, E or the newer hex digit). */
  regions: string;
  /** Checksum the header declares, and the last ROM address it declares. */
  checksum: number;
  romEnd: number;
  /** Save memory, when the cartridge has any. */
  save: SaveMemory | null;
  /** A serial EEPROM on $200000-$3FFFFF, when the cartridge has one instead of save RAM. */
  eeprom: { lines: EepromLines } | null;
}

/** What a game module may say differently from the header (a header can be wrong or silent). */
export interface CartridgeOverrides {
  save?: SaveMemory | null;
  /** Present when this cartridge keeps its saves in a serial EEPROM (eeprom.ts). */
  eeprom?: { lines: EepromLines };
}

function ascii(data: Uint8Array, start: number, length: number): string {
  let s = "";
  for (let i = start; i < start + length; i++) {
    const b = data[i];
    s += b >= 32 && b < 127 ? String.fromCharCode(b) : ".";
  }
  return s.trimEnd();
}

function u32(d: Uint8Array, o: number): number {
  return ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
}

/**
 * The save memory a header declares, or null. The declaration is the letters "RA" at $1B0, a
 * type byte at $1B2 (bit 6: battery; bits 4 and 3: 11 odd bytes only, 10 even bytes only,
 * 00 every byte), then the first and last address at $1B4 and $1B8.
 */
export function headerSaveMemory(rom: Uint8Array): SaveMemory | null {
  if (rom.length < 0x200 || rom[0x1b0] !== 0x52 || rom[0x1b1] !== 0x41) return null;
  const type = rom[0x1b2];
  const start = u32(rom, 0x1b4);
  const end = u32(rom, 0x1b8);
  // A range that is backwards, outside the cartridge's part of the bus, or bigger than any
  // such chip is a header filled with something else.
  if (end < start || start >= 0x400000 || end >= 0x400000 || end - start >= 0x10000) return null;
  const lane: SaveLane = (type & 0x18) === 0x18 ? "odd" : (type & 0x18) === 0x10 ? "even" : "both";
  // The first address must lie on the lane it claims.
  if ((lane === "odd" && (start & 1) === 0) || (lane === "even" && (start & 1) === 1)) return null;
  return { start, end, lane, battery: (type & 0x40) !== 0 };
}

/**
 * The checksum Sega's header format asks for: the sum of the big-endian 16-bit words from $200
 * to the end, modulo 65536. A ROM whose header value differs from this has been changed (a
 * hack, a translation) or was not read correctly (a bad dump).
 */
export function computeChecksum(rom: Uint8Array, end: number = rom.length): number {
  const stop = Math.min(end, rom.length) & ~1;
  let sum = 0;
  for (let i = 0x200; i < stop; i += 2) sum = (sum + ((rom[i] << 8) | rom[i + 1])) & 0xffff;
  return sum;
}

/** Bytes of storage a save memory holds. */
export function saveMemorySize(save: SaveMemory): number {
  return save.lane === "both" ? save.end - save.start + 1 : ((save.end - save.start) >> 1) + 1;
}

/** Reads the cartridge description from the ROM header; `overrides` replace what it says. */
export function readCartridge(rom: Uint8Array, overrides: CartridgeOverrides = {}): Cartridge {
  const hasHeader = rom.length >= 0x200;
  return {
    console: hasHeader ? ascii(rom, 0x100, 16) : "",
    serial: hasHeader ? ascii(rom, 0x180, 14) : "",
    regions: hasHeader ? ascii(rom, 0x1f0, 3) : "",
    checksum: hasHeader ? (rom[0x18e] << 8) | rom[0x18f] : 0,
    romEnd: hasHeader ? u32(rom, 0x1a4) : 0,
    save: overrides.save !== undefined ? overrides.save : headerSaveMemory(rom),
    eeprom: overrides.eeprom ?? null,
  };
}
