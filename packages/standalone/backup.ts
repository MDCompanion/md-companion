// One file holding every game's saves, saved states, autosaves, companion records and the page's
// settings, so they survive an uninstall or move to another device (the Saves page, boot.ts).
// Plain: no browser and no Node, tested in Node (test/backup.test.ts).
//
// The file is JSON: each kept file's bytes in base64 with the time it was written, and every
// localStorage setting as text. No ROM ever goes in ("rom/"), nor the list of kept games ("game/",
// "meta/"): those belong to the device, and the player adds their ROMs again.

import type { KeyStore } from "./routes.ts";
import { replaceSaves } from "./safeimport.ts";
import type { SavesFolder } from "./savesfolder.ts";
import { decodeState, STATE_VERSION } from "../machine/src/state.ts";
import { crc32 } from "../machine/src/hash.ts";

export const BACKUP_FORMAT = "md-companion-saves";
/** Raised only when an older build could no longer read a newer file. */
export const BACKUP_VERSION = 1;

/** The store's parts that go in: the games' saves, the companions' records and the run logs. */
const KEPT = ["save/", "companion/", "log/"];

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  /** When it was made (ISO time). */
  made: string;
  files: Record<string, { savedAt: number; data: string; crc32?: number }>;
  settings: Record<string, string>;
}

/** What may be written from a file: one of KEPT's parts, no climb, no backslash or drive. */
export function keptKey(key: string): boolean {
  if (!KEPT.some((p) => key.startsWith(p)) || key.length > 240) return false;
  if (key.includes("\\") || key.includes("..") || key.includes(":") || key.includes("\0")) return false;
  return key.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  // In pieces: one String.fromCharCode call over a whole state overflows the stack.
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(text: string): Uint8Array {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** A kept file that cannot go into a backup: the player is told which one. */
export class UnreadableSave extends Error {
  constructor(key: string) {
    super(`${key} could not be read`);
  }
}

/**
 * Writes every kept file of the store and every setting as one backup file's text, handed to `add`
 * piece by piece, one save at a time: a full library is far too large to hold at once on a handheld.
 * The pieces put together are the JSON of a Backup. Resolves with what went in; throws when a save
 * cannot be read, and then the pieces already given are no backup.
 */
export async function writeBackup(
  store: KeyStore,
  settings: Record<string, string>,
  add: (text: string) => void,
  now = new Date(),
): Promise<{ files: number; games: number }> {
  const written: string[] = [];
  const head = JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, made: now.toISOString() });
  add(`${head.slice(0, -1)},"files":{`);
  for (const prefix of KEPT) {
    for (const key of await store.keys(prefix)) {
      const entry = await store.get(key);
      if (!entry || !validSave(key, entry.bytes)) throw new UnreadableSave(key);
      const file: Backup["files"][string] = { savedAt: entry.savedAt, data: toBase64(entry.bytes), crc32: crc32(entry.bytes) };
      add(`${written.length ? "," : ""}${JSON.stringify(key)}:${JSON.stringify(file)}`);
      written.push(key);
    }
  }
  add(`},"settings":${JSON.stringify(settings)}}`);
  return { files: written.length, games: gamesOf(written).length };
}

/** A whole backup in memory, read back from its own text: for a small set, as in the tests. */
export async function makeBackup(store: KeyStore, settings: Record<string, string>, now = new Date()): Promise<Backup> {
  let text = "";
  await writeBackup(store, settings, (piece) => (text += piece), now);
  return JSON.parse(text) as Backup;
}

