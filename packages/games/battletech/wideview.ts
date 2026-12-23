// BattleTech's wide view: in play, the whole mission map drawn past the console's picture from
// the two byte maps in work RAM, through the renderer's "map" source. Off everywhere else (title,
// armoury, briefings).
//
// How the game lays out the screen and the map:
//   H40, planes 64 by 32 cells, one scroll value for the whole screen, the same for both planes;
//   no window plane, the HUD is sprites.
//   The mission map is two byte maps of 100 by 64 blocks (3,200 by 2,048 pixels), row by row:
//   the ground (plane B) at $FF755C and the buildings (plane A) at $FF5C5C, just before it. Each
//   byte names a block of 4 by 4 cells: 16 name-table words at $758F8 + byte * 32 in the ROM, row
//   by row (the table is the mission's: a long in work RAM at $FF0030 points at it). Plane A
//   shows the buildings' words with the priority bit set. Checked on all five missions.
//   Camera x $FF3C00, y $FF3C02 (the console picture's top-left in the world). The plane's own
//   origin is not the world's: the plane shows world pixel (ox + plane x) with ox a multiple of 8
//   that the game picks when it fills the planes (304 by 32, mod 512 by 256, on mission 1). It is
//   found from the camera and the scroll and then confirmed by the cells themselves.
// The console's own picture stays the middle. In the margins, the far objects (objects.ts):
// enemy mechs, vehicles, turrets, pick-ups, explosions, shots in flight and aircraft passing
// over, from their records, with their pictures from the ROM (or, for a shot whose tiles the
// game keeps in video memory, from there), placed where the game itself would draw them
// (WAIT_LOOPS).

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import type { BtObject } from "./objects.ts";
import { TILE_BANK, placeObjects, readAircraft, readObjects, readPool, readShots } from "./objects.ts";
import { u16 as word } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/**
 * The picture grows at a dark frame, or after this many frames of play in a row. Short: the guard
 * (every cell of both planes) never passed off play in any check (title, password, briefings,
 * armoury, pause pages, the failure scene), so it only covers a position loaded mid-mission.
 */
const GROW_AFTER = 8;
/**
 * The game's main loop waits for the vertical interrupt in two loops (ROM $F958 to $F967 and
 * $F9BC to $F9CD: the frame counter at $FF0004 compared until it moves on). Only when the
 * interrupt finds it waiting does the game show a new frame: the planes take the scroll it has
 * worked out ($FF0026, negated, and $FF002A) and the sprites the records' places. Otherwise (a
 * third of the frames in play: the game moves at 20 frames a second) the picture's scroll and
 * sprite table stay as they were. Checked over all five missions.
 */
export const WAIT_LOOPS: [number, number][] = [
  [0xf958, 0xf968],
  [0xf9bc, 0xf9ce],
];
export const SCROLL_X = 0x26;
export const SCROLL_Y = 0x2a;

export const CAMERA_X = 0x3c00;
export const CAMERA_Y = 0x3c02;
export const GROUND = 0x755c;
export const BUILDINGS = 0x5c5c;
export const MAP_COLUMNS = 100;
export const MAP_ROWS = 64;
/** ROM: 32 bytes a block, 16 name-table words, 4 rows of 4 (mission 1's table). */
export const BLOCKS = 0x758f8;
/** Work RAM: a long pointing at the mission's block table ($758F8 on mission 1, $5FB7C on 2, $66E22 on 3, $7D10E on 4, $8478C on 5). */
export const BLOCK_TABLE = 0x30;
const PRIORITY = 0x8000;
const COVER_OUTSIDE = 1;

/** The mission's block table in the ROM, from work RAM; mission 1's when the pointer is not in the ROM. */
export function blockTable(rom: Uint8Array, ram: Uint8Array): number {
  const at = ((ram[BLOCK_TABLE] << 24) | (ram[BLOCK_TABLE + 1] << 16) | (ram[BLOCK_TABLE + 2] << 8) | ram[BLOCK_TABLE + 3]) >>> 0;
  return at >= 0x200 && at + 256 * 32 <= rom.length ? at : BLOCKS;
}

/** The name-table word of world cell (cellX, cellY) from one byte map, or 0 outside the map. */
export function blockEntry(rom: Uint8Array, ram: Uint8Array, map: number, cellX: number, cellY: number): number {
  const bx = cellX >> 2;
  const by = cellY >> 2;
  if (cellX < 0 || cellY < 0 || bx >= MAP_COLUMNS || by >= MAP_ROWS) return 0;
  const block = ram[map + by * MAP_COLUMNS + bx];
  return word(rom, blockTable(rom, ram) + block * 32 + (((cellY & 3) << 2) | (cellX & 3)) * 2);
}

