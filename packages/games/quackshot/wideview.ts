// QuackShot Starring Donald Duck's wide view: in play, both planes drawn past the console's picture
// from the area's whole map, which the game keeps unpacked in work RAM, through the renderer's
// "map" source. The console's size everywhere else (title, the plane's map, the flight, menus,
// level loading). Pure. Never writes the game's memory.
//
// The layout comes from the public reverse-engineering notes of a PC port
// (github.com/Darhkfox/MickeyAndDonaldCollection), checked cell for cell against both planes.
// Each plane has a 64-byte record, plane A's at $FF8500 and plane B's at
// $FF8540:
//   +$00 the camera's furthest x (a word: the area is that plus 320 pixels wide), +$08 furthest y
//   (that plus 224 high); +$10 the chunk layout (one byte per 256-pixel chunk, 32 chunks a row);
//   +$14 the chunks (256 bytes each: 16 x 16 metatile numbers); +$18 the metatiles (8 bytes each:
//   the name-table entries of the top-left, top-right, bottom-left and bottom-right cells);
//   +$20 the camera's y, +$24 its x (the words the game scrolls the plane by, less a shake).
// The game is in play when word $FFFF18 (main-loop state, bit 15 a "started" flag) is 5 and word
// $FFFF1A (the vertical-interrupt handler) is 1. The status bar is the window plane from line 192
// down; beside it the margins show the area as it continues below (what the bar hides).
// Past the area's ends the margins are black (rooms one or two screens wide, boss rooms), and so
// is the area's last 32 lines: even with the camera at its lowest they lie behind the status bar,
// and the maps fill them with filler tiles (Duckburg's grey blocks) never meant to be seen.
//
// Far objects: the game keeps objects from about 113 pixels left of the picture to 64 right of it
// (its spawner), and its sprite builder (ROM $9AE0-$9BB0) writes each piece to the sprite buffer,
// then drops it when its x is outside the chip's 96-447 (the test at $9BCE; the drop at $9BDE
// takes the six bytes just written back). At $9BDE D0 holds the piece's x and the six bytes at
// A2-6 its y, size, link and attribute word: we catch them there (looking only) and draw them in
// the margins in the next frame, when the sprites built in this one are shown. A piece above or
// below the chip's 96-351 is dropped before its other bytes are written ($9BC8); its x and
// attribute are worked out there as the builder would, for a picture taller than the console's.
// Before the next column or row is filled, objects.ts adds the first picture of the placements
// that still wait further out. Both lists use the same camera. A frame the game was too late
// for keeps the list, as the chip keeps the sprites; after a loaded state or a step of the
// rewind the list is built again from the state's own objects.

import { s8, u16 } from "../shared/bytes.ts";
import { BUILD, SPAWN, hideBehind, spriteTwin, waiting } from "./objects.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames in play in a row. */
const GROW_AFTER = 45;
/** Cells of plane A on the picture (above the status bar) that may differ from the map. */
export const MISMATCH_LIMIT = 24;

export const MAIN_STATE = 0xff18;
export const VBLANK_HANDLER = 0xff1a;
export const PLAY_STATE = 5;
const LOAD_STATE = 4;
export const PLAY_VBLANK = 1;
const MESSAGE_BOX = 0xa360;
/** The planes' records: A, then B. */
export const LAYER = [0x8500, 0x8540] as const;
/** Sprites placed left of this x (the chip's 9-bit position) are the game's masks, never drawn. */
export const HIDDEN_LEFT_OF = 0x60;
/** The sprite builder's "piece outside the picture" path (revision 00), and its first bytes. */
export const DROP_AT = 0x9bde;
export const DROP_BYTES = [0x53, 0x38, 0xee, 0x40, 0x5d, 0x4a, 0x7a, 0x01];
/** Pieces caught per frame at most. */
export const MAX_FAR = 240;
/** The builder's "too high or too low" path, and where it returns to for a mirrored piece. */
export const DROP_Y_AT = 0x9bc8;
const DROP_Y_BYTES = [0x58, 0x49, 0x7a, 0x01, 0x4e, 0x75];
const MIRRORED_RETURN = 0x9b66;
/** Where the builder takes away an object more than 128 pixels left of the picture or above it, or 512 and more from its left or top edge. */
const TOO_FAR_AT = 0xb6c2;
/** Changes of the hidden placements kept, so that a step back finds the ones of its own frame. */
const MAX_PAST = 2000;
/** Donald's animation number: odd while he faces right. */
const FACING = 0xa2c5;
/** Lines above the status bar (the window plane from line 192). */
export const FIELD_LINES = 192;
/** Cell rows at an area's foot that lie behind the bar even with the camera at its lowest. */
export const HIDDEN_ROWS = (SCREEN_HEIGHT - FIELD_LINES) >> 3;

