// The PC program's bridge, and the store that reads a game's ROM from the player's own file in a ROM
// folder (the PC program's, or the Android app's: androidroms.ts).

import { crc32 } from "../archive/zip.ts";
import { cartridgeImage } from "../games/romfile.ts";
import { keptKey } from "./backup.ts";
import { unpackAll } from "./library.ts";
import type { Unpacked } from "./library.ts";
import type { Entry, KeyStore } from "./routes.ts";

/** A game file in the ROM folder, by its path below the folder (forward slashes). Listed by name only. */
export interface RomFile {
  name: string;
  size: number;
}

/** A ROM folder as the picker and folderRoms reach it: the PC program's (DesktopApi) or the Android app's (androidroms.ts). */
export interface RomFolderApi {
  /** The ROM folder's place for the player to read ("" when none is chosen yet). */
  folders?(): { roms: string };
  listRoms(): Promise<RomFile[]>;
  readRom(name: string): Promise<Uint8Array | null>;
  chooseRomFolder(): Promise<string | null>;
  /** Plays one file once, chosen in the system's dialog, as a frontend launch would: nothing is added. The PC program only. */
  openFile?(): Promise<boolean>;
}

/** The PC program's bridge. Absent in the browser and in the Android app. */
export interface DesktopApi extends RomFolderApi {
  version?: string;
  quit?(): Promise<void>;
  store: KeyStore;
}

export function desktopApi(): DesktopApi | null {
  const api = (window as unknown as { desktop?: DesktopApi }).desktop;
  if (!api || typeof api.listRoms !== "function" || !api.store) return null;
  return api;
}

/** Where the app remembers which file of the ROM folder each added game's ROM is in. */
export const ROM_SOURCES = "meta/rom-sources";

/** The file a kept ROM image came from, and what tells that image from the others in an archive. */
interface RomSource {
  path: string;
  crc: number;
  size: number;
}

/** How many ROM images stay in memory once their file is known: the game being played and a few just added. */
const IMAGES_KEPT = 4;

export interface FolderRoms extends KeyStore {
  has(key: string): Promise<boolean>;
  /** The ROMs of `file`, which the player chose to add: an image kept next is remembered as coming from it. Gives what was unpacked, for keepPicked. */
  adding(file: RomFile, bytes: Uint8Array): Promise<Unpacked>;
  /** The ROM folder's game files, listed again when `again` is true (a folder just chosen). */
  files(again?: boolean): Promise<RomFile[]>;
}

const fingerprint = (image: Uint8Array) => `${image.length}:${crc32(image)}`;

/**
 * The store of the PC program and the Android app. Saves, records and the list of added games are
 * kept. A ROM is never copied and never read before it is needed: the store remembers which file of the ROM folder each
 * added game came from, and reads that one file when the game starts. A game whose file is no
 * longer in the folder is not listed; it returns with its file. Nothing is added unless the player
 * chose its file.
 */
export function folderRoms(disk: KeyStore, api: Pick<RomFolderApi, "listRoms" | "readRom">): FolderRoms {
  const isRom = (key: string) => key.startsWith("rom/");
  const images = new Map<string, Entry>();
  const seen = new Map<string, string>();
  let sources: Record<string, RomSource> = {};
  // Read once, before the first answer about a ROM.
  const ready = (async () => {
    try {
      const kept = await disk.get(ROM_SOURCES);
      const read = kept ? (JSON.parse(new TextDecoder().decode(kept.bytes)) as { roms?: Record<string, RomSource> }) : null;
      for (const [key, s] of Object.entries(read?.roms ?? {}))
        if (isRom(key) && typeof s?.path === "string" && typeof s.crc === "number" && typeof s.size === "number") sources[key] = s;
    } catch {
      sources = {}; // an unreadable list: the games are added again, their saves are untouched
    }
  })();
  let writing: Promise<void> = Promise.resolve();
  const write = () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ roms: sources }));
    writing = writing.then(
      () => disk.set(ROM_SOURCES, bytes),
      () => disk.set(ROM_SOURCES, bytes),
    );
    return writing;
  };
  let listed: Promise<RomFile[]> | null = null;
  const files = (again = false) => {
    if (again || !listed) listed = api.listRoms().catch(() => []);
    return listed;
  };
  const remember = (key: string, entry: Entry) => {
    images.delete(key);
    images.set(key, entry);
    // Only images whose file is known may be dropped: they can be read again.
    for (const old of [...images.keys()]) {
      if (images.size <= IMAGES_KEPT) break;
      if (old !== key && sources[old]) images.delete(old);
    }
  };
  return {
    files,
    async adding(file, bytes) {
      const all = await unpackAll({ name: file.name, bytes });
      if (!("reason" in all)) for (const rom of all.roms) seen.set(fingerprint(cartridgeImage(rom.bytes)), file.name);
      return all;
    },
    async has(key) {
      if (!isRom(key)) return (await disk.get(key)) !== null;
      await ready;
      if (images.has(key)) return true;
      const source = sources[key];
      return !!source && (await files()).some((f) => f.name === source.path);
    },
    async get(key) {
      if (!isRom(key)) return disk.get(key);
      await ready;
      const held = images.get(key);
      if (held) return held;
      const source = sources[key];
      if (!source) return null;
      const raw = await api.readRom(source.path);
      if (!raw) return null;
      const all = await unpackAll({ name: source.path, bytes: raw instanceof Uint8Array ? raw : new Uint8Array(raw) });
      if ("reason" in all) return null;
      for (const rom of all.roms) {
        const image = cartridgeImage(rom.bytes);
        if (image.length !== source.size || crc32(image) !== source.crc) continue;
        const entry = { bytes: image, savedAt: Date.now() };
        remember(key, entry);
        return entry;
      }
      return null;
    },
    async set(key, bytes, savedAt) {
      if (!isRom(key)) return disk.set(key, bytes, savedAt);
      await ready;
      const path = seen.get(fingerprint(bytes));
      if (path) {
        sources[key] = { path, crc: crc32(bytes), size: bytes.length };
        await write();
      } else delete sources[key];
      remember(key, { bytes, savedAt: Date.now() });
    },
    async delete(key) {
      if (!isRom(key)) return disk.delete(key);
      await ready;
      images.delete(key);
      if (sources[key]) {
        delete sources[key];
        await write();
      }
      // A copy kept by an Android app built before the ROM folder goes with its game.
      await disk.delete(key);
    },
    async keys(prefix) {
      await ready;
      const fromDisk = await disk.keys(prefix);
      const roms = [...new Set([...Object.keys(sources), ...images.keys()])].filter((key) => key.startsWith(prefix));
      return [...new Set([...fromDisk, ...roms])].sort();
    },
  };
}

/** Copies IndexedDB into the file store once, so saves kept there are not lost. */
export async function copyOnce(source: Pick<KeyStore, "get" | "keys"> | (() => Promise<KeyStore>), to: KeyStore): Promise<boolean> {
  try {
    if (await to.get("meta/desktop-copied")) return true;
    const from = typeof source === "function" ? await source() : source;
    let complete = true;
    for (const key of await from.keys("")) {
      if (!keptKey(key) || (await to.get(key))) continue;
      const entry = await from.get(key).catch(() => null);
      if (!entry) {
        complete = false;
        continue;
      }
      await to.set(key, entry.bytes, entry.savedAt);
    }
    if (complete) await to.set("meta/desktop-copied", new Uint8Array([1]));
    return complete;
  } catch {
    return false;
  }
}
