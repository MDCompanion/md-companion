// The wide view of Shining Force II: a picture far bigger than the console's 256 by 224, with
// the game itself unchanged. Pure, so the same file runs in the page and in Node (tools, tests).
//
// How the game draws. The whole current map is unpacked in work RAM (a 64 x 64 layout of block
// numbers and the blocks' 3 x 3 tiles, map.ts). Its two planes are exactly as wide as the screen,
// so they hold nothing beyond the console's picture: the game copies the strip under the camera
// into them as it scrolls. Each plane shows the layout at its own view position: one holds the
// map, the other the roofs (the same layout 32 squares further down) or a background. Text
// boxes, menus and the squares a unit can reach are drawn into plane A over whatever it holds.
// Units are sprites, and the game leaves out every unit that lies outside the console's picture.
//
// What this file does, before every frame:
//   1. names the scene (scene.ts) and decides between a big picture and the console's own. The
//      side-view attack scene, the title and the starting menus are fixed compositions and stay
//      at the console's size. The size changes only while the screen is black, so a change of
//      scene never shows as a jump;
//   2. copies the layout, the blocks, the camera and the unit table as they stand before the
//      frame. That is what the vertical interrupt at the start of the frame sends to the video
//      chip, so the copy and the picture belong to the same frame;
//   3. hands the renderer a map source (machine/src/render.ts, "map"): the console's own
//      picture stays in the middle exactly as the console draws it (boxes and menus included),
//      and everything around it comes from the copy.
// When the frame's first line is drawn the copy is compared with what the planes really hold.
// If they do not agree (a map being loaded, a scene this file does not know) the surroundings
// stay black for that frame.
//
// What is not shown: anything outside the part of the map the camera is confined to (other rooms lie
// right beside it in the layout); squares the console's own picture has not yet passed over in this
// playthrough; units the camera has not yet shown. `showUnexplored` (the player sets it, Shown by
// default) lifts the last two for the current part of the map.
//
// Every address is for the US version and was checked in the running game.

import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { BLOCK_PIXELS, MAP_BLOCKS } from "./map.ts";
import { BattleWindows } from "./battlewindows.ts";
import { scene } from "./scene.ts";
import { isDark } from "../shared/fog.ts";
import { SizeChooser as BaseSizeChooser, showSize } from "../shared/widesize.ts";
import type { SizeClass } from "../shared/widesize.ts";
import { HIDDEN_COLUMNS, SEEN_SCENES, SeenArea, decodeSquares } from "./seen.ts";
import { ENTITY_SIZE, GRID_SIZE, MAP, NO_BATTLE } from "./memory-map.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_HEIGHT = 224;

// ---------------------------------------------------------------- where things are (work RAM, low 16 bits)

const LAYOUT = MAP.layout.addr;
const LAYOUT_BYTES = MAP_BLOCKS * MAP_BLOCKS * 2;
const BLOCKS = MAP.blocks.addr;
/** Room for every block number a layout word can hold: 1,024 blocks of 18 bytes. */
const BLOCK_BYTES = 1024 * 18;
const VIEW_A = MAP.viewA.addr;
const VIEW_B = MAP.viewB.addr;
/** Four words: the least and greatest X and Y of the squares the camera is confined to, in 1/16 pixel. */
const AREA_BOUNDS = MAP.areaBounds.addr;
const MAP_PLANE = MAP.mapPlane.addr;
const MAP_INDEX = MAP.map.addr;
const BATTLE_INDEX = MAP.battle.addr;
const ENTITIES = MAP.entities.addr;
const ENTITY_BYTES = ENTITY_SIZE;
/** Units that are drawn by the ordinary rule: entity 47 has a routine of its own and is left alone. */
const ORDINARY_ENTITIES = 47;
/** The unit table as copied: all 48 records. */
const ENTITY_TABLE_BYTES = 48 * ENTITY_BYTES;
// The game's own scroll variables and the values in its scroll buffers. The sprite routine
// shifts every unit by their difference, so that units stay on the map when the screen shakes.
const SCROLL_X_A = 0xa804;
const SCROLL_X_B = 0xa806;
const SCROLL_Y_A = 0xa808;
const SCROLL_Y_B = 0xa80a;
const BUFFER_X_A = 0xd100;
const BUFFER_X_B = 0xd102;
const BUFFER_Y_A = 0xd500;
const BUFFER_Y_B = 0xd502;
/** The blink counter, its reload value and its threshold: units with the blink flag are hidden while counter - threshold is 0 or more. */
const BLINK_COUNT = 0xaf69;
const BLINK_RELOAD = 0xaf6a;
const BLINK_LIMIT = 0xaf6b;
/** Units on a layer above this one are drawn in front of high-priority tiles. */
const FRONT_LAYER = 0xb13f;
/**
 * In a battle: what it costs the unit being moved to reach each square (48 x 48 bytes, $FF =
 * cannot), counted as the layout is (the battle's part of the map lies at its corner). The same grid marks the squares a target can be chosen from. While the game
 * shows those squares it draws them on plane A in palette line 1, which it makes flash.
 */
