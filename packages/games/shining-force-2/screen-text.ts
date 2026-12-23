// Reads the text box back from its pixels: an independent check on the text capture. Pure.
//
// The game's text box is a picture. Each glyph is drawn pixel by pixel into a canvas in work
// RAM (and sent from there to video memory), so there are no character codes to read back.
// This file recognises the glyphs in that canvas by comparing its pixels with the cartridge's
// font, which gives the symbols now visible in the box without going near the text routine.
// The tests compare that with what the capture collected (text.ts), by count and by hash.
//
// The canvas: $FF6802, 32 tiles to a row, a tile row every $400 bytes, 32 bytes per tile (8 rows
// of 4 bytes, one nibble per pixel). A line of text is 16 pixels tall (two tile rows); the
// box holds two lines, or three in scripted scenes. Read back this way, the box equals
// the captured text at all 309 waits of the scripted runs.

export const CANVAS = 0x6802;
export const LINE_HEIGHT = 16;
export const CANVAS_WIDTH = 256;
export const MAX_LINES = 3;
/** Printable symbols run from 1 to this (the font has no more glyphs). */
const LAST_SYMBOL = 0x50;
const GLYPH_BYTES = 32;
const GLYPH_ROWS = 15;
const GLYPH_COLUMNS = 12;

export interface Glyph {
  symbol: number;
  /** How far the next glyph is drawn to the right. */
  advance: number;
  /** 15 rows; bit 15 is the leftmost pixel. */
  rows: number[];
}

/** The font's glyphs as the text routine draws them: plain, and thickened (drawn twice, one pixel apart). */
export function readFont(rom: Uint8Array, font: number, lastSymbol = LAST_SYMBOL): { plain: Glyph[]; thick: Glyph[] } {
  const plain: Glyph[] = [];
  const thick: Glyph[] = [];
  for (let s = 1; s <= lastSymbol; s++) {
    const at = font + (s - 1) * GLYPH_BYTES;
    const width = rom[at + 1] & 15;
    if (width === 0) continue;
    const rows: number[] = [];
    for (let r = 0; r < GLYPH_ROWS; r++)
      rows.push((((rom[at + 2 + r * 2] << 8) | rom[at + 3 + r * 2]) >> (16 - GLYPH_COLUMNS)) << (16 - GLYPH_COLUMNS));
    plain.push({ symbol: s, advance: width + 1, rows });
    thick.push({ symbol: s, advance: width + 2, rows: rows.map((v) => (v | (v >> 1)) & 0xffff) });
  }
  return { plain, thick };
}

/** One line of the canvas as 16 rows of 256 on/off pixels ("on" = not the line's commonest colour). */
export function readLine(ram: Uint8Array, line: number): Uint8Array {
  const pixels = new Uint8Array(CANVAS_WIDTH * LINE_HEIGHT);
  const counts = new Uint32Array(16);
  for (let y = 0; y < LINE_HEIGHT; y++) {
    const py = line * LINE_HEIGHT + y;
    for (let x = 0; x < CANVAS_WIDTH; x++) {
      const at = CANVAS + (py >> 3) * 0x400 + (x >> 3) * 32 + (py & 7) * 4 + ((x & 7) >> 1);
      const nibble = (ram[at & 0xffff] >> (x & 1 ? 0 : 4)) & 15;
      pixels[y * CANVAS_WIDTH + x] = nibble;
      counts[nibble]++;
    }
  }
  let background = 0;
  for (let c = 1; c < 16; c++) if (counts[c] > counts[background]) background = c;
  for (let i = 0; i < pixels.length; i++) pixels[i] = pixels[i] === background ? 0 : 1;
  return pixels;
}

function columnsBlank(pixels: Uint8Array, from: number, to: number): boolean {
  for (let y = 0; y < LINE_HEIGHT; y++) for (let x = from; x < to && x < CANVAS_WIDTH; x++) if (pixels[y * CANVAS_WIDTH + x]) return false;
  return true;
}

