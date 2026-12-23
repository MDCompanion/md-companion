// X-Men 2: Clone Wars. The wider view draws the stage past the console's picture from the level
// maps the game keeps in work RAM, through the renderer's "map" source, in a stage's play only:
// Cerebro's screens, the character select, the title and a stage no wider than the screen (a shaft)
// keep the console's size. Pure. Never writes the game's memory.
//
// The maps (public disassembly xmen2disasm, src/ram.asm, its names; checked here against the planes
// on Siberia and the Sentinel factory, every cell of the picture equal):
//   Per plane, a block layout (one word per 32-pixel block: bits 0-8 the block, $200 mirrors it left
//   to right, $400 top to bottom, $8000 priority), its width and height in blocks, the block
//   definitions (4 by 4 name-table words a block) and a tile base the streamer adds to each word
//   (only the low 15 bits of the sum are kept; priority is the layout bit toggled by the base). A plane's
//   position in the world is the game's scroll word for it, which the chip's scroll matches.
// A layer whose map is exactly one plane (64 by 32 cells; Siberia's snow, most far backgrounds) is
// already whole in video memory and repeats as the plane does, so the margins read the plane itself.
// Every frame the console's picture is rebuilt from the maps and compared with both planes; any cell
// that differs (a scene's own scroll rules, a moved camera, a level being loaded) keeps the console's
// size for that frame. Per-line horizontal scroll follows the chip.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";
import { MarginSprites } from "./sprites.ts";
import { sceneName, xmenView } from "./status.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames of play in a row. */
const GROW_AFTER = 60;

/** A word the game keeps at A5 - `off` (A5 = $000200, so at RAM $FF0000 + ((0x200 - off) & $FFFF)). */
const A5 = (off: number) => (0x200 - off) & 0xffff;

/** Per plane (A, then B): layout pointer, block definitions pointer, width and height in blocks, tile base, scroll x and y (ram.asm g_Fg* and g_Bg*). */
export const PLANES = [
  { map: A5(0x3a84), defs: A5(0x3aa6), w: A5(0x3a6e), h: A5(0x3a78), base: A5(0x3a6a), x: A5(0x3ac2), y: A5(0x3ac4) },
  { map: A5(0x3a88), defs: A5(0x3a8c), w: A5(0x3a7a), h: A5(0x3a7c), base: A5(0x3a6c), x: A5(0x3ac6), y: A5(0x3ac8) },
] as const;