const MOVE_COST = MAP.moveCost.addr;
const GRID = GRID_SIZE;
/** Battlefields are filed beside the maps in what has been seen, under this number and the battle's. */
const BATTLE_GROUND = 256;
/** A map entry as the game draws it on a square that can be reached: the same tile on palette line 1. */
const marked = (entry: number) => (entry & 0x9fff) | 0x2000;

/** Offsets in a unit's record. */
const E_X = 0x00;
const E_Y = 0x02;
const E_FACING = 0x10;
const E_LAYER = 0x11;
const E_SLOT = 0x12;
const E_FLAGS = 0x1d;
const E_ANIM = 0x1e;
/** A unit that is not on the map is kept at this position or beyond. */
const OFF_MAP_UNITS = 0x6000;

/**
 * The game's sprite routine, as read at $004C68 (found by its bytes below). For each unit:
 *   x, y on screen = (position - view + 15) >> 4, the view being that of the plane with the map;
 *   left out when x or y is below -24 or above 256;
 *   the sprite is 24 x 24, drawn 16 rows above y, from sprite number 16 + the unit's number;
 *   its tiles are 18 per unit from tile $380 (two poses of nine), chosen by the unit's slot byte;
 *   the second pose while the animation counter is 15 or more (it counts 0 to 30);
 *   palette line 2; flipped down when the low two bits of the flags are 2; mirrored for the
 *   facings the table at $004E16 marks 0; in front when its layer is above the byte at $FFB13F.
 */
const SPRITE_ROUTINE = [0x4a, 0x38, 0xaf, 0x69, 0x66, 0x06, 0x11, 0xf8, 0xaf, 0x6a, 0xaf, 0x69, 0x53, 0x38, 0xaf, 0x69];
const SPRITE_ROUTINE_AT = 0x004c68;
/** The bounds test inside it: compare with -24 and 256. */
const CULL_TEST = [0x0c, 0x40, 0xff, 0xe8, 0x6d, 0x00];
const CULL_TEST_AT = 0x004cea;
const FACING_TABLE_AT = 0x004e16;
const FIRST_UNIT_SPRITE = 16;
const UNIT_TILES = 0x380;
const TILES_PER_UNIT = 18;
const TILES_PER_POSE = 9;
const UNIT_SIZE = 0x0a; // the chip's size byte for 3 x 3 cells
const UNIT_PIXELS = 24;
const UNIT_RISE = 16; // the sprite's top is this far above the unit's y
const CULL_LOW = -24;
const CULL_HIGH = 256;
/** The position word the routine gives a unit it leaves out. */
const PARKED_Y = 1;

/** Scenes that say nothing either way: the size stays as it is. */
const PASSING_SCENES: readonly string[] = ["transition", "unknown"];
/** The planes show the copy when no more than this many of the 800-odd cells on screen differ (a strip being redrawn while scrolling). */
const MISMATCH_LIMIT = 64;

/** Cover colours: 1 outside the map, 2 and 3 squares not yet seen (a quiet chequer of squares). */
const COVER_OUTSIDE = 1;
const COVER_UNSEEN = 2;
const COVER_RGB = [0, 0, 0, /* 1 */ 0, 0, 0, /* 2 */ 13, 14, 22, /* 3 */ 18, 20, 30];

const w16 = (ram: Uint8Array, at: number) => (ram[at & 0xffff] << 8) | ram[(at + 1) & 0xffff];
const s16 = (ram: Uint8Array, at: number) => (w16(ram, at) << 16) >> 16;

/** The map and the units as they stood before one frame. */
export class MapCopy {
  readonly layout = new Uint8Array(LAYOUT_BYTES);
  readonly blocks = new Uint8Array(BLOCK_BYTES);
  readonly entities = new Uint8Array(ENTITY_TABLE_BYTES);
  /** False until `take` has filled it. */
  valid = false;
  map = 0;
  battle = 0xff;
  /** Which plane holds the map: 0 = plane A, 1 = plane B (the renderer's layer numbers). */
  primary = 1;
  /** Per layer (0 = plane A, 1 = plane B): the layout pixel at the top-left of the console's picture. */
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  /** The part of the map the camera can ever show, in layout pixels of the map's own layer: [x0, x1) by [y0, y1). */
  clipX0 = 0;
  clipY0 = 0;
  clipX1 = 0;
  clipY1 = 0;
  /** What the sprite routine subtracts from a unit's position (1/16 pixel), blink state and front layer. */
  spriteViewX = 0;
  spriteViewY = 0;
  blink = 0;
  frontLayer = 0;
  /** The machine's frame count when taken (moves the poses of units the game is not animating). */
  frame = 0;
  /** In a battle: the cost grid, counted as the layout is. */
  readonly cost = new Uint8Array(GRID * GRID);
  /** True when the planes were found to show the squares the cost grid marks (see WideView.findRange). */
  rangeShown = false;

