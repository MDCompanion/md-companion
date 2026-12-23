// Node's inflate for the ZIP reader (zip.ts): node:zlib, built into Node. Node only; the page
// uses zip.ts's own inflateRawWeb (the browser's DecompressionStream) instead.

import { inflateRawSync } from "node:zlib";
import { ArchiveError } from "./types.ts";

/** Raw deflate to exactly `size` bytes, at once. Output past `size` is never made. */
export function inflateRawNodeSync(data: Uint8Array, size: number): Uint8Array {
  let out: Uint8Array;
  try {
    // One byte more than the size is allowed, so "unpacks to more than it says" can be told apart.
    out = new Uint8Array(inflateRawSync(data, { maxOutputLength: size + 1 }));
  } catch (e) {
    if ((e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE")
      throw new ArchiveError("An entry in this ZIP file unpacks to more than it says; it was not unpacked.");
    throw e;
  }
  if (out.length > size) throw new ArchiveError("An entry in this ZIP file unpacks to more than it says; it was not unpacked.");
  return out;
}

/** The same, in the shape zip.ts's unzipEntry takes. */
export async function inflateRawNode(data: Uint8Array, size: number): Promise<Uint8Array> {
  return inflateRawNodeSync(data, size);
}
