// World uses the same five-byte pieces as Castle of Illusion, but different
// queues, frame counters and clipping. Mirror the US builder at $BA34 for what
// the console leaves out of its picture ($BBC6 up and down, $BBE4 sideways).
import { s8, s16, u16, u32 } from "../shared/bytes.ts";

/** What a picture covers, counted from the console's top-left corner. */
export interface Reach {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The console keeps a piece that starts in here. */
const KEPT: Reach = { left: -32, right: 320, top: -32, bottom: 224 };
/** The usual margins, when nothing else is asked for. */
const USUAL: Reach = { left: -160, right: 480, top: -32, bottom: 224 };

/** The object lists: where each starts, where its end is kept, and how far it may reach. The two players stand between the others. */
const LISTS = [
  { from: 0xf200, end: 0xfc9e, limit: 0xf280 },
  { from: 0xf280, end: 0, limit: 0xf284 },
  { from: 0xf284, end: 0xfca0, limit: 0xf300 },
] as const;

/** Writes the pieces of every listed object to `out`, four numbers each, and returns how many. With `farOnly`, only those on the picture `view` that the console leaves out. */
export function pieces(rom: Uint8Array, ram: Uint8Array, out: Int16Array, farOnly = true, view: Reach = USUAL): number {
  let count = 0;
  for (const { from, end, limit } of LISTS) {
    const to = end ? u16(ram, end) : limit;
    if (to < from || to > limit) continue;
    for (let p = from; p < to; p += 2) {
      const a = u16(ram, p);
      if (a >= 0x9000 && a < 0xa680 && !(a & 63)) count = piecesOf(rom, ram, a, out, count, farOnly, view);
    }
  }
  return count;
}

/** The pieces of the object at `a`, written after the `count` already in `out`. Returns the new count. */
export function piecesOf(
  rom: Uint8Array,
  ram: Uint8Array,
  a: number,
  out: Int16Array,
  count: number,
  farOnly: boolean,
  view: Reach,
): number {
  // Objects exempt from clipping are in the console's own list, wherever they lie.
  if (!u16(ram, a) || (farOnly && ram[a + 12] & 0x20)) return count;
  const table = u32(ram, a + 32);
  if (!table || table >= rom.length) return count;
  const seq = table + u16(rom, table + 2 * u16(ram, a + 4));
  const frame = u16(ram, a + 6);
  // The game does not check the frame against the sequence's own count: Donald, struck, shows one past it.
  if (seq + 2 + frame * 2 >= rom.length) return count;
  const offset = u16(rom, seq + 2 + frame * 2);
  const flip = (offset & 0x8000) !== 0;
  const data = seq + (offset & 0x7fff);
  if (data >= rom.length || rom[data] >= 80) return count;
  const base = u16(ram, a + 10) | (flip ? 0x800 : 0);
  // Some are placed by the picture's corner, not by the level.
  const fixed = (ram[a + 12] & 8) !== 0;
  const cx = s16(ram, a + 16) - (fixed ? 128 : s16(ram, 0x8510)) + s8(ram, a + 44) + s16(ram, 0xfccc);
  const cy = s16(ram, a + 20) - (fixed ? 128 : s16(ram, 0x8538)) + s8(ram, a + 45) + s16(ram, 0xfcce);
  let used = count * 4;
  for (let n = 0, at = data + 6; n <= rom[data] && at + 4 < rom.length; n++, at += 5) {
    // The chip reads four bits of the size; a few pieces have more set.
    const size = rom[at + 1] & 15;
    const wide = ((size >> 2) + 1) * 8;
    const dx = s8(rom, at + 4);
    // The game works the mirrored place out in a byte, from the whole size.
    const x = cx + (flip ? ((-dx - ((rom[at + 1] * 2 + 8) & 0xf8)) << 24) >> 24 : dx);
    const y = cy + s8(rom, at);
    if (farOnly) {
      if (x >= KEPT.left && x < KEPT.right && y >= KEPT.top && y < KEPT.bottom) continue;
      if (x + wide <= view.left || x >= view.right || y + ((size & 3) + 1) * 8 <= view.top || y >= view.bottom) continue;
    }
    if (used + 4 > out.length) break;
    out[used++] = x;
    out[used++] = y;
    out[used++] = size;
    out[used++] = base + u16(rom, at + 2);
  }
  return used >> 2;
}
