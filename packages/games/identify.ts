// Recognising a cartridge from its header and contents, shared by the game modules.
//
// A module names its product codes, the cartridge's true size, the dumps checked in this project
// (by SHA-1) and, optionally, the builds it knows and the code that marks its layout. The answer
// follows the same order for every game:
//   1. the whole file is a verified dump: "supported";
//   2. the file, cut to a known build's size and with the header ($100-$1FF) left out, is that
//      build (an overdump, a header or checksum hack, another known release): "known-unverified",
//      named after the build; extras follow that build (another layout has none unless it says so);
//   3. the code at fixed places is the supported build's (the Tweaks' places and a few samples): a
//      translation, a hack or a bad dump of the same layout, "known-unverified", with extras;
//   4. otherwise the right size with a valid header checksum is "known-unverified"; another size
//      or a wrong checksum is "unsupported"; no product code is "not-this-game".

import { computeChecksum } from "../machine/src/cartridge.ts";
import type { GameIdentity, WideViewRules } from "../machine/src/game.ts";
import type { Genesis } from "../machine/src/genesis.ts";
import type { ConsoleRegion } from "../machine/src/game.ts";
import { crc32, hex8, sha1Hex } from "../machine/src/hash.ts";
import type { RomPatch } from "../machine/src/patch.ts";

/** A release known by its content. */
export interface KnownBuild {
  /** SHA-1 (upper case) of the first `size` bytes with $100-$1FF set to zero (coreFingerprint). */
  core: string;
  size: number;
  /** The version in words ("US/Europe, revision 01", "Japan"). */
  name: string;
  /** "same": the supported build's code at the same places. "other": the code has moved. */
  layout: "same" | "other";
  /**
   * Whether this build gets the wide view and tweaks. Omitted means yes only when `layout` is
   * "same". A moved build can still say yes when its own table was measured.
   */
  extras?: boolean;
}

export interface CartridgeFacts {
  title: string;
  /** Text the serial field at $180 holds for this game (any one of them). */
  productCodes: string[];
  /** Product codes of releases with another layout, matched as whole numbers. */
  otherCodes?: string[];
  /** The true size of the cartridge image in bytes. */
  romSize: number;
  /** Verified dumps: SHA-1 (upper case) to version and CRC32. */
  verified: Record<string, { version: string; crc32: string }>;
  /** Releases known by their core fingerprint. */
  builds?: KnownBuild[];
  /** The build the layout test stands for ("US/Europe, revision 02"). */
  layoutOf?: string;
  /** Short code samples of that build at fixed offsets (hex, no spaces). Code only, never text. */
  layoutSamples?: { at: number; hex: string }[];
  /** Patches whose expected bytes are also layout signatures (runs of $FF, free space, are left out). */
  layoutPatches?: RomPatch[];
}

export function ascii(data: Uint8Array, start: number, length: number): string {
  let s = "";
  for (let i = start; i < start + length; i++) s += data[i] >= 32 && data[i] < 127 ? String.fromCharCode(data[i]) : ".";
  return s.trimEnd();
}

/** The overseas title in the header ($150, 48 bytes), with runs of spaces made one. */
export function headerTitle(rom: Uint8Array): string {
  return rom.length < 0x200
    ? ""
    : ascii(rom, 0x150, 48)
        .replace(/[\s.]+$/, "")
        .replace(/\s+/g, " ")
        .trim();
}

function versionOf(regions: string): string {
  if (regions.includes("U") || regions === "4") return "US";
  if (regions.includes("E") || regions === "8") return "Europe";
  if (regions.includes("J") || regions === "1") return "Japan";
  return "unknown region";
}

/**
 * True when the file looks like a Mega Drive (Genesis) cartridge image: a sane size and "SEGA" in
 * the system field at $100 (the console's own check looks there too), excluding 32X cartridges and
 * Sega CD disc images which require hardware this player does not emulate.
 */
export function isMegaDriveRom(rom: Uint8Array): boolean {
  if (rom.length < 0x200 || rom.length > 8 << 20) return false;
  if (ascii(rom, 0, 14) === "SEGADISCSYSTEM" || ascii(rom, 0x10, 14) === "SEGADISCSYSTEM") return false;
  const sys = ascii(rom, 0x100, 16);
  return sys.includes("SEGA") && !sys.includes("32X");
}

/**
 * The rank of a copy of a game: higher is better; 0 is never used by a module (it plays with the
 * plain player instead). Among verified copies, one for the default console comes first, then a
 * Japanese one, then a European one, which runs fast. The PC library and the standalone page keep
 * the better copy by this rule.
 */
export function rank(identity: GameIdentity, region?: ConsoleRegion): number {
  // Two verified dumps of one game: the one its module lists first wins (a hundredth a place).
  const later = Math.min(identity.order ?? 0, 9) * 0.01;
  if (identity.support === "supported") return (region === "europe" ? 1.5 : region === "japan" ? 1.75 : 2) - later;
  if (identity.support === "known-unverified") return 1;
  return 0;
}

/** SHA-1 of the first `size` bytes with the header ($100-$1FF) zeroed, or "" when the file is shorter. */
export function coreFingerprint(rom: Uint8Array, size: number): string {
  if (rom.length < size || size < 0x200) return "";
  const core = rom.slice(0, size);
  core.fill(0, 0x100, 0x200);
  return sha1Hex(core);
}