function signed(n: number): number {
  return n & 0x8000 ? n - 0x10000 : n;
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/** A word at a 68000 address: work RAM when the bank is $FF, else the ROM; -1 past either. */
function wordAt(rom: Uint8Array, ram: Uint8Array, addr: number): number {
  const a = addr & 0xffffff;
  if (a >= 0xff0000) return word(ram, a & 0xffff);
  return a + 1 < rom.length ? (rom[a] << 8) | rom[a + 1] : -1;
}

/** A plane's map size in blocks, or null when there is none. */
export function mapBlocks(ram: Uint8Array, layer: number): [number, number] | null {
  const p = PLANES[layer];
  const w = word(ram, p.w);
  const h = word(ram, p.h);
  return w > 0 && h > 0 && w < 0x400 && h < 0x400 ? [w, h] : null;
}

/** True when a plane's map is exactly the plane (64 by 32 cells): video memory already holds all of it. */
export function wholePlane(ram: Uint8Array, layer: number): boolean {
  const size = mapBlocks(ram, layer);
  return size !== null && size[0] === 16 && size[1] === 8;
}

/** The name-table word of map cell (cellX, cellY) of a plane, as the streamer writes it; -1 outside the map. */
export function mapEntry(rom: Uint8Array, ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  const size = mapBlocks(ram, layer);
  if (!size || cellX < 0 || cellY < 0) return -1;
  const [w, h] = size;
  const bx = cellX >> 2;
  const by = cellY >> 2;
  if (bx >= w || by >= h) return -1;
  const p = PLANES[layer];
  const block = wordAt(rom, ram, long(ram, p.map) + (by * w + bx) * 2);
  if (block < 0) return -1;
  const hf = (block & 0x200) !== 0;
  const vf = (block & 0x400) !== 0;
  const ix = hf ? 3 - (cellX & 3) : cellX & 3;
  const iy = vf ? 3 - (cellY & 3) : cellY & 3;
  const def = wordAt(rom, ram, long(ram, p.defs) + ((block & 0x1ff) * 16 + iy * 4 + ix) * 2);
  if (def < 0) return -1;
  const flipped = def ^ (hf ? 0x0800 : 0) ^ (vf ? 0x1000 : 0);
  const base = word(ram, p.base);
  return ((flipped + base) & 0x7fff) | ((block ^ base) & 0x8000);
}

/** The chip's scroll of a plane: horizontal (10 bits, from the scroll table) and vertical. */
function chipScroll(machine: Genesis, layer: number, line = 0): [number, number] {
  const vdp = machine.vdp;
  const table = ((vdp.reg[13] & 0x3f) << 10) + (vdp.reg[11] & 3 ? line * 4 : 0);
  return [((vdp.vram[table + layer * 2] << 8) | vdp.vram[table + layer * 2 + 1]) & 0x3ff, vdp.vsram[layer] & 0x3ff];
}

/** The plane's own word at cell (col, row) of the 64 by 32 plane. */
export function planeCell(machine: Genesis, layer: number, col: number, row: number): number {
  const vdp = machine.vdp;
  const name = layer ? (vdp.reg[4] & 0x07) << 13 : (vdp.reg[2] & 0x38) << 10;
  const at = name + ((row & 31) * 64 + (col & 63)) * 2;
  return (vdp.vram[at] << 8) | vdp.vram[at + 1];
}

/** The value nearest `near` that is congruent to `target` modulo `size`. */
function nearest(near: number, target: number, size: number): number {
  return near + mod(target - near + (size >> 1), size) - (size >> 1);
}

/** The world pixel the chip shows at the picture's top-left, for a plane drawn from its map: the game's scroll word put on the chip's scroll. */
export function shown(machine: Genesis, layer: number): [number, number] {
  const [h, v] = chipScroll(machine, layer);
  const p = PLANES[layer];
  // The Brood introduction places the visible column eight cells further
  // into the chip's ring. The cell comparison still gates every frame.
  const shift = layer === 0 && sceneName(machine.ram) === "Clone factory, Brood boss" ? 64 : 0;
  return [nearest(signed(word(machine.ram, p.x)), -h - shift, 512), nearest(signed(word(machine.ram, p.y)), v, 256)];
}

// The perimeter wraps a plane-width backdrop horizontally, the elevator
// cycles a plane-height one vertically. Other edges keep their limits.
function stageCell(machine: Genesis, layer: number, x: number, y: number): number {
  const p = PLANES[layer];
  if (layer === 1 && (word(machine.ram, p.w) === 16 || (x < 0 && sceneName(machine.ram) === "Bani Maza, outside"))) x = mod(x, 64);
  // In the chamber the bottom scanlines extend below the layout.
  // That strip spans exactly one chip plane across, including the margins.
  if (layer === 1 && y >= word(machine.ram, p.h) * 4 && sceneName(machine.ram) === "Savage Land, chamber")
    return planeCell(machine, layer, x, y);
  if (layer === 1 && word(machine.ram, p.h) === 8) y = mod(y, 32);
  return mapEntry(machine.rom, machine.ram, layer, x, y);
}

function fromChip(machine: Genesis, layer: number): boolean {
  if (wholePlane(machine.ram, layer)) return true;
  // The corridor leaves the previous layout in memory but clears plane B.
  if (layer !== 1 || sceneName(machine.ram) !== "Clone factory, corridor") return false;
  const base = (machine.vdp.reg[4] & 7) << 13;
  return !machine.vdp.vram.subarray(base, base + 4096).some(Boolean);
}

/** How many cells of a plane drawn from its map differ, on the console's picture, from the map. */
export function contradictions(machine: Genesis, layer: number): number {
  const [ox, oy] = shown(machine, layer);
  const [first, v] = chipScroll(machine, layer);
  let bad = 0;
  let previous = -1;
  for (let sy = 0; sy < SCREEN_HEIGHT; sy++) {
    const [h] = chipScroll(machine, layer, sy);
    if (h === previous && ((oy + sy) & 7) !== 0) continue;
    previous = h;
    const x = nearest(ox, ox + first - h, 512);
    for (let sx = 0; sx < (x & 7 ? 41 : 40); sx++) {
      const want = stageCell(machine, layer, (x + sx * 8) >> 3, (oy + sy) >> 3);
      const got = planeCell(machine, layer, ((sx * 8 - h) & 511) >> 3, ((sy + v) & 255) >> 3);
      if (want !== got && !(want < 0 && got === 0)) bad++;
    }
  }
  return bad;
}

/** The plane that holds the stage, or -1 when neither is wider than the screen. */
export function stagePlane(ram: Uint8Array): number {
  const a = mapBlocks(ram, 0);
  const b = mapBlocks(ram, 1);
  const wa = a ? a[0] * a[1] : 0;
  const wb = b ? b[0] * b[1] : 0;
  // A tall parallax layer can have more blocks than the playable stage.
  const layer = a && a[0] > 16 ? 0 : wb > wa ? 1 : 0;
  const size = layer ? b : a;
  return size && size[0] * 32 > SCREEN_WIDTH ? layer : -1;
}

/** A stage is in play with horizontal scrolling, and both planes are what the maps say. */
export function inPlay(machine: Genesis): boolean {
  if (!xmenView(machine.ram).on) return false;
  const reg = machine.vdp.reg;
  if (![0, 3].includes(reg[11] & 7) || (reg[12] & 6) !== 0 || (reg[12] & 1) === 0 || (reg[16] & 0x33) !== 1) return false;
  if (stagePlane(machine.ram) < 0) return false;
  for (let layer = 0; layer < 2; layer++) {
    if (fromChip(machine, layer)) continue;
    if (!mapBlocks(machine.ram, layer) || contradictions(machine, layer) !== 0) return false;
  }
  return true;
}

export class XMenWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = true;
  readonly movesPanels = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  extraCount = 0;
  readonly extraEntry = new Int16Array(80 * 4);
  private readonly sprites: MarginSprites;
  private on = false;
  private waited = 0;
  /** Per layer: read from video memory (a map that is the whole plane) rather than from the map. */
  private readonly fromPlane = [false, false];
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.sprites = new MarginSprites(machine);
  }

  /** The first two sprites in play are the portrait and the bars. Match the pair
   * together so the pause sign (also at the head of the list) stays centred.
   * Positions and tile words from the live sprite table. */
  private placeStatus(): void {
    const { reg, vram } = this.machine.vdp;
    const t = (reg[5] & 0x7e) << 9;
    if ((vram[t + 3] & 127) !== 1 || word(vram, t + 4) !== 0xa7e8 || vram[t + 2] !== 15) return;
    const meter = word(vram, t + 12) === 0xa7f8;
    if (!meter && word(vram, t + 12) !== 0xa7fc) return;
    const gap = meter ? 15 : 23;
    const x = (at: number) => (word(vram, at + 6) & 511) - 128;
    const y = (at: number) => (word(vram, at) & 511) - 128;
    if (x(t) !== 37 || y(t) !== 178 || x(t + 8) !== gap || y(t + 8) !== 179 || vram[t + 10] !== (meter ? 7 : 3)) return;
    const dx = Math.round((gap * this.viewWidth) / SCREEN_WIDTH) - gap - ((this.viewWidth - SCREEN_WIDTH) >> 1);
    const bottom = SCREEN_HEIGHT - (179 + 32);
    const dy = Math.ceil((this.viewHeight - SCREEN_HEIGHT) / 2) + bottom - Math.round((bottom * this.viewHeight) / SCREEN_HEIGHT);
    for (let i = 0; i < 2; i++) {
      const at = t + i * 8;
      this.spriteSet[i] = 2;
      this.spriteEntry.set([x(at) + dx, y(at) + dy, vram[at + 2], word(vram, at + 4)], i * 4);
    }
  }

  ready(): boolean {
    this.extraCount = this.sprites.show(this.machine, this.extraEntry);
    this.spriteSet.fill(0);
    if (this.on && this.panelsAtEdges) this.placeStatus();
    return this.on;
  }

  /** Past the stage's map, the margins are black. */
  cover(cellX: number, cellY: number): number {
    if (this.fromPlane[this.primary]) return 0;
    const size = mapBlocks(this.machine.ram, this.primary);
    if (!size) return 1;
    return cellX < 0 || cellY < 0 || cellX >= size[0] * 4 || cellY >= size[1] * 4 ? 1 : 0;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    if (layer > 1) return 0;
    if (this.fromPlane[layer]) return planeCell(this.machine, layer, mod(cellX, 64), mod(cellY, 32));
    const entry = stageCell(this.machine, layer, cellX, cellY);
    return entry < 0 ? 0 : entry;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && inPlay(this.machine);
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.sprites.enabled = this.on;
    this.extraCount = 0;
    this.scene = this.on ? "stage" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    this.place();
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  /** Each plane's top-left world pixel and the scroll that goes with it. */
  private place(): void {
    this.primary = stagePlane(this.machine.ram);
    for (let layer = 0; layer < 2; layer++) {
      const [h, v] = chipScroll(this.machine, layer);
      this.fromPlane[layer] = fromChip(this.machine, layer);
      const [x, y] = this.fromPlane[layer] ? [-h, v] : shown(this.machine, layer);
      this.originX[layer] = x;
      this.originY[layer] = y;
      this.scrollX[layer] = h;
      this.scrollY[layer] = v;
    }
  }
}

export function wideView(machine: Genesis): XMenWideView {
  return new XMenWideView(machine);
}
