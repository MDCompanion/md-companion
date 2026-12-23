// A saves folder on Android, laid out as the PC program's Saves folder (`save/<game>/...`,
// `companion/<game>/...`, `records.json`), so a sync app (Syncthing and the like) can keep the two
// devices in step with no server. Off until the player picks a folder on the Saves page.
//
// With it on, every save written to the app's own store is also written to the folder (mirrorStore),
// and when a page starts or the app comes back to the front the two are put in step (syncFolder):
// whichever copy of a file was saved later wins, nothing is ever deleted from the folder, and time
// played keeps the larger total per game. The app's store stays the one the games read; the folder
// is a copy that other devices can see. Plain: tested in Node (test/savesfolder.test.ts).

import { validSave, keptKey, toBase64 } from "./backup.ts";
import type { KeyStore } from "./routes.ts";
import { mergePlayed, PLAYED_KEY } from "./timeplayed.ts";

/** The PC program's file of records (time played) at the top of its Saves folder. */
export const RECORDS_KEY = "records.json";
/** What the store remembers of the folder: each file's time when its bytes were last known equal to ours. */
export const SEEN_KEY = "meta/saves-folder-seen";
/** File times on some cards are kept to 2 seconds: a copy this close to ours is compared by its bytes. */
const CLOSE_MS = 2000;

export interface FolderFile {
  key: string;
  /** The file's time, in ms since 1970; 0 when the folder does not say. */
  savedAt: number;
}

/** The folder, as the app reaches it (the Android bridge) or a test fakes it. */
export interface SavesFolder {
  /** Every file under `save/` and `companion/`, and `records.json` when there is one. */
  list(): Promise<FolderFile[]>;
  read(key: string): Promise<Uint8Array | null>;
  /** Writes by a temporary name and a rename, so a sync app never copies half a file. */
  write(key: string, bytes: Uint8Array): Promise<void>;
}

/** Where time played is kept on this device (localStorage), read and written as text. */
export interface PlayedRecords {
  read(): string | null;
  write(text: string): void;
}

/** A key that goes in the folder: a game's save or companion record, by the same checks as an import. */
export function folderKey(key: string): boolean {
  return (key.startsWith("save/") || key.startsWith("companion/")) && keptKey(key);
}

/** The store itself when there is no folder, so a player who never turns it on sees no change. */
export function withSavesFolder(store: KeyStore, folder: SavesFolder | null): KeyStore {
  return folder ? mirrorStore(store, folder) : store;
}

