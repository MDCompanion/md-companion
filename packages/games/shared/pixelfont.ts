// A TrueType font made at run time from a game's own 8 x 8 letter tiles, so a panel can set its
// text in the game's typeface without the font ever being stored here: the tiles are read from the
// player's running console. Pure TypeScript, zero dependencies; the page loads the bytes with
// `new FontFace(name, bytes)`.
//
// Each lit pixel row run becomes one square-cornered rectangle. One pixel is 100 font units and
// the em is 1000 (10 pixels), so an 8 x 8 cell sits inside the em with the baseline under its 7th
// row: capitals are 0.7 em tall, about the cap height of an ordinary sans-serif face. Letters are
// proportional (each one's own width plus one pixel) so they fit where the plain font fitted; every
// digit is as wide as the widest one so numbers keep the same width.

/**
 * One character: its Unicode code point and its 8 rows, bit 7 the leftmost pixel. A letter two tiles
 * tall has 16 rows with the baseline under the 8th (its descenders below), and the font's descent
 * grows to hold them.
 */
export interface PixelGlyph {
  char: number;
  rows: ArrayLike<number>;
}

const PX = 100;
const EM = 1000;
const ASCENT = 800;
const DESCENT = 200;
/** The top of the cell, in font units above the baseline (rows 0..6 above it, row 7 below). */
const CELL_TOP = 7 * PX;
const SPACE_ADVANCE = 4 * PX;

class Out {
  bytes: number[] = [];
  u8(v: number) {
    this.bytes.push(v & 255);
  }
  u16(v: number) {
    this.bytes.push((v >> 8) & 255, v & 255);
  }
  u32(v: number) {
    this.u16((v >>> 16) & 0xffff);
    this.u16(v & 0xffff);
  }
  pad() {
    while (this.bytes.length % 4) this.bytes.push(0);
  }
}

interface Outline {
  contours: number[][][];
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  advance: number;
}

function outline(rows: ArrayLike<number>, digitAdvance: number | null): Outline {
  const contours: number[][][] = [];
  let left = 8,
    right = -1,
    top = 16,
    bottom = -1;
  const height = rows.length > 8 ? 16 : 8;
  const cellTop = height > 8 ? 8 * PX : CELL_TOP;
  for (let r = 0; r < height; r++) {
    const bits = rows[r] ?? 0;
    for (let x = 0; x < 8; ) {
      if (!(bits & (0x80 >> x))) {
        x++;
        continue;
      }
      const x0 = x;
      while (x < 8 && bits & (0x80 >> x)) x++;
      const y1 = cellTop - r * PX;
      const y0 = y1 - PX;
      // Clockwise with y up: up the left side, along the top, down the right side.
      contours.push([
        [x0 * PX, y0],
        [x0 * PX, y1],
        [x * PX, y1],
        [x * PX, y0],
      ]);
      left = Math.min(left, x0);
      right = Math.max(right, x - 1);
      top = Math.min(top, r);
      bottom = Math.max(bottom, r);
    }
  }
  if (right < 0) return { contours, xMin: 0, xMax: 0, yMin: 0, yMax: 0, advance: digitAdvance ?? SPACE_ADVANCE };
  // Letters start at their first lit column (a tile's blank left columns would open gaps); digits
  // keep their place in the cell, so every digit is the same width as on the game's screen.
  const shift = digitAdvance === null ? left : 0;
  for (const c of contours) for (const p of c) p[0]! -= shift * PX;
  return {
    contours,
    xMin: (left - shift) * PX,
    xMax: (right + 1 - shift) * PX,
    yMin: cellTop - (bottom + 1) * PX,
    yMax: cellTop - top * PX,
    advance: digitAdvance ?? (right + 2 - shift) * PX,
  };
}

function glyfEntry(o: Outline, out: Out): void {
  if (!o.contours.length) return;
  out.u16(o.contours.length);
  out.u16(o.xMin);
  out.u16(o.yMin);
  out.u16(o.xMax);
  out.u16(o.yMax);
  let end = -1;
  for (const c of o.contours) out.u16((end += c.length));
  out.u16(0); // no instructions
  const points = o.contours.flat();
  for (let i = 0; i < points.length; i++) out.u8(1); // on curve, 16-bit deltas
  let px = 0,
    py = 0;
  for (const [x] of points) {
    out.u16(x! - px);
    px = x!;
  }
  for (const [, y] of points) {
    out.u16(y! - py);
    py = y!;
  }
  out.pad();
}

function utf16(text: string): number[] {
  const b: number[] = [];
  for (const ch of text) b.push(0, ch.charCodeAt(0));
  return b;
}

