// Checks for the PC program's bridge, and the file key store. No Electron here.
import { type Dirent, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

/** A Genesis ROM is smaller than this. Anything larger is refused. */
export const ROM_BYTES_MAX = 32 * 1024 * 1024;

/** The largest save the page's own routes will store. */
export const STORE_BYTES_MAX = 8 * 1024 * 1024;

/** One file name, with no folder, drive or climb. Null when it is not safe to open. */
export function safeFileName(name: unknown): string | null {
  if (typeof name !== "string" || name.length === 0 || name.length > 180) return null;
  if (name === "." || name === ".." || name.includes("..")) return null;
  if (name.includes("/") || name.includes("\\") || name.includes("\0")) return null;
  if (/^[A-Za-z]:/.test(name)) return null;
  return name;
}

/** A store key. Slashes separate parts (`save/<game>/state0.bin`). A climb or a drive is refused. */
export function safeKey(key: unknown): string | null {
  if (typeof key !== "string" || key.length === 0 || key.length > 240) return null;
  if (key.startsWith("/") || key.includes("\\") || key.includes("..") || key.includes(":") || key.includes("\0")) return null;
  const parts = key.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return null;
  return key;
}

/** Bytes under the cap, or null. A number (a claimed size) is not bytes. */
export function safeBytes(value: unknown, max: number): Uint8Array | null {
  let bytes: Uint8Array | null = null;
  if (value instanceof Uint8Array) bytes = value;
  else if (typeof Buffer !== "undefined" && Buffer.isBuffer(value)) bytes = new Uint8Array(value);
  if (!bytes || bytes.byteLength > max) return null;
  return bytes;
}

export interface FileIo {
  writeFileSync(path: string, data: Uint8Array): void;
  renameSync(from: string, to: string): void;
}

// The bytes reach the disk (flush) before the rename, so a power cut never leaves an empty save in place of the old one.
const flushed: FileIo = { writeFileSync: (path, data) => writeFileSync(path, data, { flush: true }), renameSync };

export function atomicWrite(path: string, bytes: Uint8Array, io: FileIo = flushed): void {
  const tmp = `${path}.partial`;
  io.writeFileSync(tmp, bytes);
  io.renameSync(tmp, path);
}

export interface StoredBytes {
  bytes: Uint8Array;
  savedAt: number;
}

/** One file per key under `root`. A key that would leave `root` is ignored. */
export class FileStore {
  private root: string;
  constructor(root: string) {
    this.root = root;
  }

  private file(key: string): string | null {
    const safe = safeKey(key);
    if (!safe) return null;
    const base = resolve(this.root);
    const full = resolve(base, ...safe.split("/"));
    const back = relative(base, full);
    if (back.startsWith("..") || back.split(sep).includes("..")) return null;
    return full;
  }

  get(key: string): StoredBytes | null {
    const file = this.file(key);
    if (!file) return null;
    try {
      const info = statSync(file);
      if (!info.isFile()) throw new Error("Not a save file");
      return { bytes: new Uint8Array(readFileSync(file)), savedAt: Math.round(info.mtimeMs) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return null;
    }
  }

  /** `savedAt` (ms) becomes the file's time, which get() reports: an imported save keeps its own (backup.ts). */
  set(key: string, bytes: Uint8Array, savedAt?: number): void {
    const file = this.file(key);
    if (!file || bytes.byteLength > STORE_BYTES_MAX) throw new Error("refused");
    mkdirSync(dirname(file), { recursive: true });
    atomicWrite(file, bytes);
    if (savedAt !== undefined && Number.isFinite(savedAt) && savedAt > 0) utimesSync(file, new Date(savedAt), new Date(savedAt));
  }

  delete(key: string): void {
    const file = this.file(key);
    if (!file) return;
    try {
      unlinkSync(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  keys(prefix: string): string[] {
    const base = resolve(this.root);
    const out: string[] = [];
    const walk = (dir: string) => {
      let names: Dirent[];
      try {
        names = readdirSync(dir, { withFileTypes: true });
      } catch (error) {
        if (dir === base && (error as NodeJS.ErrnoException).code === "ENOENT") return;
        throw error;
      }
      for (const name of names) {
        if (name.name.endsWith(".partial")) continue;
        const full = join(dir, name.name);
        const key = relative(base, full).split(sep).join("/");
        if (name.isDirectory()) {
          if (prefix.startsWith(`${key}/`) || key.startsWith(prefix)) walk(full);
        } else if (key.startsWith(prefix)) out.push(key);
      }
    };
    walk(base);
    return out.sort();
  }
}

/** A file a game could be in: a ROM by its ending, or an archive. The same endings as the page's own lists. */
export const GAME_FILE = /\.(md|gen|bin|smd|sgd|68k|zip|7z)$/i;

/** How deep below the ROM folder files are listed, and how many at most. */
export const ROM_FOLDER_DEPTH = 8;
export const ROM_FOLDER_FILES_MAX = 50000;
/** The longest path below the ROM folder that is listed or read. */
export const ROM_PATH_MAX = 600;

export interface RomFile {
  /** Its path below the ROM folder, with forward slashes. */
  name: string;
  size: number;
}

/** The parts of a path below the ROM folder ("Japan/Game.7z"), or null when one is not a safe name. */
export function safeRomPath(name: unknown): string[] | null {
  if (typeof name !== "string" || name.length === 0 || name.length > ROM_PATH_MAX) return null;
  const parts = name.split("/");
  if (parts.length > ROM_FOLDER_DEPTH + 1 || parts.some((part) => safeFileName(part) === null)) return null;
  return parts;
}

/**
 * The game files in a ROM folder and the folders inside it, by name only: nothing is opened. Links
 * are not followed, a folder that cannot be read is left out, and files too large to be a ROM are
 * not listed.
 */
export function listRomFiles(folder: string): RomFile[] {
  const out: RomFile[] = [];
  const walk = (dir: string, prefix: string, depth: number) => {
    let names: Dirent[];
    try {
      names = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      if (depth === 0) throw error;
      return;
    }
    for (const entry of names) {
      // A path too long to be read back (safeRomPath) is not listed either.
      if (out.length >= ROM_FOLDER_FILES_MAX || !safeFileName(entry.name) || prefix.length + entry.name.length > ROM_PATH_MAX) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < ROM_FOLDER_DEPTH) walk(full, `${prefix}${entry.name}/`, depth + 1);
      } else if (entry.isFile() && GAME_FILE.test(entry.name)) {
        try {
          const size = statSync(full).size;
          if (size > 0 && size <= ROM_BYTES_MAX) out.push({ name: `${prefix}${entry.name}`, size });
        } catch {
          // gone since it was listed
        }
      }
    }
  };
  walk(resolve(folder), "", 0);
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The bytes of one file in `folder` or a folder inside it, or null when the path or the size is refused. */
export function readRomFile(folder: string, name: unknown): Uint8Array | null {
  const parts = safeRomPath(name);
  if (!parts) return null;
  const base = resolve(folder);
  const full = resolve(base, ...parts);
  if (relative(base, full) !== parts.join(sep)) return null;
  try {
    const info = statSync(full);
    if (!info.isFile() || info.size > ROM_BYTES_MAX) return null;
    return new Uint8Array(readFileSync(full));
  } catch {
    return null;
  }
}

export function readRomFolder(file: string): string | null {
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as { romFolder?: unknown };
    return typeof data.romFolder === "string" && data.romFolder.length > 0 ? data.romFolder : null;
  } catch {
    return null;
  }
}

export function writeRomFolder(file: string, folder: string): void {
  mkdirSync(dirname(file), { recursive: true });
  atomicWrite(file, new TextEncoder().encode(JSON.stringify({ romFolder: folder })));
}
