// Ys III frames a 256 by 128 playfield with sprites on the left and the window
// on the right. Extend the picture *inside* that frame, leaving its centre intact.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { WideRenderer, wideRenderer } from "../../wideview/render.ts";
import { u16, s16, u32 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";

function room(g: Genesis): number {
  const r = g.ram;
  // Return to the ordinary control loop, not the scripted walk, text or menus.
  if ((g.cpu.r[15] & 65535) !== 0xffd8 || u32(r, 0xffdc) !== 0xe6a) return 0;
  const id = u16(r, 0xe236);
  const layout = u32(r, 0xe22e);
  const hmode = g.vdp.reg[11];
  if (hmode === 2) {
    if (id === 1 && layout === 0x3c56c) return 1;
    if (id === 2 && layout === 0x4d212) return 2;
    if (id === 3 && layout === 0x4d8f6) return 3;
    if (id === 5 && layout === 0x4e188) return 5;
  } else if (hmode === 0 && g.vdp.reg[16] === 0x11 && u16(r, 0xe27a) === 6) {
    if (id === 4 && layout === 0x50428) return 4;
  }
  return 0;
}

// Where in the room a plane's scroll counts from. The routine at $FD08 places people by eight
// times the camera column plus the scroll's last three bits. The loader at $19C4 clears the scroll
// and keeps the column, and $41EC, $42AA, $43B0 and $4420 step the two together, so what is left
// after taking the whole scroll away is the column the room was entered (or redrawn) at.
function entry(ram: Uint8Array, column: number, scrolled: number) {
  return 8 * u16(ram, column) + (u16(ram, scrolled) & 7) - s16(ram, scrolled);
}

// The picture trails the scroll by a few pixels. Further apart, a new room has not reached the
// screen yet and its place is not known.
function settled(g: Genesis, id: number) {
  const shown = 32 - s16(g.vdp.vram, id === 4 ? 0xbc00 : 0xbc80);
  return Math.abs(((s16(g.ram, 0xd8c4) - shown) << 16) >> 16) <= 16;
}

export function foreground(ram: Uint8Array, x: number, y: number, shift = 8): number {
  // Bit 10 of the room word is absent from the displayed tile number.
  return u16(ram, y * (2 << shift) + x * 2) & 0xfbff;
}

interface Place {
  /** Room pixel at the left of the opening when each plane's scroll is zero. */
  ground: number;
  distance: number;
  /** Room pixel people are placed from. */
  x: number;
  y: number;
}

interface Piece {
  x: number;
  y: number;
  width: number;
  height: number;
  tile: number;
}

// The object drawer at $F46E selects a facing table then a frame. Its call to
// $207C skips an eight-byte box and emits pieces until bit 15 of size is set.
export function objects(g: Genesis): Piece[] {
  const { ram, rom } = g;
  const pieces: Piece[] = [];
  for (let a = 0xe300; a <= 0xe768; a += 94) {
    if ((ram[a] & 0x84) !== 0x80 || ram[a + 2] & 4 || (ram[a + 2] & 1 && ram[0xe1f1] & 16)) continue;
    // Bit 6 marks a defeated enemy. $F53A blinks it for 60 frames, then leaves it undrawn. The
    // count at +46 has already moved on by one since the picture on screen was made.
    if (ram[a] & 64 && (!(ram[a + 47] & 1) || u16(ram, a + 46) > 60)) continue;
    const faces = u32(ram, a + 42);
    if (!faces || faces + 8 > rom.length) continue;
    const frames = u32(rom, faces + (ram[a] & 1) * 4);
    const frame = frames + 4 * u16(ram, a + 40);
    if (!frames || frame + 4 > rom.length) continue;
    const start = u32(rom, frame);
    if (!start) continue;
    for (let p = start + 8; p + 8 <= rom.length && p <= start + 128; p += 8) {
      const size = rom[p + 4];
      pieces.push({
        x: s16(ram, a + 6) + s16(ram, a + 14) + s16(rom, p) - 128,
        y: s16(ram, a + 10) + s16(ram, a + 18) + s16(rom, p + 2) - 128,
        width: 8 * (1 + ((size >> 2) & 3)),
        height: 8 * (1 + (size & 3)),
        tile: u16(rom, p + 6),
      });
      if (size & 128) break;
    }
  }
  return pieces;
}

// Use the renderer's own tile, priority and palette readers.
class Lines extends WideRenderer {
  static draw(r: Lines, g: Genesis, y: number, id: number, at: Place, pieces: Piece[], edges: boolean) {
    const { left, pixels, outWidth: width } = r;
    const row = y * width;
    const inset = Math.max(0, Math.ceil((width - r.seenWidth) / 2));
    if (inset >= left) return;
    const middle = row + left;
    if (y >= 176) {
      if (edges) {
        pixels.copyWithin(row + inset, middle, middle + 208);
        pixels.copyWithin(row + width - inset - 112, middle + 208, middle + 320);
        pixels.fill(r.black, row + inset + 208, row + width - inset - 112);
      }
      return;
    }
    if (y < 16) return;
    pixels.copyWithin(row + inset, middle, middle + 32);
    pixels.copyWithin(row + width - inset - 32, middle + 288, middle + 320);
    if (y < 32 || y >= 160) {
      for (let i = inset + 32; i < left + 32; i++) {
        pixels[row + i] = pixels[middle + 32 + (i & 31)];
        pixels[row + width - 1 - i] = pixels[middle + 287 - (i & 31)];
      }
      return;
    }
    const ram = g.ram;
    const tall = id === 4;
    const line = tall ? 0xbc00 : 0xbc00 + (y & ~7) * 4;
    const camera = at.ground + 32 - s16(g.vdp.vram, line);
    const back = s16(g.vdp.vram, line + 2);
    const minX = 8 * u16(ram, 0xe246);
    const limit = 256 + 8 * u16(ram, 0xe242);
    const vsA = tall ? g.vdp.vsram[0] & 511 : 0;
    const vsB = tall ? g.vdp.vsram[1] & 511 : 0;
    const py = tall ? (y + vsA) & 511 : y - 32;
    const cy = py >> 3;
    const fy = py & 7;
    const by = tall ? (y + vsB) & 511 : y - 32;
    const bcy = by >> 3;
    const bfy = by & 7;
    const shift = tall ? 6 : 8;
    const active = pieces.filter((p) => y - 32 + at.y >= p.y && y - 32 + at.y < p.y + p.height);
    for (let i = inset + 32; i < width - inset - 32; i++) {
      if (i === left + 32) i += 256;
      const screen = i - left - 32;
      const x = screen + camera;
      if (x < minX || x >= limit) {
        pixels[row + i] = r.black;
        continue;
      }
      const a = foreground(ram, x >> 3, cy, shift);
      let bx = screen + at.distance + 32 - back;
      let b: number;
      if (id >= 3) {
        // Mine rooms scroll over a live 64-column plane B. The shaft's holds one screen four times
        // over, for its moving lights, so stay on the copy being shown.
        bx = 32 + (tall ? screen & 255 : screen) - back;
        b = r.word(0xe000 + (bcy & (tall ? 63 : 31)) * 128 + ((bx >> 3) & 63) * 2);
      } else {
        // Only one screen of distant sky was painted. Reflect it at the edges.
        if (cy < (id === 1 ? 5 : 13)) bx = screen & 256 ? 255 - (screen & 255) : screen & 255;
        b = u16(ram, 0x2802 + cy * 256 + ((bx >> 3) & 127) * 2);
      }
      const pa = r.tilePixel(a, x & 7, fy);
      const pb = r.tilePixel(b, bx & 7, bfy);
      const ca = pa ? pa | ((a >> 9) & 0x30) | ((a >> 8) & 128) : 0;
      const cb = pb ? pb | ((b >> 9) & 0x30) | ((b >> 8) & 128) : 0;
      let sprite = 0;
      for (const piece of active) {
        // The console draws people from the newest camera, a little ahead of the ground.
        let dx = screen + at.x - piece.x;
        let dy = y - 32 + at.y - piece.y;
        if (dx < 0 || dx >= piece.width) continue;
        const tile = piece.tile;
        if (tile & 0x800) dx = piece.width - 1 - dx;
        if (tile & 0x1000) dy = piece.height - 1 - dy;
        const entry = (tile & 0x7ff) + (dx >> 3) * (piece.height >> 3) + (dy >> 3);
        const pen = r.tilePixel(entry, dx & 7, dy & 7);
        if (pen) {
          sprite = pen | ((tile >> 9) & 0x30) | ((tile >> 8) & 128);
          break;
        }
      }
      const index = r.front(sprite, ca, cb);
      pixels[row + i] = r.rgb[index < 0 ? g.vdp.reg[7] & 63 : index];
    }
  }
}

export function wideView(g: Genesis): WideViewRules {
  const renderer = wideRenderer(g);
  let id = 0;
  const at: Place = { ground: 0, distance: 0, x: 0, y: 0 };
  let pieces: Piece[] = [];
  const view: WideViewRules = {
    viewWidth: 320,
    viewHeight: 224,
    movesPanels: true,
    panelsAtEdges: true,
    forceConsole: false,
    scene: "console",
    beforeFrame() {
      if (!renderer) return false;
      id = !view.forceConsole && view.viewWidth > 320 ? room(g) : 0;
      if (id && !settled(g, id)) id = 0;
      view.scene = ["console", "town", "approach", "mine", "shaft", "mine-lower"][id];
      if (id) {
        at.ground = entry(g.ram, 0xe23a, 0xd8c4);
        at.distance = entry(g.ram, 0xe23e, 0xd8c6);
        at.x = at.ground + s16(g.ram, 0xd8c4);
        at.y = u16(g.ram, 0xdc48);
        pieces = objects(g);
      }
      renderer.around = "none";
      const extra = id ? view.viewWidth - 320 : 0;
      return renderer.setView(extra >> 1, extra - (extra >> 1), 0, 0);
    },
  };
  if (renderer) {
    const draw = renderer.renderLine.bind(renderer);
    let visible = false;
    renderer.renderLine = (y) => {
      draw(y);
      if (y === 0) visible = !!id && !isDark(g);
      if (visible && g.vdp.reg[1] & 64) Lines.draw(renderer, g, y, id, at, pieces, view.panelsAtEdges);
    };
  }
  return view;
}