/** Layer 0 (plane A, buildings, with priority) or 1 (plane B, ground). */
export function layerEntry(rom: Uint8Array, ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  if (layer === 0) return blockEntry(rom, ram, BUILDINGS, cellX, cellY) | PRIORITY;
  return blockEntry(rom, ram, GROUND, cellX, cellY);
}

/** The scroll both planes share: horizontal (the chip's word) and vertical, or null when they differ or vary by line. */
export function sharedScroll(machine: Genesis): { h: number; v: number } | null {
  const vdp = machine.vdp;
  if ((vdp.reg[11] & 7) !== 0) return null;
  const table = (vdp.reg[13] & 0x3f) << 10;
  const a = word(vdp.vram, table) & 0x3ff;
  const b = word(vdp.vram, table + 2) & 0x3ff;
  const va = vdp.vsram[0] & 0x3ff;
  const vb = vdp.vsram[1] & 0x3ff;
  if (a !== b || va !== vb) return null;
  return { h: a, v: va };
}

/** True when the main loop is waiting for the vertical interrupt (the next frame shows a new picture). */
export function waitingForFrame(pc: number): boolean {
  return WAIT_LOOPS.some(([from, to]) => pc >= from && pc < to);
}

/** The scroll the planes will have in the frame about to run: the game's own when it is waiting, else the chip's as it is. */
export function nextScroll(machine: Genesis): { h: number; v: number } | null {
  const now = sharedScroll(machine);
  if (!now || !waitingForFrame(machine.cpu.pc)) return now;
  return { h: -word(machine.ram, SCROLL_X) & 0x3ff, v: word(machine.ram, SCROLL_Y) & 0x3ff };
}

/** World pixel at the console picture's top-left, for a plane origin (ox, oy), nearest the camera. */
export function screenOrigin(ox: number, oy: number, h: number, v: number, camX: number, camY: number): { x: number; y: number } {
  let x = ox + (-h & 511);
  x += Math.round((camX - x) / 512) * 512;
  let y = oy + (v & 255);
  y += Math.round((camY - y) / 256) * 256;
  return { x, y };
}

/**
 * How many cells of the console's picture (40 by 28, both planes) differ from the maps read with
 * the plane origin (ox, oy). Counts only; reads the chip's memory and work RAM.
 */
export function contradictions(machine: Genesis, ox: number, oy: number, limit = 2240): number {
  const scroll = sharedScroll(machine);
  if (!scroll) return 2240;
  const vdp = machine.vdp;
  const camX = word(machine.ram, CAMERA_X);
  const camY = word(machine.ram, CAMERA_Y);
  const o = screenOrigin(ox, oy, scroll.h, scroll.v, camX, camY);
  const bases = [(vdp.reg[2] & 0x38) << 10, (vdp.reg[4] & 7) << 13];
  let bad = 0;
  for (let sy = 0; sy < 28; sy++) {
    const wy = o.y + sy * 8;
    const row = ((wy - oy) >> 3) & 31;
    for (let sx = 0; sx < 40; sx++) {
      const wx = o.x + sx * 8;
      const col = ((wx - ox) >> 3) & 63;
      for (let layer = 0; layer < 2; layer++) {
        const at = bases[layer] + (row * 64 + col) * 2;
        if (layerEntry(machine.rom, machine.ram, layer, wx >> 3, wy >> 3) !== word(vdp.vram, at)) {
          if (++bad >= limit) return bad;
        }
      }
    }
  }
  return bad;
}

/** The screen is laid out as in play: display on, H40, no interlace, planes 64 by 32, one scroll. */
export function playLayout(machine: Genesis): boolean {
  const reg = machine.vdp.reg;
  if ((reg[1] & 0x40) === 0) return false;
  if ((reg[12] & 1) === 0 || (reg[12] & 6) !== 0) return false;
  if ((reg[16] & 0x33) !== 0x01) return false;
  const camX = word(machine.ram, CAMERA_X);
  const camY = word(machine.ram, CAMERA_Y);
  if (camX > MAP_COLUMNS * 32 - SCREEN_WIDTH || camY > MAP_ROWS * 32 - SCREEN_HEIGHT) return false;
  // An empty plane would match an empty map: the ground under the camera must be there.
  const at = GROUND + ((camY + 112) >> 5) * MAP_COLUMNS + ((camX + 160) >> 5);
  return machine.ram[at] !== 0;
}

