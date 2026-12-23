// ROM identification: header parse, hashes, revision, and support status.

import { crc32, hex8, sha1Hex } from "../../../../machine/src/hash.ts";
import { computeChecksum } from "../../../../machine/src/cartridge.ts";
import { u16, u32 } from "../../../shared/bytes.ts";

export type Revision = "REV00" | "REV01";

export type RomSupport =
  | "supported" // verified dump of a revision the decoder targets
  | "known-unverified" // right game and revision, but the bytes differ from the verified dump
  | "unsupported-revision" // Starflight, but a revision with no address tables
  | "not-starflight";

export interface RomHeader {
  console: string;
  copyright: string;
  serial: string;
  region: string;
  headerChecksum: number;
  romStart: number;
  romEnd: number;
  ramStart: number;
  ramEnd: number;
  entryPoint: number;
  /** Battery-RAM range if the header declares one. The verified dumps declare none. */
  sram: { start: number; end: number } | null;
}

export interface RomIdentity {
  size: number;
  crc32: string;
  sha1: string;
  header: RomHeader;
  revision: Revision | null;
  checksumValid: boolean;
  support: RomSupport;
  /** Human-readable explanation, safe to show in the UI. */
  message: string;
}

/** SHA-1 of the verified ("[!]") 1 MB dumps. */
export const VERIFIED_SHA1: Record<Revision, string> = {
  REV00: "24252CA934BE3F005436CDB85671413A9E6B0489",
  REV01: "41722D8C0B4865CA8044FB53A818B13EDED758FC",
};

/** Revisions the decoder has address tables for: both (revision 00's is made from revision 01's, ../../addresses.ts). */
export const TARGET_REVISIONS: ReadonlySet<Revision> = new Set<Revision>(["REV00", "REV01"]);

export const PRODUCT_CODE = "T-50216";
const GAME_LENGTH = 0x100000;

function ascii(data: Uint8Array, start: number, length: number): string {
  let s = "";
  for (let i = start; i < start + length; i++) {
    const b = data[i];
    s += b >= 32 && b < 127 ? String.fromCharCode(b) : ".";
  }
  return s.trimEnd();
}

export function parseHeader(rom: Uint8Array): RomHeader {
  if (rom.length < 0x200) throw new Error("File is shorter than a Genesis ROM header (512 bytes).");
  const hasSram = rom[0x1b0] === 0x52 && rom[0x1b1] === 0x41; // "RA"
  return {
    console: ascii(rom, 0x100, 16),
    copyright: ascii(rom, 0x110, 16),
    serial: ascii(rom, 0x180, 14),
    region: ascii(rom, 0x1f0, 3),
    headerChecksum: u16(rom, 0x18e),
    romStart: u32(rom, 0x1a0),
    romEnd: u32(rom, 0x1a4),
    ramStart: u32(rom, 0x1a8),
    ramEnd: u32(rom, 0x1ac),
    entryPoint: u32(rom, 0x004),
    sram: hasSram ? { start: u32(rom, 0x1b4), end: u32(rom, 0x1b8) } : null,
  };
}

function revisionOf(header: RomHeader): Revision | null {
  if (!header.serial.includes(PRODUCT_CODE)) return null;
  if (header.serial.endsWith("-00")) return "REV00";
  if (header.serial.endsWith("-01")) return "REV01";
  return null;
}

/**
 * Overdumps carry extra bytes after the real 1 MB image. The game only ever sees the
 * first megabyte, so identity is decided on that slice.
 */
export function gameImage(rom: Uint8Array): Uint8Array {
  return rom.length > GAME_LENGTH ? rom.subarray(0, GAME_LENGTH) : rom;
}

export function identifyRom(rom: Uint8Array): RomIdentity {
  const header = parseHeader(rom);
  const image = gameImage(rom);
  const sha1 = sha1Hex(image);
  const revision = revisionOf(header);
  const checksumValid = computeChecksum(image) === header.headerChecksum;
  const base = { size: rom.length, crc32: hex8(crc32(image)), sha1, header, revision, checksumValid };

  if (!header.console.startsWith("SEGA") || !header.serial.includes(PRODUCT_CODE)) {
    return {
      ...base,
      support: "not-starflight",
      message: `Not a Starflight Genesis ROM (product code ${PRODUCT_CODE} not found in the header).`,
    };
  }
  if (revision === null) {
    return {
      ...base,
      support: "unsupported-revision",
      message: `Starflight ROM with an unrecognised revision suffix in '${header.serial}'.`,
    };
  }
  if (!TARGET_REVISIONS.has(revision)) {
    const wanted = [...TARGET_REVISIONS].join(", ");
    return {
      ...base,
      support: "unsupported-revision",
      message: `Unsupported revision: this is ${revision}; the companion currently needs ${wanted}.`,
    };
  }
  if (sha1 !== VERIFIED_SHA1[revision]) {
    return {
      ...base,
      support: "known-unverified",
      message: `${revision} header, but the contents differ from the verified dump (modified or bad dump). Addresses may still match; values are unverified.`,
    };
  }
  return { ...base, support: "supported", message: `Starflight ${revision}, verified dump.` };
}
