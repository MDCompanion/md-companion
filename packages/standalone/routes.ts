// The player's server routes, answered inside the page, for a player with no server (the Android
// and PC programs). Plain logic: no browser and no Node here, so it runs in both and is
// tested in Node against the server's own routes (test/standalone.test.ts).
//
// The page (packages/player/player.ts) asks the server for the ROM and for its saves by URL. Here
// the same URLs are answered from a key store: IndexedDB in the browser (idb.ts), which on Android
// lives in the app's own storage; a Map in the tests. Every answer has the status, type and body
// the server would give, so player.ts runs unchanged.
//
// Keys: "rom/<game id>" (the ROM the player picked; another kept copy of the same game has a key
// of its own, library.ts) and "save/<game id>/<file>" with the file names the server uses in its
// save folder (state0.bin, thumb0.png, auto0.bin, battery.bin...). Saves belong to the game, not
// to the copy, as on the PC (one save folder per game).

import { AUTOSAVE_FILES, SAVE_LIMITS, SMALL_SAVE_FILES, nextAutoFile, viewFile } from "../player/autosave.ts";
import { decodeState } from "../machine/src/state.ts";
import type { AutoInfo } from "../player/autosave.ts";
import { SAVE_FILE, SLOT_COUNT } from "../player/states.ts";
import type { HookEvent } from "../companion-kit/src/memory/source.ts";
import type { PanelStore } from "../companion-kit/src/pagepanels.ts";
import {
  LOG_BODY_MAX,
  checkLines,
  chunkedAppend,
  chunkedList,
  chunkedRead,
  isLogRoute,
  logTarget,
} from "../companion-kit/src/logroutes.ts";

export interface Entry {
  bytes: Uint8Array;
  /** When it was written, in milliseconds since 1970 (the server reports a file's time). */
  savedAt: number;
}

/** Where the bytes live. All calls may be slow (IndexedDB), so all return promises. */
export interface KeyStore {
  get(key: string): Promise<Entry | null>;
  /** `savedAt` only when restoring a file from elsewhere (backup.ts); otherwise now. */
  set(key: string, bytes: Uint8Array, savedAt?: number): Promise<void>;
  delete(key: string): Promise<void>;
  /** Every key that starts with `prefix`. */
  keys(prefix: string): Promise<string[]>;
  /**
   * Only on a store that reads a ROM from the player's own file when it is asked for (the PC
   * program): whether `key` can be read, answered without reading it.
   */
  has?(key: string): Promise<boolean>;
}