function word(mem: Uint8Array, at: number): number {
  return (mem[at & 0xffff] << 8) | mem[(at + 1) & 0xffff];
}

function long(mem: Uint8Array, at: number): number {
  return ((word(mem, at) << 16) | word(mem, at + 2)) >>> 0;
}

const s16of = (v: number): number => (v << 16) >> 16;

/** A plane's area in pixels, from its record: [width, height]. */
export function areaSize(ram: Uint8Array, layer: number): [number, number] {
  const rec = LAYER[layer];
  return [word(ram, rec) + SCREEN_WIDTH, word(ram, rec + 8) + SCREEN_HEIGHT];
}

/** True when the record's three pointers lie in work RAM and the area fits the 32-chunk layout. */
export function recordSane(ram: Uint8Array, layer: number): boolean {
  const rec = LAYER[layer];
  for (const off of [0x10, 0x14, 0x18]) if ((long(ram, rec + off) & 0xff0000) !== 0xff0000) return false;
  const [w, h] = areaSize(ram, layer);
  return w <= 32 * 256 && h <= 8 * 256 && word(ram, rec) < 0x8000 && word(ram, rec + 8) < 0x8000;
}

/**
 * The name-table entry of world cell (cellX, cellY) of a plane's area, or 0 outside it. Plane B
 * (layer 1) repeats sideways past its own ends (its layout is a repeating backdrop).
 */
export function cellEntry(ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  const rec = LAYER[layer];
  const [w, h] = areaSize(ram, layer);
  const cols = w >> 3;
  if (layer === 1 && cols > 0) cellX = ((cellX % cols) + cols) % cols;
  if (cellX < 0 || cellY < 0 || cellX >= cols || cellY >= h >> 3) return 0;
  const chunk = ram[(long(ram, rec + 0x10) + (cellY >> 5) * 32 + (cellX >> 5)) & 0xffff];
  const metatile = ram[(long(ram, rec + 0x14) + chunk * 256 + ((cellY >> 1) & 15) * 16 + ((cellX >> 1) & 15)) & 0xffff];
  return word(ram, long(ram, rec + 0x18) + metatile * 8 + ((cellY & 1) * 2 + (cellX & 1)) * 2);
}

/** In play, by the game's own state words, with the screen laid out as play leaves it. */
export function inPlay(machine: Genesis): boolean {
  return (word(machine.ram, MAIN_STATE) & 0x7fff) === PLAY_STATE && laidOut(machine);
}

/** An area just loaded, its picture coming up from black: the display is on again, play has yet to start. */
function comingUp(machine: Genesis): boolean {
  return (word(machine.ram, MAIN_STATE) & 0x7fff) === LOAD_STATE && (machine.vdp.reg[1] & 0x40) !== 0 && laidOut(machine);
}

function laidOut(machine: Genesis): boolean {
  const ram = machine.ram;
  if (word(ram, VBLANK_HANDLER) !== PLAY_VBLANK) return false;
  const reg = machine.vdp.reg;
  if ((reg[12] & 0x81) !== 0x81 || (reg[16] & 0x33) !== 0x01 || (reg[11] & 4) !== 0) return false;
  return recordSane(ram, 0) && recordSane(ram, 1);
}

