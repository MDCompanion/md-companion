// Kid Chameleon's wide view: in play, the level drawn past the console's picture from the
// layout in work RAM, through the renderer's "map" source. Off everywhere else, including the
// title and the attract demo. Pure. Never writes the game's memory.
//
// The addresses are those of the public disassembly (sonicretro/kid-chameleon-disasm, variables.asm
//   and the plane-fill routine), confirmed on the running game:
//   game mode word $FFFBCA ($0C in play, $10 the demo, $2C the title, $08 a level card);
//   camera x/y the high words of the 16.16 longs at $FFF81C and $FFF820;
//   layout at $FFA652, one word a 16x16 block, row by row, width and height in blocks at
//   $FFF89E and $FFF8A4. Low byte: which 16x16. Bit 15 set: the four name-table words are in
//   work RAM at $FF503A (8 bytes each). Bit 15 clear: they are in the ROM at the long
//   $FFF8AE, and bit 8 sets priority except during a prize bounce. Order: top-left, top-right,
//   bottom-left, bottom-right.
// Plane A on screen matched that reading on every cell of the first level and of the demo's level. The
// block of still bytes at $FF77B2 is the decompressor's buffer, not the layout. Sprites stay the ones
// the game builds. The far background is not read: the margins show the level over the backdrop
// colour. Its layer points at a blank pattern found in video memory, because pattern 0 is not blank in
// this game (it holds other data, which would draw as noise in the margins). The console's own picture
// stays the middle.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { s16 as ramWord, u16 as word, u32 as long } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames of play in a row. */
const GROW_AFTER = 60;

export const GAME_MODE = 0xfbca;
export const MODE_PLAY = 0x0c;
export const CAMERA_X = 0xf81c;
export const CAMERA_Y = 0xf820;
export const LAYOUT = 0xa652;
export const BLOCKS = 0x503a;
/** 81 patterns, 8 bytes each: the block graphics, as opposed to the theme's. */
const BLOCK_BYTES = 0x288;
export const WIDTH_BLOCKS = 0xf89e;
export const HEIGHT_BLOCKS = 0xf8a4;
/** Long: ROM address of the current theme's 16x16 patterns. */
export const THEME = 0xf8ae;

/** Plane A's horizontal scroll. One value when every line agrees; -1 when they do not. */
function planeAScroll(machine: Genesis): number {
  const v = machine.vdp;
  const mode = v.reg[11] & 3;
  const table = (v.reg[13] & 0x3f) << 10;
  const lines = mode === 3 ? 224 : mode === 2 ? 28 : 1;
  const step = mode === 3 ? 4 : mode === 2 ? 32 : 0;
  let scroll = -1;
  const vram = v.vram;
  for (let i = 0; i < lines; i++) {
    const at = table + i * step;
    const value = ((vram[at] << 8) | vram[at + 1]) & 0x3ff;
    if (scroll < 0) scroll = value;
    else if (value !== scroll) return -1;
  }
  return scroll;
}

/**
 * World pixel at screen pixel `px` (0 at the left). Horizontal scroll is subtracted; the
 * 512-pixel plane page is the camera's.
 */
function worldX(cam: number, scroll: number, px: number): number {
  let x = (cam & ~511) + ((px - scroll) & 511);
  const want = cam + px;
  if (x - want > 256) x -= 512;
  if (want - x > 256) x += 512;
  return x;
}

/** World pixel at screen pixel `py`. Vertical scroll is added; the page is 256 pixels. */
function worldY(cam: number, scroll: number, py: number): number {
  let y = (cam & ~255) + ((py + scroll) & 255);
  const want = cam + py;
  if (y - want > 128) y -= 256;
  if (want - y > 128) y += 256;
  return y;
}

/**
 * The name-table entry of world cell (cellX, cellY), or 0 outside the layout and where the
 * pattern would be read past the table that holds it.
 */
export function layoutEntry(rom: Uint8Array, ram: Uint8Array, cellX: number, cellY: number): number {
  const width = word(ram, WIDTH_BLOCKS);
  const height = word(ram, HEIGHT_BLOCKS);
  const bx = cellX >> 1;
  const by = cellY >> 1;
  if (width === 0 || bx < 0 || by < 0 || bx >= width || by >= height) return 0;
  const entry = word(ram, LAYOUT + (by * width + bx) * 2);
  const sub = ((cellY & 1) << 1) | (cellX & 1);
  const skin = entry & 0xff;
  if (entry & 0x8000) {
    const at = BLOCKS + skin * 8 + sub * 2;
    if (skin * 8 + 8 > BLOCK_BYTES) return 0;
    return word(ram, at);
  }
  const theme = long(ram, THEME);
  const at = theme + skin * 8 + sub * 2;
  if (at < 0 || at + 1 >= rom.length) return 0;
  const pattern = word(rom, at);
  // During a prize bounce $6Fxx shows the uncovered theme without priority.
  // All four cells otherwise disagree for the duration of the bounce.
  return entry & 0x100 && (entry & 0xff00) !== 0x6f00 ? pattern | 0x8000 : pattern;
}

