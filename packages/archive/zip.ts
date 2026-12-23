// A small reader for ZIP files, written for this project from the public description of the
// format (PKWARE's APPNOTE.TXT): the end-of-central-directory record, its ZIP64 form, the central
// directory, the local headers, and the two methods nearly every ZIP uses, "stored" and "deflate".
// No library. Deflate itself is the platform's: the browser's
// DecompressionStream("deflate-raw") by default, or Node's zlib (node.ts) where waiting is not an
// option. Browser and Node alike.
//
// Only what a ROM in a ZIP needs: entries are read through the central directory (so a data
// descriptor after the data changes nothing), every entry's CRC-32 is checked, and an entry that
// claims more than MAX_ENTRY_BYTES is refused before anything is unpacked (a "zip bomb"
// guard). Encrypted entries and other methods are refused with a
// plain sentence naming the method.

import { ArchiveError } from "./types.ts";
import type { InflateRaw, InflateRawSync } from "./types.ts";

/** The largest entry unpacked: 64 MB. */
export const MAX_ENTRY_BYTES = 64 * 1024 * 1024;

export interface ZipListing {
  /** The name inside the archive, folders separated by "/" (a folder's own entry ends with "/"). */
  name: string;
  /** Its size once unpacked, as the archive says. */
  size: number;
  /** 0 stored, 8 deflate; anything else is refused when unpacked. */
  method: number;
  encrypted: boolean;
}

interface Entry extends ZipListing {
  packed: number;
  crc: number;
  local: number;
}

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const SIG_END64 = 0x06064b50;
const SIG_LOCATOR64 = 0x07064b50;

/** The other methods APPNOTE names, so a refusal can say which one it was. */
const METHOD_NAMES: Record<number, string> = {
  1: "Shrink",
  2: "Reduce",
  3: "Reduce",
  4: "Reduce",
  5: "Reduce",
  6: "Implode",
  9: "Deflate64",
  10: "PKWARE DCL Implode",
  12: "BZIP2",
  14: "LZMA",
  18: "IBM TERSE",
  19: "IBM LZ77",
  93: "Zstandard",
  94: "MP3",
  95: "XZ",
  96: "JPEG",
  97: "WavPack",
  98: "PPMd",
  99: "AES encryption",
};

export function methodName(method: number): string {
  return method === 0 ? "Stored" : method === 8 ? "Deflate" : (METHOD_NAMES[method] ?? `method ${method}`);
}

let crcTable: Uint32Array | null = null;

/** The CRC-32 of `bytes`, as ZIP stores it (reflected polynomial 0xEDB88320). */
export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Code page 437, bytes 0x80-0xFF: the names of entries without the UTF-8 flag (APPNOTE, appendix D). */
const CP437_HIGH =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";

function decodeName(bytes: Uint8Array, utf8: boolean): string {
  let name: string;
  if (utf8) name = new TextDecoder("utf-8").decode(bytes);
  else {
    name = "";
    for (const b of bytes) name += b < 0x80 ? String.fromCharCode(b) : CP437_HIGH[b - 0x80];
  }
  // Some tools write Windows separators; the format says "/".
  return name.replace(/\\/g, "/");
}

const cutShort = () => new ArchiveError("This ZIP file is incomplete or damaged (it may have been cut short while copying).");

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** A 64-bit little-endian size as a number, refused when too large to mean anything here. */
function u64(v: DataView, at: number): number {
  const lo = v.getUint32(at, true);
  const hi = v.getUint32(at + 4, true);
  if (hi >= 0x200000) throw new ArchiveError("This ZIP file says it holds something impossibly large; it is damaged.");
  return hi * 0x100000000 + lo;
}