/** Everything the margins draw: mechs, vehicles and turrets, pick-ups and explosions, shots in flight, aircraft passing over. */
export function farObjects(rom: Uint8Array, ram: Uint8Array): BtObject[] {
  return [...readObjects(rom, ram), ...readPool(rom, ram), ...readShots(rom, ram), ...readAircraft(rom, ram)];
}

/**
 * The status display (the damage bar, the number and the weapon at the top left; the pair at the
 * top right): sprites 0 to 3 of the game's list, 32 by 16 pixels each, tiles $6E0 to $6FF, at
 * x 16, 48, 240, 272 and y 16 on the console's picture (no other sprite was seen with those tiles).
 */
export const HUD_SPRITES = 4;
const HUD_TILES = 0x6e0;

/**
 * The status display moved to the edges of a `viewW` by `viewH` picture, each half (left pair, right
 * pair) the same fraction of the picture from its nearest edges as on the console's: x 16 of 320
 * from the left is 32 of 640. Writes the four sprites' entries to `out` (as MapSource.spriteEntry,
 * from the console picture's top-left) and returns 4, or 0 when the sprites are not the display or a
 * moved half would still touch the console's picture (the margins alone draw moved sprites).
 */
export function hudPlaces(vram: Uint8Array, table: number, viewW: number, viewH: number, out: Int16Array): number {
  const left = (viewW - SCREEN_WIDTH) >> 1;
  const top = (viewH - SCREEN_HEIGHT) >> 1;
  const at = (i: number) => (table + i * 8) & 0xffff;
  for (let i = 0; i < HUD_SPRITES; i++) if ((word(vram, at(i) + 4) & 0x7e0) !== HUD_TILES) return 0;
  /** Where an edge `gap` pixels from the console's edge goes: the same fraction of the bigger side. */
  const scaled = (gap: number, from: number, to: number) => Math.round((gap * to) / from);
  for (const first of [0, 2]) {
    let x0 = 0x7fff,
      y0 = 0x7fff,
      x1 = -0x8000,
      y1 = -0x8000;
    for (let i = first; i < first + 2; i++) {
      const size = vram[at(i) + 2];
      const x = (word(vram, at(i) + 6) & 0x1ff) - 128;
      const y = (word(vram, at(i)) & 0x1ff) - 128;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + (((size >> 2) & 3) + 1) * 8);
      y1 = Math.max(y1, y + ((size & 3) + 1) * 8);
    }
    const dx =
      x0 + x1 < SCREEN_WIDTH
        ? scaled(x0, SCREEN_WIDTH, viewW) - left - x0
        : viewW - scaled(SCREEN_WIDTH - x1, SCREEN_WIDTH, viewW) - left - x1;
    const dy =
      y0 + y1 < SCREEN_HEIGHT
        ? scaled(y0, SCREEN_HEIGHT, viewH) - top - y0
        : viewH - scaled(SCREEN_HEIGHT - y1, SCREEN_HEIGHT, viewH) - top - y1;
    const outside = x1 + dx <= 0 || x0 + dx >= SCREEN_WIDTH || y1 + dy <= 0 || y0 + dy >= SCREEN_HEIGHT;
    if (!outside) return 0;
    for (let i = first; i < first + 2; i++) {
      out[i * 4] = (word(vram, at(i) + 6) & 0x1ff) - 128 + dx;
      out[i * 4 + 1] = (word(vram, at(i)) & 0x1ff) - 128 + dy;
      out[i * 4 + 2] = vram[at(i) + 2];
      out[i * 4 + 3] = word(vram, at(i) + 4);
    }
  }
  return HUD_SPRITES;
}

/**
 * The status display where the console has it: the four sprites' entries as the game's list has
 * them, written to `out`; 4, or 0 when they are not the display. For a zoom that cuts the picture
 * when the margins cannot take the halves (hudPlaces gives 0): moved by nothing, the renderer
 * keeps each pair whole inside what the screen shows.
 */
export function hudInPlace(vram: Uint8Array, table: number, out: Int16Array): number {
  const at = (i: number) => (table + i * 8) & 0xffff;
  for (let i = 0; i < HUD_SPRITES; i++) if ((word(vram, at(i) + 4) & 0x7e0) !== HUD_TILES) return 0;
  for (let i = 0; i < HUD_SPRITES; i++) {
    out[i * 4] = (word(vram, at(i) + 6) & 0x1ff) - 128;
    out[i * 4 + 1] = (word(vram, at(i)) & 0x1ff) - 128;
    out[i * 4 + 2] = vram[at(i) + 2];
    out[i * 4 + 3] = word(vram, at(i) + 4);
  }
  return HUD_SPRITES;
}