/** The store, with every save also written to the folder. A folder that fails never fails the save. */
export function mirrorStore(store: KeyStore, folder: SavesFolder): KeyStore {
  return {
    get: (key) => store.get(key),
    keys: (prefix) => store.keys(prefix),
    // Only the app's own copy: nothing is ever deleted from the folder.
    delete: (key) => store.delete(key),
    async set(key, bytes, savedAt) {
      await store.set(key, bytes, savedAt);
      if (!folderKey(key)) return;
      try {
        await folder.write(key, bytes);
      } catch {
        // the folder is gone or full: the save is kept here, and the next sync sends it again
      }
    },
  };
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

async function readSeen(store: KeyStore): Promise<Record<string, string>> {
  try {
    const e = await store.get(SEEN_KEY);
    const v = e ? JSON.parse(new TextDecoder().decode(e.bytes)) : {};
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

/** Forgets what was known of the folder: the next sync compares every file (a newly picked folder). */
export async function forgetSeen(store: KeyStore): Promise<void> {
  await store.delete(SEEN_KEY);
}

/** records.json as the PC program writes it: the record keys as text, sorted, two-space JSON. */
export function recordsText(played: string): string {
  return `${JSON.stringify({ [PLAYED_KEY]: played }, null, 2)}\n`;
}

/** The folder is accessible and healthy files have synced. */
export class SkippedSaves extends Error {}

export interface SyncResult {
  /** Keys taken in from the folder. */
  taken: string[];
  /** Keys written to the folder. */
  sent: string[];
}

/**
 * Puts the store and the folder in step: a file saved later on one side is copied to the other;
 * a file only on one side is copied too; nothing is deleted. `skip` leaves out keys (the game
 * running now, which already holds its saves). Time played takes the larger total for each game.
 */
export async function syncFolder(
  store: KeyStore,
  folder: SavesFolder,
  played: PlayedRecords | null,
  skip: (key: string) => boolean = () => false,
): Promise<SyncResult> {
  const taken: string[] = [];
  const sent: string[] = [];
  const listed = await folder.list();
  const seen = await readSeen(store);
  let changed = false;
  const mark = (key: string, at?: number, local?: number) => {
    const stamp = at && local ? `${at}:${local}` : undefined;
    if (seen[key] === stamp) return;
    if (stamp === undefined) delete seen[key];
    else seen[key] = stamp;
    changed = true;
  };
  const inFolder = new Set<string>();
  let unreadable = false;
  let records: FolderFile | null = null;
  for (const f of listed) {
    if (f.key === RECORDS_KEY) records = f;
    if (!folderKey(f.key) || skip(f.key)) continue;
    inFolder.add(f.key);
    const at = Number.isFinite(f.savedAt) && f.savedAt > 0 ? Math.round(f.savedAt) : 0;
    const have = await store.get(f.key);
    const last = seen[f.key];
    if (at > 0 && have && last === `${at}:${have.savedAt}`) continue;
    // A restored backup can be older than the unchanged folder copy. Retry the mirror in that case.
    const folderUnchanged = at > 0 && typeof last === "string" && last.startsWith(`${at}:`);
    const folderNewer = !have || (!folderUnchanged && at > have.savedAt);
    if (folderNewer || have.savedAt - at <= CLOSE_MS) {
      const bytes = await folder.read(f.key).catch(() => null);
      if (!bytes || !validSave(f.key, bytes)) {
        unreadable = true;
        continue;
      }
      if (have && same(bytes, have.bytes)) {
        mark(f.key, at, have.savedAt);
        continue;
      }
      if (folderNewer) {
        await store.set(f.key, bytes, at || undefined);
        taken.push(f.key);
        mark(f.key, at, at);
        continue;
      }
    }
    // Ours was saved later: the folder gets it. Its new time is learnt at the next sync.
    if (!have || !validSave(f.key, have.bytes)) {
      unreadable = true;
      continue;
    }
    await folder.write(f.key, have.bytes);
    sent.push(f.key);
    // A queued Android write is not proof the folder accepted the bytes. Keep the last verified pair.
  }
  for (const prefix of ["save/", "companion/"]) {
    for (const key of await store.keys(prefix)) {
      if (inFolder.has(key) || !folderKey(key) || skip(key)) continue;
      const have = await store.get(key);
      if (!have || !validSave(key, have.bytes)) {
        unreadable = true;
        continue;
      }
      await folder.write(key, have.bytes);
      sent.push(key);
      mark(key, undefined);
    }
  }
  if (played) await syncPlayed(folder, played, records);
  if (changed) await store.set(SEEN_KEY, new TextEncoder().encode(JSON.stringify(seen)));
  if (unreadable) throw new SkippedSaves("Unreadable saves were skipped. Other saves can still sync.");
  return { taken, sent };
}

/** Time played both ways: the larger total for each game here, and records.json when it differs. */
async function syncPlayed(folder: SavesFolder, played: PlayedRecords, records: FolderFile | null): Promise<void> {
  let theirs: string | null = null;
  if (records) {
    try {
      const bytes = await folder.read(RECORDS_KEY);
      const v = bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>) : null;
      if (v && typeof v[PLAYED_KEY] === "string") theirs = v[PLAYED_KEY] as string;
    } catch {
      return;
    }
    if (theirs === null) return;
  }
  const mine = played.read();
  const merged = theirs === null ? mergePlayed(mine, "{}") : mergePlayed(mine, theirs);
  if (merged !== (mine ?? "{}") && merged !== "{}") played.write(merged);
  if (merged !== "{}" && (theirs === null || mergePlayed(theirs, "{}") !== merged))
    await folder.write(RECORDS_KEY, new TextEncoder().encode(recordsText(merged)));
}

/** What the Android app's bridge offers for the folder (MainActivity.Bridge). */
export interface FolderBridge {
  /** The picked folder's name, or "" when none is picked (or its permission was taken back). */
  savesFolderName(): string;
  /** Opens Android's folder picker; the page hears back through `megadriveSavesFolder`. */
  pickSavesFolder(): void;
  /** Stops using the folder; its files stay where they are. */
  forgetSavesFolder(): void;
  /** Queues a write (base64 bytes); false when the key or the bytes are refused. */
  savesWrite(key: string, base64: string): boolean;
}

/** The app's folder bridge on this page, or null outside the Android app (or in an app built before it). */
export function folderBridge(scope: object = globalThis): FolderBridge | null {
  const app = (scope as Record<string, unknown>).megadriveApp as Partial<FolderBridge> | undefined;
  if (!app || typeof app.savesFolderName !== "function" || typeof app.savesWrite !== "function") return null;
  if (typeof app.pickSavesFolder !== "function" || typeof app.forgetSavesFolder !== "function") return null;
  return app as FolderBridge;
}

/** The app's paths for reading the folder (AssetClient.java). */
export const LIST_PATH = "/__saves/list";
export const FILE_PATH = "/__saves/file";

/** The folder through the bridge: reads by the app's own paths, writes by the bridge. */
export function bridgeFolder(bridge: FolderBridge, get: typeof fetch = fetch): SavesFolder {
  return {
    async list() {
      const res = await get(LIST_PATH, { cache: "no-store" });
      if (!res.ok) throw new Error("the saves folder could not be read");
      const v = (await res.json()) as unknown;
      if (!Array.isArray(v)) return [];
      return v.filter((f): f is FolderFile => !!f && typeof f.key === "string" && typeof f.savedAt === "number");
    },
    async read(key) {
      const res = await get(`${FILE_PATH}?key=${encodeURIComponent(key)}`, { cache: "no-store" });
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    },
    async write(key, bytes) {
      if (!bridge.savesWrite(key, toBase64(bytes))) throw new Error("the saves folder refused the file");
    },
  };
}

/** The folder when the player has turned it on in this app; null otherwise (and everywhere but Android). */
export function savesFolderOn(scope: object = globalThis): SavesFolder | null {
  const bridge = folderBridge(scope);
  try {
    return bridge && bridge.savesFolderName() ? bridgeFolder(bridge) : null;
  } catch {
    return null;
  }
}

/** Time played in this page's localStorage. */
export function localPlayed(): PlayedRecords {
  return {
    read: () => {
      try {
        return localStorage.getItem(PLAYED_KEY);
      } catch {
        return null;
      }
    },
    write: (text) => {
      try {
        localStorage.setItem(PLAYED_KEY, text);
      } catch {
        // storage refused: the totals stay as they were
      }
    },
  };
}

/** The keys of one game: left out of a sync while it runs (it already holds its saves). */
export function gameKeys(id: string): (key: string) => boolean {
  return (key) => key.startsWith(`save/${id}/`) || key.startsWith(`companion/${id}/`);
}
