// Builds ZIP files in memory for tests, following the layout in PKWARE's APPNOTE (invented
// bytes only). Not a test file itself: zip.test.ts and the player's and no-server page's tests use it.

import { deflateRawSync } from "node:zlib";
import { crc32 } from "../zip.ts";

export interface Spec {
  name: string | Uint8Array;
  data: Uint8Array;
  method?: number;
  flags?: number;
  /** Write sizes and CRC in a data descriptor after the data (local header zeroed). */
  descriptor?: boolean;
  /** Use ZIP64 sizes and offset in the central directory. */
  zip64?: boolean;
  crc?: number;
  size?: number;
}

export function makeZip(specs: Spec[], opts: { zip64End?: boolean; prefix?: number; comment?: string } = {}): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let at = opts.prefix ?? 0;
  if (at) parts.push(new Uint8Array(at).fill(0x4d));
  for (const s of specs) {
    const nameBytes = typeof s.name === "string" ? new TextEncoder().encode(s.name) : s.name;
    const method = s.method ?? 8;
    const packed = method === 8 ? new Uint8Array(deflateRawSync(s.data)) : s.data;
    const crc = s.crc ?? crc32(s.data);
    const size = s.size ?? s.data.length;
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this removes or rejects
    const flags = (s.flags ?? 0) | (s.descriptor ? 8 : 0) | (typeof s.name === "string" && /[^\x00-\x7f]/.test(s.name) ? 0x800 : 0);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, flags, true);
    lv.setUint16(8, method, true);
    if (!s.descriptor) {
      lv.setUint32(14, crc, true);
      lv.setUint32(18, packed.length, true);
      lv.setUint32(22, size, true);
    }
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    const offset = at - (opts.prefix ?? 0);
    parts.push(local, packed);
    at += local.length + packed.length;
    if (s.descriptor) {
      const d = new Uint8Array(16);
      const dv = new DataView(d.buffer);
      dv.setUint32(0, 0x08074b50, true);
      dv.setUint32(4, crc, true);
      dv.setUint32(8, packed.length, true);
      dv.setUint32(12, size, true);
      parts.push(d);
      at += 16;
    }
    const extra = s.zip64 ? new Uint8Array(4 + 24) : new Uint8Array(0);
    if (s.zip64) {
      const ev = new DataView(extra.buffer);
      ev.setUint16(0, 1, true);
      ev.setUint16(2, 24, true);
      ev.setBigUint64(4, BigInt(size), true);
      ev.setBigUint64(12, BigInt(packed.length), true);
      ev.setBigUint64(20, BigInt(offset), true);
    }
    const c = new Uint8Array(46 + nameBytes.length + extra.length);
    const cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 45, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, flags, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, s.zip64 ? 0xffffffff : packed.length, true);
    cv.setUint32(24, s.zip64 ? 0xffffffff : size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, extra.length, true);
    cv.setUint32(42, s.zip64 ? 0xffffffff : offset, true);
    c.set(nameBytes, 46);
    c.set(extra, 46 + nameBytes.length);
    central.push(c);
  }
  const dirAt = at;
  const dirSize = central.reduce((n, c) => n + c.length, 0);
  parts.push(...central);
  at += dirSize;
  if (opts.zip64End) {
    const e64 = new Uint8Array(56);
    const v = new DataView(e64.buffer);
    v.setUint32(0, 0x06064b50, true);
    v.setBigUint64(4, 44n, true);
    v.setBigUint64(24, BigInt(specs.length), true);
    v.setBigUint64(32, BigInt(specs.length), true);
    v.setBigUint64(40, BigInt(dirSize), true);
    v.setBigUint64(48, BigInt(dirAt - (opts.prefix ?? 0)), true);
    const loc = new Uint8Array(20);
    const lv = new DataView(loc.buffer);
    lv.setUint32(0, 0x07064b50, true);
    lv.setBigUint64(8, BigInt(at), true);
    lv.setUint32(16, 1, true);
    parts.push(e64, loc);
  }
  const comment = new TextEncoder().encode(opts.comment ?? "");
  const end = new Uint8Array(22 + comment.length);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, opts.zip64End ? 0xffff : specs.length, true);
  ev.setUint16(10, opts.zip64End ? 0xffff : specs.length, true);
  ev.setUint32(12, opts.zip64End ? 0xffffffff : dirSize, true);
  // Offsets in the file are from the archive's own start, so a prefix (a self-extractor) is not counted.
  ev.setUint32(16, opts.zip64End ? 0xffffffff : dirAt - (opts.prefix ?? 0), true);
  ev.setUint16(20, comment.length, true);
  end.set(comment, 22);
  parts.push(end);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
