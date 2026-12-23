// A ROM packed in an archive, the way other emulators take one: the archive is opened in memory
// (never unpacked to disk), the file with a ROM's extension is taken (folders inside are
// searched; read-me files and system clutter are passed over), and the game is then recognised
// by that ROM's own contents, so its saves and settings are the same as for the plain file.
// An archive that holds several ROMs (several versions of a game, or several games) is unpacked
// whole by romsFromArchive, within MAX_ROMS_LOOKED and MAX_LOOK_BYTES, and choose.ts says which
// to take: the caller recognises each, as the library does. Browser and Node alike.
//
// ZIP is read by zip.ts, 7z by sevenzip.ts.

import { dumpScore } from "./choose.ts";
import { SevenZipLimitError, list7z, unpack7zEach, unpack7zEntries, unpack7zEntry } from "./sevenzip.ts";
import { ArchiveError } from "./types.ts";
import type { ArchiveEntry, InflateRaw, InflateRawSync } from "./types.ts";
import { inflateRawWeb, listZip, unzipEntry, unzipEntrySync } from "./zip.ts";

export { ArchiveError } from "./types.ts";
export type { ArchiveEntry } from "./types.ts";

/** A 7z decoder: the shape of sevenzip.ts's two exports. */
export interface SevenZip {
  list: (bytes: Uint8Array) => { name: string; size: number }[];
  unpack: (bytes: Uint8Array, name: string) => Uint8Array;
  /** Several files at once (each folder decoded once); optional, else `unpack` is called for each. */
  unpackMany?: (bytes: Uint8Array, names: string[]) => Uint8Array[];
  /** The same, with the error of each file that failed in its place: no file is decoded twice for another's sake. */
  unpackEach?: (bytes: Uint8Array, names: string[]) => (Uint8Array | Error)[];
}

// The 7z decoder (sevenzip.ts). A caller may hand in another through deps.sevenZip.
const BUILT_IN_7Z: SevenZip | null = { list: list7z, unpack: unpack7zEntry, unpackMany: unpack7zEntries, unpackEach: unpack7zEach };

/** True when .7z files can be opened. */
export const SEVEN_ZIP_READY = BUILT_IN_7Z !== null;

/** The archive types in a sentence, for messages. */
export const ARCHIVE_WORDS = SEVEN_ZIP_READY ? "a .zip or .7z" : "a .zip";

/** The extensions of files that are archives (for listing a folder). */
export const ARCHIVE_EXTENSION = /\.(zip|7z)$/i;

/** The extensions of ROM files, as the PC library lists them (packages/games/library.ts, candidateFiles). */
export const ROM_EXTENSION = /\.(md|gen|bin|smd|sgd|68k)$/i;

/** What an archive's reader may be given: the inflate to use, and a 7z decoder other than the built-in one. */
export interface ArchiveDeps {
  inflateRaw?: InflateRaw;
  sevenZip?: SevenZip;
}

export interface ArchiveDepsSync {
  inflateRaw: InflateRawSync;
  sevenZip?: SevenZip;
}

/** Which archive a file is: by its first bytes, then by its name's extension; null when it is not one. */
export function archiveKind(bytes: Uint8Array, name: string): "zip" | "7z" | null {
  const b = bytes;
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && ((b[2] === 3 && b[3] === 4) || (b[2] === 5 && b[3] === 6))) return "zip";
  if (b.length >= 6 && b[0] === 0x37 && b[1] === 0x7a && b[2] === 0xbc && b[3] === 0xaf && b[4] === 0x27 && b[5] === 0x1c) return "7z";
  if (/\.zip$/i.test(name)) return "zip";
  if (/\.7z$/i.test(name)) return "7z";
  return null;
}

/** Files that are never the ROM: macOS's resource forks, hidden files, read-me and info files. */
function clutter(name: string): boolean {
  const base = name.slice(name.lastIndexOf("/") + 1);
  return (
    /(^|\/)__MACOSX\//i.test(name) ||
    base.startsWith(".") ||
    /\.(txt|nfo|diz|htm|html|url|pdf|jpg|jpeg|png|gif)$/i.test(base) ||
    /^(thumbs\.db|desktop\.ini)$/i.test(base)
  );
}

/**
 * The ROMs among an archive's files, in the archive's order (folders included): every file with a
 * ROM's extension; else, when exactly one file is left after the clutter, that one.
 */
