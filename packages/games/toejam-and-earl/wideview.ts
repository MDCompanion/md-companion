// ToeJam & Earl (Sega Genesis, US revision 00): wide view from the 19 x 26 level map in work RAM
// ($FF81AA) and the game's own base/overlay metatile tables in ROM ($09849C / $09FE9C), plus the
// repeating parallax cloud/starfield plane in VRAM and off-screen objects (sprites.ts). Pure.
// Never writes the game's memory.

import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";
import { u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { MISMATCH_LIMIT, SizeChooser, showSize } from "../shared/widesize.ts";
import { MAP_COLS, MAP_ROWS, RAM } from "./level.ts";
import { FarSprites } from "./sprites.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** Height of the bottom status bar window (VDP reg 18 = $97 -> rows 23..27 = 40 pixels). */
const STATUS_BAR_HEIGHT = 40;
/** Visible playfield tile rows above the bottom status bar. */
const FIELD_ROWS = 23;
/** Split column for the bottom status bar so Player 1's center icon (x=152..167) stays whole. */
const STATUS_BAR_SPLIT = 168;
/** Sky/cloud metatile ID used beyond the 19 x 26 map bounds. */
const SKY_TILE = 0x0052;
/** SAT slots reserved for the bottom status bar's HUD sprites (11..22). */
const HUD_SPRITE_FIRST = 11;
const HUD_SPRITE_END = 23;

/** ROM tables for 16 x 8 metatile VDP name entries (US revision 00; ROM $001612 and $001670). */
export const BASE_TILE_TABLE = 0x09849c;
export const OVERLAY_TILE_TABLE = 0x09fe9c;

function rom16(rom: Uint8Array, addr: number): number {
  return (rom[addr] << 8) | rom[addr + 1];
}

/** True when the VDP is in the standard 1-screen island play layout (320 wide, 64x32 planes, bottom bar). */
export function playLayout(machine: Genesis): boolean {
  const r = machine.vdp.reg;
  return (r[12] & 1) !== 0 && r[16] === 0x01 && (r[11] & 7) === 0 && r[17] === 0 && r[18] === 0x97;
}

/** True when Player 1 is on an island level in single-screen play (not title, menus, map or split screen). */
export function inPlay(machine: Genesis): boolean {
  const level = machine.ram[RAM.p1MapLevel];
  if (level < 1 || level > 26) return false;
  if (machine.ram[RAM.splitScreen] !== 0) return false;
  return playLayout(machine);
}

/**
 * Decodes one 8 x 8 Plane A VDP name-table entry for world tile `(cellX, cellY)` from the 19 x 26
 * level map in work RAM (`$FF81AA`) and the ROM base/overlay tables (`$09849C`, `$09FE9C`).
 * Matches the game's own tile renderer at ROM `$01ED9A` / `$001612` / `$001670`.
 */
export function mapCellEntry(rom: Uint8Array, ram: Uint8Array, cellX: number, cellY: number): number {
  const col = (cellX >> 4) - 1;
  const row = (cellY >> 3) - 1;
  const word = col >= 0 && col < MAP_COLS && row >= 0 && row < MAP_ROWS ? u16(ram, RAM.p1Map + (row * MAP_COLS + col) * 2) : SKY_TILE;
  const subX = cellX & 15;
  const subY = cellY & 7;
  let entry = 0;
  const ov = (word & 0x1f00) >> 8;
  if (ov !== 0) {
    if ((ov & 0x10) !== 0) {
      const id = (ov & 0x0f) - 1;
      if (id >= 0) {
        entry = rom16(rom, OVERLAY_TILE_TABLE + (id << 8) + (subY << 5) + ((15 - subX) << 1));
        if (entry !== 0) entry ^= 0x0800;
      }
    } else {
      const id = ov - 1;
      entry = rom16(rom, OVERLAY_TILE_TABLE + (id << 8) + (subY << 5) + (subX << 1));
    }
  }
  if (entry === 0) {
    const base = word & 0xff;
    if ((base & 0x80) !== 0) {
      const id = base & 0x7f;
      entry = rom16(rom, BASE_TILE_TABLE + (id << 8) + (subY << 5) + ((15 - subX) << 1)) ^ 0x0800;
    } else {
      entry = rom16(rom, BASE_TILE_TABLE + (base << 8) + (subY << 5) + (subX << 1));
    }
  }
  return entry | 0x8000;
}

/** Counts Plane A mismatches against `mapCellEntry` across the 40 x 23 playfield cells above the status bar. */
export function overlapMismatches(machine: Genesis, camX: number, camY: number, limit = MISMATCH_LIMIT): number {
  const vdp = machine.vdp;
  const planeA = (vdp.reg[2] & 0x38) << 10;
  const hscroll = (vdp.reg[13] & 0x3f) << 10;
  const hsA = (vdp.vram[hscroll] << 8) | vdp.vram[hscroll + 1];
  const vsA = vdp.vsram[0];
  const baseCellX = camX >> 3;
  const baseCellY = camY >> 3;
  const vdpBaseX = (-hsA >> 3) & 63;
  const vdpBaseY = (vsA >> 3) & 31;
  let bad = 0;
  for (let dy = 0; dy < FIELD_ROWS; dy++) {
    const vdpY = (vdpBaseY + dy) & 31;
    const worldY = baseCellY + dy;
    for (let dx = 0; dx < 40; dx++) {
      const vdpX = (vdpBaseX + dx) & 63;
      const at = planeA + (vdpY * 64 + vdpX) * 2;
      const got = (vdp.vram[at] << 8) | vdp.vram[at + 1];
      if (got !== mapCellEntry(machine.rom, machine.ram, baseCellX + dx, worldY)) {
        if (++bad > limit) return bad;
      }
    }
  }
  return bad;
}

export class ToeJamWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = true;
  readonly movesPanels = true;
  readonly topPanelSplit = STATUS_BAR_SPLIT;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  readonly coverRgb = new Uint8Array([0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  extraCount = 0;
  readonly extraEntry: Int16Array;
  readonly extraTiles: Uint8Array;

  private readonly machine: Genesis;
  private readonly chooser = new SizeChooser();
  private readonly far: FarSprites;
  private on = false;
  private camX = 0;
  private camY = 0;
  private readonly mapSnap = new Uint8Array(MAP_COLS * MAP_ROWS * 2);

  constructor(machine: Genesis) {
    this.machine = machine;
    this.far = new FarSprites(machine.rom);
    this.extraEntry = this.far.entries;
    this.extraTiles = this.far.tiles;
  }

  get bottomPanel(): number | undefined {
    return this.panelsAtEdges && playLayout(this.machine) ? STATUS_BAR_HEIGHT : undefined;
  }

  beforeFrame(): boolean {
    const m = this.machine;
    const renderer = wideRenderer(m);
    if (!renderer) return false;
    const play = inPlay(m);
    this.on = play;
    const want = play && overlapMismatches(m, u16(m.ram, RAM.camX), u16(m.ram, RAM.camY)) <= MISMATCH_LIMIT ? "wide" : "console";
    const size = this.chooser.step(want, isDark(m));
    const resized = showSize(this, m, renderer, size);
    if (size === "console" || this.forceConsole || !play) {
      this.extraCount = 0;
      return resized;
    }

    this.camX = u16(m.ram, RAM.camX);
    this.camY = u16(m.ram, RAM.camY);
    this.mapSnap.set(m.ram.subarray(RAM.p1Map, RAM.p1Map + this.mapSnap.length));

    // Layer 0 (Plane A): island map. originX + scrollX = 0 and originY - scrollY = 0 (multiples of 8).
    this.originX[0] = this.camX;
    this.originY[0] = this.camY;
    this.scrollX[0] = -this.camX;
    this.scrollY[0] = this.camY;

    // Layer 1 (Plane B): repeating 64 x 32 parallax sky/clouds read directly from VRAM.
    const hscroll = (m.vdp.reg[13] & 0x3f) << 10;
    const hsB = (m.vdp.vram[hscroll + 2] << 8) | m.vdp.vram[hscroll + 3];
    const vsB = m.vdp.vsram[1];
    this.originX[1] = -hsB;
    this.originY[1] = vsB;
    this.scrollX[1] = hsB;
    this.scrollY[1] = vsB;

    const wide = Math.max(SCREEN_WIDTH, this.viewWidth | 0);
    const high = Math.max(SCREEN_HEIGHT, this.viewHeight | 0);
    const left = (wide - SCREEN_WIDTH) >> 1;
    const right = wide - SCREEN_WIDTH - left;
    const top = (high - SCREEN_HEIGHT) >> 1;
    const bottom = high - SCREEN_HEIGHT - top;
    this.far.take(m.ram, m.ram[RAM.p1MapLevel], this.camX, this.camY, left, right, top, bottom);
    this.extraCount = this.far.count;

    renderer.map = this;
    return resized;
  }

  ready(_renderer: WideRenderer): boolean {
    if (!this.on || isDark(this.machine) || !inPlay(this.machine)) return false;
    this.spriteSet.fill(0);
    // When the bottom status bar is lifted to the corners, keep its HUD sprites (11..22) in the
    // captured console strip while hiding their copies in the map drawn behind where the bar was.
    if (this.bottomPanel) {
      for (let i = HUD_SPRITE_FIRST; i < HUD_SPRITE_END; i++) {
        this.spriteSet[i] = 1;
        this.spriteEntry[i * 4 + 1] = -1024;
      }
    }
    return overlapMismatches(this.machine, this.camX, this.camY, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 0) {
      const col = (cellX >> 4) - 1;
      const row = (cellY >> 3) - 1;
      const word = col >= 0 && col < MAP_COLS && row >= 0 && row < MAP_ROWS ? u16(this.mapSnap, (row * MAP_COLS + col) * 2) : SKY_TILE;
      const subX = cellX & 15;
      const subY = cellY & 7;
      const rom = this.machine.rom;
      let entry = 0;
      const ov = (word & 0x1f00) >> 8;
      if (ov !== 0) {
        if ((ov & 0x10) !== 0) {
          const id = (ov & 0x0f) - 1;
          if (id >= 0) {
            entry = rom16(rom, OVERLAY_TILE_TABLE + (id << 8) + (subY << 5) + ((15 - subX) << 1));
            if (entry !== 0) entry ^= 0x0800;
          }
        } else {
          const id = ov - 1;
          entry = rom16(rom, OVERLAY_TILE_TABLE + (id << 8) + (subY << 5) + (subX << 1));
        }
      }
      if (entry === 0) {
        const base = word & 0xff;
        if ((base & 0x80) !== 0) {
          const id = base & 0x7f;
          entry = rom16(rom, BASE_TILE_TABLE + (id << 8) + (subY << 5) + ((15 - subX) << 1)) ^ 0x0800;
        } else {
          entry = rom16(rom, BASE_TILE_TABLE + (base << 8) + (subY << 5) + (subX << 1));
        }
      }
      return entry | 0x8000;
    }
    // Layer 1 (Plane B): repeating 64 x 32 parallax sky/clouds from VRAM.
    const vdp = this.machine.vdp;
    const planeB = (vdp.reg[4] & 0x07) << 13;
    const at = planeB + ((cellY & 31) * 64 + (cellX & 63)) * 2;
    return (vdp.vram[at] << 8) | vdp.vram[at + 1];
  }

  cover(): number {
    return 0;
  }
}
