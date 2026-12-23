// Golden Axe keeps off-screen pieces in the chip's linked list, with their real
// positions, tiles and palettes. The wide renderer already draws these over
// ground. Where the map ends, restore the same sprites over the black border.
import { WideRenderer } from "../../wideview/render.ts";

// A static adapter to the renderer's protected scanline buffers. No separate
// renderer or copy of the console's priority and palette rules is needed.
export class GoldenAxeLines extends WideRenderer {
  static edgeObjects(renderer: GoldenAxeLines, row: number, y: number, start: number, end: number): void {
    // Drawing vertical margins can reuse the sprite line before we see it.
    if (renderer.top || renderer.bottom) renderer.drawSprites(y, 320, start, end, false);
    const sprites = renderer.sprites;
    const colours = renderer.rgb;
    for (let x = start; x < end; x++) {
      const pixel = sprites[x];
      if (pixel & 15) renderer.pixels[row + x] = colours[pixel & 63];
    }
  }

  // Both rows are transparent plane A art. Moving rectangular strips of the
  // composed picture would take scenery and pieces of fighters along with them.
  static moveCounters(renderer: GoldenAxeLines, row: number, backdrop: number): void {
    const { left, outWidth, seenWidth, pixels } = renderer;
    const inset = Math.max(0, Math.ceil((outWidth - seenWidth) / 2));
    if (inset >= left) return;
    const a = renderer.planeA;
    const b = renderer.planeB;
    const sprites = renderer.sprites;
    const colours = renderer.rgb;
    for (let x = left; x < left + 320; x++) {
      if (!(a[x] & 15)) continue;
      const behind = renderer.front(sprites[x], 0, b[x]);
      pixels[row + x] = colours[behind < 0 ? backdrop : behind];
    }
    for (let i = 0; i < 320; i++) {
      const pixel = a[left + i];
      if (pixel & 15) pixels[row + (i < 160 ? inset : outWidth - 320 - inset) + i] = colours[pixel & 63];
    }
  }
}