/** A plane's horizontal scroll for picture line `line`, as the chip will use it. */
function hScroll(machine: Genesis, layer: number, line: number): number {
  const v = machine.vdp;
  const mode = v.reg[11] & 3;
  const at = ((v.reg[13] & 0x3f) << 10) + (mode === 0 ? 0 : mode === 3 ? line : line & ~7) * 4 + layer * 2;
  return ((v.vram[at] << 8) | v.vram[at + 1]) & 0x3ff;
}

/** The world pixel congruent to `plane` (mod `page`) nearest to `want`. */
function nearest(want: number, plane: number, page: number): number {
  let x = (want & ~(page - 1)) + (plane & (page - 1));
  if (x - want > page >> 1) x -= page;
  if (want - x > page >> 1) x += page;
  return x;
}

/**
 * The message box last opened, as cells of plane A: [column, row, columns, rows], or null. The game
 * draws it over the plane and keeps the cells it covers from $FFA366 on, behind the place and size
 * it reads back to clear it ($1228, $13CE); the area goes on round the box.
 */
export function messageBox(ram: Uint8Array): readonly [number, number, number, number] | null {
  const at = word(ram, MESSAGE_BOX);
  const columns = word(ram, MESSAGE_BOX + 2) + 1;
  const rows = word(ram, MESSAGE_BOX + 4) + 1;
  // A command word of the video chip: a write to plane A at $C000.
  if ((at & 0xf000) !== 0x4000 || columns < 3 || columns > 40 || rows < 3 || rows > 28) return null;
  return [(at >> 1) & 63, (at >> 7) & 31, columns, rows];
}

/**
 * Cells of a plane wholly on the console's picture above the status bar that differ from the map,
 * with the scroll now in video memory (per cell row, so per-line scroll is allowed). Cells of a
 * message box on plane A do not count. Stops counting past `limit`; "no match" when the plane is empty.
 */
export function planeMismatches(machine: Genesis, layer: number, limit = 0x7fffffff): number {
  const ram = machine.ram;
  const vdp = machine.vdp;
  const vram = vdp.vram;
  const base = layer ? (vdp.reg[4] & 0x07) << 13 : (vdp.reg[2] & 0x38) << 10;
  const rec = LAYER[layer];
  const camY = nearest(word(ram, rec + 0x20), vdp.vsram[layer] & 0x3ff, 256);
  const box = layer === 0 ? messageBox(ram) : null;
  let bad = 0;
  let drawn = 0;
  for (let cy = (camY + 7) >> 3; cy < (camY + FIELD_LINES) >> 3; cy++) {
    const line = cy * 8 - camY;
    // Rows whose lines do not all scroll alike (a wave) are left out.
    const h = hScroll(machine, layer, line);
    if (hScroll(machine, layer, line + 7) !== h) continue;
    const camX = nearest(word(ram, rec + 0x24), -h, 512);
    for (let cx = (camX + 7) >> 3; cx < (camX + SCREEN_WIDTH) >> 3; cx++) {
      const at = base + ((cy & 31) * 64 + (cx & 63)) * 2;
      const entry = (vram[at] << 8) | vram[at + 1];
      if (entry !== 0) drawn++;
      if (entry === cellEntry(ram, layer, cx, cy)) continue;
      if (box && ((cx - box[0]) & 63) < box[2] && ((cy - box[1]) & 31) < box[3]) continue;
      if (++bad > limit) return bad;
    }
  }
  return drawn === 0 ? 0x7fffffff : bad;
}

/** The whole test for "this frame may be wide": in play, and plane A shows the map. */
export function mapShown(machine: Genesis): boolean {
  return inPlay(machine) && mapMatches(machine);
}

const mapMatches = (machine: Genesis): boolean => planeMismatches(machine, 0, MISMATCH_LIMIT) <= MISMATCH_LIMIT;