function checksum(b: ArrayLike<number>, from: number, length: number): number {
  let sum = 0;
  for (let i = 0; i < length; i += 4) {
    sum =
      (sum + (((b[from + i] ?? 0) << 24) | ((b[from + i + 1] ?? 0) << 16) | ((b[from + i + 2] ?? 0) << 8) | (b[from + i + 3] ?? 0))) >>> 0;
  }
  return sum;
}

/**
 * Marks drawn here, in the 2-pixel strokes of a typical 8 x 8 window font, for a game whose font
 * lacks them (our own drawing, not any game's): bit 7 is the leftmost pixel.
 */
export const FALLBACK_MARKS: Record<string, number[]> = {
  "/": [0x03, 0x06, 0x0c, 0x18, 0x30, 0x60, 0xc0, 0],
  "+": [0, 0x18, 0x18, 0x7e, 0x18, 0x18, 0, 0],
  ":": [0, 0x18, 0x18, 0, 0, 0x18, 0x18, 0],
  ",": [0, 0, 0, 0, 0, 0x30, 0x30, 0x60],
  "(": [0x0c, 0x18, 0x30, 0x30, 0x30, 0x18, 0x0c, 0],
  ")": [0x30, 0x18, 0x0c, 0x0c, 0x0c, 0x18, 0x30, 0],
};

