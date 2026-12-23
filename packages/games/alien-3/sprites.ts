import { s16, u16 as w, u32 } from "../shared/bytes.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { FLAGS, type Level } from "./level.ts";

type SpriteSource = Pick<Genesis, "ram" | "rom">;

// $12D4C and $12D9A. Piece offsets accumulate. Each frame names its own
// base tile in RAM, even when several frames use the same space in VRAM.
export function pieces(
  m: SpriteSource,
  id: number,
  x: number,
  y: number,
  colour: number,
  emit: (x: number, y: number, size: number, attr: number) => void,
) {
  const table = 0x46342,
    rom = m.rom;
  const at = table + u32(rom, table + 4 * id);
  if (at + 4 > rom.length) return;
  // $12C5C. A negative header lists ordinary frames at cumulative
  // offsets. Each starts with its own tile base and piece accumulator.
  if (s16(rom, at) < 0) {
    for (let p = at + 2; p + 6 <= rom.length; p += 6) {
      const part = s16(rom, p);
      if (part < 0) break;
      x += s16(rom, p + 2);
      y += s16(rom, p + 4);
      const offset = table + u32(rom, table + 4 * part);
      if (offset + 4 > rom.length || s16(rom, offset) < 0) break;
      ordinary(m, part, offset, x, y, colour, emit);
    }
  } else ordinary(m, id, at, x, y, colour, emit);
}

function ordinary(
  m: SpriteSource,
  id: number,
  at: number,
  x: number,
  y: number,
  colour: number,
  emit: (x: number, y: number, size: number, attr: number) => void,
) {
  const rom = m.rom;
  const first = w(m.ram, 0xdc80 + id * 2) | colour;
  const count = rom[at + 3] + 1;
  if (!first || count > 72 || at + 4 + 8 * count > rom.length) return;
  for (let i = 0, p = at + 4; i < count; i++, p += 8) {
    x += s16(rom, p);
    y += s16(rom, p + 2);
    emit(x, y, rom[p + 4], (first + w(rom, p + 6)) & 65535);
  }
}

// Placement dispatch at $CDFE. Coordinates are world pixels, before the
// camera and the late levels' four-pixel adjustment at $12D16.
export function resting(r: Uint8Array, l: Level, n: number, kind: number) {
  const x = Math.floor(n / l.height) * 16,
    y = (n % l.height) * 16,
    player = s16(r, 0x334c);
  if (kind === 30) {
    // $CE3E only makes these inside a passage. $14606 tests the
    // square to the right for a ladder, then faces Ripley on that axis.
    if (!l.layer) return null;
    if ((r[FLAGS + n + l.height] & 31) === 7) return { id: y + 4 < s16(r, 0x3350) ? 0x1c : 0x18, x: x + 8, y: y - 28 };
    return { id: x + 8 < player ? 8 : 12, x: x - 24, y: y - 28 };
  }
  if (l.layer) return null;
  switch (kind) {
    case 18: // $CF7C, $1A4C0
      return { id: 0xc4, x: x - 8, y: y - 24 };
    // $17908 and $17264 hide the two ambushes until Ripley enters
    // one of the inclusive rectangles tested by $11F5C, in this order.
    case 20: {
      const dx = player - (x - 24),
        dy = s16(r, 0x3350) - y;
      if (!w(r, 0x334a) || dy < 112 || dy > 224 || dx < -64 || dx > 96) return null;
      // $1799C and $17A30 check the landing square before yielding.
      // When it is already solid the ground routine supplies the pose.
      const below = r[FLAGS + n + 4] & 31;
      if (below > 0 && below <= 9) return { id: dx < 0 ? 4 : 0, x: x - 24, y };
      return { id: dx >= 32 ? 0x36 : 0x37, x: x - 24, y };
    }
    case 21: {
      const dx = player - x,
        dy = s16(r, 0x3350) - (y - 16);
      if (!w(r, 0x334a) || dy < -64 || dy > 32 || dx < -128 || dx > 160) return null;
      return { id: dx <= 16 ? 0x2e : 0x28, x, y: y - 16 };
    }
    case 22: // $D040, $183F0
      return { id: player < x ? 4 : 0, x, y: y - 48 };
    case 23: // $D0BC, $17FEE
      return { id: player < x ? 12 : 8, x, y: y - 24 };
    case 24: {
      // $D08A, $17A98. $11F9A treats placement codes as empty.
      const ground = r[FLAGS + n - l.height - 1] & 31;
      const face = x - 16 < player ? 4 : 0;
      if (!ground || ground > 9) return { id: 8 + face, x: x - 16, y: y - 24 };
      // Both branches at $17BAA and $17BDE give the first hanging
      // frame +4. Only later ticks can turn it the other way.
      const top = y + (l.level >= 9 && l.level <= 12 ? 0 : 8);
      const dy = s16(r, 0x3350) - top;
      const drops = w(r, 0x334a) && x - 112 <= player && player <= x - 16 && dy >= 0 && dy <= 128;
      return { id: drops ? 0x38 : 0x14, x: x - 16, y: top };
    }
    case 26: // $D118 and $D142 use opposite variants at $14CC6.
    case 27:
      return { id: kind === 26 ? 0x94 : 0x8d, x, y };
    case 28: // $D16C, $21D0C
      return { id: 0x61, x, y: y - 24 };
    case 29: // $CE68, $14DF6
      return { id: 0x156, x: x - 1, y: y - 4 };
    default:
      return null;
  }
}