function readEntries(bytes: Uint8Array): Entry[] {
  const v = view(bytes);
  const n = bytes.length;
  // The end record is the last 22 bytes, unless a comment (up to 65,535 bytes) follows it.
  let end = -1;
  for (let at = n - 22; at >= 0 && at >= n - 22 - 0xffff; at--) {
    if (v.getUint32(at, true) === SIG_END && at + 22 + v.getUint16(at + 20, true) <= n) {
      end = at;
      break;
    }
  }
  if (end < 0) {
    if (n >= 4 && v.getUint32(0, true) === SIG_LOCAL) throw cutShort();
    throw new ArchiveError("This is not a ZIP file.");
  }
  if (v.getUint16(end + 4, true) !== 0 || v.getUint16(end + 6, true) !== 0)
    throw new ArchiveError("This ZIP file is one part of a split archive; join the parts into one file first.");
  let count = v.getUint16(end + 10, true);
  let dirSize = v.getUint32(end + 12, true);
  let dirAt = v.getUint32(end + 16, true);
  let dirEnd = end;
  // ZIP64: a locator just before the end record points at a larger end record.
  if (end >= 20 && v.getUint32(end - 20, true) === SIG_LOCATOR64) {
    // Usually right before the locator (56 bytes); else where the locator says.
    const at64 = u64(v, end - 12);
    const found =
      end - 76 >= 0 && v.getUint32(end - 76, true) === SIG_END64
        ? end - 76
        : at64 + 56 <= n && v.getUint32(at64, true) === SIG_END64
          ? at64
          : -1;
    if (found < 0) throw cutShort();
    count = u64(v, found + 32);
    dirSize = u64(v, found + 40);
    dirAt = u64(v, found + 48);
    dirEnd = found;
  }
  // Bytes in front of the archive (a self-extracting stub) shift every offset by the same amount.
  const shift = dirEnd - (dirAt + dirSize);
  if (shift < 0) throw cutShort();
  dirAt += shift;
  const entries: Entry[] = [];
  let at = dirAt;
  for (let i = 0; i < count; i++) {
    if (at + 46 > n || v.getUint32(at, true) !== SIG_CENTRAL) throw cutShort();
    const flags = v.getUint16(at + 8, true);
    const method = v.getUint16(at + 10, true);
    const crc = v.getUint32(at + 16, true);
    let packed = v.getUint32(at + 20, true);
    let size = v.getUint32(at + 24, true);
    const nameLen = v.getUint16(at + 28, true);
    const extraLen = v.getUint16(at + 30, true);
    const commentLen = v.getUint16(at + 32, true);
    let local = v.getUint32(at + 42, true);
    const next = at + 46 + nameLen + extraLen + commentLen;
    if (next > n) throw cutShort();
    const name = decodeName(bytes.subarray(at + 46, at + 46 + nameLen), (flags & 0x800) !== 0);
    // The ZIP64 extra field holds, in this order, each of these that the header left at 0xFFFFFFFF.
    for (let x = at + 46 + nameLen; x + 4 <= at + 46 + nameLen + extraLen; ) {
      const id = v.getUint16(x, true);
      const len = v.getUint16(x + 2, true);
      if (id === 0x0001) {
        let f = x + 4;
        const take = (): number => {
          if (f + 8 > x + 4 + len) throw new ArchiveError("This ZIP file has a damaged ZIP64 field.");
          const value = u64(v, f);
          f += 8;
          return value;
        };
        if (size === 0xffffffff) size = take();
        if (packed === 0xffffffff) packed = take();
        if (local === 0xffffffff) local = take();
      }
      x += 4 + len;
    }
    // Bit 0: encrypted; bit 6: strong encryption; method 99: WinZip's AES.
    entries.push({ name, size, method, encrypted: (flags & 0x41) !== 0 || method === 99, packed, crc, local: local + shift });
    at = next;
  }
  return entries;
}

/** The files and folders in a ZIP, in the order its directory lists them. Throws ArchiveError. */
export function listZip(bytes: Uint8Array): { name: string; size: number; method: number; encrypted: boolean }[] {
  return readEntries(bytes).map(({ name, size, method, encrypted }) => ({ name, size, method, encrypted }));
}

