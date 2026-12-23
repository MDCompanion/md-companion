import { GoldenAxeLines } from "../golden-axe/objects.ts";

// Unlike the first game the transparent counters are on B, behind A.
// Lift only their coloured pixels, leaving actors and ground in place.
export class AxeTwoLines extends GoldenAxeLines {
  // Columns before `split` go to the left edge, the rest to the right.
  static counters(renderer: AxeTwoLines, row: number, backdrop: number, split: number) {
    const { left, outWidth, seenWidth, planeA, planeB, sprites, pixels, rgb } = renderer;
    const inset = Math.max(0, Math.ceil((outWidth - seenWidth) / 2));
    if (inset >= left) return;
    for (let x = left; x < left + 320; x++) {
      if (!(planeB[x] & 15)) continue;
      const behind = renderer.front(sprites[x], planeA[x], 0);
      pixels[row + x] = rgb[behind < 0 ? backdrop : behind];
    }
    for (let x = 0; x < 320; x++) {
      const pixel = planeB[left + x];
      if (pixel & 15) pixels[row + x + (x < split ? inset : outWidth - 320 - inset)] = rgb[pixel & 63];
    }
  }
}