  /**
   * Fills the copy from work RAM. Read between frames. `map` is the index of the map the layout
   * belongs to, which is for the caller to say: the game changes its map number some frames
   * before it replaces the layout (see MapNumber).
   */
  take(ram: Uint8Array, frame: number, map = ram[MAP_INDEX]): void {
    this.layout.set(ram.subarray(LAYOUT, LAYOUT + LAYOUT_BYTES));
    this.blocks.set(ram.subarray(BLOCKS, BLOCKS + BLOCK_BYTES));
    this.entities.set(ram.subarray(ENTITIES, ENTITIES + ENTITY_TABLE_BYTES));
    this.map = map;
    this.battle = ram[BATTLE_INDEX];
    this.frame = frame;
    // The game's byte is 0 when the map is on plane B and $FF when it is on plane A.
    const onA = ram[MAP_PLANE] !== 0;
    this.primary = onA ? 0 : 1;
    // Screen pixel (x, y) of a plane shows layout pixel (view / 16 + x, view / 16 + y + 8).
    this.originX[0] = w16(ram, VIEW_A) >> 4;
    this.originY[0] = (w16(ram, VIEW_A + 2) >> 4) + 8;
    this.originX[1] = w16(ram, VIEW_B) >> 4;
    this.originY[1] = (w16(ram, VIEW_B + 2) >> 4) + 8;
    // The camera is kept inside the squares from (least X, least Y) to (greatest X, greatest Y);
    // of those the console never shows the outermost 8 pixels on any side.
    const x0 = (w16(ram, AREA_BOUNDS) >> 4) + 8;
    const y0 = (w16(ram, AREA_BOUNDS + 2) >> 4) + 8;
    const x1 = (w16(ram, AREA_BOUNDS + 4) >> 4) + 16;
    const y1 = (w16(ram, AREA_BOUNDS + 6) >> 4) + 16;
    // Whatever the console is showing now is inside the map by definition (a scripted scene may
    // move the camera past its usual limits).
    const p = this.primary;
    this.clipX0 = Math.min(x0, this.originX[p] + HIDDEN_COLUMNS);
    this.clipY0 = Math.min(y0, this.originY[p]);
    this.clipX1 = Math.max(x1, this.originX[p] + 256);
    this.clipY1 = Math.max(y1, this.originY[p] + SCREEN_HEIGHT);
    // The sprite routine's view: the map plane's, moved by any difference between the game's
    // scroll variable and its scroll buffer, less 15 so that the shift rounds up.
    if (onA) {
      this.spriteViewX = (((s16(ram, SCROLL_X_A) - s16(ram, BUFFER_X_A)) << 4) + w16(ram, VIEW_A) - 15) | 0;
      this.spriteViewY = (((s16(ram, BUFFER_Y_A) - s16(ram, SCROLL_Y_A)) << 4) + w16(ram, VIEW_A + 2) - 15) | 0;
    } else {
      this.spriteViewX = (((s16(ram, SCROLL_X_B) - s16(ram, BUFFER_X_B)) << 4) + w16(ram, VIEW_B) - 15) | 0;
      this.spriteViewY = (((s16(ram, BUFFER_Y_B) - s16(ram, SCROLL_Y_B)) << 4) + w16(ram, VIEW_B + 2) - 15) | 0;
    }
    // The routine first steps the blink counter, then compares.
    let count = ram[BLINK_COUNT];
    if (count === 0) count = ram[BLINK_RELOAD];
    count = (count - 1) & 0xff;
    this.blink = (((count - ram[BLINK_LIMIT]) & 0xff) << 24) >> 24;
    this.frontLayer = (ram[FRONT_LAYER] << 24) >> 24;
    this.cost.set(ram.subarray(MOVE_COST, MOVE_COST + GRID * GRID));
    this.rangeShown = false;
    this.valid = true;
  }

  /** True when the cost grid says the unit being moved can reach map square (x, y). Only meaningful in a battle. */
  reachable(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < GRID && y < GRID && this.cost[y * GRID + x] !== 0xff;
  }

  /** What the ground on show is filed under in what has been seen: the map, or a battle's own field (its squares count from the field's corner, not the map's). */
  get ground(): number {
    return this.battle === NO_BATTLE ? this.map : BATTLE_GROUND + this.battle;
  }

  /** The name-table entry of cell (cellX, cellY) of the layout: the tile word the block there holds. 0 outside the layout. */
  tile(cellX: number, cellY: number): number {
    if (cellX < 0 || cellY < 0 || cellX >= MAP_BLOCKS * 3 || cellY >= MAP_BLOCKS * 3) return 0;
    const bx = (cellX / 3) | 0;
    const by = (cellY / 3) | 0;
    const at = (by * MAP_BLOCKS + bx) << 1;
    const block = ((this.layout[at] << 8) | this.layout[at + 1]) & 0x03ff;
    const t = block * 18 + (((cellY - by * 3) * 3 + (cellX - bx * 3)) << 1);
    return (this.blocks[t] << 8) | this.blocks[t + 1];
  }