export function romFiles<T extends { name: string; size: number }>(files: T[]): T[] {
  const real = files.filter((f) => !f.name.endsWith("/") && !clutter(f.name));
  const roms = real.filter((f) => ROM_EXTENSION.test(f.name));
  if (roms.length) return roms;
  if (real.length === 1) return real;
  if (!real.length) throw new ArchiveError("There is no ROM in this archive (it is empty, or holds only text files).");
  throw new ArchiveError(`None of the ${real.length} files in this archive is a ROM (.md, .gen, .bin or .smd).`);
}

/** The ROM among an archive's files: the first of romFiles. */
export function pickRom(files: { name: string; size: number }[]): string {
  return romFiles(files)[0].name;
}

/** The most ROMs of one archive looked at, and the most bytes unpacked to look at them. */
export const MAX_ROMS_LOOKED = 32;
export const MAX_LOOK_BYTES = 128 * 1024 * 1024;

export interface ArchiveRoms {
  /** The ROMs unpacked, in the archive's order. */
  roms: ArchiveEntry[];
  /** ROM files that could not be unpacked, and why. */
  problems: { name: string; reason: string }[];
  /** ROM files not looked at: past MAX_ROMS_LOOKED, or past MAX_LOOK_BYTES in all. */
  skipped: string[];
}

function withinLimits(files: { name: string; size: number }[]): { take: string[]; skipped: string[] } {
  const take: string[] = [];
  const skipped: string[] = [];
  let bytes = 0;
  // When there are more than can be looked at, the ones their names mark as the best dumps go first.
  const all = romFiles(files);
  const order = all.map((_, n) => n).sort((a, b) => dumpScore(all[b].name) - dumpScore(all[a].name) || a - b);
  const taken = new Set<number>();
  for (const n of order) {
    if (taken.size >= MAX_ROMS_LOOKED || (taken.size > 0 && bytes + all[n].size > MAX_LOOK_BYTES)) continue;
    taken.add(n);
    bytes += all[n].size;
  }
  for (const [n, f] of all.entries()) (taken.has(n) ? take : skipped).push(f.name);
  return { take, skipped };
}

const reasonOf = (e: unknown, fallback: string): string =>
  e instanceof ArchiveError ? e.message : e instanceof Error ? `${fallback} (${e.message})` : fallback;

/**
 * The entries unpacked one by one; one that fails is a problem, unless it is the only one (then its
 * error is thrown).
 */
function settle(names: string[], skipped: string[], unpackOne: (name: string) => Uint8Array): ArchiveRoms {
  const out: ArchiveRoms = { roms: [], problems: [], skipped };
  for (const name of names) {
    try {
      out.roms.push({ name, bytes: unpackOne(name) });
    } catch (e) {
      if (names.length === 1) throw e;
      out.problems.push({ name, reason: reasonOf(e, "it could not be unpacked") });
    }
  }
  return out;
}

/** Every ROM in a 7z, the folders decoded once when the decoder can. */
function romsFromSevenZip(bytes: Uint8Array, z: SevenZip): ArchiveRoms {
  try {
    const { take, skipped } = withinLimits(z.list(bytes));
    if (z.unpackEach) {
      const all = z.unpackEach(bytes, take);
      if (take.length === 1 && all[0] instanceof Error) throw all[0];
      const out: ArchiveRoms = { roms: [], problems: [], skipped };
      for (const [i, name] of take.entries()) {
        const got = all[i];
        if (got instanceof Error) out.problems.push({ name, reason: reasonOf(got, "it could not be unpacked") });
        else out.roms.push({ name, bytes: got });
      }
      return out;
    }
    if (take.length > 1 && z.unpackMany) {
      try {
        const all = z.unpackMany(bytes, take);
        return { roms: take.map((name, i) => ({ name, bytes: all[i] })), problems: [], skipped };
      } catch (e) {
        // A refusal by size would only be repeated file by file.
        if (e instanceof SevenZipLimitError) throw e;
        // one entry is damaged: unpack them one by one, so the others can still be taken
      }
    }
    return settle(take, skipped, (name) => z.unpack(bytes, name));
  } catch (e) {
    if (e instanceof ArchiveError) throw e;
    throw new ArchiveError(`This .7z file could not be read (${e instanceof Error ? e.message : String(e)}).`);
  }
}

/**
 * Every ROM packed in an archive, unpacked (at most MAX_ROMS_LOOKED, MAX_LOOK_BYTES in all), with
 * the ones that could not be unpacked. An archive with one ROM gives that one, or throws as
 * romFromArchive does. Throws ArchiveError.
 */