export function beyond(m: SpriteSource, l: Level, cx: number, cy: number, width: number, height: number, entries: Int16Array) {
  let n = 0;
  const r = m.ram;
  const shift = l.level >= 17 ? 4 : 0;
  const left = -((width - 320) >> 1),
    top = -((height - 224) >> 1);
  function add(x: number, y: number, size: number, attr: number) {
    const right = x + 8 * (1 + (size >> 2)),
      bottom = y + 8 * (1 + (size & 3));
    if (n >= entries.length || x >= width + left || y >= height + top || right <= left || bottom <= top) return;
    if (x >= 0 && y >= 0 && right <= 320 && bottom <= 224) return;
    entries[n++] = x;
    entries[n++] = y;
    entries[n++] = size;
    entries[n++] = attr;
  }
  // The chip already has the pieces of nearby actors, including any that
  // straddle the boundary. Repeat only the normal frames culled at $12D18.
  for (let a = 0x918; a < 0x4db8; a += 144) {
    const flags = w(r, a + 2);
    if ((flags & 0x1051) !== 1) continue;
    const x = s16(r, a + 4) - cx,
      y = s16(r, a + 8) - cy - shift;
    if (x > -64 && x < 320 && y > -128 && y < 224) continue;
    pieces(m, w(r, a + 42) + w(r, a + 44), x, y, (r[a + 1] & 8) << 10, add);
  }
  // Before activation the grid still holds the spawn code. The game clears
  // it at $CDEA, so the live actor takes over without a second copy.
  for (let x = Math.max(0, (cx + left - 64) >> 4); x < Math.min(l.width, ((cx + left + width + 64) >> 4) + 1); x++) {
    for (let y = Math.max(0, (cy + top - 64) >> 4); y < Math.min(l.height, ((cy + top + height + 80) >> 4) + 1); y++) {
      const tag = r[FLAGS + x * l.height + y];
      if ((tag & 32) !== l.layer) continue;
      const kind = tag & 31,
        px = x * 16 - cx,
        py = y * 16 - cy - shift;
      // $CF60 and $1B728, $CED0 and $1AFB0. The prisoner's shared
      // animation is clocked from bits 3 and 4 of the level tick.
      if (kind === 11) pieces(m, 0x4f + ((r[0x801] >> 3) & 3), px, py - 52, 0, add);
      else if (kind >= 12 && kind <= 17) pieces(m, 0xca + kind - 12, px, py - 8, 0, add);
      else if (kind >= 18) {
        const pose = resting(r, l, x * l.height + y, kind);
        if (pose) pieces(m, pose.id, pose.x - cx, pose.y - cy - shift, 0, add);
      }
    }
  }
  return n / 4;
}
