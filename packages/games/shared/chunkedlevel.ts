// A wide view for games that keep their whole level in work RAM as a layout of chunks of blocks of
// cells (the Sonic games and World of Illusion), drawn through the renderer's "map" source
// (render.ts), which places each layer per line, as the game scrolls them. Pure. Never writes the
// game's memory: it reads work RAM and the chip, and sets the renderer's margins before each frame.
// Each game supplies its own addresses and layout decoder (`ChunkedLevel`).
//
// Foreground: the layout, and only while plane A on screen equals it cell for cell (checked before
// every frame; otherwise the console's picture). Far background: before each frame, each row of
// cells on screen is matched against the layout under each background camera and the
// foreground's in turn; a row that matches is drawn from the layout beyond the picture, and a row
// that matches none is drawn by repeating the plane itself (what the console would show further
// along such a row, since it wraps there by design). A game may ask for steady rows
// (`steadyRows`): a row keeps its camera through a few frames of matching none, and a row that
// has matched none for longer stays repeated for the rest of the act.
// Rows above and below the picture take the
// nearest row's camera, or stay empty (the backdrop colour) when that row is repeated. A game that
// gives its layout's size (`backgroundSize`, `foregroundRows`; Sonic 1) has those filled too:
// repeated rows from the plane, the layout's edge rows carried outwards, the level's bottom repeated.
// Sprites: those the game itself builds, plus any a subclass adds outside the picture
// (`sprites`, drawn through the map's extraCount).

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { hScrollRow } from "../../machine/src/render.ts";
import { isDark } from "./fog.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
const PLANE_A = 0xc000;
const PLANE_B = 0xe000;
/** The size grows at a dark frame, or after this many frames of an act in a row. */
export const GROW_AFTER = 60;
/** With `steadyRows`: a row that matched no camera for this many frames in a row is one the game never redraws. */
export const KEEP_REPEATED_AFTER = 8;
/** With `steadyRows`: a row keeps its last camera while it has matched none for fewer frames than this. */
export const HOLD_ROW_FOR = 6;
/** A background row's mode: draw from the plane itself. */
const REPEAT = 0x7fffffff;

/** A big-endian word of work RAM (addresses taken modulo 64 KB). */
export const word = (ram: Uint8Array, at: number) => (ram[at & 0xffff] << 8) | ram[(at + 1) & 0xffff];
/** `a - b` taken into [-n/2, n/2) modulo n. */
const near = (a: number, b: number, n: number) => ((((a - b) % n) + n + n / 2) % n) - n / 2;
/** An entry of tile 0 (blank) counts as empty, whatever its palette bits. */
export const blank = (e: number) => (e & 0x7ff ? e : 0);

/** What a game tells the shared wide view: where its cameras are, how its layout decodes, when it is in an act. */
export interface ChunkedLevel {
  /** The name-table entry the layout gives a world cell of the foreground (layer 0) or background (1); blank entries as 0. */
  cell(ram: Uint8Array, layer: number, cellX: number, cellY: number): number;
  /** True in a normal act, with the chip in `actLayout`. */
  inAct(machine: Genesis): boolean;
  /** Work RAM addresses (low 16 bits) of the camera's x and y words. */
  cameraX: number;
  cameraY: number;
  /** The background cameras' x words (the first goes with `backgroundY`). */
  backgroundX: readonly number[];
  backgroundY: number;
  /**
   * Optional: the background layout's size in cells (0 rows if it cannot say). A game that gives
   * it has the far background filled beyond the rows on screen and beyond its layout
   * (`ChunkedLevelMap.tile`); without it, those cells stay empty (the backdrop colour).
   */
  backgroundSize?(ram: Uint8Array): { columns: number; rows: number };
  /**
   * Optional: how many rows of cells the foreground's layout holds in the column of a cell (0 if
   * it cannot say, the level wraps, or the camera can see below them). Below them the level's
   * bottom 32 lines carry on, as the far background does.
   */
  foregroundRows?(ram: Uint8Array, cellX: number): number;
  /**
   * Optional: far rows do not change between the layout and the plane from frame to frame.
   * A row that has matched no camera for `KEEP_REPEATED_AFTER` frames running stays repeated
   * until the act ends: the game scrolls such a row without ever redrawing it, so it holds the
   * level's first 512 pixels for good and matches the layout only while its scroll is within the
   * first 192 pixels of every 512. A row that matches none for fewer than `HOLD_ROW_FOR` frames
   * keeps the camera it had: the game draws a new column of a row a frame or two after the
   * scroll first shows it.
   */
  steadyRows?: boolean;
  /**
   * Optional: whether to test the foreground camera (`cameraX`) as a candidate for far background
   * rows after `backgroundX`. Defaults to `true` (Sonic 1 uses it on some Green Hill rows). Set
   * `false` for games whose far background only ever follows `backgroundX` (Sonic 3 & Knuckles),
   * preventing `cameraX` from falsely matching wrapped background rows far down the level.
   */
  matchForegroundCamera?: boolean;
  /** A game may draw a recognisable window over otherwise exact foreground cells. */
  overlay?(machine: Genesis, wx: number, wy: number, entry: number): boolean;
}

