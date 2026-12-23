// The wide view: a picture bigger than the console's 320 by 224 in towns and fields, with the
// game itself unchanged. Pure, so the same file runs in the page and in Node (tools, tests).
//
// How the game draws (map.ts has the details): the whole current map is in work RAM as two
// layouts of 32 x 32 pixel chunks. The planes hold only what lies round the camera, so beyond
// the console's picture there is nothing true in them. Boxes and menus are drawn into plane A.
//
// What this file does, before every frame:
//   1. copies the layouts, the chunk definitions and the cameras as they stand. That is what the
//      vertical interrupt at the start of the frame sends to the video chip, so the copy and the
//      picture belong to the same frame;
//   2. hands the renderer a map source (machine/src/render.ts, "map"): the console's own picture
//      stays in the middle exactly as the console draws it, boxes and menus included, and
//      everything round it is drawn from the copy. Beyond the map's edge the picture is black.
// When the frame's first line is drawn the copy is compared with what plane B really holds
// (boxes never touch plane B; a talk's small framed picture does, and is let through: see
// `pictureOverMap`). If they do not agree the surroundings are black for that frame:
// black is always true, a guess is not. Every screen that is not a map in the map mode (title,
// battles, cut-scene pictures, anything unrecognised) keeps the console's own size.
//
// While a box or a menu is open the game uses the start of the chunk definitions as scratch
// memory and puts them back when the last box closes. So the chunk definitions are taken up
// only on a frame where the planes agree with them, and kept through frames where they do not.
//
// The player's View setting chooses it (packages/player).
//
// The fog of war (optional, off by default: "Unexplored areas: Shown"): on every frame that fits
// the map on a lit screen, the cells of the console's own picture are marked as explored
// (explored.ts), at every view size and with the wide view off. With "Hidden" the margins show
// only explored cells; the rest is black. See the section "the fog of war" below.

import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { Explored } from "../shared/explored.ts";
import { FogOfWar, isDark } from "../shared/fog.ts";
import { HitWatch, shareKnowledge } from "./discovery.ts";
import { tablesFit } from "./romdata.ts";
import {
  CHUNK_BYTES,
  GAME_MODE,
  LAYOUT_BYTES,
  MAP_INDEX,
  MODE_MAP,
  MapCopy,
  ROUTINE_BATTLE_STARTING,
  WorldTables,
  isMapMode,
} from "./map.ts";
import { ObjectSprites } from "./sprites.ts";
import { MISMATCH_LIMIT, SizeChooser, showSize } from "../shared/widesize.ts";
import type { SizeClass } from "../shared/widesize.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;

/**
 * While a battle is starting the game draws its effect over the map on the planes. The map in
 * memory is then exactly as it was on the last frame that fitted the planes, and the
 * surroundings stay, for at most this many frames (the effect takes about 20).
 */
export const HELD_FRAMES = 150;
/** The biggest block of plane B, in cells, that a picture drawn over the map may cover with the surroundings kept. */
export const PICTURE_COLUMNS = 24;
export const PICTURE_ROWS = 16;
/** Cover colours (three bytes each; number 0 is unused): 1 = beyond the map's edge, 2 = not explored yet. Both black. */
const COVER_OUTSIDE = 1;
const COVER_UNEXPLORED = 2;
const COVER_RGB = [0, 0, 0, 0, 0, 0, 0, 0, 0];

// The game's own save (checked in the running game with two button scripts, `save` and
// `save2`). The game keeps an image of its save memory in work RAM: the slot's
// data at $FFF100 is copied to save memory at $100 + slot x $A00 when it saves, and back when it
// loads; the word at $FFF012 is the slot (0 = the first). Offsets in work RAM, US version.
/** Word in work RAM: the slot the game last saved into or loaded from. */
export const SAVE_SLOT = 0xf012;
/** Work RAM: the slot's data while playing. */
export const SAVE_IMAGE = 0xf100;
/** Save memory: where slot 0's data starts, and the size of one slot. */
export const SLOT_START = 0x100;
export const SLOT_BYTES = 0xa00;
/** Slots that fit in the save memory (only the first two were seen in use). */
export const SLOTS = 3;
export { MAX_LOG, MAX_SNAPSHOTS, SLOT_TRAFFIC } from "../shared/fog.ts";

/** True when the two copies hold different layouts (a new map, not the same map scrolled). */
function layoutsDiffer(a: MapCopy, b: MapCopy): boolean {
  for (let k = 0; k < 2; k++) {
    const x = a.layers[k];
    const y = b.layers[k];
    if (x.columns !== y.columns || x.rows !== y.rows || x.kept !== y.kept || x.romBase !== y.romBase) return true;
    // A band of a map too big for memory changes as the camera moves; its place in the ROM says which map it is.
    if (x.romBase >= 0) continue;
    const bytes = x.columns * x.kept;
    for (let i = 0; i < bytes; i++) if (x.layout[i] !== y.layout[i]) return true;
  }
  return false;
}

