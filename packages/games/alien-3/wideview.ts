import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { wideRenderer, type MapSource } from "../../wideview/render.ts";
import { u16 as w } from "../shared/bytes.ts";
import { layout, tile, type Level } from "./level.ts";
import { showSize } from "../shared/widesize.ts";
import { beyond } from "./sprites.ts";

// Bring the wrapped scroll back to the copy nearest the camera. The sky
// has a different scroll on each line, so use the last line as the anchor.
export function origin(m: Genesis, plane: number) {
  const { reg, vram, vsram } = m.vdp;
  const table = (reg[13] & 63) << 10;
  const sx = w(vram, table + ((reg[11] & 3) === 3 ? 223 * 4 : 0) + plane * 2),
    sy = vsram[plane];
  const x = w(m.ram, 0x81c + plane * 8),
    y = w(m.ram, 0x820 + plane * 8);
  return { x: x + ((256 - x - sx) & 511) - 256, y: y + ((128 - y + sy) & 255) - 128, sx, sy };
}

// Per-line scroll precludes the plain-plane guard. Check the complete
// cells of the visible playfield against the chip's circular name table.
export function differences(m: Genesis, l: Level, plane: number, limit = Infinity) {
  // $4CA skips the background layout in a duct. There is no independent
  // map to compare here. Check the predicted strips after scrolling.
  if (plane === 1 && l.layer) return null;
  const { reg, vram } = m.vdp;
  const base = plane ? (reg[4] & 7) << 13 : (reg[2] & 56) << 10;
  const p = origin(m, plane);
  // The opening sky scrolls far enough to use every column of the plane. Compare the whole row in that case.
  const sky = plane === 1 && (reg[11] & 3) === 3 && l.bw === 32;
  const start = sky ? 0 : (p.x + 7) >> 3,
    end = sky ? 64 : (p.x + 320) >> 3;
  let bad = 0;
  for (let y = (p.y + 7) >> 3; y < (p.y + 224) >> 3; y++) {
    const row = base + (y & 31) * 128;
    for (let x = start; x < end; x++) {
      if (tile(m.rom, m.ram, l, plane, x, y) !== w(vram, row + (x & 63) * 2) && ++bad > limit) return bad;
    }
  }
  return bad;
}
export function playing(m: Genesis, l: Level) {
  const g = m.vdp.reg;
  return (g[12] & 7) === 1 && (g[16] & 51) === 1 && !(g[11] & 4) && l.front > 0 && l.back > 0 && l.back < m.rom.length;
}

export class AlienView implements MapSource, WideViewRules {
  viewWidth = 320;
  viewHeight = 224;
  panelsAtEdges = true;
  readonly movesPanels = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  maskLeft = 0;
  parkedY = -1;
  readonly coverRgb = new Uint8Array(6);
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(320);
  readonly extraEntry = new Int16Array(4 * 128);
  extraCount = 0;
  private m: Genesis;
  private level: Level | null = null;
  constructor(m: Genesis) {
    this.m = m;
  }
  tile(layer: number, x: number, y: number) {
    if (!this.level) return 0;
    if (layer === 1 && this.level.layer) {
      // Only cells touching the console picture belong to this view.
      // Further out the ring can still hold the previous room, or wrap.
      // $1E04 and $1E78 send new duct strips to $1EAA, which writes tile 1.
      const left = this.originX[1],
        top = this.originY[1];
      if (x * 8 + 8 <= left || x * 8 >= left + 320 || y * 8 + 8 <= top || y * 8 >= top + 224) return 1;
      const { reg, vram } = this.m.vdp;
      return w(vram, ((reg[4] & 7) << 13) + 2 * ((y & 31) * 64 + (x & 63)));
    }
    return tile(this.m.rom, this.m.ram, this.level, layer, x, y);
  }
  cover(x: number, y: number) {
    return !this.level || x < 0 || y < 0 || x >= this.level.width * 2 || y >= this.level.height * 2 ? 1 : 0;
  }
  beforeFrame() {
    const renderer = wideRenderer(this.m);
    if (!renderer) return false;
    const l = layout(this.m.ram);
    const wide = !this.forceConsole && (this.viewWidth > 320 || this.viewHeight > 224);
    this.level = wide && l && playing(this.m, l) ? l : null;
    renderer.map = this;
    return showSize(this, this.m, renderer, this.level ? "wide" : "console");
  }
  ready() {
    this.spriteSet.fill(0);
    this.extraCount = 0;
    const l = this.level;
    if (!l || differences(this.m, l, 0, 0) !== 0 || (!l.layer && differences(this.m, l, 1, 0) !== 0)) return false;
    for (let plane = 0; plane < 2; plane++) {
      const p = origin(this.m, plane);
      this.originX[plane] = p.x;
      this.originY[plane] = p.y;
      this.scrollX[plane] = p.sx;
      this.scrollY[plane] = p.sy;
    }
    if (this.panelsAtEdges) this.moveDisplay();
    this.extraCount = beyond(this.m, l, this.originX[0], this.originY[0], this.viewWidth, this.viewHeight, this.extraEntry);
    return true;
  }
  // $128CC builds the tracker blips first, then the fixed display and
  // variable-length digits. Move each cluster as one, retaining its inset.
  private moveDisplay() {
    const { vram: v, reg } = this.m.vdp;
    const base = (reg[5] & 126) << 9;
    const dw = Math.max(0, this.viewWidth - 320),
      dh = Math.max(0, this.viewHeight - 224);
    const left = Math.round((16 * dw) / 320) - (dw >> 1),
      right = dw - Math.round((16 * dw) / 320) - (dw >> 1);
    const top = Math.round((16 * dh) / 224) - (dh >> 1),
      bottom = dh - Math.round((16 * dh) / 224) - (dh >> 1);
    for (let i = 0, n = 0; n < 80; n++) {
      const a = base + i * 8,
        attr = w(v, a + 4);
      if ((attr & 0xf7ff) < 0xe5a0 || (attr & 0xf7ff) > 0xe5f9) break;
      const x = (w(v, a + 6) & 511) - 128,
        y = (w(v, a) & 511) - 128;
      const dx = x < 112 ? left : x >= 224 ? right : 0;
      this.spriteSet[i] = 2;
      this.spriteEntry.set([x + dx, y + (y >= 160 ? bottom : top), v[a + 2], attr], 4 * i);
      i = v[a + 3] & 127;
      if (!i) break;
    }
  }
}
export function wideView(m: Genesis) {
  return new AlienView(m);
}
