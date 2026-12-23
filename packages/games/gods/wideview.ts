// Gods. The two scrolling layers share a block reader ($0DC0, $100A, $0F10).
// Work RAM holds the foreground and the ROM holds the more distant scenery.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { wideRenderer, type WideRenderer, type MapSource } from "../../wideview/render.ts";
import { isDark } from "../shared/fog.ts";
import { SizeChooser, MISMATCH_LIMIT } from "../shared/widesize.ts";
import { artMapWatch } from "../shared/artmap.ts";

import { u16 as word, u32 as ptr, s16 } from "../shared/bytes.ts";
export { word };
const tables = [0x1595c, 0x169fc, 0x177bc, 0x1875c];
export function level(r: Uint8Array) {
  const n = tables.indexOf(ptr(r, 0xea2c));
  return n >= 0 &&
    ptr(r, 0xea48) === tables[n] &&
    word(r, 0xea24) === 128 &&
    word(r, 0xea26) === 64 &&
    word(r, 0xea40) === 64 &&
    word(r, 0xea42) === 32 &&
    ptr(r, 0xea44) === 0x478d8 + n * 4096
    ? n + 1
    : 0;
}

export function entry(rom: Uint8Array, r: Uint8Array, l: number, x: number, y: number) {
  const width = l ? 64 : 128;
  if (x < 0 || y < 0 || x >= width * 4 || y >= width) return 0;
  const index = (y >> 1) * width + (x >> 2);
  const block = l ? rom[ptr(r, 0xea44) + index] : r[0x685e + index];
  return word(rom, ptr(r, l ? 0xea48 : 0xea2c) + block * 16 + (y & 1) * 8 + (x & 3) * 2) | (l ? 0x6000 : 0);
}

function layout(m: Genesis) {
  const q = m.vdp.reg;
  return !!level(m.ram) && q[2] === 0x30 && q[4] === 7 && q[11] === 0 && q[16] === 1 && q[18] === 0x98 && (q[12] & 1) !== 0;
}

// The bottom four rows are the window, not the playfield. Some doors and
// animated cells are stamped over the foreground. Compare both layers above
// the window, using the chip's wrapped scroll nearest each camera.
export function matches(m: Genesis) {
  if (!layout(m)) return false;
  const { ram: r, vdp: v } = m;
  for (let l = 0; l < 2; l++) {
    const x = word(r, 0xea38 + l * 4),
      y = word(r, 0xea3a + l * 4);
    const left = x + (((-word(v.vram, (v.reg[13] << 10) + 2 * l) - x + 256) & 511) - 256);
    const top = y + (((v.vsram[l] - y + 128) & 255) - 128);
    let bad = 0;
    for (let j = (top + 7) >> 3; j < (top + 192) >> 3; j++)
      for (let i = (left + 7) >> 3; i < (left + 320) >> 3; i++) {
        const actual = word(v.vram, (l ? 0xe000 : 0xc000) + (j & 31) * 128 + (i & 63) * 2);
        if (actual !== entry(m.rom, r, l, i, j) && ++bad > MISMATCH_LIMIT) return false;
      }
  }
  return true;
}

export const watch = artMapWatch({
  areaKey: (_rom, r) => "gods-" + level(r),
  areaSize: () => [4096, 1024],
  inPlay: (m) => layout(m) && !isDark(m) && word(m.ram, 0xef3c) > 0,
  prepare: matches,
  // Foreground only. The other layer moves independently.
  cell: (rom, r, _l, x, y) => entry(rom, r, 0, x, y),
});

// Shared by clipped pieces and the visible-sprite comparison.
export function decodePiece(m: Genesis, table: number) {
  const d = m.cpu.r,
    rom = m.rom,
    code = table ? d[2] : d[3];
  const frame = table ? 0x66794 + s16(rom, table + ((code << 17) >> 16)) : d[8];
  // $119A, $12A4 and $1922 choose the origin before ORing in the
  // attributes. A flip in those attributes affects only the pixels.
  const attr = table === 0x11e6 ? 0x2000 | word(rom, frame + 14) : table ? d[5] : d[4];
  const flip = code & 0x8000;
  return {
    x: ((d[0] << 16) >> 16) + s16(rom, frame + (flip ? 8 : 6)) - 128,
    y: ((d[1] << 16) >> 16) + s16(rom, frame + 10) - 128,
    frame,
    flags: (attr & 0xf800) | (flip ? 0x800 : 0),
  };
}

