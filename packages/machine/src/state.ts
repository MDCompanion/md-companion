// Turns a machine snapshot (plain values and typed arrays, nested) into one block of bytes and
// back, so it can be kept in a file. Pure apart from TextEncoder/TextDecoder, which Node and
// browsers both provide.
//
// Layout: "SFRS", format version (u32), header length (u32), header (JSON, UTF-8), then the raw
// bytes of every typed array. In the header each typed array is replaced by its kind, offset
// and element count. All integers are little-endian.

const MAGIC = 0x53524653; // "SFRS"
export const STATE_VERSION = 2;

type Kind = "u8" | "u16" | "u32" | "i32";
const KINDS: [Kind, { new (n: number): ArrayBufferView & { length: number }; BYTES_PER_ELEMENT: number }][] = [
  ["u8", Uint8Array],
  ["u16", Uint16Array],
  ["u32", Uint32Array],
  ["i32", Int32Array],
];

export function encodeState(state: unknown): Uint8Array<ArrayBuffer> {
  const blobs: Uint8Array[] = [];
  let offset = 0;
  const header = JSON.stringify(state, (_key, value) => {
    for (const [kind, ctor] of KINDS) {
      if (value instanceof ctor) {
        const view = value as ArrayBufferView & { length: number };
        const bytes = new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength));
        const ref = { $kind: kind, $at: offset, $count: view.length };
        blobs.push(bytes);
        offset += bytes.length;
        return ref;
      }
    }
    if (value === Infinity) return { $infinity: true };
    return value;
  });
  const head = new TextEncoder().encode(header);
  const out = new Uint8Array(12 + head.length + offset);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, STATE_VERSION, true);
  view.setUint32(8, head.length, true);
  out.set(head, 12);
  let at = 12 + head.length;
  for (const b of blobs) {
    out.set(b, at);
    at += b.length;
  }
  return out;
}

export function decodeState(bytes: Uint8Array): unknown {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || view.getUint32(0, true) !== MAGIC) throw new Error("not a saved state");
  if (view.getUint32(4, true) !== STATE_VERSION) throw new Error("saved state is from another version");
  const headLength = view.getUint32(8, true);
  const body = 12 + headLength;
  if (body > bytes.length) throw new Error("saved state is cut short");
  const header = new TextDecoder().decode(bytes.subarray(12, body));
  return JSON.parse(header, (_key, value) => {
    if (value && typeof value === "object") {
      if (value.$infinity) return Infinity;
      if (typeof value.$kind === "string") {
        const entry = KINDS.find(([kind]) => kind === value.$kind);
        if (!entry) throw new Error("unknown array kind in saved state");
        const ctor = entry[1];
        if (!Number.isSafeInteger(value.$at) || value.$at < 0 || !Number.isSafeInteger(value.$count) || value.$count < 0)
          throw new Error("invalid array in saved state");
        const length = value.$count * ctor.BYTES_PER_ELEMENT;
        // A file cut short (an interrupted copy) must not load as a machine with half-empty memory.
        if (body + value.$at + length > bytes.length) throw new Error("saved state is cut short");
        const start = bytes.byteOffset + body + value.$at;
        const copy = bytes.buffer.slice(start, start + length);
        return new (ctor as unknown as { new (b: ArrayBufferLike): unknown })(copy);
      }
    }
    return value;
  });
}
