// Writes a folder as a .tar.gz whose files carry Linux permissions. Windows keeps no "may run" bit,
// so a Linux build packed there and copied as it is would not start; the archive marks the programs
// as runnable, and the Deck's own file manager unpacks it with that mark kept.
import { createReadStream, createWriteStream, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";

/** The files of an Electron Linux build that are started as programs: they get mode 755. */
export const RUNNABLE = new Set(["MDCompanion", "chrome-sandbox", "chrome_crashpad_handler"]);

/** One 512-byte ustar header. `name` uses forward slashes; a folder's ends with one. */
export function tarHeader(name: string, size: number, mode: number, mtime: number, folder: boolean): Buffer {
  const h = Buffer.alloc(512);
  let path = name;
  let prefix = "";
  if (Buffer.byteLength(path) > 100) {
    // ustar keeps a long name as a prefix folder (up to 155 bytes) and the rest (up to 100).
    let at = -1;
    for (let i = name.indexOf("/"); i > 0 && i < name.length - 1; i = name.indexOf("/", i + 1)) {
      if (Buffer.byteLength(name.slice(0, i)) <= 155 && Buffer.byteLength(name.slice(i + 1)) <= 100) {
        at = i;
        break;
      }
    }
    if (at < 0) throw new Error(`name too long for a tar header: ${name}`);
    prefix = name.slice(0, at);
    path = name.slice(at + 1);
  }
  const octal = (value: number, width: number) => value.toString(8).padStart(width - 1, "0") + "\0";
  h.write(path, 0, 100, "utf8");
  h.write(octal(mode, 8), 100, "ascii");
  h.write(octal(0, 8), 108, "ascii");
  h.write(octal(0, 8), 116, "ascii");
  h.write(octal(size, 12), 124, "ascii");
  h.write(octal(Math.floor(mtime), 12), 136, "ascii");
  h.write("        ", 148, "ascii");
  h.write(folder ? "5" : "0", 156, "ascii");
  h.write("ustar\0", 257, "ascii");
  h.write("00", 263, "ascii");
  h.write(prefix, 345, 155, "utf8");
  let sum = 0;
  for (const byte of h) sum += byte;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "ascii");
  return h;
}

function* entries(root: string, dir: string): Generator<{ path: string; name: string; folder: boolean }> {
  for (const item of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = join(dir, item.name);
    const name = relative(root, path).split("\\").join("/");
    if (item.isDirectory()) {
      yield { path, name: `${name}/`, folder: true };
      yield* entries(root, path);
    } else if (item.isFile()) yield { path, name, folder: false };
  }
}

async function* tarStream(folder: string, top: string): AsyncGenerator<Buffer> {
  yield tarHeader(`${top}/`, 0, 0o755, statSync(folder).mtimeMs / 1000, true);
  for (const entry of entries(folder, folder)) {
    const info = statSync(entry.path);
    const name = `${top}/${entry.name}`;
    if (entry.folder) {
      yield tarHeader(name, 0, 0o755, info.mtimeMs / 1000, true);
      continue;
    }
    const base = entry.name.slice(entry.name.lastIndexOf("/") + 1);
    yield tarHeader(name, info.size, RUNNABLE.has(base) ? 0o755 : 0o644, info.mtimeMs / 1000, false);
    for await (const chunk of createReadStream(entry.path)) yield chunk as Buffer;
    if (info.size % 512) yield Buffer.alloc(512 - (info.size % 512));
  }
  yield Buffer.alloc(1024);
}

/** Writes `folder` into `out` (.tar.gz), its files under one top folder named `top`. */
export async function writeTarball(folder: string, top: string, out: string): Promise<void> {
  await pipeline(Readable.from(tarStream(folder, top)), createGzip(), createWriteStream(out));
}