/** True when the chip has the layout of an act: 320 wide, 64 x 32 planes, A at $C000, B at $E000, no window, scroll per line or, when allowed, per screen. */
export function actLayout(machine: Genesis, allowFullScroll = false): boolean {
  const r = machine.vdp.reg;
  return (
    (r[12] & 0x81) === 0x81 &&
    (r[16] & 0x33) === 0x01 &&
    (r[2] & 0x38) === 0x30 &&
    (r[4] & 7) === 7 &&
    ((r[11] & 7) === 3 || (allowFullScroll && (r[11] & 7) === 0)) &&
    (r[17] & 0x9f) === 0 &&
    (r[18] & 0x9f) === 0
  );
}

export class ChunkedLevelMap implements MapSource {
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  readonly coverRgb = new Uint8Array(3);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(320);
  /** Sprites a game adds beyond the ones the console built. None unless `sprites` fills them. */
  extraCount = 0;
  readonly extraEntry = new Int16Array(96 * 4);
  /** Per background cell row on screen (from `rowsFrom`): the world x offset (a multiple of 512) to add to the plane's x, or REPEAT. */
  rowShift = new Int32Array(40);
  rowsFrom = 0;
  rowsCount = 0;
  /** Rows of the last frame: matched to a camera, repeated. */
  matched = 0;
  repeated = 0;
  ok = false;
  /** With `steadyRows`, per world row of cells: frames in a row it has matched no camera, and the shift it last matched with. Emptied outside an act. */
  private readonly unmatched = new Map<number, number>();
  private readonly lastShift = new Map<number, number>();
  /** Per world row of cells: index into the camera list that last matched it, tried first so a second camera does not steal a row on a repeating background. Emptied outside an act. */
  private readonly lastCam = new Map<number, number>();
  protected readonly machine: Genesis;
  readonly level: ChunkedLevel;

  constructor(machine: Genesis, level: ChunkedLevel) {
    this.machine = machine;
    this.level = level;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    const ram = this.machine.ram;
    if (layer === 0) {
      // Below the level's last row the game has nothing: its bottom 32 lines (two rows of blocks) repeat.
      const rows = this.level.foregroundRows ? this.level.foregroundRows(ram, cellX) : 0;
      const y = rows >= 4 && cellY >= rows ? rows - 4 + ((cellY - rows) & 3) : cellY;
      return this.level.cell(ram, 0, cellX, y);
    }
    const n = this.rowsCount;
    const k = n ? Math.max(0, Math.min(n - 1, cellY - this.rowsFrom)) : -1;
    const shift = k < 0 ? REPEAT : this.rowShift[k];
    const rows = this.backgroundRows;
    if (!rows) {
      // Without the background's size: a repeated row is known only on the rows the console shows.
      if (shift !== REPEAT) return this.level.cell(ram, 1, cellX + (shift >> 3), cellY);
      if (k < 0 || cellY !== this.rowsFrom + k) return 0;
      return this.planeB(cellX, cellY);
    }
    // Above or below the background's layout the game has nothing: its top or bottom row's
    // commonest cell carries on outwards (in Green Hill, the plain sky above, the water below).
    if (cellY < 0) return this.edgeTop;
    if (cellY >= rows) return this.edgeBottom;
    if (shift !== REPEAT) {
      // Left or right of the layout: the layout again (a far background repeats along its row).
      const cols = this.backgroundColumns;
      const x = cellX + (shift >> 3);
      return this.level.cell(ram, 1, cols ? ((x % cols) + cols) % cols : x, cellY);
    }
    // A repeated row: the plane itself; off screen, its own row while plane B holds the whole
    // background (32 rows or fewer), else the nearest row on screen.
    return this.planeB(cellX, cellY === this.rowsFrom + k || rows <= 32 ? cellY : this.rowsFrom + k);
  }

