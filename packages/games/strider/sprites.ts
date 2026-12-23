// Strider: the sprite pieces the game builds and then throws away because they lie past the
// console's picture, kept for the wide view's margins.
//
// Read from the ROM (the game's own code, disassembled with tools/dev/m68kdis.ts):
//   The main loop clears the sprite count ($FFE182) and points the next free entry ($FFE000) at
//   the sprite list ($FFE280) at $04A0, has every object build its pieces, and ends the list at
//   $0506. At the next vertical blank $2792 sends that list to the chip's sprite table at $F800
//   (the layout of play) or $27DC to $BC00 (another layout).
//   An object is drawn through $09CE: its world x and y (+8, +$C) less the camera ($FFEA08,
//   $FFEA0C) plus 128 go in d4 and d3, the tile base in d5, and bits 5-6 of its frame's byte 7
//   choose one of four builders: $230A4 (as stored), $23112 (mirrored), $23192 (upside down),
//   $23212 (both). Each reads a count and a spare byte, then five bytes a piece from a1 (y,
//   size, tile high, tile low, x), and keeps a piece only while 96 < y < 384 and 96 < x < 448
//   (the chip's coordinates: 128 is the picture's top or left edge, 448 its right edge), so it
//   drops every piece more than 32 pixels above, below or left of the picture and every piece
//   that starts past its right edge. The game calls them for objects up to about 600 pixels beyond the edges.
// `piece` repeats one builder's sums for one piece; the hooks run it at the top of each builder's
// loop and keep the pieces the builder is about to drop. The test proves `piece` on every piece
// the builders keep.

import type { Genesis } from "../../machine/src/genesis.ts";

/** The first instruction of each builder's loop over pieces, after its count check, by builder. */
export const PIECE_LOOP = { plain: 0x230b8, mirrored: 0x23126, flipped: 0x231a6, both: 0x23226 } as const;
export type Builder = keyof typeof PIECE_LOOP;
/** The main loop's reset of the sprite list, its end, and the routine that sends it to the chip. */
export const LIST_START = 0x04a0;
export const LIST_END = 0x0506;
export const LIST_SENT = [0x2792, 0x27dc];

const s8 = (n: number) => (n << 24) >> 24;
const s16 = (n: number) => (n << 16) >> 16;

/** One piece as the builder makes it, in the chip's coordinates (128 = the picture's edge). */
export function piece(kind: Builder, byte: (at: number) => number, at: number, d3: number, d4: number, d5: number) {
  const yb = s8(byte(at)),
    size = byte(at + 1),
    high = byte(at + 2),
    low = byte(at + 3),
    xb = s8(byte(at + 4));
  const upside = kind === "flipped" || kind === "both";
  const y = s16(upside ? -yb - (((size << 3) & 0x18) + 8) + d3 : yb + d3);
  let tile = ((kind === "mirrored" ? high ^ 8 : high) << 8) | low;
  tile = (tile + d5) & 0xffff;
  if (kind === "flipped") tile ^= 0x1000;
  if (kind === "both") tile ^= 0x1800;
  let x: number;
  if (kind === "mirrored") x = s8(-(xb + (((size << 1) + 8) & 0xf8))) + d4;
  else if (kind === "both") x = -xb - (((size << 1) & 0x18) + 8) + d4;
  else x = xb + d4;
  return { y, size: size & 0x0f, tile, x: s16(x) };
}

/** Whether the builder keeps a piece (the same signed comparisons as the game). */
export const kept = (p: { x: number; y: number }) => p.y > 0x60 && p.y < 0x180 && p.x > 0x60 && p.x < 0x1c0;

/** Room for the pieces of one frame (the chip's own list holds 80). */
const ROOM = 160;

/**
 * Collects the dropped pieces while the game builds its list, and hands them to the wide view as
 * the renderer's extra sprites when the game sends that list to the chip, so both show the same
 * frame.
 */
export class DroppedPieces {
  extraCount = 0;
  readonly extraEntry = new Int16Array(4 * ROOM);
  private pending: number[] = [];
  private built: number[] = [];

  constructor(m: Genesis) {
    const byte = (at: number) => {
      at &= 0xffffff;
      return at >= 0xe00000 ? m.ram[at & 0xffff] : (m.rom[at] ?? 0);
    };
    for (const [kind, at] of Object.entries(PIECE_LOOP) as [Builder, number][]) {
      m.onExec(at, () => {
        const r = m.cpu.r;
        const p = piece(kind, byte, r[9], r[3], r[4], r[5]);
        if (!kept(p) && this.pending.length < 4 * ROOM) this.pending.push(p.x - 128, p.y - 128, p.size, s16(p.tile));
      });
    }
    m.onExec(LIST_START, () => (this.pending = []));
    m.onExec(LIST_END, () => (this.built = this.pending));
    for (const at of LIST_SENT) m.onExec(at, () => this.show());
  }

  private show() {
    this.extraEntry.set(this.built);
    this.extraCount = this.built.length >> 2;
  }

  /** After a saved state is loaded: nothing until the game builds a list again. */
  clear() {
    this.pending = [];
    this.built = [];
    this.extraCount = 0;
  }
}
