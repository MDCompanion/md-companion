// A map's picture for the companion, drawn from a copy of what the game holds when the map has
// finished loading: the layout and block definitions in work RAM, the tiles and colours in video
// memory (map.ts; the method of tools/mapshot.ts). Pure.
//
// The game page's watcher (companion.ts) takes the copy ("map_picture" in the feed) on the
// first frame a map can be walked on, because the side-view attack scene reuses those areas of
// work RAM. The companion's host keeps the copy beside the playthrough's log and draws it with
// every square the player has not been shown left dark (seen.ts).
//
// The copy's layout (all big-endian, as on the console):
//   layout 8,192 bytes ($FF0000) | blocks 18,432 bytes ($FF2000) | video memory 65,536 bytes |
//   colours 128 bytes (64 words)
// The map's layer is drawn, and over it the roof layer when the copy came with one (`roof`: where
// the game keeps it in the layout, as an offset in squares from the map's own square). The game
// takes a roof off by blanking that building's squares of the roof layer in the layout, so a
// copy taken after the layout changed (companion.ts) shows the roofs as the console does.

import { BLOCK_PIXELS, MAP_BLOCKS, mapPlane, viewPixels } from "./map.ts";

export const LAYOUT_BYTES = MAP_BLOCKS * MAP_BLOCKS * 2;
export const BLOCK_BYTES = 1024 * 18;
export const VRAM_BYTES = 0x10000;
export const CRAM_BYTES = 128;
export const COPY_BYTES = LAYOUT_BYTES + BLOCK_BYTES + VRAM_BYTES + CRAM_BYTES;
export const MAP_PIXELS = MAP_BLOCKS * BLOCK_PIXELS;

/** Makes the copy from work RAM, video memory and the colour table (the page's watcher does this). */
export function copyMap(ram: Uint8Array, vram: Uint8Array, cram: Uint16Array): Uint8Array {
  const out = new Uint8Array(COPY_BYTES);
  out.set(ram.subarray(0x0000, LAYOUT_BYTES), 0);
  out.set(ram.subarray(0x2000, 0x2000 + BLOCK_BYTES), LAYOUT_BYTES);
  out.set(vram.subarray(0, VRAM_BYTES), LAYOUT_BYTES + BLOCK_BYTES);
  const c = LAYOUT_BYTES + BLOCK_BYTES + VRAM_BYTES;
  for (let i = 0; i < 64; i++) {
    out[c + i * 2] = cram[i] >> 8;
    out[c + i * 2 + 1] = cram[i] & 0xff;
  }
  return out;
}

/**
 * Draws a copy: 1,536 x 1,536 pixels, RGBA. Squares where `seen` (64 x 64, 1 = seen) is not 1
 * are drawn in `dark` and their tiles are never read. With `roof`, the roof layer's square
 * (x + dx, y + dy) is drawn over square (x, y) wherever its pixels are not see-through.
 * Returns null for a copy of the wrong size.
 */
export function drawMapCopy(
  copy: Uint8Array,
  seen: Uint8Array | null,
  backdrop = 0,
  dark: [number, number, number] = [10, 12, 18],
  roof: RoofOffset | null = null,
): Uint8Array | null {
  if (copy.length !== COPY_BYTES) return null;
  const size = MAP_PIXELS;
  const out = new Uint8Array(size * size * 4);
  const vram = LAYOUT_BYTES + BLOCK_BYTES;
  const cramAt = vram + VRAM_BYTES;
  const level = (v: number) => v * 34; // the renderer's levels
  const colour = (index: number): [number, number, number] => {
    const c = (copy[cramAt + (index & 63) * 2] << 8) | copy[cramAt + (index & 63) * 2 + 1];
    return [level((c >> 1) & 7), level((c >> 5) & 7), level((c >> 9) & 7)];
  };
  const back = colour(backdrop);
  const word = (at: number) => (copy[at] << 8) | copy[at + 1];
  const blockAt = (x: number, y: number) => word((y * MAP_BLOCKS + x) * 2) & 0x3ff;
  const tileOf = (block: number, t: number) => word(LAYOUT_BYTES + block * 18 + t * 2);
  /** The colour index (0: see-through) of pixel (px, py) of a tile word. */
  const pixel = (tile: number, px: number, py: number): number => {
    const row = (tile & 0x7ff) * 32 + ((tile & 0x1000) !== 0 ? 7 - py : py) * 4;
    const sx = (tile & 0x800) !== 0 ? 7 - px : px;
    const nibble = (copy[vram + ((row + (sx >> 1)) & 0xffff)] >> (sx & 1 ? 0 : 4)) & 15;
    return nibble ? ((tile >> 13) & 3) * 16 + nibble : 0;
  };
  for (let by = 0; by < MAP_BLOCKS; by++) {
    for (let bx = 0; bx < MAP_BLOCKS; bx++) {
      const visible = seen !== null && seen[by * MAP_BLOCKS + bx] === 1;
      const block = visible ? blockAt(bx, by) : 0;
      const rx = roof ? bx + roof.dx : -1;
      const ry = roof ? by + roof.dy : -1;
      const top = visible && rx >= 0 && ry >= 0 && rx < MAP_BLOCKS && ry < MAP_BLOCKS ? blockAt(rx, ry) : -1;
      for (let t = 0; t < 9; t++) {
        const under = visible ? tileOf(block, t) : 0;
        const over = top >= 0 ? tileOf(top, t) : -1;
        for (let py = 0; py < 8; py++) {
          for (let px = 0; px < 8; px++) {
            let rgb = dark;
            if (visible) {
              const index = (over >= 0 ? pixel(over, px, py) : 0) || pixel(under, px, py);
              rgb = index ? colour(index) : back;
            }
            const o = ((by * BLOCK_PIXELS + Math.floor(t / 3) * 8 + py) * size + bx * BLOCK_PIXELS + (t % 3) * 8 + px) * 4;
            out[o] = rgb[0];
            out[o + 1] = rgb[1];
            out[o + 2] = rgb[2];
            out[o + 3] = 255;
          }
        }
      }
    }
  }
  return out;
}