function holds(rom: Uint8Array, at: number, bytes: ArrayLike<number>): boolean {
  if (at < 0 || at + bytes.length > rom.length) return false;
  for (let i = 0; i < bytes.length; i++) if (rom[at + i] !== bytes[i]) return false;
  return true;
}

function fromHex(hex: string): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < hex.length; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
  return out;
}

/** True when the code samples (not the patch sites) are the supported build's. False with no samples. */
export function sameLayoutCode(facts: CartridgeFacts, rom: Uint8Array): boolean {
  const samples = facts.layoutSamples ?? [];
  return samples.length > 0 && samples.every((s) => holds(rom, s.at, fromHex(s.hex)));
}

/** True when the code samples and every patch site that is not free space hold the supported build's bytes. */
export function sameLayout(facts: CartridgeFacts, rom: Uint8Array): boolean {
  if (!sameLayoutCode(facts, rom)) return false;
  for (const patch of facts.layoutPatches ?? []) {
    for (const e of patch.edits) if (!e.expect.every((b) => b === 0xff) && !holds(rom, e.at, e.expect)) return false;
  }
  return true;
}

const EXTRAS = "It plays, with the wide view and tweaks; a tweak that does not fit this copy stays off.";
const NO_EXTRAS = "It plays; the wide view and tweaks are not yet available for this version.";

export function identifyCartridge(facts: CartridgeFacts, rom: Uint8Array): GameIdentity {
  const base = { size: rom.length, crc32: "", sha1: "", checksumValid: false };
  if (rom.length < 0x200)
    return { ...base, support: "not-this-game", version: null, message: "This file is too short to be a Genesis cartridge." };
  const serial = ascii(rom, 0x180, 14);
  const ours = facts.productCodes.some((c) => serial.includes(c));
  const other = (facts.otherCodes ?? []).some((c) => new RegExp(`(^|[^0-9])${c}([^0-9]|$)`).test(serial));
  if (!ascii(rom, 0x100, 16).startsWith("SEGA") || !(ours || other)) {
    return {
      ...base,
      support: "not-this-game",
      version: null,
      message: `This is not a ${facts.title} cartridge (its product code is not in the header).`,
    };
  }
  const sha1 = sha1Hex(rom);
  const checksumValid = computeChecksum(rom) === ((rom[0x18e] << 8) | rom[0x18f]);
  const found = { size: rom.length, crc32: hex8(crc32(rom)), sha1, checksumValid };
  const verified = facts.verified[sha1];
  if (verified) {
    const order = Object.keys(facts.verified).indexOf(sha1);
    return {
      ...found,
      support: "supported",
      version: verified.version,
      message: `${facts.title}, ${verified.version} version, verified dump.`,
      ...(order > 0 ? { order } : {}),
    };
  }
  // 2. A known build under another header or with bytes after its end.
  const cores = new Map<number, string>();
  for (const b of facts.builds ?? []) {
    if (!cores.has(b.size)) cores.set(b.size, coreFingerprint(rom, b.size));
    if (cores.get(b.size) !== b.core) continue;
    const extra = rom.length > b.size ? `; the ${rom.length - b.size} bytes after its end are an overdump and are not used` : "";
    const what = `${facts.title}, ${b.name} version (a known release, recognised by its contents${extra}).`;
    const extras = b.extras ?? b.layout === "same";
    return {
      ...found,
      support: "known-unverified",
      version: b.name,
      message: `${what} ${extras ? EXTRAS : NO_EXTRAS}`,
      ...(extras ? {} : { extras: false }),
    };
  }
  const version = versionOf(ascii(rom, 0x1f0, 3));
  // 3. A changed copy with the supported build's code in place.
  if (ours && sameLayout(facts, rom)) {
    return {
      ...found,
      support: "known-unverified",
      version,
      message: `${facts.title}: a changed copy (a translation, a hack or a bad dump) laid out like the ${facts.layoutOf} version. ${EXTRAS}`,
    };
  }
  // 4. By size and header checksum.
  const noExtras = facts.layoutSamples ? " The wide view and tweaks are not available for it." : "";
  if (rom.length !== facts.romSize) {
    return {
      ...found,
      support: "unsupported",
      version,
      message: `Not supported: this file is ${rom.length} bytes, and the cartridge is ${facts.romSize}. It is an overdump, a hack or a translation.${noExtras}`,
    };
  }
  if (!checksumValid) {
    return {
      ...found,
      support: "unsupported",
      version,
      message: `Not supported: the contents do not match the checksum in the header, so this is a bad dump, a hack or a translation.${noExtras}`,
    };
  }
  return {
    ...found,
    support: "known-unverified",
    version,
    message: `${facts.title}, ${version} version: not yet checked here, so it may misbehave.${noExtras}`,
    ...(noExtras ? { extras: false } : {}),
  };
}

/** A wide view that never widens: the console's own picture. For a ROM of another layout. */
function consolePicture(): WideViewRules {
  return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
}

/**
 * The game's wide view on a ROM whose code samples are the supported build's, and the console's
 * own picture on any other: its addresses would be wrong there. Checked on the machine's ROM
 * as it is when the machine is made (the Tweaks' patches go on later and are not looked at).
 */
export function wideViewOnLayout(facts: CartridgeFacts, make: (machine: Genesis) => WideViewRules): (machine: Genesis) => WideViewRules {
  return (machine) => (sameLayoutCode(facts, machine.rom) ? make(machine) : consolePicture());
}
