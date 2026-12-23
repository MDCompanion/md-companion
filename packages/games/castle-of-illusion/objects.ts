// Castle's sprite builder ($1AB6 on US/Europe) visits two queues of object
// addresses. Replay the current frames only for what the console leaves out of
// its picture: pieces rejected by its clip ($1C1E up and down, $1C34 sideways),
// and pieces on the lines behind the status bar, where it hides every sprite.
import { s8, s16, u16, u32 } from "../shared/bytes.ts";
import type { Reach } from "./waiting.ts";

const FIELD_LINES = 192;
/** The console keeps a piece from here... */
const KEEP_LEFT = -32;
const KEEP_RIGHT = 352;
const KEEP_BOTTOM = 256;

/** The whole console picture and its usual margins, when nothing else is asked for. */
const USUAL: Reach = { left: -160, right: 480, top: -32, bottom: FIELD_LINES };

/** Gives a copy of a piece with only its first `lines` lines, as the attribute and size words to draw it with. */
export type Cut = (attribute: number, size: number, lines: number) => readonly [attribute: number, size: number];

export function pieces(rom: Uint8Array, ram: Uint8Array, dest: Int16Array, farOnly = true, view: Reach = USUAL, cut?: Cut): number {
  let used = 0;
  // Where the Library's milk begins: a pair of hiding sprites ends every object queued after it there.
  let surface = 0x7fff;
  const inverted = ram[0x9801] !== 0;
  const cameraX = s16(ram, 0xfa84);
  const cameraY = s16(ram, 0xfa80);
  for (const start of [0xe800, 0xe880]) {
    const end = u16(ram, start === 0xe800 ? 0xf28a : 0xf28e);
    if (end < start || end > start + 128) continue;
    for (let p = start; p < end; p += 2) {
      const a = u16(ram, p);
      if (a < 0xd000 || a >= 0xe000 || a & 63 || !u16(ram, a)) continue;
      if (ram[a + 2] & 8 && ram[a + 14] & 32 && u16(ram, a + 16) === 0) surface = Math.min(surface, u16(ram, a + 20) - 128);
      // Objects exempt from the sideways clip are in the console's own list, wherever they lie.
      if (ram[a + 14] & 32) continue;
      // Some places are counted from the picture's corner: the flyer over the milk ($1AF2).
      const fixed = (ram[a + 2] & 8) !== 0;
      const table = u32(ram, a + 6);
      if (!table || table >= rom.length) continue;
      const animation = table + s16(rom, table + ram[a + 10]);
      const frame = ram[a + 11];
      // Objects with bit 1 set choose their frame themselves (Stage 1's leaves), past the count of the others.
      if (animation < 0 || (frame >= rom[animation] && !(ram[a + 2] & 2))) continue;
      const offset = u16(rom, animation + 2 + frame * 2);
      const flip = (offset & 0x8000) !== 0;
      const data = animation + (offset & 0x7fff);
      if (data >= rom.length || rom[data] >= 80) continue;
      const cx = s16(ram, a + 16) - (fixed ? 128 : cameraX);
      const cy = s16(ram, a + 20) - (fixed ? 128 : cameraY);
      for (let i = 0, at = data + 6; i <= rom[data] && at + 4 < rom.length; i++, at += 5) {
        const size = rom[at + 1];
        const dx = s8(rom, at + 4);
        const x = cx + (flip ? -dx - ((size >> 2) + 1) * 8 : dx);
        const tall = ((size & 3) + 1) * 8;
        const top = cy + s8(rom, at);
        const y = inverted ? FIELD_LINES - top - tall : top;
        if (size > 15 || y + tall <= view.top || y >= view.bottom) continue;
        const shown = x >= KEEP_LEFT && x < KEEP_RIGHT && top >= KEEP_LEFT && top < KEEP_BOTTOM && y + tall <= FIELD_LINES;
        if (farOnly && (shown || x >= view.right || x + ((size >> 2) + 1) * 8 <= view.left)) continue;
        if (used === dest.length) return used / 4;
        let word = ((u16(ram, a + 4) + (u16(rom, at + 2) ^ (flip ? 0x800 : 0))) & 0xffff) ^ (inverted ? 0x1000 : 0);
        let shape = size;
        if (cut && y + tall > surface) {
          if (y >= surface) continue;
          [word, shape] = cut(word, size, surface - y);
        }
        dest[used++] = x;
        dest[used++] = y;
        dest[used++] = shape;
        dest[used++] = word;
      }
    }
  }
  return used / 4;
}