/** Where the roof layer lies in the layout: square (x + dx, y + dy) is the roof over map square (x, y). */
export interface RoofOffset {
  dx: number;
  dy: number;
}

/**
 * The roof layer's offset when the map is on plane B (plane A then shows the roofs): the two
 * planes' view corners apart, in whole squares. Null when the map is on plane A (plane B then
 * shows a background) or the corners are not whole squares apart.
 */
export function roofOffset(ram: Uint8Array): RoofOffset | null {
  if (mapPlane(ram) !== 0) return null;
  const a = viewPixels(ram, 1);
  const b = viewPixels(ram, 0);
  const x = a.x - b.x;
  const y = a.y - b.y;
  if (x % BLOCK_PIXELS !== 0 || y % BLOCK_PIXELS !== 0 || (x === 0 && y === 0)) return null;
  return { dx: x / BLOCK_PIXELS, dy: y / BLOCK_PIXELS };
}

/** The field a map copy's roof offset travels in ("dx,dy", "" for none), and back. */
export const roofField = (r: RoofOffset | null): string => (r ? `${r.dx},${r.dy}` : "");
export function readRoof(text: unknown): RoofOffset | null {
  const m = typeof text === "string" ? /^(-?\d+),(-?\d+)$/.exec(text) : null;
  return m ? { dx: Number(m[1]), dy: Number(m[2]) } : null;
}

/** The smallest rectangle of squares holding everything seen, with a margin; null when nothing is. */
export function seenBounds(seen: Uint8Array | null, margin = 1): { x0: number; y0: number; x1: number; y1: number } | null {
  if (!seen) return null;
  let x0 = MAP_BLOCKS,
    y0 = MAP_BLOCKS,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < MAP_BLOCKS; y++)
    for (let x = 0; x < MAP_BLOCKS; x++) {
      if (seen[y * MAP_BLOCKS + x] !== 1) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  if (x1 < 0) return null;
  return {
    x0: Math.max(0, x0 - margin),
    y0: Math.max(0, y0 - margin),
    x1: Math.min(MAP_BLOCKS - 1, x1 + margin),
    y1: Math.min(MAP_BLOCKS - 1, y1 + margin),
  };
}

/** Cuts a rectangle of squares out of a drawn map. */
export function cropSquares(
  rgba: Uint8Array,
  r: { x0: number; y0: number; x1: number; y1: number },
): { width: number; height: number; rgba: Uint8Array<ArrayBuffer> } {
  const width = (r.x1 - r.x0 + 1) * BLOCK_PIXELS;
  const height = (r.y1 - r.y0 + 1) * BLOCK_PIXELS;
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const from = ((r.y0 * BLOCK_PIXELS + y) * MAP_PIXELS + r.x0 * BLOCK_PIXELS) * 4;
    out.set(rgba.subarray(from, from + width * 4), y * width * 4);
  }
  return { width, height, rgba: out };
}

/** A battle's whole field from its copy: the battle's part of the map, which lies at the layout's corner. */
export function drawField(
  copy: Uint8Array,
  area: { width: number; height: number },
  backdrop: number,
  roof: RoofOffset | null,
): ReturnType<typeof cropSquares> | null {
  const all = new Uint8Array(MAP_BLOCKS * MAP_BLOCKS);
  for (let y = 0; y < Math.min(area.height, MAP_BLOCKS); y++)
    all.fill(1, y * MAP_BLOCKS, y * MAP_BLOCKS + Math.min(area.width, MAP_BLOCKS));
  const rgba = drawMapCopy(copy, all, backdrop, undefined, roof);
  return rgba && cropSquares(rgba, { x0: 0, y0: 0, x1: area.width - 1, y1: area.height - 1 });
}