export class QuackShotWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  readonly movesPanels = true;
  // Window columns 16..19 hold the life count, column 20 divides it
  // from the item at 21..22. Keep one complete half on each side.
  readonly topPanelSplit = 20 * 8;
  // Each half gets a closed inner end in the gap: the panel's own outer edge, mirrored. The left
  // half ends as the frame begins at the left (the Power box's dark side, six columns of the
  // riveted plate, the pale rim), which also closes the lives box. The right half begins as the
  // frame ends at the right (the pale rim and the riveted plate); its first column, the lives
  // box's right side below the bevel, becomes plate (the column after it) on those eight lines.
  readonly topPanelCaps = {
    left: [7, 6, 5, 4, 3, 2, 1, 0],
    right: [319, 318, 317, 316, 315, 314, 313, Array.from({ length: 48 }, (_, y) => (y >= 16 && y < 24 ? 161 : 160))],
    cover: 1,
  };
  get bottomPanel(): number | undefined {
    return this.panelsAtEdges && this.machine.vdp.reg[18] === 0x98 ? this.lines - FIELD_LINES : undefined;
  }
  /** Lines of the console's picture: at 50 Hz the game asks for 240, and leaves the last 16 dark under the bar. */
  private get lines(): number {
    return this.machine.vdp.pictureLines;
  }
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  /** Colour 1: black, past the area's ends. */
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private on = false;
  private waited = 0;
  private columns = 0;
  /** Cell rows of the area that the console can show: the last 32 lines are always behind the bar. */
  private rows = 0;
  extraCount = 0;
  readonly extraEntry = new Int16Array(MAX_FAR * 4);
  /** Pieces of the picture the game is building now, shown once it is finished. */
  private readonly caught = new Int16Array(MAX_FAR * 4);
  private caughtCount = 0;
  private finished = false;
  /** Pieces in `extraEntry`, and the room they belong to. */
  private far = 0;
  private farRoom = -1;
  /** Pieces in `extraEntry` made for a state just loaded, for its first picture. */
  private rebuilt = 0;
  private room = -1;
  private lastFrame = -1;
  /** Where the game stood in each frame shown, so that a state of another session is not taken for a step back in this one. */
  private readonly trail = new Int32Array(1 << 16);
  /** Placements out of the picture until their place has left it (objects.ts), and how that stood in earlier frames. */
  private readonly hidden = new Set<number>();
  private readonly justMade = new Set<number>();
  private past: { frame: number; room: number; hidden: number[] }[] = [];
  private readonly machine: Genesis;
  /** The cartridge as it was at the start: a Tweak put on later gives the machine a copy, and touches nothing used here. */
  private readonly rom: Uint8Array;
  /** Whether the game's routines are where the second machine runs them. */
  private readonly twin: boolean = false;

  constructor(machine: Genesis) {
    this.machine = machine;
    const rom = machine.rom;
    this.rom = rom;
    if (!DROP_BYTES.every((v, i) => rom[DROP_AT + i] === v)) return;
    this.twin = u16(rom, SPAWN) === 0x7800 && u16(rom, 0x19ca0) === 0x08ea && u16(rom, BUILD) === 0x45f8;
    machine.onExec(BUILD, () => {
      this.caughtCount = 0;
    });
    machine.onExec(SPAWN, (m) => {
      this.finished = true;
      this.room = long(m.ram, 0x8f34);
      if (!this.twin || !this.wider) return;
      this.caughtCount = waiting(rom, m.ram, this.viewWidth, this.caught, this.caughtCount, this.reach, this.hidden, this.justMade, true);
      this.remember(m.frame);
    });
    // An object taken away for its distance only: its placement waits again, where it was first.
    machine.onExec(TOO_FAR_AT, (m) => {
      this.hidden.delete(word(m.ram, (m.cpu.r[8] & 0xffff) + 0x2e) - 3);
    });
    machine.onExec(DROP_AT, (m) => {
      const at = (m.cpu.r[10] - 6) & 0xffff;
      this.keep(s16of(m.cpu.r[0]) - 128, (word(m.ram, at) & 0x3ff) - 128, m.ram[(at + 2) & 0xffff] & 0x0f, word(m.ram, at + 4));
    });
    if (!DROP_Y_BYTES.every((v, i) => rom[DROP_Y_AT + i] === v)) return;
    machine.onExec(DROP_Y_AT, (m) => {
      if (this.viewHeight <= SCREEN_HEIGHT) return;
      const { r } = m.cpu;
      const y = s16of(r[0]) - 128;
      const margin = (this.reach - SCREEN_HEIGHT) >> 1;
      if (y <= -margin - 32 || y >= SCREEN_HEIGHT + margin) return;
      // A1 is past the y byte of the piece: its size, attribute word and x follow.
      const at = r[9] & 0xffffff;
      if (at + 4 > rom.length) return;
      const size = rom[at] & 0x0f;
      const mirrored = (long(m.ram, r[15] & 0xffff) & 0xffffff) === MIRRORED_RETURN;
      const dx = mirrored ? -s8(rom, at + 3) - ((size >> 2) + 1) * 8 : s8(rom, at + 3);
      const object = r[8] & 0xffff;
      const x = s16of(r[4]) + ((dx << 24) >> 24) + s8(m.ram, object + 0x2c) + s16of(word(m.ram, 0x8f86));
      this.keep(x - 128, y, size, (u16(rom, at + 1) ^ (mirrored ? 0x0800 : 0)) + word(m.ram, object + 0x0a));
    });
  }

  private get wider(): boolean {
    return this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT;
  }

  /** The height far pieces are looked for in, counted evenly round the 224 lines the game places sprites on. */
  private get reach(): number {
    return this.viewHeight + this.lines - SCREEN_HEIGHT;
  }

  private keep(x: number, y: number, size: number, attribute: number): void {
    if (this.caughtCount >= MAX_FAR) return;
    const k = this.caughtCount++ * 4;
    this.caught[k] = x;
    this.caught[k + 1] = y;
    this.caught[k + 2] = size;
    this.caught[k + 3] = attribute;
  }

  /** The room, the camera's and Donald's places as one number. */
  private standing(): number {
    const { ram } = this.machine;
    let h = 1;
    for (const at of [0x8f34, 0x8520, 0x8524, 0xa2d0, 0xa2d4]) h = Math.imul(h, 31) + long(ram, at);
    return h | 0;
  }

  /** Notes the hidden placements when they change. */
  private remember(frame: number): void {
    const last = this.past.at(-1);
    if (last && last.room === this.room && last.hidden.length === this.hidden.size && last.hidden.every((p) => this.hidden.has(p))) return;
    this.past.push({ frame, room: this.room, hidden: [...this.hidden] });
    if (this.past.length > MAX_PAST) this.past.splice(0, MAX_PAST >> 1);
  }

  /** The machine was put at another moment: the far pieces of that moment, from its own objects. */
  private jumped(): void {
    const { ram, frame } = this.machine;
    this.room = long(ram, 0x8f34);
    this.hidden.clear();
    this.justMade.clear();
    const known = this.lastFrame >= frame && this.trail[frame & 0xffff] === this.standing();
    while (this.past.length && this.past[this.past.length - 1].frame >= frame) this.past.pop();
    const then = known ? this.past.at(-1) : undefined;
    if (then && then.room === this.room) for (const p of then.hidden) this.hidden.add(p);
    else hideBehind(ram, this.viewWidth, this.reach, (ram[FACING] & 1) !== 0, this.hidden);
    this.far = 0;
    this.finished = false;
    this.rebuilt = 0;
    if (!this.on || !this.twin) return;
    this.rebuilt = this.fromMemory();
  }

  /** The far pieces of the picture the work RAM holds, for a frame whose own were never caught. Returns how many. */
  private fromMemory(): number {
    if (!this.twin) return 0;
    const { rom } = this;
    const { ram } = this.machine;
    let count = spriteTwin(rom).dropped(ram, this.caught, MAX_FAR);
    count = waiting(rom, ram, this.viewWidth, this.caught, count, this.reach, this.hidden, this.justMade);
    this.farRoom = long(ram, 0x8f34);
    this.extraEntry.set(this.caught.subarray(0, count * 4));
    return count;
  }

  cover(cellX: number, cellY: number): number {
    return cellX < 0 || cellY < 0 || cellX >= this.columns || cellY >= this.rows ? 1 : 0;
  }

  ready(_renderer: WideRenderer): boolean {
    if (!this.on || isDark(this.machine) || !this.shows()) return false;
    // The first picture after a jump: the list made from the state itself.
    if (this.rebuilt > 0) this.extraCount = this.far = this.rebuilt;
    this.rebuilt = 0;
    return true;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    // The far plane scrolls half as far as the area, so above its top the area still has up to 16
    // lines, which the console shows with the sky behind them: the plane's top row goes on there.
    return cellEntry(this.machine.ram, layer, cellX, layer === 1 ? Math.max(0, cellY) : cellY);
  }

  /** Whether the map may go round the picture: in play, or as an area comes up from black. */
  private shows(): boolean {
    return (inPlay(this.machine) || comingUp(this.machine)) && mapMatches(this.machine);
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && this.shows();
    const was = this.on;
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    const { frame } = this.machine;
    if (frame !== this.lastFrame + 1) this.jumped();
    else if (this.finished) {
      // The pieces of the picture finished in the frame just run are shown in the next.
      this.far = this.caughtCount;
      this.farRoom = this.room;
      this.extraEntry.set(this.caught.subarray(0, this.caughtCount * 4));
    }
    if (frame === this.lastFrame + 1) this.rebuilt = 0;
    // An area coming up from black: its first picture is built, but the pass has not run yet.
    if (this.on && !was && comingUp(this.machine)) {
      this.hidden.clear();
      this.justMade.clear();
      if (this.twin) spriteTwin(this.rom).forget();
      this.far = this.fromMemory();
    }
    this.finished = false;
    this.lastFrame = frame;
    if (this.wider) this.trail[frame & 0xffff] = this.standing();
    // The game may stand still over a picture finished before the view grew; a new room starts empty.
    if (!this.on && this.farRoom !== long(this.machine.ram, 0x8f34)) this.far = 0;
    this.extraCount = this.on ? this.far : 0;
    this.scene = this.on ? "level" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    this.place();
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - this.lines);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  /** Each layer's world at the picture's top-left: the camera words, with the scroll that goes with them (the renderer adds any shake). */
  private place(): void {
    const ram = this.machine.ram;
    // Sprites the game keeps left of its own clip (the four that mask the status bar's lines sit
    // at x 0 and 1) stay hidden in the margins; the console's picture still uses them.
    const vdp = this.machine.vdp;
    const table = (vdp.reg[5] & 0x7e) << 9;
    for (let n = 0; n < 80; n++) {
      const x = ((vdp.vram[(table + n * 8 + 6) & 0xffff] << 8) | vdp.vram[(table + n * 8 + 7) & 0xffff]) & 0x1ff;
      this.spriteSet[n] = x < HIDDEN_LEFT_OF ? 1 : 0;
      this.spriteEntry[n * 4 + 1] = 0x4000;
    }
    const [w, h] = areaSize(ram, 0);
    this.columns = w >> 3;
    this.rows = (h >> 3) - HIDDEN_ROWS;
    for (let layer = 0; layer < 2; layer++) {
      const camX = word(ram, LAYER[layer] + 0x24);
      const camY = word(ram, LAYER[layer] + 0x20);
      this.originX[layer] = camX;
      this.originY[layer] = camY;
      this.scrollX[layer] = -camX & 0x3ff;
      this.scrollY[layer] = camY & 0x3ff;
    }
  }
}

export function wideView(machine: Genesis): QuackShotWideView {
  return new QuackShotWideView(machine);
}
