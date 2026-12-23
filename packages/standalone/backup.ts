// One file holding every game's saves, saved states, autosaves, companion records and the page's
// settings, so they survive an uninstall or move to another device (the Saves page, boot.ts).
// Plain: no browser and no Node, tested in Node (test/backup.test.ts).
//
// The file is JSON: each kept file's bytes in base64 with the time it was written, and every
// localStorage setting as text. No ROM ever goes in ("rom/"), nor the list of kept games ("game/",
// "meta/"): those belong to the device, and the player adds their ROMs again.

import type { KeyStore } from "./routes.ts";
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

/** Every kept file of the store and every setting, as one backup. */
export async function makeBackup(store: KeyStore, settings: Record<string, string>, now = new Date()): Promise<Backup> {
  const files: Backup["files"] = {};
  for (const prefix of KEPT) {
    for (const key of await store.keys(prefix)) {
      const entry = await store.get(key);
      if (!entry || !validSave(key, entry.bytes)) throw new Error("A file could not be read. Please check your saves before exporting.");
      files[key] = { savedAt: entry.savedAt, data: toBase64(entry.bytes), crc32: crc32(entry.bytes) };
    }
  }
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, made: now.toISOString(), files, settings: { ...settings } };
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
    throw new Error("That file is not a saves file made by this app.");
  }
  const b = v as Partial<Backup> | null;
  if (!b || typeof b !== "object" || b.format !== BACKUP_FORMAT) throw new Error("That file is not a saves file made by this app.");
  if (typeof b.version !== "number" || b.version > BACKUP_VERSION)
    throw new Error("That saves file was made by a newer version of the app: update this one first.");
  const { files, settings } = b;
  if (!files || typeof files !== "object" || Array.isArray(files) || !settings || typeof settings !== "object" || Array.isArray(settings))
    throw new Error("That saves file is damaged.");
  for (const [key, f] of Object.entries(files)) {
    if (!validEntry(key, f)) throw new Error(`That saves file is damaged (${key}).`);
  }
  for (const value of Object.values(settings)) if (typeof value !== "string") throw new Error("That saves file is damaged (a setting).");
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
export function backupGames(b: Backup): string[] {
  const ids = new Set<string>();
  for (const key of Object.keys(b.files)) if (!key.startsWith("log/")) ids.add(key.split("/")[1]);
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
 * anything the backup does not hold is left as it was. Returns what was written and what failed.
 */
export async function restoreBackup(
  store: KeyStore,
  b: Backup,
  setSetting: (key: string, value: string) => void,
): Promise<{ files: number; settings: number; failed: string[] }> {
  let files = 0;
  let settings = 0;
  const failed = Object.entries(b.files)
    .filter(([key, f]) => !validEntry(key, f))
    .map(([key]) => key);
  if (failed.length) return { files, settings, failed };
  for (const [key, f] of Object.entries(b.files)) {
    try {
      const savedAt = typeof f.savedAt === "number" && Number.isFinite(f.savedAt) && f.savedAt > 0 ? Math.round(f.savedAt) : undefined;
      await store.set(key, fromBase64(f.data), savedAt);
      files++;
    } catch {
      failed.push(key);
    }
  }
  for (const [key, value] of Object.entries(b.settings)) {
    try {
      setSetting(key, value);
      settings++;
    } catch {
      failed.push(`setting ${key}`);
    }
  }
  return { files, settings, failed };
}