  private planeB(cellX: number, cellY: number): number {
    const vram = this.machine.vdp.vram;
    const at = PLANE_B + (((cellY & 31) * 64 + (cellX & 63)) << 1);
    return (vram[at] << 8) | vram[at + 1];
  }

  /** The background layout's size in cells, from the game (0: not known), and the commonest cell of its top and bottom rows. Read in `update`. */
  backgroundColumns = 0;
  backgroundRows = 0;
  edgeTop = 0;
  edgeBottom = 0;

  /**
   * The commonest cell of a row of the background's layout: over its whole width, so that the
   * answer does not change as the camera moves, or over 64 columns from `fromX` when the width
   * is not known.
   */
  private commonest(cellY: number, fromX: number): number {
    const ram = this.machine.ram;
    const seen = new Map<number, number>();
    let best = 0;
    let most = 0;
    const all = this.backgroundColumns;
    for (let x = 0; x < (all || 64); x++) {
      const c = this.level.cell(ram, 1, all ? x : fromX + x, cellY);
      const n = (seen.get(c) ?? 0) + 1;
      seen.set(c, n);
      if (n > most) {
        most = n;
        best = c;
      }
    }
    return best;
  }

  cover(): number {
    return 0;
  }

  ready(): boolean {
    return this.ok;
  }