/** Sixteen pixels of one row starting at column x, leftmost in bit 15. */
function bits(pixels: Uint8Array, row: number, x: number): number {
  let v = 0;
  for (let c = 0; c < 16; c++) if (x + c < CANVAS_WIDTH && pixels[row * CANVAS_WIDTH + x + c]) v |= 0x8000 >> c;
  return v;
}

/**
 * The symbols drawn on one line, left to right, or null when the pixels are not a row of this
 * font's glyphs. Blank glyphs (spaces) are left out: only what has ink is reported.
 *
 * The font is slanted, so a glyph's ink reaches past the point where the next glyph starts.
 * Reading therefore carries each glyph's overhang along: the columns a glyph owns must show
 * exactly its ink plus the overhang of those before it, and its own overhang must be on.
 */
export function recogniseLine(pixels: Uint8Array, glyphs: Glyph[], start = 2): number[] | null {
  let budget = 20000;
  const walk = (x: number, carry: number[]): number[] | null => {
    if (budget-- <= 0) return null;
    if (x >= CANVAS_WIDTH || (carry.every((v) => v === 0) && columnsBlank(pixels, x, CANVAS_WIDTH)))
      return carry.every((v) => v === 0) ? [] : null;
    const seen: number[] = [];
    for (let r = 0; r < LINE_HEIGHT; r++) seen.push(bits(pixels, r, x));
    for (const g of glyphs) {
      if (!g.rows.some((v) => v !== 0)) continue;
      const own = (0xffff << (16 - g.advance)) & 0xffff;
      let ok = true;
      const next: number[] = [];
      for (let r = 0; r < LINE_HEIGHT && ok; r++) {
        const ink = (r < GLYPH_ROWS ? g.rows[r] : 0) | carry[r];
        if ((seen[r] & own) !== (ink & own) || (ink & ~seen[r] & ~own & 0xffff) !== 0) ok = false;
        next.push((ink << g.advance) & 0xffff);
      }
      if (!ok) continue;
      const rest = walk(x + g.advance, next);
      if (rest) return [g.symbol, ...rest];
    }
    // No inked glyph starts here: a blank column (spaces come in several widths) showing only overhang.
    for (let r = 0; r < LINE_HEIGHT; r++) if ((seen[r] & 0x8000) !== (carry[r] & 0x8000)) return null;
    return walk(
      x + 1,
      carry.map((v) => (v << 1) & 0xffff),
    );
  };
  return walk(start, new Array(LINE_HEIGHT).fill(0));
}

/** The inked symbols visible in the box, line by line in canvas order (which may be rotated against the screen's). */
export function readBox(ram: Uint8Array, font: { plain: Glyph[]; thick: Glyph[] }): { lines: number[][]; unreadable: number } {
  const lines: number[][] = [];
  let unreadable = 0;
  for (let line = 0; line < MAX_LINES; line++) {
    const pixels = readLine(ram, line);
    if (columnsBlank(pixels, 0, CANVAS_WIDTH)) {
      lines.push([]);
      continue;
    }
    const got = recogniseLine(pixels, font.plain) ?? recogniseLine(pixels, font.thick);
    if (got) lines.push(got);
    else {
      lines.push([]);
      unreadable++;
    }
  }
  return { lines, unreadable };
}

/**
 * True when what the box shows is the end of what the capture collected: some order of the
 * box's lines, joined, equals the last symbols captured (blank glyphs ignored on both sides).
 */
export function boxMatchesCapture(lines: number[][], captured: number[], blank: (symbol: number) => boolean): boolean {
  const inked = captured.filter((s) => !blank(s));
  const filled = lines.filter((l) => l.length > 0);
  if (!filled.length) return inked.length === 0;
  for (let turn = 0; turn < filled.length; turn++) {
    const joined: number[] = [];
    for (let i = 0; i < filled.length; i++) joined.push(...filled[(turn + i) % filled.length]);
    if (joined.length > inked.length) continue;
    let same = true;
    for (let i = 0; i < joined.length && same; i++) if (joined[i] !== inked[inked.length - joined.length + i]) same = false;
    if (same) return true;
  }
  return false;
}
