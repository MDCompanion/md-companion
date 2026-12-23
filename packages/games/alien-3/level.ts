// Revision 01. The loader at $D316 stores block counts and $D3AE stores
// the two pointers. The columns at $1AD2 and rows at $1D10 use the same grid.
import { s16, u16 as w, u32 } from "../shared/bytes.ts";

export const BLOCKS = 0x5fb8,
  FLAGS = 0x9138,
  BACK = 0xc2b8;

export function layout(r: Uint8Array) {
  const width = w(r, 0x834),
    height = w(r, 0x836),
    bw = w(r, 0x838),
    bh = w(r, 0x83a);
  const level = w(r, 0x812),
    // $3DA requests a layer before the fade. $504 commits it only
    // after the plane writers finish, while the palette is black.
    layer = w(r, 0x898);
  if (
    w(r, 0x7f8) !== 1 ||
    w(r, 0x85c) !== 1 ||
    level < 1 ||
    level > 20 ||
    (layer !== 0 && layer !== 32) ||
    width < 20 ||
    height < 14 ||
    width * height > FLAGS - BLOCKS ||
    bw < 20 ||
    bh < 14 ||
    bw * bh > 0xdc80 - BACK
  )
    return null;
  return { level, width, height, bw, bh, layer, front: u32(r, 0x83c), back: u32(r, 0x840), base: w(r, 0x89c) };
}
export type Level = NonNullable<ReturnType<typeof layout>>;

export function block(r: Uint8Array, l: Level, x: number, y: number) {
  const n = x * l.height + y;
  return (r[FLAGS + n] & 32) === l.layer ? r[BLOCKS + n] : 1;
}

export function tile(rom: Uint8Array, r: Uint8Array, l: Level, plane: number, x: number, y: number) {
  const offset = (y & 1) * 4 + (x & 1) * 2;
  if (plane === 0) {
    if (x < 0 || y < 0 || x >= l.width * 2 || y >= l.height * 2) return 0;
    return w(rom, l.front + 8 * block(r, l, x >> 1, y >> 1) + offset);
  }
  // This is the outdoor background layout. In passages the view
  // reads the retained plane on the chip instead.
  // The sky spans a whole plane in the opening levels and scrolls by scanline.
  // The last visible half-block in the first boss room uses the next column head.
  const bx = (((x >> 1) % l.bw) + l.bw) % l.bw,
    by = Math.max(0, Math.min(l.bh, y >> 1));
  return (w(rom, l.back + 8 * r[BACK + bx * l.bh + by] + offset) + l.base) & 0xffff;
}

function decimal(byte: number) {
  return (byte & 15) > 9 || byte >> 4 > 9 ? -1 : (byte >> 4) * 10 + (byte & 15);
}
export const WEAPONS = ["Pulse rifle", "Flame thrower", "Grenade launcher", "Hand grenades"];
export const ENERGY_FULL = 63;
export function status(r: Uint8Array) {
  const l = layout(r);
  if (!l) return null;
  const left = decimal(r[0x811]),
    min = decimal(r[0x866]),
    sec = decimal(r[0x867]);
  if (left < 0 || min < 0 || sec < 0 || sec > 59) return null;
  // $FF0844 to $FF084B: the four weapons' packed-decimal counts, in the order A steps through
  // ($FF0888 holds the one in hand). $1B1A0 caps energy ($FF0880) at 63; $C010 sets the lives word.
  const ammo = [0, 1, 2, 3].map((i) => Math.max(0, decimal(r[0x844 + i * 2]) * 100 + decimal(r[0x845 + i * 2])));
  return {
    level: l.level,
    left,
    time: min + ":" + String(sec).padStart(2, "0"),
    lives: w(r, 0x90a),
    energy: Math.min(ENERGY_FULL, w(r, 0x880)),
    weapon: w(r, 0x888) & 3,
    ammo,
    // Ripley's two 32-pixel pieces start at the object's position.
    x: w(r, 0x334c) + 16,
    y: w(r, 0x3350) + 32,
  };
}

// What the Map marks, in the Key's order. A pick-up's type is its placement code less 12 ($CED0 to
// $CF48 pass it to $1203E, which keeps it in +$56); the table at $1B114 gives what each one adds:
// the four weapons' counts ($1B120, $1B13E, $1B15C, $1B17A), energy ($1B198) and the motion
// tracker's charge ($1B1C2, $FF0884, which $0B9C runs down).
export const KINDS = ["prisoner", "exit", "rifle", "flame", "launcher", "grenades", "aid", "battery"] as const;
export type Kind = (typeof KINDS)[number];
export type Mark = [kind: Kind, x: number, y: number];

// Prisoners still to free, pick-ups still to take and the level's exit, as centres in level pixels.
// A prisoner or pick-up waits as its code in the block flags until $CDEA turns it into an actor
// near the screen and clears the code: a prisoner 52 pixels above its block, a pick-up 8 ($1AFB0).
// Prisoner actors have the touch routine $1B80C; $1B830 clears bit 8 of their flags when freed.
// Pick-ups have $1B0C6, which clears bit 10 ($1B0DE) when taken. A door has $15B3E; type 7 (the
// low five bits of +$56, $14F9C) is the one $153F8 holds shut until no prisoner is left. Each
// actor's box (+$78 to +$7E) gives its centre.
export function marks(r: Uint8Array): Mark[] | null {
  const l = layout(r);
  if (!l) return null;
  const out: Mark[] = [];
  for (let n = 0; n < l.width * l.height; n++) {
    const code = r[FLAGS + n] & 31,
      x = Math.floor(n / l.height) * 16,
      y = (n % l.height) * 16;
    if (code === 11) out.push(["prisoner", x + 12, y - 30]);
    else if (code >= 12 && code <= 17) out.push([KINDS[code - 10], x + 8, y]);
  }
  for (let a = 0x918; a < 0x4db8; a += 0x90) {
    if (!(r[a + 3] & 1)) continue;
    const touch = u32(r, a + 0x44),
      flags = w(r, a + 2),
      x = s16(r, a + 4) + ((s16(r, a + 0x78) + s16(r, a + 0x7c)) >> 1),
      y = s16(r, a + 8) + ((s16(r, a + 0x7a) + s16(r, a + 0x7e)) >> 1);
    if (touch === 0x1b80c && flags & 0x100) out.push(["prisoner", x, y]);
    else if (touch === 0x1b0c6 && flags & 0x400 && (w(r, a + 0x56) & 15) < 6) out.push([KINDS[(w(r, a + 0x56) & 15) + 2], x, y]);
    else if (touch === 0x15b3e && (w(r, a + 0x56) & 31) === 7) out.push(["exit", x, y]);
  }
  return out;
}