  /** Where the game's sprite routine would put a unit, counted from the console's top-left: x, and y before the 16 rows the sprite rises above it. */
  unitX(n: number): number {
    return (((w16(this.entities, n * ENTITY_BYTES + E_X) - this.spriteViewX) << 16) >> 16) >> 4;
  }
  unitY(n: number): number {
    return (((w16(this.entities, n * ENTITY_BYTES + E_Y) - this.spriteViewY) << 16) >> 16) >> 4;
  }
  /** True when the unit is on the map at all (a unit that is not is kept far outside it). */
  unitOnMap(n: number): boolean {
    return w16(this.entities, n * ENTITY_BYTES + E_X) < OFF_MAP_UNITS && w16(this.entities, n * ENTITY_BYTES + E_Y) < OFF_MAP_UNITS;
  }
  /** True when the game's routine leaves the unit out because it lies outside the console's picture. */
  unitLeftOut(n: number): boolean {
    const x = this.unitX(n);
    const y = this.unitY(n);
    return x < CULL_LOW || x > CULL_HIGH || y < CULL_LOW || y > CULL_HIGH;
  }
  /** True when any of the unit's 24 x 24 sprite is inside the part of the console's picture that is shown. */
  unitOnScreen(n: number): boolean {
    if (!this.unitOnMap(n) || this.unitLeftOut(n)) return false;
    const x = this.unitX(n);
    const y = this.unitY(n) - UNIT_RISE;
    return x + UNIT_PIXELS > HIDDEN_COLUMNS && x < 256 && y + UNIT_PIXELS > 0 && y < SCREEN_HEIGHT;
  }
  /** The map square a unit stands on. */
  unitSquare(n: number): { x: number; y: number } {
    return {
      x: (w16(this.entities, n * ENTITY_BYTES + E_X) / (BLOCK_PIXELS * 16)) | 0,
      y: (w16(this.entities, n * ENTITY_BYTES + E_Y) / (BLOCK_PIXELS * 16)) | 0,
    };
  }

  /**
   * The attribute word the game's routine would give a unit's sprite: its tiles, palette line
   * 2, flips and priority. `mirrored` is the routine's own table (true for facings drawn
   * mirrored). A unit the game is not drawing does not have its animation stepped, so its
   * counter is moved on here by the frames that have passed, at the game's own rate.
   */
  unitAttr(n: number, mirrored: (facing: number) => boolean, moveOn = true): number {
    const at = n * ENTITY_BYTES;
    const flags = this.entities[at + E_FLAGS];
    let anim = this.entities[at + E_ANIM];
    if (!moveOn) {
      // The word for a unit the game itself is drawing, to check this rule against the game's own
      // sprite table. The game built that table during the frame before, from the counter as it
      // was before it stepped it: one step back from what the copy holds.
      if (anim !== 0xff) anim = anim === 0 ? 30 : Math.max(0, anim - (flags & 0x10 ? 3 : 1));
    } else if (anim !== 0xff) {
      const step = flags & 0x10 ? 3 : 1;
      const period = flags & 0x10 ? 11 : 31;
      anim = ((((anim / step) | 0) + this.frame) % period) * step;
    }
    // The routine compares as signed bytes: $FF counts as below 15.
    const second = anim !== 0xff && anim >= 15;
    let attr = ((second ? UNIT_TILES + TILES_PER_POSE : UNIT_TILES) + this.entities[at + E_SLOT] * TILES_PER_UNIT) & 0x7ff;
    attr |= 0x4000;
    if ((flags & 3) === 2) attr |= 0x1000;
    if (mirrored((this.entities[at + E_FACING] << 24) >> 24)) attr |= 0x0800;
    if (this.frontLayer < (this.entities[at + E_LAYER] << 24) >> 24) attr |= 0x8000;
    return attr;
  }
  /** True when the unit has the blink flag and the routine is hiding it in this frame. */
  unitBlinkedOut(n: number): boolean {
    return (this.entities[n * ENTITY_BYTES + E_FLAGS] & 0x80) !== 0 && this.blink >= 0;
  }
}

/** Which units of the current map the camera has shown. Forgotten when the map or the battle changes. */
export class UnitsShown {
  private readonly shown = new Uint8Array(48);
  private map = -1;
  private battle = -1;

  /** Notes the units inside the console's picture in this copy. */
  note(copy: MapCopy): void {
    if (copy.map !== this.map || copy.battle !== this.battle) {
      this.shown.fill(0);
      this.map = copy.map;
      this.battle = copy.battle;
    }
    for (let n = 0; n < 48; n++) if (!this.shown[n] && copy.unitOnScreen(n)) this.shown[n] = 1;
  }
  has(copy: MapCopy, n: number): boolean {
    return copy.map === this.map && copy.battle === this.battle && this.shown[n] === 1;
  }
}