/**
 * A pattern whose 32 bytes are all zero (every pixel see-through), or 0 when there is none.
 * Pattern 0 is not blank in this game (plane A sits there in the woods), so the empty far layer
 * must point at one of these. `keep` is kept while it is still blank; otherwise the search runs
 * down from the top, past the patterns `inTable` marks, because the low patterns are the game's
 * sprite art, rewritten every few frames.
 */
export function blankPattern(vram: Uint8Array, inTable: (tile: number) => boolean = () => false, keep = -1): number {
  const blank = (tile: number): boolean => {
    if (inTable(tile)) return false;
    const at = tile << 5;
    for (let k = 0; k < 32; k++) if (vram[at + k] !== 0) return false;
    return true;
  };
  if (keep > 0 && keep < 2048 && blank(keep)) return keep;
  for (let tile = 2047; tile > 0; tile--) if (blank(tile)) return tile;
  return 0;
}

/** Whether a pattern number lies in one of the chip's tables (the planes, sprites, line scroll). */
function tables(machine: Genesis): (tile: number) => boolean {
  const reg = machine.vdp.reg;
  const plane = [32, 64, 32, 128][reg[16] & 3] * [32, 64, 32, 128][(reg[16] >> 4) & 3] * 2;
  const spans: [number, number][] = [
    [(reg[2] & 0x38) << 10, plane],
    [(reg[4] & 7) << 13, plane],
    [(reg[3] & 0x3e) << 10, 0x1000],
    [(reg[5] & 0x7f) << 9, 640],
    [(reg[13] & 0x3f) << 10, 1024],
  ];
  return (tile) => {
    const at = tile << 5;
    return spans.some(([start, size]) => at + 32 > start && at < start + size);
  };
}

function planeEntry(machine: Genesis, sx: number, sy: number, scroll: number, vs: number): number {
  const v = machine.vdp;
  const col = ((sx * 8 - scroll) & 511) >> 3;
  const row = ((sy * 8 + vs) & 255) >> 3;
  const base = (v.reg[2] & 0x38) << 10;
  const at = base + (row * 64 + col) * 2;
  return (v.vram[at] << 8) | v.vram[at + 1];
}

/**
 * How many plane A cells wholly on the console's picture differ from the layout. The picture
 * is 40 by 28 cells. A negative scroll means the lines do not share one value, so every cell
 * is counted as a difference.
 */
export function contradictions(machine: Genesis, layout = machine.ram): number {
  const scroll = planeAScroll(machine);
  if (scroll < 0) return 40 * 28;
  const vs = machine.vdp.vsram[0] & 0x3ff;
  const camX = ramWord(machine.ram, CAMERA_X);
  const camY = ramWord(machine.ram, CAMERA_Y);
  const originX = worldX(camX, scroll, 0);
  const originY = worldY(camY, vs, 0);
  let bad = 0;
  for (let sy = 0; sy < 28; sy++) {
    for (let sx = 0; sx < 40; sx++) {
      const built = layoutEntry(machine.rom, layout, (originX + sx * 8) >> 3, (originY + sy * 8) >> 3);
      if (built !== planeEntry(machine, sx, sy, scroll, vs)) bad++;
    }
  }
  return bad;
}

/** A level in memory with the usual display modes. */
export function levelReady(machine: Genesis): boolean {
  if (word(machine.ram, GAME_MODE) !== MODE_PLAY) return false;
  const reg = machine.vdp.reg;
  if ((reg[12] & 6) !== 0) return false;
  if ((reg[11] & 4) !== 0) return false;
  if ((reg[12] & 1) === 0) return false;
  // A zero size, or no theme pointer yet, is the level still being built: an empty plane would
  // otherwise match an empty reading and the picture would grow before the level exists.
  const width = word(machine.ram, WIDTH_BLOCKS);
  const height = word(machine.ram, HEIGHT_BLOCKS);
  const theme = long(machine.ram, THEME);
  if (width === 0 || height === 0) return false;
  if (theme < 0x200 || theme >= machine.rom.length) return false;
  // During the tally the level still matches, but the game deliberately
  // slides the counters off the screen and parks them in the margins.
  const sat = (reg[5] & 126) << 9;
  if (word(machine.vdp.vram, sat + 4) === 0x8231 && word(machine.vdp.vram, sat + 6) > 128 + 289) return false;
  return true;
}

export function inPlay(machine: Genesis): boolean {
  return levelReady(machine) && contradictions(machine) === 0;
}