export class BattleTechWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  /** The Display row "Status bars": the status display at the edges of a bigger picture (the player's default), or where the console has it. */
  panelsAtEdges = true;
  readonly movesPanels = true;
  forceConsole = false;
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
  /** The far objects (objects.ts), drawn in the margins only, with their tiles from the ROM. */
  extraCount = 0;
  readonly extraEntry = new Int16Array(80 * 4);
  readonly extraTiles = new Uint8Array(TILE_BANK);
  /** The plane's origin in the world, mod 512 by 256, last confirmed; -1 before. */
  planeX = -1;
  planeY = -1;
  private on = false;
  private waited = 0;
  /** The far objects have been placed since the view came on. */
  private placed = false;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  /** A loaded position: the far objects are placed again from its records on the first frame. */
  stateLoad(): void {
    this.placed = false;
  }

  cover(cellX: number, cellY: number): number {
    return cellX < 0 || cellY < 0 || cellX >= MAP_COLUMNS * 4 || cellY >= MAP_ROWS * 4 ? COVER_OUTSIDE : 0;
  }

  /** Read when the frame's first line is drawn, from the sprite table the frame shows. */
  ready(): boolean {
    const vdp = this.machine.vdp;
    const table = (vdp.reg[5] & 0x7e) << 9;
    let moved = this.on && this.panelsAtEdges ? hudPlaces(vdp.vram, table, this.viewWidth, this.viewHeight, this.spriteEntry) : 0;
    // Margins too narrow for the halves, and a zoom that cuts the picture: each pair stays where the
    // console has it across, kept inside what the screen shows.
    const r = wideRenderer(this.machine);
    if (!moved && this.on && this.panelsAtEdges && r && (r.seenWidth < r.outWidth || r.seenHeight < r.outHeight))
      moved = hudInPlace(vdp.vram, table, this.spriteEntry);
    // 2: drawn only where spriteEntry puts it, left out of the console's middle (MapSource.spriteSet).
    this.spriteSet.fill(moved ? 2 : 0, 0, HUD_SPRITES);
    return this.on;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    return layerEntry(this.machine.rom, this.machine.ram, layer, cellX, cellY);
  }

  /**
   * In play, and both planes on the console's picture are the maps exactly. Tries the plane origin
   * last confirmed, then the one the camera and scroll give, then its neighbours a cell away.
   */
  inPlay(): boolean {
    const m = this.machine;
    if (!playLayout(m)) return false;
    const scroll = sharedScroll(m);
    if (!scroll) return false;
    const camX = word(m.ram, CAMERA_X);
    const camY = word(m.ram, CAMERA_Y);
    const ex = (camX - (-scroll.h & 511) + 4) & 511 & ~7;
    const ey = (camY - (scroll.v & 255) + 4) & 255 & ~7;
    const tries: [number, number][] = [];
    if (this.planeX >= 0) tries.push([this.planeX, this.planeY]);
    for (const dy of [0, -8, 8]) for (const dx of [0, -8, 8]) tries.push([(ex + dx) & 511, (ey + dy) & 255]);
    for (const [ox, oy] of tries) {
      if (contradictions(m, ox, oy, 1) === 0) {
        this.planeX = ox;
        this.planeY = oy;
        return true;
      }
    }
    return false;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && this.inPlay();
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "mission" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) {
      this.extraCount = 0;
      this.placed = false;
      return renderer.setView(0, 0, 0, 0);
    }
    // The planes and the game's sprites change only on a frame that finds the main loop waiting
    // (WAIT_LOOPS): then the scroll is the game's own and its sprites are the records as they are
    // now. So the far objects are placed on that scroll from the records now, and on a frame that
    // shows no new picture they stay as they were, as the game's own do: an object crossing the
    // console's edge keeps its place.
    const scroll = nextScroll(this.machine)!;
    const fresh = waitingForFrame(this.machine.cpu.pc) || !this.placed;
    const o = screenOrigin(
      this.planeX,
      this.planeY,
      scroll.h,
      scroll.v,
      word(this.machine.ram, CAMERA_X),
      word(this.machine.ram, CAMERA_Y),
    );
    if (fresh) {
      const rom = this.machine.rom;
      const ram = this.machine.ram;
      this.extraCount = placeObjects(rom, farObjects(rom, ram), o.x, o.y, this.extraEntry, this.extraTiles, this.machine.vdp.vram);
    }
    this.placed = true;
    for (let layer = 0; layer < 2; layer++) {
      this.originX[layer] = o.x;
      this.originY[layer] = o.y;
      this.scrollX[layer] = scroll.h;
      this.scrollY[layer] = scroll.v;
    }
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }
}

export function wideView(machine: Genesis): BattleTechWideView {
  return new BattleTechWideView(machine);
}