export { isDark };

export class WideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  forceConsole = false;
  scene = "console";
  /** True while the settled map in memory is an open-field world map (too big for 4 KB, kept as a band). */
  onWorldMap = false;
  /** Frames whose surroundings were drawn from the map, and frames at the big size left black, since the start (for the tools). */
  framesDrawn = 0;
  framesBlack = 0;

  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  readonly coverRgb = new Uint8Array(COVER_RGB);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  /** Sprites of objects the game left out because they lie outside the console's picture (sprites.ts). */
  readonly extra: ObjectSprites;
  get extraCount(): number {
    return this.settledOk && this.extraOk ? this.extra.count : 0;
  }
  get extraEntry(): Int16Array {
    return this.extra.entries;
  }

  readonly size = new SizeChooser();
  /** False on a frame where the object rule and the game's own sprite table disagree: no sprites are added then. */
  private extraOk = false;
  /** True when the last frame settled showed the map in memory (see `settle`). */
  matched = false;

  private readonly machine: Genesis;
  /** The copy the picture is drawn from, and the one taken before the frame under way. */
  private inUse = new MapCopy();
  private taken = new MapCopy();
  /** Chunk definitions from the last frame on which the planes agreed with them. */
  private readonly trustedChunks = new Uint8Array(CHUNK_BYTES);
  private haveTrusted = false;
  private pending = false;
  private settledOk = false;
  /** The frame the next call of `beforeFrame` should find the machine at; anything else is a jump in time. */
  private nextFrame = -1;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.fog = new FogOfWar(machine, {
      mapIndex: () => this.ramMap(),
      slotInRam: () => this.slotInRam(),
      slotBytes: (slot) => this.slotBytes(slot),
    });
    this.extra = new ObjectSprites(machine.rom);
    this.world = new WorldTables(machine.rom);
    // What the party finds out of each kind of enemy goes in the fog's record (discovery.ts).
    this.hits = tablesFit(machine.rom) ? new HitWatch() : null;
    shareKnowledge(machine, () => this.fog.explored);
  }
  private readonly hits: HitWatch | null;
  /** Where the layouts of maps too big for memory lie in the ROM (map.ts). */
  readonly world: WorldTables;

  tile(layer: number, cellX: number, cellY: number): number {
    return this.inUse.tile(layer, cellX, cellY);
  }

  cover(cellX: number, cellY: number): number {
    if (!this.inUse.inside(cellX, cellY)) return COVER_OUTSIDE;
    return this.fog.covers(cellX, cellY) ? COVER_UNEXPLORED : 0;
  }

  /** Asked by the renderer when the frame's first line is drawn. */
  ready(renderer: WideRenderer): boolean {
    const ok = this.settle(renderer);
    if (ok) this.framesDrawn++;
    else this.framesBlack++;
    return ok;
  }

  /** The index of the map the picture is being drawn from (for the tools). */
  get mapShown(): number {
    return this.inUse.map;
  }

  private use(copy: MapCopy): void {
    this.inUse = copy;
    for (let layer = 0; layer < 2; layer++) {
      const l = copy.layers[layer];
      this.originX[layer] = l.cameraX;
      this.originY[layer] = l.cameraY;
      // The game sets the horizontal scroll to minus the camera, and the vertical one to the camera.
      this.scrollX[layer] = -l.cameraX & 0x3ff;
      this.scrollY[layer] = l.cameraY & 0x3ff;
    }
  }

  /**
   * Compares the copy taken before the frame with what plane B holds, and settles what the
   * frame is drawn from:
   *   - the copy as taken, when the planes show it; its chunk definitions are then trusted;
   *   - else the copy with the chunk definitions trusted last (a box is open, and the game is
   *     using part of them as scratch memory);
   *   - else, while a battle is starting and for a limited time, the copy as it is, if memory
   *     still holds exactly the map that last fitted (the game is drawing its effect over it);
   *   - else nothing: black surroundings.
   */
  private settle(renderer: WideRenderer): boolean {
    if (!this.pending) return this.settledOk;
    this.pending = false;
    const copy = this.taken;
    let ok = false;
    let held = false;
    if (copy.valid && isMapMode(copy.mode)) {
      this.use(copy);
      ok = renderer.mapMismatches(this, 1, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
      if (ok) {
        this.trustedChunks.set(copy.chunks);
        this.haveTrusted = true;
      } else if (this.haveTrusted) {
        copy.chunks.set(this.trustedChunks);
        ok = renderer.mapMismatches(this, 1, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
        // The planes show something else, but memory holds the very map that fitted them a moment
        // ago, at the same place: the game is drawing over the map, not replacing it.
        const battleStarting = copy.mode === MODE_MAP && copy.routine === ROUTINE_BATTLE_STARTING;
        if (!ok && battleStarting && this.good.valid && this.heldFrames < HELD_FRAMES && copy.sameMapAs(this.good)) {
          ok = true;
          held = true;
        }
      }
      // A small picture drawn into plane B over the map (the talk's comic pictures): the rest of
      // the plane still shows the map, so the surroundings stay.
      if (!ok && this.pictureOverMap(renderer)) {
        ok = true;
        this.framesPicture++;
      }
    }
    if (ok && !held) {
      // The map number marks are filed under: the game changes its number some frames before the
      // old map leaves the screen, so a new number is taken up only with new layouts (or on a
      // dark frame, in the record's beforeFrame). What the console itself shows of the map on
      // this frame is explored from now on.
      const l = copy.layers[0];
      this.fog.shown(copy.map, l.columns << 2, l.rows << 2, l.cameraX, l.cameraY, !this.good.valid || layoutsDiffer(copy, this.good));
    }
    // Hidden: what of this map is explored (asked by `cover`, cell by cell).
    this.fog.settled(ok);
    if (ok && !held) {
      // This copy is now the last one that fitted; the one it replaces is taken into next.
      this.heldFrames = 0;
      this.taken = this.good;
      this.good = copy;
    } else if (held) {
      this.heldFrames++;
      this.framesHeld++;
    } else {
      copy.valid = false;
    }
    this.settledOk = ok;
    this.matched = ok;
    return ok;
  }
  /**
   * True when every cell of plane B inside the console's picture that differs from the map lies
   * in one block of at most PICTURE_COLUMNS by PICTURE_ROWS cells, at least three quarters of
   * that block differs, and the block touches no edge of the picture. That is a picture in a
   * frame drawn over a map still on screen (the talk with the academy's head draws its comic
   * pictures so: 14 x 10 cells). A new map, a full-screen picture or a scroll that does not fit
   * differs in more cells than that, or along an edge. Called after `mapMismatches` has placed
   * the layers for this copy.
   */
  private pictureOverMap(renderer: WideRenderer): boolean {
    const reg = this.machine.vdp.reg;
    if (reg[11] & 7) return false;
    const width = (reg[12] & 1) !== 0 ? 320 : 256;
    const ox = this.originX[1];
    const oy = this.originY[1];
    const cx0 = (ox + this.maskLeft + 7) >> 3;
    const cx1 = (ox + width) >> 3;
    const cy0 = (oy + 7) >> 3;
    const cy1 = (oy + SCREEN_HEIGHT) >> 3;
    let bad = 0;
    let left = cx1;
    let right = cx0 - 1;
    let top = cy1;
    let bottom = cy0 - 1;
    for (let cy = cy0; cy < cy1; cy++)
      for (let cx = cx0; cx < cx1; cx++) {
        if (renderer.mapPlaneEntry(1, cx, cy) === this.inUse.tile(1, cx, cy)) continue;
        bad++;
        if (cx < left) left = cx;
        if (cx > right) right = cx;
        if (cy < top) top = cy;
        if (cy > bottom) bottom = cy;
        if (right - left >= PICTURE_COLUMNS || bottom - top >= PICTURE_ROWS) return false;
      }
    if (bad <= MISMATCH_LIMIT) return bad > 0;
    if (left === cx0 || right === cx1 - 1 || top === cy0 || bottom === cy1 - 1) return false;
    return bad * 4 >= (right - left + 1) * (bottom - top + 1) * 3;
  }
  /** Frames drawn from the map while a small picture lay over it in plane B (for the tools). */
  framesPicture = 0;

  /** The copy from the last frame that fitted the planes. */
  private good = new MapCopy();
  private heldFrames = 0;
  /** Frames drawn from the map while the planes showed something else over it (for the tools). */
  framesHeld = 0;

  // ------------------------------------------------ the fog of war (packages/games/shared/fog.ts)

  /** The record of what has been shown, its setting and the game's own saves. */
  readonly fog: FogOfWar;
  get showUnexplored(): boolean {
    return this.fog.showUnexplored;
  }
  set showUnexplored(v: boolean) {
    this.fog.showUnexplored = v;
  }
  readonly unexploredShownByDefault = true;
  get explored(): Explored {
    return this.fog.explored;
  }
  set explored(e: Explored) {
    this.fog.explored = e;
  }
  get cartridgeDirty(): boolean {
    return this.fog.cartridgeDirty;
  }
  get lastGameSave(): { slot: number; frame: number } | null {
    return this.fog.lastGameSave;
  }
  get lastGameLoad(): { slot: number; frame: number; found: boolean } | null {
    return this.fog.lastGameLoad;
  }
  /** The map number marks are filed under now (for the tools). */
  get filedMap(): number {
    return this.fog.fileMap;
  }

  private ramMap(): number {
    const ram = this.machine.ram;
    return (ram[MAP_INDEX] << 8) | ram[MAP_INDEX + 1];
  }

  /**
   * The slot whose bytes in save memory equal the slot data in work RAM, as the slot word names it, or
   * -1. Only in the map modes (a save is made from the map, and a load ends in one), and never for a slot
   * whose bytes are all the same (blank memory).
   */
  private slotInRam(): number {
    const m = this.machine;
    const ram = m.ram;
    const battery = m.battery;
    const mode = (ram[GAME_MODE] << 8) | ram[GAME_MODE + 1];
    if (!battery || !isMapMode(mode)) return -1;
    const slot = (ram[SAVE_SLOT] << 8) | ram[SAVE_SLOT + 1];
    if (slot >= SLOTS) return -1;
    const at = SLOT_START + slot * SLOT_BYTES;
    if (at + SLOT_BYTES > battery.length) return -1;
    let same = true;
    for (let i = 0; i < SLOT_BYTES; i++) {
      if (battery[at + i] !== ram[SAVE_IMAGE + i]) return -1;
      if (battery[at + i] !== battery[at]) same = false;
    }
    return same ? -1 : slot;
  }

  private slotBytes(slot: number): Uint8Array {
    const at = SLOT_START + slot * SLOT_BYTES;
    return this.machine.battery!.subarray(at, at + SLOT_BYTES);
  }

  stateSave(): string {
    return this.fog.stateSave();
  }
  stateLoad(text: string | null): void {
    this.fog.stateLoad(text);
  }
  cartridgeSave(): string {
    return this.fog.cartridgeSave();
  }
  cartridgeLoad(text: string | null): void {
    this.fog.cartridgeLoad(text);
  }

  beforeFrame(): boolean {
    const m = this.machine;
    const renderer = wideRenderer(m);
    if (!renderer) return false;
    const first = this.nextFrame < 0;
    const expected = this.nextFrame;
    const jumped = m.frame !== expected;
    this.nextFrame = m.frame + 1;
    // The frame before this one, if the renderer did not ask (the console's size): settle it now,
    // from the planes as that frame left them.
    if (this.pending && !jumped) this.settle(renderer);
    if (jumped) {
      // A saved state was loaded or time was rewound: what was copied belongs to another moment.
      // The trusted chunk definitions are kept: they are used only if the planes agree with
      // them, and after a small step back in time (a rewind with a box open) they still do.
      this.pending = false;
      this.matched = false;
      this.settledOk = false;
      this.good.valid = false;
      this.heldFrames = 0;
    }
    this.fog.beforeFrame(jumped, first, expected);
    if (this.hits) this.hits.step(m.rom, m.ram, jumped, (fact) => this.fog.learn(fact));
    this.taken.take(m.ram, this.world);
    this.extra.take(m.ram);
    this.extraOk = this.extra.agreesWithTable(m.ram);
    if (jumped) {
      // Nothing was on screen before: see at once whether the planes show the map.
      this.pending = true;
      this.settle(renderer);
      this.taken.take(m.ram, this.world);
    }
    const dark = isDark(m);
    const inMapMode = this.taken.valid && isMapMode(this.taken.mode);
    // In the map mode, on a lit screen, a picture that no longer fits the map (a cut-scene
    // picture drawn over it, a box opened as a new map came up) does not change the size: the
    // surroundings go black round the console's picture, and the size follows at the next dark
    // frame. Out of the map mode the console's size is wanted, and taken as soon as it is dark.
    const want: SizeClass = !inMapMode ? "console" : this.matched ? "wide" : dark ? "console" : this.size.current;
    const size = this.size.step(want, dark, jumped);
    const fg = this.taken.layers[0];
    this.onWorldMap = size === "wide" && inMapMode && fg.columns * fg.rows > LAYOUT_BYTES;
    this.pending = true;
    this.settledOk = false;
    renderer.map = this;
    return showSize(this, m, renderer, size);
  }
}

export function wideView(machine: Genesis): WideView {
  return new WideView(machine);
}
