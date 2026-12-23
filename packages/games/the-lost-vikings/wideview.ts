import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { type MapSource, wideRenderer } from "../../wideview/render.ts";
import { theLostVikings } from "../catalogue/games.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { area, cell, playing } from "./level.ts";
import { FarObjects } from "./objects.ts";

// Split the 320-pixel top HUD bar at the divider between Baleog and Olaf
// (column 23, x = 184..191): Erik and Baleog go top-left, Olaf and the trash
// can go top-right.
const HUD_SPLIT = 188;

class LevelView implements MapSource, WideViewRules {
  viewWidth = 320;
  viewHeight = 224;
  panelsAtEdges = false;
  readonly movesPanels = true;
  forceConsole = false;
  scene = "console";
  topPanel = 48;
  readonly topPanelSplit = HUD_SPLIT;
  topPanelInMiddle = true;
  primary = 0;
  maskLeft = 0;
  parkedY = 1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly extraEntry = new Int16Array(256 * 4);
  extraCount = 0;
  readonly mapTiles: Uint8Array;
  readonly coverRgb = new Uint8Array(6);
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  private cols = 0;
  private rows = 0;
  private readonly machine: Genesis;
  private readonly supported: boolean;
  private readonly objects: FarObjects;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.supported = theLostVikings.identify(machine.rom).support === "supported";
    this.objects = new FarObjects(machine.rom);
    this.mapTiles = this.objects.mapTiles;
  }

  cover(x: number, y: number) {
    return x < 0 || y < 0 || x >= this.cols || y >= this.rows ? 1 : 0;
  }

  tile(layer: number, x: number, y: number) {
    const { rom, ram } = this.machine;
    if (layer === 0 && this.cover(x, y)) return 0;
    if (layer === 1) {
      // The drifting background also repeats to the left and above its grid.
      const width = 2 * u16(ram, 0x9ad8),
        height = 2 * u16(ram, 0x9ada);
      if (!width || !height) return 0;
      if (x < 0) x = ((x % width) + width) % width;
      if (y < 0) y = ((y % height) + height) % height;
    }
    return cell(rom, ram, layer, x, y);
  }

  // The camera can be a step ahead of the displayed frame. Use the scroll
  // words sent to the chip, including the window offset and any shake.
  private place() {
    const { ram, vdp } = this.machine;
    const table = (vdp.reg[13] & 63) << 10;
    for (let layer = 0; layer < 2; layer++) {
      const i = 0x9738 + 4 * layer;
      const x = -s16(ram, i);
      const y = s16(ram, i + 2);
      const h = u16(vdp.vram, table + layer * 2);
      const v = vdp.vsram[layer];
      this.scrollX[layer] = h;
      this.scrollY[layer] = v;
      this.originX[layer] = x + (((-h - x + 256) & 511) - 256);
      this.originY[layer] = y + (((v - y + 128) & 255) - 128);
    }
  }

  // Plane A behind the inventory contains old rows. Sample full
  // cells below the window, across the playfield.
  private matches() {
    const { vdp } = this.machine;
    const base = (vdp.reg[2] & 56) << 10;
    const x = this.originX[0],
      y = this.originY[0];
    for (let row = (y + this.topPanel + 7) >> 3; row < (y + 224) >> 3; row += 4) {
      for (let col = (x + 7) >> 3; col < (x + 320) >> 3; col += 4) {
        const at = base + (row & 31) * 128 + (col & 63) * 2;
        if (u16(vdp.vram, at) !== this.tile(0, col, row)) return false;
      }
    }
    return true;
  }

  // Supply loaded off-screen sprites and unwoken level placements, and keep
  // the eight HUD sprite slots (0..7) out of the scenery revealed under the bar.
  ready() {
    this.extraCount = 0;
    this.spriteSet.fill(0);
    if (isDark(this.machine)) return false;
    this.place();
    if (!this.matches()) return false;
    if (!this.topPanelInMiddle) {
      for (let i = 0; i < 8; i++) {
        this.spriteSet[i] = 1;
        this.spriteEntry[i * 4 + 1] = -4096;
      }
    }
    const w = Math.max(0, this.viewWidth - 320);
    const h = Math.max(0, this.viewHeight - 224);
    this.extraCount = this.objects.fill(
      this.machine,
      this.originX[0],
      this.originY[0],
      w >> 1,
      w - (w >> 1),
      h >> 1,
      h - (h >> 1),
      this.extraEntry,
    );
    const { vdp } = this.machine;
    const table = (vdp.reg[5] & 0x7e) << 9;
    for (const first of this.objects.unsent) {
      for (let i = 8; i < 80; i++) {
        const tile = u16(vdp.vram, table + i * 8 + 4) & 0x7ff;
        if (tile < first || tile >= first + 16) continue;
        this.spriteSet[i] = 1;
        this.spriteEntry[i * 4 + 1] = -4096;
      }
    }
    return true;
  }

  beforeFrame() {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const w = Math.max(0, this.viewWidth - 320);
    const h = Math.max(0, this.viewHeight - 224);
    const m = this.machine;
    const size = this.supported && !this.forceConsole && (w || h) && playing(m) && area(m.ram);
    this.scene = "console";
    this.extraCount = 0;
    this.topPanelInMiddle = !this.panelsAtEdges;
    renderer.map = this;
    renderer.around = "none";
    if (!size || m.vdp.reg[16] !== 1 || m.vdp.reg[11] & 7) return renderer.setView(0, 0, 0, 0);
    this.objects.beforeFrame(m);
    this.cols = size[0] >> 3;
    this.rows = size[1] >> 3;
    this.place();
    if (!this.matches()) return renderer.setView(0, 0, 0, 0);
    this.scene = "level";
    renderer.around = "map";
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }
}

export function wideView(machine: Genesis) {
  return new LevelView(machine);
}
