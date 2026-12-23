// Direct ROM launch from a command-line path (LaunchBox, Playnite, ES-DE, or a terminal):
// argument picking, bounded one-shot file staging in memory, and /__launch/meta + /__launch/rom
// responses on the app:// origin. No Electron here: tests call these directly.
import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { basename, isAbsolute, resolve } from "node:path";
import { APP_ORIGIN, CONTENT_SECURITY_POLICY } from "./guard.ts";

/** Origin-relative endpoints shared with the standalone page (packages/standalone/launch.ts). */
export const LAUNCH_META_PATH = "/__launch/meta";
export const LAUNCH_ROM_PATH = "/__launch/rom";

/** Raw Mega Drive cartridges are at most 8 MiB; 32 MiB, the ROM folder's own cap (ROM_BYTES_MAX), also covers an archive of every version of a game while refusing huge disc images. */
export const LAUNCH_MAX_BYTES = 32 << 20;

export interface PickLaunchOptions {
  /** True when Electron runs unpackaged (e.g. `electron main.js`), so the first non-switch arg is the entry script. */
  defaultApp?: boolean;
  /** Working directory to resolve relative paths against (e.g. a second instance's working directory). */
  cwd?: string;
  /** File-existence check override for tests. */
  isFile?: (path: string) => boolean;
}

export interface StagedLaunch {
  id: string;
  name: string;
  bytes: Uint8Array<ArrayBuffer> | null;
  error: string | null;
}

function defaultIsFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Picks the ROM file argument from `argv`, ignoring `argv[0]`, the app entry script in unpackaged
 * runs, and `--` switches. Prefers the first argument that is an existing file; if none exists,
 * returns the first positional argument so a missing or unreadable path gets the error page
 * instead of falling back to the game list. Returns null when no file argument was passed.
 */
export function pickLaunchArg(argv: readonly string[], options: PickLaunchOptions = {}): string | null {
  const cwd = options.cwd ?? process.cwd();
  const isFile = options.isFile ?? defaultIsFile;
  let skipEntry = Boolean(options.defaultApp);
  let literal = false;
  const candidates: string[] = [];
  for (let i = 1; i < argv.length; i++) {
    const raw = argv[i];
    if (!raw) continue;
    if (!literal) {
      if (raw === "--") {
        literal = true;
        continue;
      }
      if (raw.startsWith("--")) continue;
    }
    if (skipEntry) {
      skipEntry = false;
      continue;
    }
    if (raw.trim().length === 0) continue;
    candidates.push(raw);
  }
  if (candidates.length === 0) return null;
  const resolved = candidates.map((arg) => (isAbsolute(arg) ? arg : resolve(cwd, arg)));
  const existing = resolved.find((path) => isFile(path));
  return existing ?? resolved[0];
}

function cleanName(filePath: string): string {
  const trimmed = basename(filePath).trim();
  return trimmed.length > 256 ? trimmed.slice(0, 256) : trimmed;
}

function readBounded(filePath: string, maxBytes: number): { bytes: Uint8Array<ArrayBuffer>; error: null } | { bytes: null; error: string } {
  try {
    const pre = statSync(filePath);
    if (!pre.isFile()) return { bytes: null, error: "That is not a game file." };
    if (pre.size > maxBytes) return { bytes: null, error: "This file is too large to be a Mega Drive ROM." };
    if (pre.size === 0) return { bytes: null, error: "This file is empty." };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT" || code === "ENOTDIR") return { bytes: null, error: "That game file could not be found." };
    return { bytes: null, error: "Could not read that game file." };
  }
  let fd: number;
  try {
    fd = openSync(filePath, "r");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT" || code === "ENOTDIR") return { bytes: null, error: "That game file could not be found." };
    if (code === "EISDIR") return { bytes: null, error: "That is not a game file." };
    return { bytes: null, error: "Could not read that game file." };
  }
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) return { bytes: null, error: "That is not a game file." };
    if (info.size > maxBytes) return { bytes: null, error: "This file is too large to be a Mega Drive ROM." };
    const chunks: Uint8Array[] = [];
    const scratch = new Uint8Array(Math.min(65536, maxBytes + 1));
    let total = 0;
    for (;;) {
      const n = readSync(fd, scratch, 0, scratch.length, null);
      if (n === 0) break;
      total += n;
      if (total > maxBytes) return { bytes: null, error: "This file is too large to be a Mega Drive ROM." };
      chunks.push(scratch.slice(0, n));
    }
    if (total === 0) return { bytes: null, error: "This file is empty." };
    const out = new Uint8Array(new ArrayBuffer(total));
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return { bytes: out, error: null };
  } catch {
    return { bytes: null, error: "Could not read that game file." };
  } finally {
    closeSync(fd);
  }
}

/** Holds the most recently launched file in memory without remembering its path or modifying the ROM folder. */
export class LaunchStaging {
  private nextId = 0;
  private current: StagedLaunch | null = null;

  /** Reads `filePath` once (capped at `maxBytes`) and stages its bytes or a short refusal message. */
  stageFile(filePath: string, maxBytes = LAUNCH_MAX_BYTES): StagedLaunch {
    const name = cleanName(filePath);
    const read = readBounded(filePath, maxBytes);
    const entry: StagedLaunch = {
      id: String(++this.nextId),
      name,
      bytes: read.bytes,
      error: read.error,
    };
    this.current = entry;
    return entry;
  }

  /** Returns the staged launch matching `rawId`, or null when missing or superseded by a newer launch. */
  get(rawId: string | null): StagedLaunch | null {
    if (!rawId || !this.current) return null;
    return rawId === this.current.id ? this.current : null;
  }

  url(id: string): string {
    return `${APP_ORIGIN}/?launch=${encodeURIComponent(id)}`;
  }
}

function launchHeaders(contentType: string): Record<string, string> {
  return {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Content-Type-Options": "nosniff",
  };
}

/**
 * Answers `/__launch/meta` and `/__launch/rom` on the app origin from `staging`.
 * Returns null for any other request so the caller can continue serving static files.
 */
export function serveLaunch(request: Request, staging: LaunchStaging): Response | null {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  if (!request.url.startsWith(APP_ORIGIN + "/")) return null;
  if (url.pathname !== LAUNCH_META_PATH && url.pathname !== LAUNCH_ROM_PATH) return null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("method not allowed", {
      status: 405,
      headers: launchHeaders("text/plain; charset=utf-8"),
    });
  }
  const entry = staging.get(url.searchParams.get("id"));
  if (url.pathname === LAUNCH_META_PATH) {
    const payload = !entry
      ? { ok: false, name: "", error: "That game file is no longer available. Start it again from your frontend." }
      : entry.error !== null
        ? { ok: false, name: entry.name, error: entry.error }
        : { ok: true, name: entry.name };
    const body = request.method === "HEAD" ? null : JSON.stringify(payload);
    return new Response(body, { status: 200, headers: launchHeaders("application/json; charset=utf-8") });
  }
  if (!entry || entry.bytes === null) {
    return new Response("not found", {
      status: 404,
      headers: launchHeaders("text/plain; charset=utf-8"),
    });
  }
  const body = request.method === "HEAD" ? null : entry.bytes;
  return new Response(body, { status: 200, headers: launchHeaders("application/octet-stream") });
}
