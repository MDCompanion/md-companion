// The live field expands from the game's own block definitions and currently loaded map.
// Address structure reference: https://github.com/OriginalSwayze/crusader-of-centy-recomp/blob/main/runtime/src/widescreen.c
// Confirmed independently against both console name-table scroll and tile entries.
import { placeHud } from "./hud.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { SizeChooser, showSize } from "../shared/widesize.ts";

const MAP = 0x2c04;
const BLOCKS = 0;
const CAMERA_FIELDS = 0xa4d0;

interface Field {
  area: number;
  layer: number;
  stride: number;
  rows: number;
  x: number;
  y: number;
  hs: number;
  vs: number;
}

/** The normal scrolling field uses a 64 by 32 cell hardware plane, arranged in 16-pixel blocks. */
export function field(machine: Genesis): Field | null {
  const { ram, vdp } = machine;
  const { reg, vram, vsram } = vdp;
  const area = u16(ram, 0xfe76);
  if (!area || area === 0xffff || !u16(ram, 0xac00) || u16(ram, 0xa4de)) return null;
  if (!(reg[12] & 1) || reg[16] !== 1 || reg[11] & 7) return null;
  const stride = u16(ram, 0xa518),
    rows = u16(ram, 0xa51c) + 1;
  if (!stride || stride & 1 || u16(ram, 0xa51a) !== stride - 2 || MAP + stride * rows > CAMERA_FIELDS) return null;

  const bx = s16(ram, 0xa504),
    by = s16(ram, 0xa506);
  const px = u16(ram, 0xa50c),
    py = u16(ram, 0xa50e);
  if (px >= 32 || py >= 16) return null;
  // The town streams plane B. Indoor rooms can instead stream plane A; identify the table by
  // the game's actual VRAM write pointer, rather than a list of area numbers.
  const plane = u16(ram, 0xa502) - py * 256 - px * 4;
  const layer = plane === (reg[2] & 0x38) << 10 ? 0 : plane === (reg[4] & 7) << 13 ? 1 : -1;
  if (layer < 0) return null;
  const hs = u16(vram, ((reg[13] & 63) << 10) + layer * 2) & 511;
  const vs = vsram[layer] & 255;
  // The block registers refer to the last streamed row and column; the chip owns the fine scroll.
  // Unwrap their difference across the ring to choose the nearest world pixel.
  const x = bx * 16 + (((-hs - px * 16 + 256) & 511) - 256);
  const y = by * 16 + (((vs - py * 16 + 128) & 255) - 128);
  if (x < 0 || y < 0 || x + 320 > stride * 8 || y + 224 > rows * 16) return null;
  return { area, layer, stride, rows, x, y, hs, vs };
}

/** A map word selects four tile words, in reading order, from the block dictionary. */
export function mapEntry(ram: Uint8Array, stride: number, rows: number, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= stride || y >= rows * 2) return 0;
  const block = u16(ram, MAP + (y >> 1) * stride + (x >> 1) * 2) & 0x3ff;
  return u16(ram, BLOCKS + block * 8 + ((y & 1) * 2 + (x & 1)) * 2);
}

export class CentyWideView implements WideViewRules, MapSource {
  viewWidth = 320;
  viewHeight = 224;
  forceConsole = false;
  panelsAtEdges = true;
  readonly movesPanels = true;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 1;
  readonly coverRgb = new Uint8Array(6);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private current: Field | null = null;
  private readonly chooser = new SizeChooser();
  private readonly machine: Genesis;
  private overlay = 0;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  private place(): Field | null {
    const current = field(this.machine);
    this.current = current;
    if (!current) return null;
    const { reg, vram, vsram } = this.machine.vdp;
    const { layer } = current;
    this.primary = layer;
    this.scrollX[layer] = current.hs;
    this.scrollY[layer] = current.vs;
    this.originX[layer] = current.x;
    this.originY[layer] = current.y;
    const other = 1 - layer;
    this.scrollX[other] = u16(vram, ((reg[13] & 63) << 10) + other * 2) & 511;
    this.scrollY[other] = vsram[other] & 255;
    this.originX[other] = -this.scrollX[other];
    this.originY[other] = this.scrollY[other];
    this.overlay = other === 0 ? (reg[2] & 0x38) << 10 : (reg[4] & 7) << 13;
    return current;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    const current = this.current;
    if (!current) return 0;
    if (layer === current.layer) return mapEntry(this.machine.ram, current.stride, current.rows, cellX, cellY);
    // In the town the moving shadow layer is stored complete in the other hardware plane.
    // Unchecked areas use the ground map alone in the margins until their overlay is verified.
    return current.area === 1 && current.layer === 1
      ? u16(this.machine.vdp.vram, this.overlay + ((cellY & 31) * 64 + (cellX & 63)) * 2)
      : 0;
  }

  cover(cellX: number, cellY: number): number {
    const current = this.current;
    return current && cellX >= 0 && cellX < current.stride && cellY >= 0 && cellY < current.rows * 2 ? 0 : 1;
  }

  ready(renderer: WideRenderer): boolean {
    // If the player loads, an area is changing, or the chip and field disagree, the original centre
    // is still drawn. Never let the stale layout supply margins.
    this.spriteSet.fill(0);
    if (!this.place() || renderer.mapMismatches(this, this.primary, 0) !== 0) return false;
    if (this.panelsAtEdges) placeHud(this.machine, this.spriteSet, this.spriteEntry, this.viewWidth, this.viewHeight);
    return true;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const requested = !this.forceConsole && (this.viewWidth > 320 || this.viewHeight > 224);
    const active = this.place();
    const size = this.chooser.step(requested && active ? "wide" : "console", isDark(this.machine), !requested);
    renderer.map = this;
    return showSize(this, this.machine, renderer, size);
  }
}

export function wideView(machine: Genesis): CentyWideView {
  return new CentyWideView(machine);
}