/** The font file for these glyphs (a space is added; the first glyph of a character wins; marks it lacks come from FALLBACK_MARKS). */
export function buildPixelFont(family: string, given: readonly PixelGlyph[]): Uint8Array<ArrayBuffer> {
  const byChar = new Map<number, PixelGlyph>();
  for (const g of given) if (g.char > 32 && g.char < 0xffff && !byChar.has(g.char)) byChar.set(g.char, g);
  for (const [mark, rows] of Object.entries(FALLBACK_MARKS))
    if (!byChar.has(mark.charCodeAt(0))) byChar.set(mark.charCodeAt(0), { char: mark.charCodeAt(0), rows });
  const glyphs = [...byChar.values()].sort((a, b) => a.char - b.char);
  const digits = glyphs.filter((g) => g.char >= 48 && g.char <= 57).map((g) => outline(g.rows, 0).xMax + PX);
  const digitAdvance = digits.length ? Math.max(...digits) : null;
  // Glyph 0 is .notdef (empty), glyph 1 the space, then the given characters in code order.
  const outlines: Outline[] = [outline([], null), outline([], null)];
  for (const g of glyphs) outlines.push(outline(g.rows, g.char >= 48 && g.char <= 57 ? digitAdvance : null));
  const chars = [32, ...glyphs.map((g) => g.char)];
  const n = outlines.length;

  const glyf = new Out();
  const loca = new Out();
  for (const o of outlines) {
    loca.u32(glyf.bytes.length);
    glyfEntry(o, glyf);
  }
  loca.u32(glyf.bytes.length);

  const xMin = Math.min(...outlines.map((o) => o.xMin));
  const xMax = Math.max(...outlines.map((o) => o.xMax));
  const yMin = Math.min(...outlines.map((o) => o.yMin));
  const yMax = Math.max(...outlines.map((o) => o.yMax));
  // Room under the baseline for the deepest glyph: two-tile letters' descenders reach further.
  const descent = Math.max(DESCENT, -yMin);
  const maxAdvance = Math.max(...outlines.map((o) => o.advance));
  const maxPoints = Math.max(...outlines.map((o) => o.contours.length * 4));
  const maxContours = Math.max(...outlines.map((o) => o.contours.length));

  const head = new Out();
  head.u32(0x00010000);
  head.u32(0x00010000);
  head.u32(0);
  head.u32(0x5f0f3cf5);
  head.u16(0x000b);
  head.u16(EM);
  for (let i = 0; i < 4; i++) head.u32(0); // created, modified
  head.u16(xMin);
  head.u16(yMin);
  head.u16(xMax);
  head.u16(yMax);
  head.u16(0);
  head.u16(8);
  head.u16(2);
  head.u16(1);
  head.u16(0);

  const hhea = new Out();
  hhea.u32(0x00010000);
  hhea.u16(ASCENT);
  hhea.u16(-descent);
  hhea.u16(0);
  hhea.u16(maxAdvance);
  hhea.u16(0);
  hhea.u16(0);
  hhea.u16(xMax);
  hhea.u16(1);
  hhea.u16(0);
  hhea.u16(0);
  for (let i = 0; i < 4; i++) hhea.u16(0);
  hhea.u16(0);
  hhea.u16(n);

  const maxp = new Out();
  maxp.u32(0x00010000);
  maxp.u16(n);
  maxp.u16(maxPoints);
  maxp.u16(maxContours);
  maxp.u16(0);
  maxp.u16(0);
  maxp.u16(2);
  for (let i = 0; i < 8; i++) maxp.u16(0);

  const hmtx = new Out();
  for (const o of outlines) {
    hmtx.u16(o.advance);
    hmtx.u16(o.xMin);
  }

  // cmap: one format 4 segment per character, then the closing 0xFFFF segment.
  const segs = chars.length + 1;
  const cmap = new Out();
  cmap.u16(0);
  cmap.u16(1);
  cmap.u16(3);
  cmap.u16(1);
  cmap.u32(12);
  let pow = 1,
    log = 0;
  while (pow * 2 <= segs) {
    pow *= 2;
    log++;
  }
  cmap.u16(4);
  cmap.u16(16 + segs * 8);
  cmap.u16(0);
  cmap.u16(segs * 2);
  cmap.u16(pow * 2);
  cmap.u16(log);
  cmap.u16(segs * 2 - pow * 2);
  for (const c of chars) cmap.u16(c);
  cmap.u16(0xffff);
  cmap.u16(0);
  for (const c of chars) cmap.u16(c);
  cmap.u16(0xffff);
  for (let i = 0; i < chars.length; i++) cmap.u16((i + 1 - chars[i]!) & 0xffff);
  cmap.u16(1);
  for (let i = 0; i < segs; i++) cmap.u16(0);

  const names: [number, string][] = [
    [1, family],
    [2, "Regular"],
    [3, family],
    [4, family],
    [6, family.replace(/[^A-Za-z0-9-]/g, "")],
  ];
  const name = new Out();
  name.u16(0);
  name.u16(names.length);
  name.u16(6 + names.length * 12);
  const strings: number[] = [];
  for (const [id, text] of names) {
    const b = utf16(text);
    name.u16(3);
    name.u16(1);
    name.u16(0x409);
    name.u16(id);
    name.u16(b.length);
    name.u16(strings.length);
    strings.push(...b);
  }
  name.bytes.push(...strings);

  const os2 = new Out();
  os2.u16(4);
  os2.u16(Math.round(outlines.reduce((s, o) => s + o.advance, 0) / n));
  os2.u16(400);
  os2.u16(5);
  os2.u16(0);
  for (const v of [650, 600, 0, 75, 650, 600, 0, 350, PX, 300]) os2.u16(v);
  os2.u16(0);
  for (let i = 0; i < 10; i++) os2.u8(0);
  os2.u32(1);
  os2.u32(0);
  os2.u32(0);
  os2.u32(0);
  for (const c of "NONE") os2.u8(c.charCodeAt(0));
  os2.u16(0x40);
  os2.u16(chars[0]!);
  os2.u16(chars[chars.length - 1]!);
  os2.u16(ASCENT);
  os2.u16(-descent);
  os2.u16(0);
  os2.u16(ASCENT);
  os2.u16(descent);
  os2.u32(1);
  os2.u32(0);
  os2.u16(5 * PX);
  os2.u16(7 * PX);
  os2.u16(0);
  os2.u16(32);
  os2.u16(1);

  const post = new Out();
  post.u32(0x00030000);
  post.u32(0);
  post.u16(-PX);
  post.u16(PX);
  post.u32(0);
  for (let i = 0; i < 4; i++) post.u32(0);

  const tables: [string, Out][] = [
    ["OS/2", os2],
    ["cmap", cmap],
    ["glyf", glyf],
    ["head", head],
    ["hhea", hhea],
    ["hmtx", hmtx],
    ["loca", loca],
    ["maxp", maxp],
    ["name", name],
    ["post", post],
  ];
  const file = new Out();
  let pow2 = 1,
    log2 = 0;
  while (pow2 * 2 <= tables.length) {
    pow2 *= 2;
    log2++;
  }
  file.u32(0x00010000);
  file.u16(tables.length);
  file.u16(pow2 * 16);
  file.u16(log2);
  file.u16(tables.length * 16 - pow2 * 16);
  let offset = 12 + tables.length * 16;
  const at: number[] = [];
  for (const [tag, t] of tables) {
    const length = t.bytes.length;
    t.pad();
    for (const c of tag) file.u8(c.charCodeAt(0));
    file.u32(checksum(t.bytes, 0, t.bytes.length));
    file.u32(offset);
    file.u32(length);
    at.push(offset);
    offset += t.bytes.length;
  }
  for (const [, t] of tables) file.bytes.push(...t.bytes);
  const bytes = Uint8Array.from(file.bytes);
  // head.checkSumAdjustment makes the whole file sum to 0xB1B0AFBA.
  const adjust = (0xb1b0afba - checksum(bytes, 0, bytes.length)) >>> 0;
  const headAt = at[3]! + 8;
  bytes[headAt] = adjust >>> 24;
  bytes[headAt + 1] = (adjust >>> 16) & 255;
  bytes[headAt + 2] = (adjust >>> 8) & 255;
  bytes[headAt + 3] = adjust & 255;
  return bytes;
}