/** The entry's packed bytes, after every check that does not need unpacking. */
function packedData(bytes: Uint8Array, name: string): { entry: Entry; data: Uint8Array } {
  const entry = readEntries(bytes).find((e) => e.name === name);
  if (!entry) throw new ArchiveError(`${name} is not in this ZIP file.`);
  if (entry.encrypted)
    throw new ArchiveError(`${name} is encrypted (password-protected) in this ZIP file; unpack it with its password first.`);
  if (entry.method !== 0 && entry.method !== 8)
    throw new ArchiveError(
      `${name} is packed with ${methodName(entry.method)} (ZIP method ${entry.method}), which this app does not read; pack it again with ordinary ZIP (Deflate), or use the ROM file itself.`,
    );
  if (entry.size > MAX_ENTRY_BYTES)
    throw new ArchiveError(
      `${name} says it is ${Math.round(entry.size / 1048576)} MB unpacked, far larger than any Mega Drive ROM; it was not unpacked.`,
    );
  if (entry.method === 0 && entry.packed !== entry.size)
    throw new ArchiveError(`${name} is damaged in this ZIP file (its two sizes disagree).`);
  const v = view(bytes);
  const at = entry.local;
  if (at + 30 > bytes.length || v.getUint32(at, true) !== SIG_LOCAL) throw cutShort();
  const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
  if (start + entry.packed > bytes.length) throw cutShort();
  return { entry, data: bytes.subarray(start, start + entry.packed) };
}

function checked(entry: Entry, out: Uint8Array): Uint8Array {
  if (out.length !== entry.size || crc32(out) !== entry.crc)
    throw new ArchiveError(`${entry.name} is damaged in this ZIP file (its check sum does not match).`);
  return out;
}

const damaged = (name: string, e: unknown): never => {
  if (e instanceof ArchiveError) throw e;
  throw new ArchiveError(`${name} is damaged in this ZIP file (it could not be unpacked).`);
};

/**
 * The browser's inflate (also in Node 24): DecompressionStream("deflate-raw"), stopped as soon as
 * it gives more than `size` bytes.
 */
export async function inflateRawWeb(data: Uint8Array, size: number): Promise<Uint8Array> {
  const out = new Uint8Array(size);
  let got = 0;
  // A ROM archive is never read into shared memory, so its bytes sit on a plain ArrayBuffer.
  const reader = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (got + value.length > size) {
      await reader.cancel();
      throw new ArchiveError("An entry in this ZIP file unpacks to more than it says; it was not unpacked.");
    }
    out.set(value, got);
    got += value.length;
  }
  return got === size ? out : out.subarray(0, got);
}

/**
 * One file of a ZIP, unpacked and checked (size and CRC-32). `inflateRaw` does the deflate; by
 * default the browser's DecompressionStream (node.ts has Node's). Throws ArchiveError.
 */
export async function unzipEntry(bytes: Uint8Array, name: string, inflateRaw: InflateRaw = inflateRawWeb): Promise<Uint8Array> {
  const { entry, data } = packedData(bytes, name);
  if (entry.method === 0) return checked(entry, data.slice());
  let out: Uint8Array;
  try {
    out = await inflateRaw(data, entry.size);
  } catch (e) {
    return damaged(name, e);
  }
  return checked(entry, out);
}

/** The same as unzipEntry, at once, with an inflate that does not wait (node.ts, inflateRawNodeSync). */
export function unzipEntrySync(bytes: Uint8Array, name: string, inflateRaw: InflateRawSync): Uint8Array {
  const { entry, data } = packedData(bytes, name);
  if (entry.method === 0) return checked(entry, data.slice());
  let out: Uint8Array;
  try {
    out = inflateRaw(data, entry.size);
  } catch (e) {
    return damaged(name, e);
  }
  return checked(entry, out);
}