  /** Reads the cameras and checks the planes against the layout, before a frame. False: not an act, or the planes are not the layout. */
  update(): boolean {
    const m = this.machine;
    const ram = m.ram;
    const vdp = m.vdp;
    const level = this.level;
    this.ok = false;
    if (!level.inAct(m)) {
      this.unmatched.clear();
      this.lastShift.clear();
      this.lastCam.clear();
      return false;
    }
    const hTable = (vdp.reg[13] & 0x3f) << 10;
    const scroll = (line: number, layer: number) => {
      const row = hScrollRow(vdp.reg[11] & 3, line);
      return word(vdp.vram, hTable + row * 4 + layer * 2) & 0x3ff;
    };
    const camX = word(ram, level.cameraX);
    const camY = word(ram, level.cameraY);
    const bgX = word(ram, level.backgroundX[0]);
    const bgY = word(ram, level.backgroundY);
    this.originX[0] = camX;
    this.scrollX[0] = -camX & 0x3ff;
    this.originY[0] = camY;
    this.scrollY[0] = camY & 0x3ff;
    this.originX[1] = bgX;
    this.scrollX[1] = -bgX & 0x3ff;
    this.originY[1] = bgY;
    this.scrollY[1] = bgY & 0x3ff;
    // Where the chip shows each layer now (it may be a frame behind the cameras).
    const fx = camX + near(-scroll(0, 0), camX, 512);
    const fy = camY + near(vdp.vsram[0] & 0x3ff, camY, 256);
    const by = bgY + near(vdp.vsram[1] & 0x3ff, bgY, 256);
    const plane = (base: number, wx: number, wy: number) => {
      const at = base + ((((wy >> 3) & 31) * 64 + ((wx >> 3) & 63)) << 1);
      return blank((vdp.vram[at] << 8) | vdp.vram[at + 1]);
    };
    // The foreground on screen must be the layout, cell for cell (whole cells, lines 8 to 215).
    for (let line = 8; line < SCREEN_HEIGHT - 8; line += 8) {
      const wy = fy + line;
      const sx = -scroll(line, 0);
      const ox = camX + near(sx, camX, 512);
      if (Math.abs(ox - fx) > 64) return false;
      for (let x = 8; x < SCREEN_WIDTH - 8; x += 8) {
        const wx = ox + x;
        const entry = plane(PLANE_A, wx, wy);
        if (entry !== level.cell(ram, 0, wx >> 3, wy >> 3) && !level.overlay?.(m, wx, wy, entry)) return false;
      }
    }
    // The background, a row of cells at a time: which camera's world it shows, if any.
    const cams = [bgX];
    for (let i = 1; i < level.backgroundX.length; i++) cams.push(word(ram, level.backgroundX[i]));
    if (level.matchForegroundCamera !== false) cams.push(camX);
    const first = by >> 3;
    const rows = ((by + SCREEN_HEIGHT - 1) >> 3) - first + 1;
    if (this.rowShift.length < rows) this.rowShift = new Int32Array(rows);
    this.rowsFrom = first;
    this.rowsCount = rows;
    const size = level.backgroundSize ? level.backgroundSize(ram) : null;
    this.backgroundColumns = size ? size.columns : 0;
    this.backgroundRows = size ? size.rows : 0;
    if (this.backgroundRows) {
      this.edgeTop = this.commonest(0, Math.max(0, bgX >> 3));
      this.edgeBottom = this.commonest(this.backgroundRows - 1, Math.max(0, bgX >> 3));
    }
    this.matched = 0;
    this.repeated = 0;
    for (let k = 0; k < rows; k++) {
      const row = first + k;
      const wy = row * 8 + 4;
      const line = Math.max(0, Math.min(SCREEN_HEIGHT - 1, wy - by));
      const sx = -scroll(line, 1);
      // The renderer's x for this line: bgX's 512-multiple; a camera's world differs from it by a multiple of 512.
      const placed = bgX + near(sx, bgX, 512);
      let shift = REPEAT;
      const prev = this.lastCam.get(row);
      const tryCam = (ci: number): boolean => {
        const c = cams[ci];
        const world = c + near(sx, c, 512);
        for (let x = 8; x < SCREEN_WIDTH - 8; x += 8) {
          const wx = (world + x) & ~7;
          if (plane(PLANE_B, wx, wy) !== level.cell(ram, 1, wx >> 3, wy >> 3)) return false;
        }
        shift = world - placed;
        this.lastCam.set(row, ci);
        return true;
      };
      if (prev === undefined || prev >= cams.length || !tryCam(prev)) {
        for (let ci = 0; ci < cams.length; ci++) {
          if (ci !== prev && tryCam(ci)) break;
        }
      }
      if (level.steadyRows) {
        const seen = this.unmatched.get(row) ?? 0;
        if (shift === REPEAT) {
          this.unmatched.set(row, seen + 1);
          const last = this.lastShift.get(row);
          if (seen + 1 < HOLD_ROW_FOR && last !== undefined) shift = last;
        } else if (seen >= KEEP_REPEATED_AFTER) shift = REPEAT;
        else {
          if (seen) this.unmatched.delete(row);
          this.lastShift.set(row, shift);
        }
      }
      this.rowShift[k] = shift;
      if (shift === REPEAT) this.repeated++;
      else this.matched++;
    }
    this.ok = true;
    return true;
  }
}

export class ChunkedWideView implements WideViewRules {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  forceConsole = false;
  scene = "console";
  readonly map: ChunkedLevelMap;
  private on = false;
  private waited = 0;
  protected readonly machine: Genesis;

  constructor(machine: Genesis, map: ChunkedLevelMap) {
    this.machine = machine;
    this.map = map;
  }

  /** A game's own sprites outside the console picture. The base view adds none. */
  protected sprites(): void {}

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const wanted = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = wanted && this.map.update();
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "act" : "console";
    this.map.extraCount = 0;
    if (this.on) this.sprites();
    renderer.map = this.map;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }
}