/** The squares of the map layer that the console's own picture shows in this copy (the hidden columns left out). */
export function consoleSquares(copy: MapCopy): { x0: number; y0: number; x1: number; y1: number } {
  const p = copy.primary;
  return {
    x0: Math.floor((copy.originX[p] + HIDDEN_COLUMNS) / BLOCK_PIXELS),
    y0: Math.floor(copy.originY[p] / BLOCK_PIXELS),
    x1: Math.floor((copy.originX[p] + 255) / BLOCK_PIXELS),
    y1: Math.floor((copy.originY[p] + SCREEN_HEIGHT - 1) / BLOCK_PIXELS),
  };
}

/**
 * The squares of the map layer inside a big picture (the console's picture `left` and `top`
 * pixels in from its corner, `width` x `height` in all) and inside the part of the map the
 * camera is confined to; null when none are.
 */
export function pictureSquares(
  copy: MapCopy,
  left: number,
  top: number,
  width: number,
  height: number,
): { x0: number; y0: number; x1: number; y1: number } | null {
  const p = copy.primary;
  const px0 = Math.max(copy.clipX0, copy.originX[p] - left);
  const py0 = Math.max(copy.clipY0, copy.originY[p] - top);
  const px1 = Math.min(copy.clipX1, copy.originX[p] - left + width);
  const py1 = Math.min(copy.clipY1, copy.originY[p] - top + height);
  if (px1 <= px0 || py1 <= py0) return null;
  return {
    x0: Math.max(0, Math.floor(px0 / BLOCK_PIXELS)),
    y0: Math.max(0, Math.floor(py0 / BLOCK_PIXELS)),
    x1: Math.min(MAP_BLOCKS - 1, Math.floor((px1 - 1) / BLOCK_PIXELS)),
    y1: Math.min(MAP_BLOCKS - 1, Math.floor((py1 - 1) / BLOCK_PIXELS)),
  };
}

/**
 * What hides cell (cellX, cellY) of the map layer's world: 0 nothing, COVER_OUTSIDE outside the
 * part of the map the camera is confined to, COVER_UNSEEN (or the next number, by square, for
 * the chequer) a square the player has not been shown.
 */
export function coverOf(copy: MapCopy, seen: SeenArea, showUnexplored: boolean, cellX: number, cellY: number): number {
  const x = cellX << 3;
  const y = cellY << 3;
  if (x < copy.clipX0 || x >= copy.clipX1 || y < copy.clipY0 || y >= copy.clipY1) return COVER_OUTSIDE;
  if (showUnexplored) return 0;
  const bx = (cellX / 3) | 0;
  const by = (cellY / 3) | 0;
  return seen.has(copy.ground, bx, by) ? 0 : COVER_UNSEEN + ((bx + by) & 1);
}

/** A layout that differs from the last one in more words than this has been replaced, not edited (roofs and doors change a few dozen). */
export const REPLACED_WORDS = 512;

/**
 * The index of the map whose layout is in memory. The game writes the new map's number while
 * the old map is still on screen and in memory (it fades out first), so the number alone would
 * file what is seen in those frames under the wrong map. A new number is taken up only when the
 * screen is dark, or when the layout itself has been replaced.
 */
export class MapNumber {
  current = -1;

  step(ram: Uint8Array, dark: boolean, lastLayout: Uint8Array | null): number {
    const now = ram[MAP_INDEX];
    if (now === this.current) return now;
    let replaced = this.current < 0 || dark || lastLayout === null;
    if (!replaced) {
      let changed = 0;
      for (let at = 0; at < LAYOUT_BYTES && changed <= REPLACED_WORDS; at += 2)
        if (ram[LAYOUT + at] !== lastLayout![at] || ram[LAYOUT + at + 1] !== lastLayout![at + 1]) changed++;
      replaced = changed > REPLACED_WORDS;
    }
    if (replaced) this.current = now;
    return this.current;
  }
}

export type { SizeClass };

/**
 * Decides between the big picture and the console's own, a frame at a time. A scene that shows
 * the map wants the big one; a fixed composition wants the console's; a map being loaded or a
 * frame that could not be named wants whatever there is. A change waits for a black screen
 * (the game fades between such scenes), so it is never seen, but not for ever.
 */
export class SizeChooser extends BaseSizeChooser {
  /** `atOnce`: nothing was on screen before this frame (the start, a saved state just loaded), so there is no jump to hide. */
  override step(kind: string, dark: boolean, atOnce = false): SizeClass {
    return super.step(SEEN_SCENES.includes(kind) ? "wide" : PASSING_SCENES.includes(kind) ? this.current : "console", dark, atOnce);
  }
}

