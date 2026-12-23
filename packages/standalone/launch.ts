// Frontend launches keep the ROM in memory and use the same save keys as the game list.

import { baseName } from "../archive/index.ts";
import { chooseRom } from "../archive/choose.ts";
import type { Judged } from "../archive/choose.ts";
import { cartridgeImage } from "../games/romfile.ts";
import { identifyPicked, unpackAll } from "./library.ts";
import type { Picked, StoredGame } from "./library.ts";
import type { KeyStore } from "./routes.ts";

/** Origin-relative endpoints served by Android's AssetClient for a staged launch intent (LaunchRom.java). */
export const LAUNCH_META_PATH = "/__launch/meta";
export const LAUNCH_ROM_PATH = "/__launch/rom";

export interface LaunchFile {
  name: string;
  bytes: Uint8Array;
}

export type LaunchFetch = { ok: true; name: string; bytes: Uint8Array } | { ok: false; name: string; reason: string };

export type LaunchPrepared =
  | { ok: true; game: StoredGame; romKey: string; rom: Uint8Array; name: string }
  | { ok: false; name: string; reason: string };

/** Reads the `?launch=<token>` parameter from a URL search string, or null when absent. */
export function launchToken(search: string): string | null {
  const raw = new URLSearchParams(search).get("launch")?.trim() ?? "";
  return raw ? raw : null;
}

/**
 * Fetches a staged launch file from the host's own origin (Android AssetClient, or any host
 * serving the same two paths). Never reads content:// or file:// directly from the page.
 */
export async function fetchLaunch(token: string, fetchFn: typeof fetch = globalThis.fetch, canKeepSaves = true): Promise<LaunchFetch> {
  if (!canKeepSaves) return { ok: false, name: "", reason: "Save storage could not be opened. Check storage and try again." };
  const q = encodeURIComponent(token);
  let metaRes: Response;
  try {
    metaRes = await fetchFn(`${LAUNCH_META_PATH}?id=${q}`);
  } catch {
    return { ok: false, name: "", reason: "Could not read the launched game." };
  }
  if (!metaRes.ok) {
    return { ok: false, name: "", reason: "Could not read the launched game." };
  }
  let meta: { ok?: unknown; name?: unknown; error?: unknown };
  try {
    meta = (await metaRes.json()) as { ok?: unknown; name?: unknown; error?: unknown };
  } catch {
    return { ok: false, name: "", reason: "Could not read the launched game." };
  }
  const name = typeof meta.name === "string" ? meta.name : "";
  if (meta.ok !== true) {
    const reason = typeof meta.error === "string" && meta.error.trim() ? meta.error.trim() : "Could not open that game file.";
    return { ok: false, name, reason };
  }
  let romRes: Response;
  try {
    romRes = await fetchFn(`${LAUNCH_ROM_PATH}?id=${q}`);
  } catch {
    return { ok: false, name, reason: "Could not read that game file." };
  }
  if (!romRes.ok) {
    return { ok: false, name, reason: "Could not read that game file." };
  }
  return { ok: true, name, bytes: new Uint8Array(await romRes.arrayBuffer()) };
}

/**
 * Unpacks (if archived), deinterleaves (if SMD) and identifies one externally launched file.
 * Returns the game record and plain cartridge image to run, or a short refusal reason.
 */
export async function prepareLaunch(file: LaunchFile): Promise<LaunchPrepared> {
  const looked = await unpackAll(file);
  if ("reason" in looked) return { ok: false, name: file.name, reason: looked.reason };
  if (looked.roms.length === 1) {
    const f = looked.roms[0];
    const picked = identifyPicked(f.bytes, baseName(f.file));
    if (!picked.ok) return { ok: false, name: file.name, reason: picked.reason };
    return { ok: true, game: picked.game, romKey: picked.copy.rom, rom: cartridgeImage(f.bytes), name: file.name };
  }
  // Multi-ROM archive: take the clearly best Mega Drive copy if there is one; refuse ambiguous
  // archives (such as one holding several different games) rather than opening the picker.
  const seen = looked.roms.map((r) => ({ r, p: identifyPicked(r.bytes, baseName(r.file)) }));
  const usable = seen.filter((x) => x.p.ok) as { r: (typeof seen)[number]["r"]; p: Extract<Picked, { ok: true }> }[];
  if (!usable.length) {
    return { ok: false, name: file.name, reason: `None of the ${seen.length} files inside this archive is a Mega Drive ROM.` };
  }
  const judged: Judged[] = usable.map(({ r, p }) => ({
    name: r.file,
    game: p.game.id,
    rank: p.copy.rank,
    plain: !!p.game.plain,
    sum: p.copy.sum,
  }));
  const choice = chooseRom(judged);
  if (choice.kind === "take") {
    const picked = usable[choice.take];
    return {
      ok: true,
      game: picked.p.game,
      romKey: picked.p.copy.rom,
      rom: cartridgeImage(picked.r.bytes),
      name: file.name,
    };
  }
  if (choice.kind === "ask" && choice.why === "games") {
    return { ok: false, name: file.name, reason: "This archive holds several different games. Extract one game to launch it directly." };
  }
  return { ok: false, name: file.name, reason: "This archive holds several ROMs, and none is clearly the one to start." };
}

/**
 * Wraps `store` so `romKey` is answered from memory while saves, companion records and logs still
 * read and write `store`. Nothing is written to `game/` or `rom/` in `store`.
 */
export function withLaunchedRom(store: KeyStore, romKey: string, bytes: Uint8Array): KeyStore {
  const entry = { bytes, savedAt: Date.now() };
  return {
    get: async (key) => (key === romKey ? entry : store.get(key)),
    set: (key, value, savedAt) => store.set(key, value, savedAt),
    delete: (key) => store.delete(key),
    keys: (prefix) => store.keys(prefix),
  };
}

/** Short title and sentence shown when a launched file cannot be played. */
export function launchErrorMessage(name: string, reason: string): { title: string; body: string } {
  const cleanReason = reason.trim() || "This file cannot be played by MD Companion.";
  const sentence = /[.!?]$/.test(cleanReason) ? cleanReason : `${cleanReason}.`;
  return {
    title: "Can't play this file",
    body: name.trim() ? `${name.trim()}: ${sentence}` : sentence,
  };
}