export class KidWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  readonly movesPanels = true;
  readonly aid = {
    id: "exitpointer",
    label: "Exit pointer",
    normal: "Off",
    changed: "On",
    hint: "Point to the level flag. A teleporter may be needed to reach it.",
  };
  aidOn = false;

  pointer(): { x: number; y: number; kind: "exit" }[] {
    const r = this.machine.ram;
    if (!this.aidOn || !levelReady(this.machine) || isDark(this.machine)) return [];
    const x = word(r, 0xfc2e),
      y = word(r, 0xfc30);
    if (!x || !y || x >= word(r, WIDTH_BLOCKS) * 16 || y >= word(r, HEIGHT_BLOCKS) * 16) return [];
    const renderer = wideRenderer(this.machine);
    return [{ x: x - ramWord(r, CAMERA_X) + (renderer?.left ?? 0), y: y - ramWord(r, CAMERA_Y) + (renderer?.top ?? 0), kind: "exit" }];
  }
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
  // Block changes reach plane A one frame after the RAM update. Keep the
  // previous layout for that frame only, and require the same full match.
  private previous = new Uint8Array(65536);
  private spare = new Uint8Array(65536);
  private source: Uint8Array;
  private lastFrame = -2;
  private on = false;
  private waited = 0;
  /** The far layer's entry: a blank pattern, looked up when the picture grows and each frame after. */
  private blank = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.source = machine.ram;
  }

  cover(): number {
    return 0;
  }

  ready(): boolean {
    this.spriteSet.fill(0);
    if (this.on && this.panelsAtEdges) this.moveCounters();
    return this.on;
  }

  // The list starts with the life icon, numbers, diamond and health pips.
  // Keep each group together at the same fractional inset. Stop before the
  // high-priority particles ($8228) that can immediately follow the last pip.
  private moveCounters() {
    const { vram, reg } = this.machine.vdp;
    const base = (reg[5] & 126) << 9;
    if (word(vram, base + 4) !== 0x8231) return;
    const w = Math.max(SCREEN_WIDTH, this.viewWidth),
      h = Math.max(SCREEN_HEIGHT, this.viewHeight);
    const left = (w - SCREEN_WIDTH) >> 1,
      top = (h - SCREEN_HEIGHT) >> 1;
    for (let i = 0, n = 0; n < 80; n++) {
      const at = base + i * 8;
      const attr = word(vram, at + 4);
      const x = (word(vram, at + 6) & 511) - 128,
        y = (word(vram, at) & 511) - 128;
      if (y < 13 || y > 36) break;
      const number = attr >= 0x86ba && attr <= 0x86c5;
      if (!number && attr !== 0x8231 && attr !== 0x86f2 && (attr < 0x822d || attr > 0x822f)) break;
      const right = x >= 272;
      if (!right && (x < 16 || x > 128)) break;
      const dx = right ? w - 305 - Math.round((15 * w) / SCREEN_WIDTH) : Math.round((16 * w) / SCREEN_WIDTH) - 16;
      const dy = Math.round(((right ? 13 : 16) * h) / SCREEN_HEIGHT) - (right ? 13 : 16);
      this.spriteEntry.set([x + dx - left, y + dy - top, vram[at + 2], attr], 4 * i);
      this.spriteSet[i] = 2;
      i = vram[at + 3] & 127;
      if (!i) break;
    }
  }

  /** Layer 0 is the level. Layer 1 is a blank pattern: the far background is not in this layout. */
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer !== 0) return this.blank;
    // Outside the level layoutEntry returns zero, the first words of plane A.
    return layoutEntry(this.machine.rom, this.source, cellX, cellY) || this.blank;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const m = this.machine;
    this.source = m.ram;
    let good = false;
    if (want && levelReady(m)) {
      if (contradictions(m) === 0) good = true;
      else if (
        m.frame === this.lastFrame + 1 &&
        word(this.previous, GAME_MODE) === MODE_PLAY &&
        long(this.previous, THEME) === long(m.ram, THEME) &&
        word(this.previous, 0xfc44) === word(m.ram, 0xfc44) &&
        contradictions(m, this.previous) === 0
      ) {
        good = true;
        this.source = this.previous;
      }
      this.spare.set(m.ram);
      const hold = this.previous;
      this.previous = this.spare;
      this.spare = hold;
      this.lastFrame = m.frame;
    }
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "level" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    this.place();
    this.blank = blankPattern(this.machine.vdp.vram, tables(this.machine), this.blank);
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  /** The world pixel at the console picture's top-left, and the scroll the chip has with it. */
  private place(): void {
    const scroll = planeAScroll(this.machine);
    const vs = this.machine.vdp.vsram[0] & 0x3ff;
    const camX = ramWord(this.machine.ram, CAMERA_X);
    const camY = ramWord(this.machine.ram, CAMERA_Y);
    const originX = scroll < 0 ? camX : worldX(camX, scroll, 0);
    const originY = worldY(camY, vs, 0);
    for (let layer = 0; layer < 2; layer++) {
      this.originX[layer] = originX;
      this.originY[layer] = originY;
      this.scrollX[layer] = scroll < 0 ? 0 : scroll;
      this.scrollY[layer] = vs;
    }
  }
}

export function wideView(machine: Genesis): KidWideView {
  return new KidWideView(machine);
}
