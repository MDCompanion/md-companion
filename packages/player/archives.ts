// ROMs packed in archives (.zip and .7z: packages/archive) in the ROM folders, for the player's
// server. Node only.
//
// The server's list is the PC library's (packages/games/library.ts, gameList) with the archives in
// the same folders added: each archive's ROM is taken out in memory and recognised by its own
// contents, so a game from a .zip is the same game, with the same saves, states and settings, as
// from the plain file, and the same ROM in both is one copy (the plain file, found first, leads).
// An archive that holds several ROMs gives the best copy of each recognised game in it (or, when
// nothing inside is recognised, every ROM), with no question (packages/archive/choose.ts,
// bestPerGame); such a copy's path is "<archive>#<name inside>". An archive is read only when its
// size or time changed since the last look. Nothing in a ROM folder is ever written. The
// command-line tools keep the library's own list of plain files.

import { readdirSync, readFileSync, type Stats, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { ALL_GAMES } from "../games/index.ts";
import { classify } from "../games/copies.ts";
import type { Copy } from "../games/copies.ts";
import { gameList, readConfig } from "../games/library.ts";
import type { FoundCopy, FoundGame } from "../games/library.ts";
import { cartridgeImage } from "../games/romfile.ts";
import { ARCHIVE_EXTENSION, ArchiveError, romEntrySync, romsFromArchiveSync } from "../archive/index.ts";
import { bestPerGame } from "../archive/choose.ts";
import { inflateRawNodeSync } from "../archive/node.ts";
import { MAX_ENTRY_BYTES } from "../archive/zip.ts";

const ROOT = resolve(import.meta.dirname, "../..");

/** The archives in the ROM folders (the library's folders: romFolders, then genesis-roms), in name order. */
export function archiveFiles(config: { romFolders?: string[] } = readConfig(), root = ROOT): string[] {
  const files: string[] = [];
  for (const folder of [...(config.romFolders ?? []), resolve(root, "genesis-roms")]) {
    let names: string[];
    try {
      names = readdirSync(folder).sort();
    } catch {
      continue;
    }
    for (const name of names) {
      const file = resolve(join(folder, name));
      if (ARCHIVE_EXTENSION.test(name) && !files.includes(file)) files.push(file);
    }
  }
  return files;
}

interface SeenArchive {
  size: number;
  mtime: number;
  /** The ROM's name inside the archive, "" when none was taken (the first, when several were). */
  inner: string;
  copy: Copy | null;
  /** Every copy taken: one, or the best of each game of an archive of several ROMs. */
  copies: { inner: string; copy: Copy }[];
  /** True when the archive holds more than one ROM (its copies' paths then name the one inside). */
  several: boolean;
  /** Why the archive was passed over, "" when it was not. */
  problem: string;
}
const seen = new Map<string, SeenArchive>();

/** "<archive>#<name inside>" for a copy of an archive of several ROMs, the archive alone otherwise. */
export function archivePath(file: string, inner: string, several: boolean): string {
  return several ? `${file}#${inner}` : file;
}

/** The archive and the name inside of a path made by archivePath (inner "" for the archive alone). */
export function splitArchivePath(path: string): { file: string; inner: string } {
  const m = /^(.*\.(?:zip|7z))#(.+)$/i.exec(path);
  return m ? { file: m[1], inner: m[2] } : { file: path, inner: "" };
}

/** The ROM taken out of an archive (its bytes as packed, before any SMD layout is undone): the one named, or the first. */
function unpack(file: string, inner = ""): { inner: string; bytes: Uint8Array } {
  const bytes = new Uint8Array(readFileSync(file));
  const rom = inner
    ? romEntrySync(bytes, file, inner, { inflateRaw: inflateRawNodeSync })
    : romsFromArchiveSync(bytes, file, { inflateRaw: inflateRawNodeSync }).roms[0];
  if (!rom) throw new ArchiveError("There is no ROM in this archive that could be unpacked.");
  return { inner: rom.name, bytes: rom.bytes };
}

/** What an archive holds (cached by path, size and time); null when it is not a file. */
export function lookArchive(file: string): SeenArchive | null {
  let st: Stats;
  try {
    st = statSync(file);
  } catch {
    return null;
  }
  if (!st.isFile()) return null;
  const old = seen.get(file);
  if (old && old.size === st.size && old.mtime === st.mtimeMs) return old;
  let entry: SeenArchive;
  const none = { size: st.size, mtime: st.mtimeMs, inner: "", copy: null, copies: [], several: false };
  if (st.size > MAX_ENTRY_BYTES) entry = { ...none, problem: "too large for a Mega Drive ROM" };
  else {
    try {
      const all = romsFromArchiveSync(new Uint8Array(readFileSync(file)), file, { inflateRaw: inflateRawNodeSync });
      const looked = all.roms.map((r) => ({ inner: r.name, c: classify(cartridgeImage(r.bytes)) }));
      const ok = looked.filter((x) => x.c.ok).map((x) => ({ inner: x.inner, copy: (x.c as { ok: true; copy: Copy }).copy }));
      const several = all.roms.length > 1;
      const keep = several
        ? bestPerGame(
            ok.map((x) => ({ name: x.inner, game: x.copy.id, rank: x.copy.rank, plain: x.copy.plain, sum: sumOf(x.copy, x.inner) })),
          ).map((i) => ok[i])
        : ok;
      const first = looked[0];
      const problem = keep.length
        ? ""
        : looked.length === 1 && first && !first.c.ok
          ? first.c.reason
          : (all.problems[0]?.reason ?? "none of the files inside is a Mega Drive ROM");
      entry = {
        size: st.size,
        mtime: st.mtimeMs,
        inner: keep[0]?.inner ?? "",
        copy: keep[0]?.copy ?? null,
        copies: keep,
        several,
        problem,
      };
    } catch (e) {
      entry = { ...none, problem: e instanceof ArchiveError ? e.message : "it could not be read" };
    }
  }
  seen.set(file, entry);
  return entry;
}

/** The archives passed over at the last look, and why: for the server's console. */
export function archiveProblems(files: string[]): string[] {
  return files
    .map((f) => ({ f, s: seen.get(f) }))
    .filter(({ s }) => s && s.problem)
    .map(({ f, s }) => `${basename(f)}: ${s!.problem}`);
}

const sumOf = (c: { identity: { sha1?: string; crc32?: string } }, file: string): string => c.identity.sha1 || c.identity.crc32 || file;

/**
 * The library's games with the archives' ROMs added, by the library's own rules (library.ts,
 * findGamesIn): one entry per game, every different copy kept, best first by rank, of equal ones
 * the first found leading; the same ROM twice is one copy. Games here first in the project's order,
 * then the plain player's copies.
 */
export function withArchives(found: FoundGame[], archives: string[]): FoundGame[] {
  const out = found.map((g) => ({
    ...g,
    copies: g.copies
      ? [...g.copies]
      : [{ path: g.path, identity: g.identity, rank: 0, version: "", note: g.note ?? "", extras: g.extras !== false }],
  }));
  let changed = false;
  for (const file of archives) {
    const s = lookArchive(file);
    if (!s) continue;
    for (const { inner, copy: c } of s.copies) {
      const path = archivePath(file, inner, s.several);
      const copy: FoundCopy = { path, identity: c.identity, rank: c.rank, version: c.version, note: c.note, extras: c.extras };
      const had = out.find((g) => g.known.game.id === c.id);
      if (!had) {
        out.push({
          known: c.known,
          identity: c.identity,
          path,
          title: c.title,
          note: c.note,
          extras: c.extras,
          plain: c.plain,
          copies: [copy],
        });
        changed = true;
        continue;
      }
      if (had.copies.some((x) => sumOf(x, x.path) === sumOf(c, path))) continue;
      had.copies.push(copy);
      // Best first; a stable sort keeps the first found ahead of an equal one.
      had.copies.sort((a, b) => b.rank - a.rank);
      const best = had.copies[0];
      Object.assign(had, { path: best.path, identity: best.identity, note: best.note, extras: best.extras });
      changed = true;
    }
  }
  if (!changed) return found;
  const order = ALL_GAMES.map((g) => g.game.id);
  const at = (g: FoundGame) => (g.plain || !order.includes(g.known.game.id) ? order.length : order.indexOf(g.known.game.id));
  return out
    .map((g, i) => ({ g, i }))
    .sort((a, b) => at(a.g) - at(b.g) || a.i - b.i)
    .map(({ g }) => g);
}

/** The list the player's server keeps: gameList (same refresh rule) plus the archives. */
let kept: FoundGame[] | null = null;

export function playerGameList(refresh = false): FoundGame[] {
  if (refresh || kept === null) kept = withArchives(gameList(refresh), archiveFiles());
  return kept;
}

/** True when a game's path is an archive (its ROM is inside), or one ROM of an archive (archivePath). */
export function isArchivePath(path: string): boolean {
  return ARCHIVE_EXTENSION.test(splitArchivePath(path).file);
}

let lastUnpacked: { file: string; size: number; mtime: number; bytes: Uint8Array } | null = null;

/** The ROM file's bytes as stored: the file itself, or the ROM inside an archive (the last one kept in memory). */
export function romFileBytes(path: string): Uint8Array {
  if (!isArchivePath(path)) return new Uint8Array(readFileSync(path));
  const { file, inner } = splitArchivePath(path);
  const st = statSync(file);
  if (lastUnpacked && lastUnpacked.file === path && lastUnpacked.size === st.size && lastUnpacked.mtime === st.mtimeMs)
    return lastUnpacked.bytes;
  const bytes = unpack(file, inner).bytes;
  lastUnpacked = { file: path, size: st.size, mtime: st.mtimeMs, bytes };
  return bytes;
}
