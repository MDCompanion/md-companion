// The park is drawn afresh with a fixed shear on B and straight buildings
// on A. Both planes are local to the camera, even after a long crossing.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { wideRenderer, type MapSource } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { showSize, SizeChooser } from "../shared/widesize.ts";
import { camera, cell, inPark } from "./park.ts";
import { Buildings, parkSprites, type Point } from "./objects.ts";

// $3396..$3500 and $3EE6..$3F80. Each square holds a 3 by 2 stamp.
// The bottom two rows of the map are replaced by a fixed fill.
export function ground(r: Uint8Array, rom: Uint8Array, x: number, y: number): number {
  const col = Math.floor(x / 3),
    row = y >> 1;
  const sub = x - col * 3 + 3 * (y & 1);
  let code = 0;
  if (row >= 46) code = 241;
  else if (col < 0 || col >= 48 || row < 0) code = row === 44 ? 237 : row === 45 ? 239 : 0;
  else {
    const a = cell(col, row),
      f = r[a + 3];
    code = f & 32 ? 54 + (((f >> 6) + 1) & 3) : r[a + 2];
    if ((sub === 0 && f & 4) || (sub === 1 && f & 1) || (sub === 2 && f & 2)) code = 242;
  }
  if (code >= 243) return 0;
  return (u16(rom, 0x71194 + code * 12 + sub * 2) + 0x43e) & 65535;
}

export function layout(m: Genesis): boolean {
  const { reg, vram, vsram } = m.vdp;
  return (
    u16(m.ram, 0x26) === 0 &&
    inPark(m.ram) &&
    reg[2] === 0x30 &&
    reg[4] === 7 &&
    reg[5] === 0x78 &&
    reg[11] === 3 &&
    reg[12] === 0x81 &&
    reg[13] === 0x3d &&
    reg[16] === 1 &&
    vsram[0] === 0 &&
    vsram[1] === 0 &&
    u16(vram, 0xf402) === 0xff98 &&
    u16(vram, 0xf602) === 0xffd8
  );
}

// Compare whole cells on B, accounting for the half-pixel shear on each
// line. The menu can replace cells in the middle of the plane.
export function matches(m: Genesis, cam: Point, terrain: Uint8Array = m.ram, old?: Point): boolean {
  let suffix = false;
  for (let j = 0; j < 25; j++) {
    const shift = 104 - 4 * j;
    for (let i = (shift + 7) >> 3; i < (320 + shift) >> 3; i++) {
      // A path tool previews its next 3 by 2 square directly under the cursor.
      if (i >= 24 && i < 27 && j >= 12 && j < 14) continue;
      const actual = u16(m.vdp.vram, 0xe000 + 128 * j + 2 * i);
      if (m.ram[0xcda4] && actual === 0xe7fc) continue;
      // A square can change to $6C..$6E before the game next streams
      // the ground. Recognise only a plain grass stamp there.
      const col = Math.floor(i / 3) + cam.x - 8,
        row = cam.y - 6 + (j >> 1);
      if (
        col >= 0 &&
        col < 48 &&
        row >= 0 &&
        row < 46 &&
        terrain[cell(col, row) + 2] >= 108 &&
        terrain[cell(col, row) + 2] <= 110 &&
        actual === 0x43e + (i % 3) + 3 * (j & 1)
      )
        continue;
      if (!suffix && ground(terrain, m.rom, (cam.x - 8) * 3 + i, (cam.y - 6) * 2 + j) === actual) continue;
      // At line zero a busy DMA may have replaced only the first part
      // of the plane. The entire suffix must agree with the old camera.
      if (!old || ground(terrain, m.rom, (old.x - 8) * 3 + i, (old.y - 6) * 2 + j) !== actual) return false;
      suffix = true;
    }
  }
  return true;
}

export class ParkView implements WideViewRules, MapSource {
  viewWidth = 320;
  viewHeight = 224;
  panelsAtEdges = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  readonly coverRgb = new Uint8Array(6);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(320);
  readonly extraEntry = new Int16Array(4 * 256);
  extraCount = 0;
  private readonly buildings = new Buildings();
  readonly mapTiles = this.buildings.tiles;
  private readonly size = new SizeChooser();
  private readonly m: Genesis;
  private shown: Point | null = null;
  private previous: Point | null = null;
  private painted = new Uint8Array(0x5b1c);
  private pending = new Uint8Array(0x5b1c);
  private fresh = false;
  private lastFrame = -2;
  private terrain: Uint8Array;
  drawn = false;
  constructor(m: Genesis) {
    this.m = m;
    this.terrain = m.ram;
    // The game changes a square before repainting it. Keep the ground
    // as of the plane builder, then pair it with the sprite upload.
    m.onExec(0x3396, () => {
      if (!layout(m)) return;
      this.pending.set(m.ram.subarray(0x371c, 0x5b1c), 0x371c);
      this.fresh = true;
    });
    m.onExec(0x53b2, () => {
      if (!layout(m)) return;
      this.previous = this.shown;
      this.shown = camera(m.ram);
      if (this.fresh) {
        [this.painted, this.pending] = [this.pending, this.painted];
        this.terrain = this.painted;
        this.fresh = false;
      }
      if (this.size.current === "wide") this.extraCount = parkSprites(m.ram, m.rom, this.shown, this.extraEntry);
    });
  }
  cover(_x: number, y: number): number {
    return y < 0 || y >= 25 ? 1 : 0;
  }
  tile(layer: number, x: number, y: number): number {
    return layer === 0 ? this.buildings.read(x, y) : ground(this.terrain, this.m.rom, x, y);
  }
  ready(): boolean {
    const m = this.m;
    this.drawn = false;
    if (!layout(m) || isDark(m)) return false;
    // The camera changes several frames before the new plane arrives.
    let p = this.shown ?? camera(m.ram);
    if (!matches(m, p, this.terrain)) {
      // On a busy pass the transfer of B and the sprite upload can
      // straddle the first visible line. Accept only a matching plane.
      const current = camera(m.ram);
      if (matches(m, current, this.terrain)) p = current;
      else if (this.previous && matches(m, this.previous, this.terrain)) {
        p = this.previous;
      } else if (matches(m, current, m.ram, p)) {
        p = current;
        this.terrain = m.ram;
      } else return false;
    }
    this.originX[1] = (p.x - 8) * 24;
    this.originY[1] = (p.y - 6) * 16;
    this.buildings.draw(m.ram, m.rom, p);

    this.drawn = true;
    return true;
  }
  beforeFrame(): boolean {
    this.drawn = false;
    const renderer = wideRenderer(this.m);
    if (!renderer) return false;
    renderer.map = this;
    const want = !this.forceConsole && this.viewWidth > 320 && layout(this.m);
    // A restored state has its own pending transfers and sprite list.
    if (!want || this.m.frame !== this.lastFrame + 1) {
      this.previous = null;
      this.shown = null;
      this.fresh = false;
      this.terrain = this.m.ram;
      this.extraCount = 0;
    }
    this.lastFrame = this.m.frame;
    const size = this.size.step(want ? "wide" : "console", isDark(this.m), !want);
    // The game only defines the slant for its own scanlines.
    const view = { scene: "", viewWidth: this.viewWidth, viewHeight: 224, forceConsole: this.forceConsole };
    const changed = showSize(view, this.m, renderer, size);
    this.scene = view.scene;
    return changed;
  }
}
export const wideView = (m: Genesis) => new ParkView(m);
