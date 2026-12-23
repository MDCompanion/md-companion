import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";

type Piece = { x: number; y: number; size: number; attr: number };
function same(a: Piece, b: Piece) {
  return a.x === b.x && a.y === b.y && a.size === b.size && a.attr === b.attr;
}

// Each loop has already worked out flips, position and the tile number at
// its horizontal clip. The second loop still adds the mapping's tile offset.
const clips = [0x50136, 0x502f0];
export function knownBuilder(rom: Uint8Array) {
  return clips.every((pc) => u16(rom, pc) === 0xc46 && u16(rom, pc + 2) === 96 && u16(rom, pc + 8) === 448);
}
export class Pieces {
  private passes = Array.from({ length: 4 }, () => ({ frame: -1, pieces: [] as Piece[] }));
  readonly entries = new Int16Array(80 * 4);
  private previous = -1;
  constructor(m: Genesis) {
    if (!knownBuilder(m.rom)) return;
    for (const pc of clips) {
      m.onExec(pc, () => {
        const pass = this.passes[m.frame & 3];
        if (pass.frame !== m.frame) {
          pass.frame = m.frame;
          pass.pieces.length = 0;
        }
        const r = m.cpu.r,
          x = ((r[6] << 16) >> 16) - 128,
          y = (r[7] << 16) >> 16;
        if (x < -120 || x >= 408 || y <= -32 || y >= 224) return;
        const second = pc === 0x502f0;
        // Only read mapping data in ROM or work RAM, never I/O.
        const p = (second ? r[11] : r[12]) & 0xffffff;
        const buf = p >= 0xff0000 ? m.ram : m.rom;
        const at = p >= 0xff0000 ? p & 65535 : p;
        if (at + (second ? 6 : 2) > buf.length) return;
        const size = buf[at + (second ? 3 : 1)] & 15;
        const attr = (r[3] + (second ? u16(buf, at + 4) : 0)) & 65535;
        pass.pieces.push({ x, y, size, attr });
      });
    }
  }
  // The game takes more than one video frame to build a list. Accept a pass
  // only while its in-range pieces match the chip's actual list, including flips.
  collect(frame: number, shown: Piece[]) {
    if (frame !== this.previous + 1) for (const p of this.passes) p.frame = -1;
    this.previous = frame;
    let best = 0,
      count = 0;
    for (let age = 1; age <= 3; age++) {
      const pass = this.passes[(frame - age) & 3];
      if (pass.frame < 0 || pass.frame !== frame - age) continue;
      let hits = 0;
      for (const p of pass.pieces) {
        if (p.x < -32 || p.x > 320) continue;
        if (!shown.some((q) => same(p, q))) {
          hits = 0;
          break;
        }
        hits++;
      }
      if (hits <= best) continue;
      best = hits;
      count = 0;
      for (const p of pass.pieces) {
        if (p.x >= -32 && p.x <= 320) continue;
        this.entries.set([p.x, p.y, p.size, p.attr], 4 * count++);
        if (count === 80) break;
      }
    }
    return count;
  }
}

// The leading display group has fixed rows and a different tile base in
// each level. Its health strip changes length and even its link order on a hit.
export function display(m: Genesis, width: number, move: boolean, set: Uint8Array, out: Int16Array) {
  const v = m.vdp.vram,
    base = (m.vdp.reg[5] & 126) << 9;
  const shown: Piece[] = [];
  set.fill(0);
  let hud = move;
  for (let n = 0, i = 0; n < 80 && i < 80; n++) {
    const at = base + 8 * i;
    const x = (u16(v, at + 6) & 511) - 128,
      y = (u16(v, at) & 511) - 128,
      size = v[at + 2] & 15,
      attr = u16(v, at + 4);
    const left = (y === 195 || y === 200) && x >= 15 && x <= 55;
    const right = (y === 8 || y === 19) && x >= 207 && x <= 304;
    hud = hud && (attr & 0xe000) === 0xa000 && (left || right);
    if (hud) {
      const gap = left ? 15 : 8;
      const shift = (width - 320) / 2 - (Math.round((gap * width) / 320) - gap);
      out.set([x + (left ? -Math.ceil(shift) : Math.floor(shift)), y, size, attr], 4 * i);
      set[i] = 2;
    }
    shown.push({ x, y, size, attr });
    i = v[at + 3] & 127;
    if (!i) break;
  }
  return shown;
}
