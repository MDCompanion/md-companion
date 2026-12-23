import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource } from "../../wideview/render.ts";
import { GoldenAxeLines } from "../golden-axe/objects.ts";

// The chip keeps pieces of approaching fighters outside the picture. The
// normal sprite pass handles open ground. Restore pieces masked by map ends.
export function streetObjects(machine: Genesis, map: MapSource, scroll: (g: Genesis, l: number, y: number) => number) {
  const r = wideRenderer(machine);
  if (!r) return;
  const draw = r.renderLine.bind(r);
  r.renderLine = (y) => {
    draw(y);
    if (r.map !== map || !r.mapDrawn || !(machine.vdp.reg[1] & 64) || y < 40 || y >= 224) return;
    const l = map.primary;
    const x = map.originX[l] + (((map.scrollX[l] - scroll(machine, l, y) + 256) & 511) - 256);
    const cy = (map.originY[l] + y) >> 3;
    const row = (r.top + y) * r.outWidth;
    let end = 0;
    while (end < r.left && map.cover((x + end - r.left) >> 3, cy)) {
      end = Math.min(r.left, end + 8 - ((x + end - r.left) & 7));
    }
    if (end > 0) GoldenAxeLines.edgeObjects(r, row, y, 0, end);
    let start = r.outWidth;
    while (start > r.left + 320 && map.cover((x + start - 1 - r.left) >> 3, cy)) {
      start = Math.max(r.left + 320, start - (((x + start - 1 - r.left) & 7) + 1));
    }
    if (start < r.outWidth) GoldenAxeLines.edgeObjects(r, row, y, start, r.outWidth);
  };
}