/** A key store in memory: for tests, and as the fallback when the browser has no IndexedDB. */
export class MemoryStore implements KeyStore {
  private map = new Map<string, Entry>();
  /** The clock, replaceable in tests. */
  now: () => number = () => Date.now();
  async get(key: string): Promise<Entry | null> {
    return this.map.get(key) ?? null;
  }
  async set(key: string, bytes: Uint8Array, savedAt?: number): Promise<void> {
    this.map.set(key, { bytes: bytes.slice(), savedAt: savedAt ?? this.now() });
  }
  async delete(key: string): Promise<void> {
    this.map.delete(key);
  }
  async keys(prefix: string): Promise<string[]> {
    return [...this.map.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
}

export interface Request {
  method: string;
  /** The path, without the query ("/save/state3"). */
  path: string;
  /** The query, as URLSearchParams would read it. */
  query: URLSearchParams;
  body: Uint8Array | null;
}

export interface Answer {
  status: number;
  type: string;
  /** null for "204 No Content" and other empty answers. */
  body: Uint8Array | null;
}

const text = (s: string) => new TextEncoder().encode(s);
const plain = (status: number, s: string): Answer => ({ status, type: "text/plain", body: text(s) });
const json = (v: unknown): Answer => ({ status: 200, type: "application/json", body: text(JSON.stringify(v)) });
const bytes = (type: string, b: Uint8Array): Answer => ({ status: 200, type, body: b });
const NOTHING: Answer = { status: 204, type: "", body: null };

/** How much of the page's log is kept (the newest part); the server keeps a file per day instead. */
export const LOG_KEEP = 512 << 10;

/** The paths this file answers; anything else goes to the network. */
export function isRoute(path: string): boolean {
  return (
    path === "/rom" ||
    path === "/log" ||
    path === "/favicon.ico" ||
    path.startsWith("/save/") ||
    path.startsWith("/native/") ||
    path.startsWith("/dev-state/") ||
    isLogRoute(path)
  );
}

/** Where the player's companion feed goes when the game has panels fed inside the page (pagehost.ts). */
export type PanelFeed = (frame: number, ram: Uint8Array | null, events: HookEvent[]) => void;

/** The events of a delivery, as the Node host's channel takes them (anything else is left out). */
function hookEvents(v: unknown): HookEvent[] {
  if (!Array.isArray(v)) return [];
  return v.filter(
    (e): e is HookEvent =>
      !!e &&
      typeof e === "object" &&
      typeof e.frame === "number" &&
      typeof e.kind === "string" &&
      !!e.fields &&
      typeof e.fields === "object" &&
      e.data instanceof Uint8Array,
  );
}

/**
 * A game's companion storage (PanelStore) in the key store: keys under "companion/<game id>/",
 * beside the game's saves ("save/<game id>/"), so they stay with the game whichever copy is played.
 */
export function companionStore(store: KeyStore, gameId: string): PanelStore {
  const prefix = `companion/${gameId}/`;
  return {
    get: async (key) => (await store.get(prefix + key))?.bytes ?? null,
    set: (key, bytes) => store.set(prefix + key, bytes),
    keys: async (start) => (await store.keys(prefix + start)).map((k) => k.slice(prefix.length)),
  };
}

/** `store`, with `failed` called the first time a write to it is refused (the write still fails for its caller). */
export function tellingStore(store: PanelStore, failed: () => void): PanelStore {
  let told = false;
  return {
    unreadable: failed,
    get: (key) => store.get(key),
    keys: (prefix) => store.keys(prefix),
    async set(key, bytes) {
      try {
        await store.set(key, bytes);
      } catch (e) {
        if (!told) failed();
        told = true;
        throw e;
      }
    },
  };
}

/**
 * Answers one of the page's requests for one game, as packages/player/routes.ts does for the
 * server, or returns null when the path is not one of the server's. `romKey` is the copy played.
 * With `feed`, the page has a companion: /native/push hands each work-RAM snapshot to it.
 */
export async function answer(
  store: KeyStore,
  gameId: string,
  req: Request,
  romKey = `rom/${gameId}`,
  feed?: PanelFeed,
): Promise<Answer | null> {
  const path = req.path;
  if (!isRoute(path)) return null;
  const put = req.method === "PUT";
  const body = req.body ?? new Uint8Array(0);
  const save = (file: string) => `save/${gameId}/${file}`;
  const too = (limit: number) => body.length > limit;
  const stored = async (file: string, type: string): Promise<Answer> => {
    const e = await store.get(save(file));
    return e ? bytes(type, e.bytes) : NOTHING;
  };
  const listAutos = async (): Promise<AutoInfo[]> => {
    const out: AutoInfo[] = [];
    for (let auto = 0; auto < AUTOSAVE_FILES; auto++) {
      const e = await store.get(save(`auto${auto}.bin`));
      out.push({ auto, savedAt: e ? Math.round(e.savedAt) : null, thumb: !!e && !!(await store.get(save(`autothumb${auto}.png`))) });
    }
    return out;
  };

  if (path === "/favicon.ico") return NOTHING;
  if (path === "/rom") {
    const e = await store.get(romKey);
    return e ? bytes("application/octet-stream", e.bytes) : plain(404, "No ROM: choose your ROM file first");
  }
  // One page only (a program has one window), so there is no owner token to hand out. The
  // companion's receiving end is the page host when the game has panels for it (feed), and
  // otherwise there is none: the Node hosts are not part of this player.
  if (path === "/native/hello") return json({ companion: !!feed, owner: "" });
  if (path === "/native/push" && req.method === "POST" && feed) {
    let message: { frame?: unknown; ram?: unknown; events?: unknown };
    try {
      message = decodeState(body) as { frame?: unknown; ram?: unknown; events?: unknown };
    } catch {
      return plain(400, "not a snapshot");
    }
    feed(
      typeof message.frame === "number" ? message.frame : 0,
      message.ram instanceof Uint8Array ? message.ram : null,
      hookEvents(message.events),
    );
    // The Node hosts may ask for a picture of the screen; the page host never does.
    return json({ commands: [] });
  }
  if (path.startsWith("/native/")) return plain(404, "no companion here");
  // Developer-only states made by tools live on the PC, never on the device.
  if (path.startsWith("/dev-state/")) return plain(404, "no such state");
  if (path === "/log") {
    if (req.method !== "POST") return plain(404, "not found");
    const old = (await store.get("log"))?.bytes ?? new Uint8Array(0);
    const added = body.subarray(0, SAVE_LIMITS.log);
    const all = new Uint8Array(old.length + added.length);
    all.set(old);
    all.set(added, old.length);
    await store.set("log", all.length > LOG_KEEP ? all.slice(all.length - LOG_KEEP) : all);
    return plain(200, "ok");
  }
  // A companion's playthrough logs (companion-kit/src/logroutes.ts), in its storage beside the saves.
  if (path === "/companion/playthroughs") {
    if (req.method !== "GET") return plain(404, "not found");
    return json(await chunkedList(companionStore(store, gameId)));
  }
  if (path === "/companion/log") {
    if (req.method !== "GET" && req.method !== "POST") return plain(404, "not found");
    const target = logTarget(req.query);
    if ("error" in target) return plain(400, target.error);
    const kept = companionStore(store, gameId);
    if (req.method === "GET") {
      const text = await chunkedRead(kept, target.key);
      return text === null
        ? plain(404, "no such playthrough")
        : { status: 200, type: "application/x-ndjson", body: new TextEncoder().encode(text) };
    }
    if (too(LOG_BODY_MAX)) return plain(500, "too large");
    const now = Date.now();
    const checked = checkLines(body, now);
    if ("error" in checked) return plain(400, checked.error);
    await chunkedAppend(kept, target, checked.lines, now);
    return json({ added: checked.lines.length });
  }
  if (path === "/save/slots") {
    const slots = [];
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      const e = await store.get(save(`state${slot}.bin`));
      slots.push({ slot, savedAt: e ? Math.round(e.savedAt) : null, thumb: !!e && !!(await store.get(save(`thumb${slot}.png`))) });
    }
    return json(slots);
  }
  if (path === "/save/autos") return json(await listAutos());
  if (path === "/save/auto" && put) {
    if (too(SAVE_LIMITS.state)) return plain(500, "too large");
    const n = nextAutoFile((await listAutos()).map((a) => a.savedAt));
    await store.delete(save(`autothumb${n}.png`));
    await store.set(save(`auto${n}.bin`), body);
    return json({ auto: n });
  }
  const auto = /^\/save\/(auto|autothumb)([0-9])$/.exec(path);
  if (auto && Number(auto[2]) < AUTOSAVE_FILES) {
    const picture = auto[1] === "autothumb";
    const file = `${auto[1]}${auto[2]}.${picture ? "png" : "bin"}`;
    if (put && picture) {
      if (!(await store.get(save(`auto${auto[2]}.bin`)))) return plain(404, "no such autosave");
      if (too(SAVE_LIMITS.state)) return plain(500, "too large");
      await store.set(save(file), body);
      return plain(200, "saved");
    }
    if (put) return plain(405, "autosaves are written through /save/auto");
    return stored(file, picture ? "image/png" : "application/octet-stream");
  }
  let named: [string, number] | null | undefined = SMALL_SAVE_FILES[path];
  if (path === "/save/view") {
    named = viewFile(req.query.get("tag") ?? "");
    if (!named) return plain(400, "bad tag");
  }
  if (named) {
    if (put) {
      if (too(named[1])) return plain(500, "too large");
      await store.set(save(named[0]), body);
      return plain(200, "saved");
    }
    return stored(named[0], "application/json");
  }
  // The Exit state, in a file of its own (saves.ts): when it was saved, for the All states page.
  if (path === "/save/exitinfo") {
    const e = await store.get(save("exit.bin"));
    return json({ savedAt: e ? Math.round(e.savedAt) : null, thumb: !!e && !!(await store.get(save("exitthumb.png"))) });
  }
  const slot = SAVE_FILE.exec(path);
  if (slot) {
    const picture = slot[1].includes("thumb");
    const file = `${slot[1]}.${picture ? "png" : "bin"}`;
    if (put) {
      if (too(SAVE_LIMITS.state)) return plain(500, "too large");
      await store.set(save(file), body);
      return plain(200, "saved");
    }
    return stored(file, picture ? "image/png" : "application/octet-stream");
  }
  // A path under /save/ that the server does not know either: it answers "not found".
  return plain(404, "not found");
}
