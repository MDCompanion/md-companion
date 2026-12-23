// Which games are on this computer, found by their contents. Node only.
//
// The places looked in: the file at romPath in local/config.json (if any), every file in the
// folders named by romFolders in local/config.json, and the repository's genesis-roms folder.
// Each file is recognised by its contents, never by its name (copies.ts, classify); an interleaved
// SMD file is read as the plain image inside it (romfile.ts), the file itself is never changed.
// Any Mega Drive ROM is listed (any copy of a game the player has
// should just work): a copy a game here recognises plays with that game's features, any other
// (a translation, an overdump, a hack, a game nobody here knows) with the plain player under its
// header title. For each game every different copy is kept, best first by rank (identify.ts): a
// verified dump for the default console first, then the others. Files may come and go while the
// server runs: the server keeps one list (`gameList`) and looks
// again when a page is loaded. `findGames` still looks every time it is called, and only the
// files whose size or time changed are read again.

import { existsSync, readdirSync, readFileSync, type Stats, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { GameIdentity } from "../machine/src/game.ts";
import { ALL_GAMES } from "./index.ts";
import type { KnownGame } from "./index.ts";
import { classify } from "./copies.ts";
import type { Copy } from "./copies.ts";
import { cartridgeImage } from "./romfile.ts";
import { localPath, mainRoot } from "./shared/localdata.ts";

const ROOT = resolve(import.meta.dirname, "../..");

/** One copy of a game on this computer. */
export interface FoundCopy {
  path: string;
  identity: GameIdentity;
  rank: number;
  /** The version in a few words, "" when not known. */
  version: string;
  /** The list's short note for this copy. */
  note: string;
  /** True when this copy gets the game's wide view and Tweaks. */
  extras: boolean;
}

export interface FoundGame {
  known: KnownGame;
  identity: GameIdentity;
  /** The file this game is played from. */
  path: string;
  /** The title the list shows: the game's proper title, or the header's for the plain player. */
  title: string;
  /** The list's short note ("" for a verified copy). */
  note?: string;
  /** False when this copy gets none of the game's wide view and Tweaks. */
  extras?: boolean;
  /** True when it plays with the plain player (no game here can use this copy). */
  plain?: boolean;
  /** Every different copy found, best first; the first is `path`. */
  copies?: FoundCopy[];
}

interface Seen {
  size: number;
  mtime: number;
  copy: Copy | null;
}
const seen = new Map<string, Seen>();

/** The files to look at, from a config object (local/config.json) and a repository root. */
export function candidateFiles(config: { romPath?: string; romFolders?: string[] }, root = ROOT): string[] {
  const files: string[] = [];
  if (config.romPath && existsSync(config.romPath)) files.push(resolve(config.romPath));
  const folders = [...(config.romFolders ?? []), join(mainRoot(root), "genesis-roms")];
  for (const folder of folders) {
    let names: string[];
    try {
      names = readdirSync(folder).sort();
    } catch {
      continue;
    }
    for (const name of names) {
      const file = resolve(join(folder, name));
      if (!/\.(gen|md|bin|smd|sgd|68k)$/i.test(name) || files.includes(file)) continue;
      files.push(file);
    }
  }
  return files;
}

/** What one file is (cached by size and time). */
function look(file: string): Seen | null {
  let st: Stats;
  try {
    st = statSync(file);
  } catch {
    return null;
  }
  if (!st.isFile() || st.size > 8 << 20) return null;
  const old = seen.get(file);
  if (old && old.size === st.size && old.mtime === st.mtimeMs) return old;
  let rom: Uint8Array;
  try {
    rom = cartridgeImage(new Uint8Array(readFileSync(file)));
  } catch {
    return null;
  }
  const c = classify(rom);
  const entry: Seen = { size: st.size, mtime: st.mtimeMs, copy: c.ok ? c.copy : null };
  seen.set(file, entry);
  return entry;
}

/** The same game played from another of its copies (`n`, counted from 0, best first). */
export function withCopy(game: FoundGame, n: number): FoundGame {
  const c = game.copies?.[n];
  if (!c || n === 0) return game;
  return { ...game, path: c.path, identity: c.identity, note: c.note, extras: c.extras };
}

/** A copy's words in the one-line choice of copy: its version and its file's name. */
export function copyLabel(c: FoundCopy): string {
  return `${c.version || "Unknown version"}: ${basename(c.path)}`;
}

/**
 * The games found, one per game, in the order of ALL_GAMES (the games with modules, then the
 * catalogue), then the copies that play with the plain player in the order their files were found.
 * Each game's different copies are all kept, best first; of equal ones, the first found leads.
 */
export function findGamesIn(files: string[]): FoundGame[] {
  const byId = new Map<string, { copy: Copy; copies: (FoundCopy & { sum: string })[] }>();
  for (const file of files) {
    const s = look(file);
    if (!s || !s.copy) continue;
    const c = s.copy;
    const sum = c.identity.sha1 || c.identity.crc32 || file;
    let had = byId.get(c.id);
    if (!had) {
      had = { copy: c, copies: [] };
      byId.set(c.id, had);
    }
    // The same file twice (another folder, another name) is one copy.
    if (had.copies.some((x) => x.sum === sum)) continue;
    had.copies.push({ path: file, identity: c.identity, rank: c.rank, version: c.version, note: c.note, extras: c.extras, sum });
  }
  const made = (id: string): FoundGame | null => {
    const had = byId.get(id);
    if (!had) return null;
    const copies = had.copies
      .map((x, i) => ({ x, i }))
      .sort((a, b) => b.x.rank - a.x.rank || a.i - b.i)
      .map(({ x }) => {
        const { sum: _sum, ...copy } = x;
        return copy;
      });
    const best = copies[0];
    return {
      known: had.copy.known,
      identity: best.identity,
      path: best.path,
      title: had.copy.title,
      note: best.note,
      extras: best.extras,
      plain: had.copy.plain,
      copies,
    };
  };
  const known = ALL_GAMES.map((g) => made(g.game.id)).filter((g): g is FoundGame => !!g);
  const plain = [...byId.values()].filter((h) => h.copy.plain).map((h) => made(h.copy.id)!);
  return [...known, ...plain];
}

export function readConfig(root = ROOT): { romPath?: string; romFolders?: string[] } {
  const file = localPath("config.json", { root, main: mainRoot(root) });
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

/** The games on this computer, looked for now. */
export function findGames(): FoundGame[] {
  return findGamesIn(candidateFiles(readConfig()));
}

let kept: FoundGame[] | null = null;
let passes = 0;

/** How many times `gameList` has listed the ROM folders. */
export function gameListPasses(): number {
  return passes;
}

/**
 * The list the player's server keeps. The ROM folders are listed only when `refresh` is true
 * (a page load) or when nothing is kept yet. Command-line tools keep calling `findGames`.
 */
export function gameList(refresh = false): FoundGame[] {
  if (refresh || kept === null) {
    passes += 1;
    kept = findGames();
  }
  return kept;
}

/**
 * The game to start when none was chosen: the one at romPath in local/config.json when that file
 * is a usable copy, else the first found.
 */
export function defaultGame(found: FoundGame[]): FoundGame | null {
  const cfg = readConfig();
  if (cfg.romPath && existsSync(cfg.romPath)) {
    const s = look(resolve(cfg.romPath));
    if (s && s.copy) {
      const match = found.find((f) => f.known.game.id === s.copy!.id);
      if (match) return match;
    }
  }
  return found[0] ?? null;
}

/**
 * The ROM file for a game id, for the command-line tools: `--game <id>` picks the game, else the
 * configured romPath. Returns the path, or throws with a plain message.
 */
export function romForTool(args: string[]): string {
  const i = args.indexOf("--game");
  if (i < 0) {
    const cfg = readConfig();
    if (!cfg.romPath) throw new Error("No romPath in local/config.json (or give --game <id>).");
    return cfg.romPath;
  }
  const id = args[i + 1];
  const g = findGames().find((f) => f.known.game.id === id);
  if (!g) throw new Error(`No usable ROM found for ${id}.`);
  return g.path;
}