/** The file's name: the day it was made, so several can sit side by side. */
export function backupFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `md-companion-saves-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}

/** A file's text as a backup; throws with a sentence for the player when it is not one this build reads. */
export function readBackup(text: string): Backup {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new Error("This is not a saves file. Choose a backup from MD Companion.");
  }
  const b = v as Partial<Backup> | null;
  if (!b || typeof b !== "object" || b.format !== BACKUP_FORMAT)
    throw new Error("This is not a saves file. Choose a backup from MD Companion.");
  if (typeof b.version !== "number" || b.version > BACKUP_VERSION)
    throw new Error("This backup needs a newer version. Update MD Companion first.");
  const { files, settings } = b;
  if (!files || typeof files !== "object" || Array.isArray(files) || !settings || typeof settings !== "object" || Array.isArray(settings))
    throw new Error("This backup is damaged. Try another copy.");
  for (const [key, f] of Object.entries(files)) {
    if (!validEntry(key, f)) throw new Error(`This backup is damaged (${key}). Try another copy.`);
  }
  for (const value of Object.values(settings)) if (typeof value !== "string") throw new Error("A setting is damaged. Try another backup.");
  return { format: BACKUP_FORMAT, version: b.version, made: String(b.made ?? ""), files, settings };
}

export function validSave(key: string, bytes: Uint8Array): boolean {
  if (!key.startsWith("save/") || !key.endsWith(".bin")) return true;
  if (!bytes.length) return false;
  // Only machine states have an SFRS header. Battery data is opaque.
  if (/\/(state\d+|auto\d+|exit)\.bin$/.test(key) && String.fromCharCode(...bytes.subarray(0, 4)) === "SFRS") {
    if (bytes.length < 12) return false;
    const header = new DataView(bytes.buffer, bytes.byteOffset, 12);
    if (header.getUint32(8, true) > bytes.length - 12) return false;
    // Backups can carry states that this player cannot load.
    if (header.getUint32(4, true) !== STATE_VERSION) return true;
    try {
      decodeState(bytes);
    } catch {
      return false;
    }
  }
  return true;
}

function validEntry(key: string, file: Backup["files"][string]): boolean {
  if (!keptKey(key) || !file || typeof file.data !== "string") return false;
  try {
    const bytes = fromBase64(file.data);
    const intact = file.crc32 === undefined ? toBase64(bytes) === file.data : crc32(bytes) === file.crc32;
    return intact && validSave(key, bytes);
  } catch {
    return false;
  }
}

/** The games a backup holds something for, by id ("save/<id>/...", "companion/<id>/..."), in order. */
export const backupGames = (b: Backup): string[] => gamesOf(Object.keys(b.files));

function gamesOf(keys: string[]): string[] {
  const ids = new Set<string>();
  for (const key of keys) if (!key.startsWith("log/")) ids.add(key.split("/")[1]);
  return [...ids].sort();
}

/** How many of the backup's files this store already has (they would be replaced). */
export async function backupClashes(store: KeyStore, b: Backup): Promise<number> {
  const have = new Set<string>();
  for (const prefix of KEPT) for (const key of await store.keys(prefix)) have.add(key);
  return Object.keys(b.files).filter((k) => have.has(k)).length;
}

/**
 * Writes the backup into the store and the settings: a file of the same name is replaced, and
 * anything the backup does not hold is left as it was. Whole or not at all (safeimport.ts): it
 * throws when it could not be finished, and the saves are then as they were. `store` is the app's
 * own; `folder`, the saves folder when it is on, gets its copies at the end. Returns what was
 * written, and what failed: damaged files (then nothing was written), or settings that were refused.
 */
export async function restoreBackup(
  store: KeyStore,
  b: Backup,
  setSetting: (key: string, value: string) => void,
  folder: SavesFolder | null = null,
): Promise<{ files: number; settings: number; failed: string[] }> {
  const entries = Object.entries(b.files);
  const damaged = entries.filter(([key, f]) => !validEntry(key, f)).map(([key]) => key);
  if (damaged.length) return { files: 0, settings: 0, failed: damaged };
  const files = entries.map(([key, f]) => ({
    key,
    savedAt: typeof f.savedAt === "number" && Number.isFinite(f.savedAt) && f.savedAt > 0 ? Math.round(f.savedAt) : undefined,
    bytes: () => fromBase64(f.data),
  }));
  const refused = await replaceSaves(store, files, b.settings, setSetting, folder);
  return { files: files.length, settings: Object.keys(b.settings).length - refused.length, failed: refused.map((key) => `setting ${key}`) };
}
