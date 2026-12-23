// Plane B's strip is also where the game masks sprites, writes numbers and
// animates the portrait. Keep the actual composed pixels of each box, including
// the flipped corners. Only the plain stretch of the item frame needs extending.
import type { WideRenderer } from "../../wideview/render.ts";

export function placeStatusLine(r: WideRenderer, y: number, line: number, row: Uint32Array): void {
  const width = r.outWidth;
  const source = (r.top + y) * width;
  const target = r.top + y + r.bottom;
  const start = target * width;
  const pixels = r.pixels;
  row.set(pixels.subarray(source + r.left, source + r.left + 320));
  if (r.bottom) pixels.fill(row[319], source, source + width);
  const scale = (x: number) => Math.round((x * width) / 320);
  const right = (end: number) => width - scale(320 - end);
  pixels.fill(row[319], start, start + width);
  function copy(x: number, end: number, to: number) {
    pixels.set(row.subarray(x, end), start + to);
  }
  copy(0, 48, 0); // family letters start at the left edge
  if (line < 24) {
    // The name ends before column 20, the count starts at 22. Continue the
    // horizontal rules across the gap, preserving their one-pixel thickness.
    copy(48, 160, scale(48));
    const count = right(208) - 48;
    pixels.fill(row[160], start + scale(48) + 112, start + count);
    copy(160, 192, count);
    pixels.fill(row[200], start + count + 32, start + right(256) - 48);
  } else {
    copy(48, 112, scale(48)); // score
    copy(112, 136, scale(112)); // lives
    copy(136, 176, right(176) - 40); // time
    copy(176, 208, right(208) - 32); // goals
  }
  copy(208, 256, right(256) - 48); // item picture
  copy(256, 280, right(280) - 24); // ammunition
  copy(280, 312, right(312) - 32); // hits
  // The chip path normally leaves these margins for the shader. This entire
  // row is now opaque, including the black gaps between the boxes.
  if (r.chip?.active) {
    if (r.bottom) {
      r.chip.changed[r.top + y] = r.chip.dirty[r.top + y] = 1;
      r.chip.reference?.fill(row[319], source, source + width);
    }
    r.chip.changed[target] = r.chip.dirty[target] = 1;
    r.chip.reference?.set(pixels.subarray(start, start + width), start);
  }
}