export async function romsFromArchive(bytes: Uint8Array, name: string, deps: ArchiveDeps = {}): Promise<ArchiveRoms> {
  const kind = archiveKind(bytes, name);
  if (kind === "zip") {
    const { take, skipped } = withinLimits(listZip(bytes));
    const out: ArchiveRoms = { roms: [], problems: [], skipped };
    for (const inner of take) {
      try {
        out.roms.push({ name: inner, bytes: await unzipEntry(bytes, inner, deps.inflateRaw ?? inflateRawWeb) });
      } catch (e) {
        if (take.length === 1) throw e;
        out.problems.push({ name: inner, reason: reasonOf(e, "it could not be unpacked") });
      }
    }
    return out;
  }
  if (kind === "7z") return romsFromSevenZip(bytes, sevenZipOf(deps));
  throw new ArchiveError("This is not a .zip or .7z archive.");
}

/** The same, at once (for the PC server's folder scan, with node.ts's inflateRawNodeSync). */
export function romsFromArchiveSync(bytes: Uint8Array, name: string, deps: ArchiveDepsSync): ArchiveRoms {
  const kind = archiveKind(bytes, name);
  if (kind === "zip") {
    const { take, skipped } = withinLimits(listZip(bytes));
    return settle(take, skipped, (inner) => unzipEntrySync(bytes, inner, deps.inflateRaw));
  }
  if (kind === "7z") return romsFromSevenZip(bytes, sevenZipOf(deps));
  throw new ArchiveError("This is not a .zip or .7z archive.");
}

/** One named ROM of an archive (the server unpacks the copy it lists again when it is played). Throws ArchiveError. */
export function romEntrySync(bytes: Uint8Array, name: string, inner: string, deps: ArchiveDepsSync): ArchiveEntry {
  const kind = archiveKind(bytes, name);
  if (kind === "zip") return { name: inner, bytes: unzipEntrySync(bytes, inner, deps.inflateRaw) };
  if (kind === "7z") {
    const z = sevenZipOf(deps);
    try {
      return { name: inner, bytes: z.unpack(bytes, inner) };
    } catch (e) {
      if (e instanceof ArchiveError) throw e;
      throw new ArchiveError(`This .7z file could not be read (${e instanceof Error ? e.message : String(e)}).`);
    }
  }
  throw new ArchiveError("This is not a .zip or .7z archive.");
}

function sevenZipOf(deps: { sevenZip?: SevenZip }): SevenZip {
  const z = deps.sevenZip ?? BUILT_IN_7Z;
  if (!z) throw new ArchiveError(".7z files are not supported yet; use the ROM itself, or a .zip of it.");
  return z;
}

/** The ROM in a 7z, any error of the decoder's put in a plain sentence. */
function fromSevenZip(bytes: Uint8Array, z: SevenZip): ArchiveEntry {
  try {
    const inner = pickRom(z.list(bytes));
    return { name: inner, bytes: z.unpack(bytes, inner) };
  } catch (e) {
    if (e instanceof ArchiveError) throw e;
    throw new ArchiveError(`This .7z file could not be read (${e instanceof Error ? e.message : String(e)}).`);
  }
}

/** The ROM packed in an archive: its name inside the archive and its unpacked bytes. Throws ArchiveError. */
export async function romFromArchive(bytes: Uint8Array, name: string, deps: ArchiveDeps = {}): Promise<ArchiveEntry> {
  const kind = archiveKind(bytes, name);
  if (kind === "zip") {
    const inner = pickRom(listZip(bytes));
    return { name: inner, bytes: await unzipEntry(bytes, inner, deps.inflateRaw ?? inflateRawWeb) };
  }
  if (kind === "7z") return fromSevenZip(bytes, sevenZipOf(deps));
  throw new ArchiveError("This is not a .zip or .7z archive.");
}

/** The same, at once (for the PC server's folder scan, with node.ts's inflateRawNodeSync). */
export function romFromArchiveSync(bytes: Uint8Array, name: string, deps: ArchiveDepsSync): ArchiveEntry {
  const kind = archiveKind(bytes, name);
  if (kind === "zip") {
    const inner = pickRom(listZip(bytes));
    return { name: inner, bytes: unzipEntrySync(bytes, inner, deps.inflateRaw) };
  }
  if (kind === "7z") return fromSevenZip(bytes, sevenZipOf(deps));
  throw new ArchiveError("This is not a .zip or .7z archive.");
}

/** The file's own name, without the archive's folders ("roms/Sonic.gen" -> "Sonic.gen"). */
export function baseName(name: string): string {
  return name.slice(name.lastIndexOf("/") + 1);
}