class GodsView implements WideViewRules, MapSource {
  viewWidth = 320;
  viewHeight = 224;
  forceConsole = false;
  movesPanels = true;
  panelsAtEdges = true;
  scene = "console";
  originX = new Int32Array(2);
  originY = new Int32Array(2);
  scrollX = new Int32Array(2);
  scrollY = new Int32Array(2);
  primary = 0;
  maskLeft = 0;
  parkedY = -1;
  spriteSet = new Uint8Array(80);
  spriteEntry = new Int16Array(320);
  coverRgb = new Uint8Array(6);
  private sizes = new SizeChooser();
  private m: Genesis;
  extraCount = 0;
  readonly extraEntry = new Int16Array(4 * 80);
  readonly extraTiles = new Uint8Array(65536);
  private pending: number[] = [];
  constructor(m: Genesis) {
    this.m = m;
    // All three builders have subtracted the camera at the clip. $128C
    // already has the frame in A0, the other two use signed offset tables.
    m.onExec(0x18d8, () => this.capture(0x19d2));
    m.onExec(0x1174, () => this.capture(0x11e6));
    m.onExec(0x128c, () => this.capture(0));
    // The next transfer publishes this list, even if two frames pass first.
    m.onExec(0x1098, () => this.publish());
  }
  private capture(table: number) {
    const d = this.m.cpu.r,
      x = (d[0] << 16) >> 16,
      y = (d[1] << 16) >> 16;
    if ((x >= -32 && x <= 320 && y >= -32) || y > 192 || this.pending.length >= this.extraEntry.length) return;
    const piece = decodePiece(this.m, table);
    this.pending.push(piece.x, piece.y, piece.frame, piece.flags);
  }
  stateLoad() {
    this.extraCount = 0;
    this.pending.length = 0;
  }
  private publish() {
    const rom = this.m.rom;
    this.extraCount = 0;
    for (let i = 0; i < this.pending.length; i += 4) {
      const x = this.pending[i],
        y = this.pending[i + 1],
        frame = this.pending[i + 2];
      const addr = ptr(rom, frame),
        size = word(rom, frame + 12) >> 8;
      const length = 32 * ((size >> 2) + 1) * ((size & 3) + 1);
      if (size > 15 || length !== word(rom, frame + 4) || addr + length > rom.length) continue;
      const at = this.extraCount++ * 4,
        offset = at * 128;
      this.extraEntry[at] = x;
      this.extraEntry[at + 1] = y;
      this.extraEntry[at + 2] = size;
      this.extraEntry[at + 3] = (offset >> 5) | this.pending[i + 3];
      this.extraTiles.set(rom.subarray(addr, addr + length), offset);
    }
    this.pending.length = 0;
  }
  tile(l: number, x: number, y: number) {
    return entry(this.m.rom, this.m.ram, l, x, y);
  }
  cover(x: number, y: number) {
    return x < 0 || x >= 512 || y < 0 || y >= 128 ? 1 : 0;
  }
  beforeFrame() {
    const m = this.m,
      rr = wideRenderer(m);
    if (!rr) return false;
    const want = this.viewWidth > 320 && !this.forceConsole && matches(m);
    const active = this.sizes.step(want ? "wide" : "console", isDark(m)) === "wide" && !this.forceConsole && this.viewWidth > 320;
    rr.map = this;
    rr.around = active ? "map" : "none";
    this.scene = active ? "map" : "console";
    for (let l = 0; l < 2; l++) {
      this.scrollX[l] = -(this.originX[l] = word(m.ram, 0xea38 + 4 * l));
      this.scrollY[l] = this.originY[l] = word(m.ram, 0xea3a + 4 * l);
    }
    const extra = active ? this.viewWidth - 320 : 0;
    // The window covers the last 32 rows. Put the extra playfield above
    // the console so a hint or a counter still sits on the bottom edge.
    const above = active ? Math.max(0, this.viewHeight - 224) : 0;
    return rr.setView(extra >> 1, extra - (extra >> 1), above, 0);
  }
  ready(rr: WideRenderer) {
    if (isDark(this.m) || !matches(this.m)) return false;
    const v = this.m.vdp,
      draw = v.onLine;
    // Like Fantastic Dizzy, move only the finished window pixels, once.
    if (draw && this.panelsAtEdges && rr.pictureHeight === 224)
      v.onLine = (line) => {
        draw(line);
        if (line !== 223) return;
        v.onLine = draw;
        // The hint box replaces the entire window. Never split a line of text.
        if (word(v.vram, 0xdc00) !== 0x8781 || word(v.vram, 0xdc4e) !== 0x879c) return;
        for (let j = 192; j < 224; j++) {
          const row = (rr.top + j) * rr.outWidth,
            src = row + rr.left,
            end = row + rr.outWidth;
          const p = rr.pixels;
          // Keep the four central slots still. Extend the stone dividers beside them.
          p.copyWithin(row, src, src + 96);
          p.copyWithin(end - 96, src + 224, src + 320);
          for (let i = row + 96; i < src + 96; i++) p[i] = p[src + 96 + ((i - row) % 8)];
          for (let i = src + 224; i < end - 96; i++) p[i] = p[src + 216 + ((i - src) % 8)];
        }
      };
    return true;
  }
}
export const wideView = (m: Genesis) => new GodsView(m);
