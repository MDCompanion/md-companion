// On the battle map the game draws two small windows into plane A. Keep
// the finished boxes. Under each, draw just those spans again with the
// map's plane A, so units, the other plane and movement marks still show.
import { Renderer } from "../../machine/src/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

interface Box {
  x: number;
  y: number;
  width: number;
}
const HEIGHT = 40;

export class BattleWindows extends Renderer {
  private map!: MapSource;
  private readonly held = new Uint32Array(256 * HEIGHT);

  protected override drawPlaneAOrWindow(y: number, _width: number, from: number, to: number): void {
    const py = this.map.originY[0] + y;
    for (let x = from; x < to; x += 8) {
      const entry = this.map.tile(0, (this.map.originX[0] + x) >> 3, py >> 3);
      const flags = ((entry >> 8) & 0x80) | ((entry >> 9) & 0x30);
      for (let i = 0; i < 8; i++) this.planeA[x + i] = flags | this.tilePixel(entry, i, py & 7);
    }
  }

  private wide!: WideRenderer;
  private draw!: (line: number) => void;
  // Two rows of 31 cells, at least eight cells per complete box.
  private readonly boxes: Box[] = Array.from({ length: 6 }, () => ({ x: 0, y: 0, width: 0 }));
  private count = 0;

  private cell(x: number, y: number): number {
    return this.wide.mapPlaneEntry(0, (this.map.originX[0] >> 3) + x, (this.map.originY[0] >> 3) + y);
  }

  // Require a complete frame and the percentage or a known health bar tile.
  private findBoxes(): void {
    this.count = 0;
    if ((this.map.originX[0] | this.map.originY[0]) & 7) return;
    for (let y = 1; y <= 22; y += 21) {
      for (let x = 1; x < 31; x++) {
        if (this.cell(x, y) !== 0xc060 || this.cell(x, y + 4) !== 0xd060) continue;
        let end = x + 1;
        while (end < 31 && this.cell(end, y) === 0xc061 && this.cell(end, y + 4) === 0xd061) end++;
        if (this.cell(end, y) !== 0xc860 || this.cell(end, y + 4) !== 0xd860) continue;
        const width = end - x + 1;
        const land = width === 8 && this.cell(end - 1, y + 3) === 0xc025;
        const unit = width >= 15 && (this.cell(x + 3, y + 2) === 0xc001 || this.cell(x + 3, y + 2) === 0xc00b);
        // An enemy's window is 11 cells wide: its name, then HP with the health bar and MP, in a
        // closed frame (both sides checked here as well as the top and bottom).
        const enemy =
          width === 11 &&
          this.cell(x + 1, y + 2) === 0xc048 &&
          this.cell(x + 2, y + 2) === 0xc050 &&
          (this.cell(x + 3, y + 2) === 0xc001 || this.cell(x + 3, y + 2) === 0xc00b) &&
          this.cell(x + 1, y + 3) === 0xc04d &&
          this.cell(x + 2, y + 3) === 0xc050 &&
          [1, 2, 3].every((r) => this.cell(x, y + r) === 0xc070 && this.cell(end, y + r) === 0xc870);
        if (land || unit || enemy) {
          const box = this.boxes[this.count++];
          box.x = x * 8;
          box.y = y * 8;
          box.width = width * 8;
          x = end;
        }
      }
    }
  }

  move(r: WideRenderer, map: MapSource): void {
    this.map = map;
    const draw = this.vdp.onLine;
    if (!draw || r.width !== 256 || r.pictureHeight !== 224) return;
    this.wide = r;
    this.findBoxes();
    if (!this.count) return;
    this.draw = draw;
    this.vdp.onLine = this.finish;
  }

  private readonly finish = (line: number): void => {
    this.draw(line);
    if (line !== 223) return;
    this.vdp.onLine = this.draw;
    const r = this.wide;
    this.frameSize();
    this.levels = r.levels;
    this.spriteLimit = false;
    const cutX = Math.max(0, Math.ceil((r.outWidth - r.seenWidth) / 2));
    const cutY = Math.max(0, Math.ceil((r.outHeight - r.seenHeight) / 2));
    for (let i = 0; i < this.count; i++) {
      const { x, y, width } = this.boxes[i];
      for (let row = 0; row < HEIGHT; row++) {
        const at = (r.top + y + row) * r.outWidth + r.left + x;
        for (let j = 0; j < width; j++) this.held[row * width + j] = r.pixels[at + j];
        this.consoleRow(y + row, 0, x, x + width, false, false);
        for (let j = 0; j < width; j++) r.pixels[at + j] = this.pixels[x + j];
      }
      const left = x + width / 2 < 128;
      const gap = Math.round(((left ? x : 256 - x - width) * r.outWidth) / 256) + cutX;
      const right = y < 112 ? gap : Math.max(gap, r.rightTabInset);
      const dx = left ? gap : r.outWidth - right - width;
      const dy = Math.round((8 * r.outHeight) / 224) + cutY;
      const first = y < 112 ? dy : r.outHeight - dy - HEIGHT;
      for (let row = 0; row < HEIGHT; row++) {
        const at = (first + row) * r.outWidth + dx;
        for (let j = 0; j < width; j++) r.pixels[at + j] = this.held[row * width + j];
      }
    }
  };
}
