// Kept files written whole or not at all, and the JSON reply every host gives (Node only).
//
// A host keeps what the player has seen (an explored map, a run log, settings) in the game's
// companion folder, and reads it back at the next start. Written straight over the old file, a
// stop mid-write (the app closed or killed, the power gone) leaves it half-written, and the next
// start throws it away as unreadable: hours of explored map lost without a word. So the new bytes
// go to a `.tmp` file of this process's own, reach the disk (fsync), and a rename puts them in the old file's place in one
// step. A stop before the rename leaves the old file as it was.

import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { dirname } from "node:path";

/** Writes `data` to `file`, making its folder. False when it could not (no folder given, no room): the caller keeps the record in memory. */
export function keepFile(file: string, data: string | Uint8Array): boolean {
  if (dirname(file) === ".") return false; // no data folder given (""): nothing is kept
  const tmp = `${file}.${process.pid}.tmp`; // its own per process: two servers on one folder never share one
  try {
    mkdirSync(dirname(file), { recursive: true });
    const fd = openSync(tmp, "w");
    try {
      writeFileSync(fd, data); // writes it all, where one writeSync may write only part
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, file);
    return true;
  } catch {
    try {
      unlinkSync(tmp); // a part-written .tmp would keep a full disk full
    } catch {
      // none was made
    }
    return false;
  }
}

/**
 * A kept record: null when there is none yet. One that exists but cannot be read (locked, cut short,
 * not JSON) is never written over this session (`writable` false), as the player's saves are not.
 */
export function readKept(path: string): { value: unknown; writable: boolean } {
  if (!existsSync(path)) return { value: null, writable: true };
  try {
    return { value: JSON.parse(readFileSync(path, "utf8")), writable: true };
  } catch (e) {
    console.warn(`${path} could not be read (${(e as Error).message}); it is left as it is and not written this session`);
    return { value: null, writable: false };
  }
}

/** Answers a request with `value` as JSON, never cached. */
export function sendJson(res: ServerResponse, value: unknown): void {
  res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}

/**
 * One kept record of a game's companion in `file`, for a host: what it held (null when none, or
 * when it cannot be read) and a `keep` that writes it whole or not at all. A file that could not
 * be read is never written over this session.
 */
export function openKeptFile(file: string): { kept: unknown; keep(value: unknown): void } {
  const read = readKept(file);
  return {
    kept: read.value,
    keep(value) {
      if (read.writable) keepFile(file, JSON.stringify(value));
    },
  };
}