export class WideView implements WideViewRules, MapSource {
  viewWidth = 256;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  readonly movesPanels = true;
  private windows?: BattleWindows;
  forceConsole = false;
  scene = "console";
  /** Show every square of the current part of the map and every unit on it, seen or not. Off: only what the console's picture has passed over. */
  showUnexplored = false;
  /** What has been seen of each map in this playthrough (the companion's own record, seen.ts). */
  seen = new SeenArea();
  /** Counts the frames whose surroundings were drawn from the map, and those left black, since the start (for the log and the tools). */
  framesDrawn = 0;
  framesBlack = 0;
  /** Frames in which the marking of reachable squares was looked for, and found on (for the tools). */
  rangeChecked = 0;
  rangeFound = 0;
  private rangeWasShown = false;
  /** Rectangles of squares the big picture showed for the first time beyond the console's (takeShown). */
  private newlyShown: Array<{ map: number; x0: number; y0: number; x1: number; y1: number }> = [];
  private rangeHeld = 0;

  // The renderer's map source.
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 1;
  readonly coverRgb = new Uint8Array(COVER_RGB);
  maskLeft = HIDDEN_COLUMNS;
  parkedY = PARKED_Y;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);

  /** True when this ROM has the sprite routine where the rules for units were read. Without it no unit is drawn beyond the console's picture. */
  readonly unitsKnown: boolean;
  readonly shown = new UnitsShown();
  readonly size = new SizeChooser();
  readonly mapNumber = new MapNumber();
  /** The frame the next call of `beforeFrame` should find the machine at; anything else is a jump in time. */
  private nextFrame = -1;

  private readonly machine: Genesis;
  /** The copy the picture is drawn from, and the one taken before the frame under way. */
  private inUse = new MapCopy();
  private taken = new MapCopy();
  /** True when `taken` was filled before the frame under way and has not been compared with the planes yet. */
  private pending = false;
  private settledOk = false;
  private readonly mirrored: (facing: number) => boolean;
  private savedVersion = 0;

  constructor(machine: Genesis) {
    this.machine = machine;
    const rom = machine.rom;
    const has = (at: number, bytes: number[]) => bytes.every((b, i) => rom[at + i] === b);
    this.unitsKnown = rom.length > FACING_TABLE_AT + 8 && has(SPRITE_ROUTINE_AT, SPRITE_ROUTINE) && has(CULL_TEST_AT, CULL_TEST);
    this.mirrored = (facing) => rom[(FACING_TABLE_AT + facing) & 0x3fffff] === 0;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    const copy = this.inUse;
    const entry = copy.tile(cellX, cellY);
    // The squares a unit can reach, where the game is showing them (plane A only).
    if (layer === 0 && copy.rangeShown && cellX >= 0 && cellY >= 0 && copy.reachable((cellX / 3) | 0, (cellY / 3) | 0))
      return marked(entry);
    return entry;
  }

  cover(cellX: number, cellY: number): number {
    return coverOf(this.inUse, this.seen, this.showUnexplored, cellX, cellY);
  }

  /** Asked by the renderer when the frame's first line is drawn. */
  ready(renderer: WideRenderer): boolean {
    const ok = this.settle(renderer);
    if (ok && this.panelsAtEdges && this.inUse.battle !== NO_BATTLE)
      (this.windows ??= new BattleWindows(this.machine.vdp)).move(renderer, this);
    if (ok) this.framesDrawn++;
    else this.framesBlack++;
    return ok;
  }

  /**
   * For the tools: checks this file's reading of the game's sprite routine against the game's
   * own sprite table (as the chip holds it after the frame), for every unit the game did draw.
   * Returns how many units were compared, how many are not where the rule puts them (`place`),
   * and how many are in place but differ in the attribute word: pose, mirroring, priority or
   * slot (`differ`; the game changes those a frame after its table was built).
   */
  checkUnits(): { compared: number; differ: number; place: number } {
    const copy = this.inUse;
    const out = { compared: 0, differ: 0, place: 0 };
    if (!this.settledOk || !this.unitsKnown || !copy.valid) return out;
    const vdp = this.machine.vdp;
    const table = (vdp.reg[12] & 1) !== 0 ? (vdp.reg[5] & 0x7e) << 9 : (vdp.reg[5] & 0x7f) << 9;
    const word = (at: number) => (vdp.vram[at & 0xffff] << 8) | vdp.vram[(at + 1) & 0xffff];
    for (let n = 0; n < ORDINARY_ENTITIES; n++) {
      if (!copy.unitOnMap(n) || copy.unitLeftOut(n) || copy.unitBlinkedOut(n)) continue;
      const at = table + (FIRST_UNIT_SPRITE + n) * 8;
      out.compared++;
      const placed =
        (word(at) & 0x3ff) === ((copy.unitY(n) - UNIT_RISE + 128) & 0x3ff) &&
        (word(at + 6) & 0x1ff) === ((copy.unitX(n) + 128) & 0x1ff) &&
        vdp.vram[(at + 2) & 0xffff] === UNIT_SIZE;
      if (!placed) out.place++;
      else if (word(at + 4) !== copy.unitAttr(n, this.mirrored, false)) out.differ++;
    }
    return out;
  }

  /** The index of the map the picture is being drawn from (for the tools). */
  get mapShown(): number {
    return this.inUse.map;
  }

  /** Points the source at a copy. */
  private use(copy: MapCopy): void {
    this.inUse = copy;
    this.primary = copy.primary;
    for (let layer = 0; layer < 2; layer++) {
      this.originX[layer] = copy.originX[layer];
      this.originY[layer] = copy.originY[layer];
      // The game sets the horizontal scroll to minus the view, and the vertical one to the view.
      this.scrollX[layer] = -copy.originX[layer] & 0x3ff;
      this.scrollY[layer] = copy.originY[layer] & 0x3ff;
    }
  }

  /**
   * Compares the copy taken before the frame with what the planes hold, and settles what the
   * frame is drawn from: the new copy when the planes show it; else the one already in use, when
   * they still show that (the game replaces the map in memory a few frames before the old
   * picture has faded out); else nothing. A frame that shows the map also counts as seen.
   * Plane B is the one compared: boxes and menus are drawn on plane A only.
   */
  private settle(renderer: WideRenderer): boolean {
    if (!this.pending) return this.settledOk;
    this.pending = false;
    const previous = this.inUse;
    let ok = false;
    this.spriteSet.fill(0);
    if (this.taken.valid) {
      this.use(this.taken);
      ok = renderer.mapMismatches(this, 1, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
      if (ok) {
        this.taken = previous;
        this.taken.valid = false;
        this.noteSeen(this.inUse, renderer);
        this.placeUnits(this.inUse);
        this.findRange(renderer, this.inUse);
      }
    }
    if (!ok) {
      this.use(previous);
      ok = previous.valid && renderer.mapMismatches(this, 1, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
    }
    this.settledOk = ok;
    return ok;
  }

  /**
   * In a battle the game marks the squares a unit can reach (or a target can be picked from) by
   * redrawing them on plane A in another palette line, inside the console's picture only. The
   * squares are in the cost grid, but the grid is also used at moments when nothing is marked
   * (an enemy working out its move). So the planes decide: when every square of the console's
   * picture that the grid marks is drawn marked, and no other square is, the marking is on, and
   * the surroundings mark the grid's squares the same way. Squares under a box are skipped.
   */
  private findRange(renderer: WideRenderer, copy: MapCopy): void {
    copy.rangeShown = false;
    this.rangeChecked++;
    if (copy.battle === NO_BATTLE || copy.primary !== 0) {
      this.rangeWasShown = false;
      return;
    }
    // Squares wholly inside the console's picture, one square in from its edges (the planes' edges are redrawn while scrolling).
    const x0 = Math.ceil((copy.originX[0] + HIDDEN_COLUMNS) / BLOCK_PIXELS) + 1;
    const x1 = Math.floor((copy.originX[0] + 256) / BLOCK_PIXELS) - 2;
    const y0 = Math.ceil(copy.originY[0] / BLOCK_PIXELS) + 1;
    const y1 = Math.floor((copy.originY[0] + SCREEN_HEIGHT) / BLOCK_PIXELS) - 2;
    let markedSquares = 0;
    let changed = 0;
    let disagree = 0;
    for (let by = y0; by <= y1; by++) {
      for (let bx = x0; bx <= x1; bx++) {
        let same = true;
        let asMarked = true;
        let boxed = false;
        for (let t = 0; t < 9; t++) {
          const cx = bx * 3 + (t % 3);
          const cy = by * 3 + ((t / 3) | 0);
          const source = copy.tile(cx, cy);
          const got = renderer.mapPlaneEntry(0, cx, cy);
          if (got !== source) {
            same = false;
            if (got & 0x8000) boxed = true; // a box or a menu lies over this square
          }
          if (got !== marked(source)) asMarked = false;
        }
        if (boxed) continue;
        if (copy.reachable(bx, by)) {
          if (!asMarked) {
            disagree++; // the grid marks it, the screen does not
            continue;
          }
          markedSquares++;
          if (!same) changed++;
        } else if (!same) disagree++; // something else is drawn over the map
      }
    }
    const sure = markedSquares >= 2 && changed >= 1 && disagree === 0;
    // A frame in which some squares are drawn marked and some disagree is the game part-way
    // through redrawing (it happens for a frame or two while the camera moves): the last answer
    // stands for up to three such frames. A frame with nothing marked is an end of the marking.
    if (sure) this.rangeHeld = 0;
    const held = !sure && this.rangeWasShown && changed >= 1 && ++this.rangeHeld <= 3;
    copy.rangeShown = sure || held;
    this.rangeWasShown = copy.rangeShown;
    if (copy.rangeShown) this.rangeFound++;
  }

  /** A frame that shows the map, lit: its squares and its units have now been shown. */
  private noteSeen(copy: MapCopy, renderer: WideRenderer): void {
    if (isDark(this.machine)) return;
    // Only the tracker logs newly seen squares; here they are let go so the list does not grow.
    if (this.seen.markRect(copy.ground, consoleSquares(copy))) this.seen.takeNew();
    // With unexplored areas shown, every square of the part of the map the big picture shows has
    // been on screen; the companion's watcher passes them on (takeShown).
    if (this.showUnexplored && this.scene !== "console") {
      const r = pictureSquares(copy, renderer.left, renderer.top, renderer.outWidth, renderer.outHeight);
      if (r && this.seen.markRect(copy.ground, r)) {
        this.seen.takeNew();
        if (copy.battle === NO_BATTLE && this.newlyShown.length < 8) this.newlyShown.push({ map: copy.map, ...r });
      }
    }
    this.shown.note(copy);
  }

  /** The rectangles noted since the last call (the companion's watcher, companion.ts). */
  takeShown(): Array<{ map: number; x0: number; y0: number; x1: number; y1: number }> {
    if (!this.newlyShown.length) return this.newlyShown;
    const out = this.newlyShown;
    this.newlyShown = [];
    return out;
  }

  /** Gives the renderer an entry for every unit the game left out that may be shown. */
  private placeUnits(copy: MapCopy): void {
    if (!this.unitsKnown) return;
    for (let n = 0; n < ORDINARY_ENTITIES; n++) {
      if (!copy.unitOnMap(n) || !copy.unitLeftOut(n) || copy.unitBlinkedOut(n)) continue;
      if (!this.showUnexplored) {
        // Only units the camera has shown, and only while they stand on a square that has been seen.
        const square = copy.unitSquare(n);
        if (!this.shown.has(copy, n) || !this.seen.has(copy.ground, square.x, square.y)) continue;
      }
      const at = (FIRST_UNIT_SPRITE + n) << 2;
      this.spriteSet[FIRST_UNIT_SPRITE + n] = 1;
      this.spriteEntry[at] = copy.unitX(n);
      this.spriteEntry[at + 1] = copy.unitY(n) - UNIT_RISE;
      this.spriteEntry[at + 2] = UNIT_SIZE;
      this.spriteEntry[at + 3] = copy.unitAttr(n, this.mirrored);
    }
  }

  beforeFrame(): boolean {
    const m = this.machine;
    const renderer = wideRenderer(m);
    if (!renderer) return false;
    // The frame before this one, if the renderer did not ask (the console's size): what it showed
    // still counts as seen, so that a later big picture knows it.
    const jumped = m.frame !== this.nextFrame;
    this.nextFrame = m.frame + 1;
    if (jumped) {
      // A saved state was loaded or time was rewound: the copies belong to another moment.
      this.pending = false;
      this.inUse.valid = false;
      this.taken.valid = false;
      this.mapNumber.current = -1;
    }
    if (this.pending) this.settle(renderer);
    const sc = scene(m);
    const vdp = m.vdp;
    const dark = isDark(m);
    // The map is always scrolled as one piece. A map scene's name while the chip scrolls by lines
    // or columns is the side-view scene still on screen (its messages run outside its own code,
    // sometimes for seconds): a fixed composition, whatever the stack says.
    const plainScroll = (vdp.reg[11] & 7) === 0;
    const kind = SEEN_SCENES.includes(sc.kind) && !plainScroll ? "fixed" : sc.kind;
    const size = this.size.step(kind, dark, jumped);
    const map = this.mapNumber.step(m.ram, dark, this.inUse.valid ? this.inUse.layout : null);
    // The copy: only while the scene's name says the map is in memory (the side-view scene keeps
    // other things at the same addresses, and a map being loaded is half there).
    if (SEEN_SCENES.includes(kind)) {
      this.taken.take(m.ram, m.frame, map);
    } else this.taken.valid = false;
    this.pending = true;
    this.settledOk = false;
    renderer.map = this;
    const shown = showSize(this, m, renderer, size);
    if (this.scene === "map" && kind === "battle-map") this.scene = "battle map";
    return shown;
  }

  /** True when something new has been seen since the last `save`. */
  get dirty(): boolean {
    return this.seen.version !== this.savedVersion;
  }

  /** What has been seen of every map, as text (square numbers only, nothing of any map's contents). */
  save(): string {
    this.savedVersion = this.seen.version;
    const maps: Record<string, string> = {};
    for (const map of this.seen.mapsSeen()) maps[String(map)] = this.seen.encode(map);
    return JSON.stringify({ v: 1, maps });
  }

  /** Takes back what `save` wrote; null or anything unreadable starts with nothing seen. */
  load(text: string | null): void {
    this.seen = new SeenArea();
    try {
      const data = text ? (JSON.parse(text) as { v?: number; maps?: Record<string, string> }) : null;
      if (data && data.v === 1 && data.maps)
        for (const [map, squares] of Object.entries(data.maps)) this.seen.merge(Number(map), decodeSquares(squares));
    } catch {
      // unreadable: nothing seen
    }
    this.savedVersion = this.seen.version;
  }
}

/** The wide view's rules for one machine (GameModule.wideView). */
export function wideView(machine: Genesis): WideView {
  return new WideView(machine);
}
