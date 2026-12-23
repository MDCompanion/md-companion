// A wide view for games that keep the whole current map in work RAM as two layouts of one byte
// per 32 x 32 pixel block (Phantasy Star II and III). Pure. Each game gives a `BlockMapLayout`;
// the rules are Phantasy Star IV's (packages/games/phantasy-star-4/wideview.ts):
// before every frame the layouts, block definitions and cameras are copied; when the frame's
// first line is drawn the copy is compared with plane B (boxes and menus never touch it), and only
// if they agree are the surroundings drawn from it, else they stay black. Beyond the map's edge
// the picture is black. Every other screen keeps the console's size; a change of size waits for a
// dark screen. The fog of war is the shared record (fog.ts).

import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { MISMATCH_LIMIT, SizeChooser, showSize } from "./widesize.ts";
import type { SizeClass } from "./widesize.ts";
import { FogOfWar, isDark } from "./fog.ts";
import type { FogGame } from "./fog.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_HEIGHT = 224;
const COVER_OUTSIDE = 1;
const COVER_UNEXPLORED = 2;

/** Where one game keeps its map (work RAM offsets). */
export interface BlockMapLayout {
  /** True when the game is on a map screen (the only screens that may grow). */
  onMap(ram: Uint8Array): boolean;
  /** The map number (marks of the fog are filed under it). */
  mapIndex(ram: Uint8Array): number;
  /** Optional: true on a world map, for the player's "Auto zoom on world map" (WideViewRules.onWorldMap). */
  worldMap?(ram: Uint8Array): boolean;
  /** Size in blocks, or [0, 0] when the layouts cannot be used. */
  size(ram: Uint8Array): [number, number];
  /** The cameras (top-left world pixel of the console's picture): x and y for plane A, then plane B. */
  cameras(ram: Uint8Array): [number, number, number, number];
  /** Layouts: plane A's and plane B's, and their length in bytes. */
  layoutA: number;
  layoutB: number;
  layoutBytes: number;
  /** Block definitions: where, their total length, the bytes per block and where in a block the 16 entries start. */
  blocks: number;
  blockBytes: number;
  blockStride: number;
  entryOffset: number;
}

/** Objects the game leaves out beyond the console's picture (a game's sprites.ts). */
export interface ExtraSprites {
  readonly entries: Int16Array;
  count: number;
  take(ram: Uint8Array, cameraX: number, cameraY: number): void;
}

/** The current map as work RAM holds it before a frame. */
export class BlockMapCopy {
  valid = false;
  onMap = false;
  map = 0;
  columns = 0;
  rows = 0;
  readonly cameraX = new Int32Array(2);
  readonly cameraY = new Int32Array(2);
  /** Layer 0 = plane A, layer 1 = plane B. */
  readonly layouts: Uint8Array[];
  readonly blocks: Uint8Array;
  private readonly g: BlockMapLayout;

  constructor(g: BlockMapLayout) {
    this.g = g;
    this.layouts = [new Uint8Array(g.layoutBytes), new Uint8Array(g.layoutBytes)];
    this.blocks = new Uint8Array(g.blockBytes);
  }

  take(ram: Uint8Array): void {
    const g = this.g;
    this.onMap = g.onMap(ram);
    this.map = g.mapIndex(ram);
    [this.columns, this.rows] = g.size(ram);
    this.valid = this.columns > 0 && this.rows > 0 && this.columns * this.rows <= g.layoutBytes;
    if (!this.valid) return;
    const c = g.cameras(ram);
    this.cameraX[0] = c[0];
    this.cameraY[0] = c[1];
    this.cameraX[1] = c[2];
    this.cameraY[1] = c[3];
    this.layouts[0].set(ram.subarray(g.layoutA, g.layoutA + g.layoutBytes));
    this.layouts[1].set(ram.subarray(g.layoutB, g.layoutB + g.layoutBytes));
    this.blocks.set(ram.subarray(g.blocks, g.blocks + g.blockBytes));
  }

  inside(cellX: number, cellY: number): boolean {
    return cellX >= 0 && cellY >= 0 && cellX < this.columns << 2 && cellY < this.rows << 2;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    if (!this.inside(cellX, cellY)) return 0;
    const block = this.layouts[layer][(cellY >> 2) * this.columns + (cellX >> 2)];
    const at = block * this.g.blockStride + this.g.entryOffset + (((cellY & 3) << 2) + (cellX & 3)) * 2;
    if (at + 1 >= this.blocks.length) return 0;
    return (this.blocks[at] << 8) | this.blocks[at + 1];
  }
}

/** True when the two copies hold different maps (not the same map scrolled). */
function layoutsDiffer(a: BlockMapCopy, b: BlockMapCopy): boolean {
  if (a.columns !== b.columns || a.rows !== b.rows) return true;
  const bytes = a.columns * a.rows;
  for (let k = 0; k < 2; k++) for (let i = 0; i < bytes; i++) if (a.layouts[k][i] !== b.layouts[k][i]) return true;
  return false;
}

export class BlockMapWideView implements WideViewRules, MapSource {
  viewWidth = 320;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  forceConsole = false;
  scene = "console";
  framesDrawn = 0;
  framesBlack = 0;

  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 1;
  readonly coverRgb = new Uint8Array(9);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);

  readonly size = new SizeChooser();
  matched = false;
  readonly fog: FogOfWar;
  /** Sprites of objects the game left out beyond the picture, when the game has a rule for them. */
  readonly extra: ExtraSprites | null;

  private readonly machine: Genesis;
  private inUse: BlockMapCopy;
  private taken: BlockMapCopy;
  private spare: BlockMapCopy;
  private hadGood = false;
  private pending = false;
  private settledOk = false;
  private nextFrame = -1;
  private readonly worldMap: ((ram: Uint8Array) => boolean) | undefined;
  /** With a layout's `worldMap`: true while the wide picture shows a world map (the player's auto zoom); absent otherwise. */
  onWorldMap?: boolean;

  /**
   * `saves`: how the fog's record follows the game's own save slots (fog.ts `FogGame`); without it
   * no snapshot is taken for them (`slotInRam` gives -1).
   */
  constructor(machine: Genesis, layout: BlockMapLayout, extra: ExtraSprites | null = null, saves: Omit<FogGame, "mapIndex"> | null = null) {
    this.machine = machine;
    this.extra = extra;
    this.worldMap = layout.worldMap;
    if (this.worldMap) this.onWorldMap = false;
    this.inUse = new BlockMapCopy(layout);
    this.taken = new BlockMapCopy(layout);
    this.spare = new BlockMapCopy(layout);
    const mapIndex = () => layout.mapIndex(machine.ram);
    this.fog = new FogOfWar(
      machine,
      saves
        ? {
            mapIndex,
            slotInRam: () => saves.slotInRam(),
            slotBytes: saves.slotBytes ? (slot) => saves.slotBytes!(slot) : undefined,
            slotEvent: saves.slotEvent ? (writes, reads) => saves.slotEvent!(writes, reads) : undefined,
          }
        : { mapIndex, slotInRam: () => -1 },
    );
  }

  get extraCount(): number {
    return this.settledOk && this.extra ? this.extra.count : 0;
  }
  get extraEntry(): Int16Array {
    return this.extra ? this.extra.entries : this.spriteEntry;
  }

  get showUnexplored(): boolean {
    return this.fog.showUnexplored;
  }
  set showUnexplored(v: boolean) {
    this.fog.showUnexplored = v;
  }
  readonly unexploredShownByDefault = true;
  get explored() {
    return this.fog.explored;
  }
  get filedMap(): number {
    return this.fog.fileMap;
  }
  get cartridgeDirty(): boolean {
    return this.fog.cartridgeDirty;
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

  tile(layer: number, cellX: number, cellY: number): number {
    return this.inUse.tile(layer, cellX, cellY);
  }

  cover(cellX: number, cellY: number): number {
    if (!this.inUse.inside(cellX, cellY)) return COVER_OUTSIDE;
    return this.fog.covers(cellX, cellY) ? COVER_UNEXPLORED : 0;
  }

  ready(renderer: WideRenderer): boolean {
    const ok = this.settle(renderer);
    // A dark frame shows nothing of the map. Drawing it anyway, while the display is off, fills
    // the margins with the backdrop colour: the fog's cover is never applied, and that colour
    // is not black. The console's picture stays in the middle, with black round it.
    const draw = ok && !isDark(this.machine);
    if (draw) this.framesDrawn++;
    else this.framesBlack++;
    return draw;
  }

  get mapShown(): number {
    return this.inUse.map;
  }

  private use(copy: BlockMapCopy): void {
    this.inUse = copy;
    for (let layer = 0; layer < 2; layer++) {
      this.originX[layer] = copy.cameraX[layer];
      this.originY[layer] = copy.cameraY[layer];
      this.scrollX[layer] = -copy.cameraX[layer] & 0x3ff;
      this.scrollY[layer] = copy.cameraY[layer] & 0x3ff;
    }
  }

  private settle(renderer: WideRenderer): boolean {
    if (!this.pending) return this.settledOk;
    this.pending = false;
    const copy = this.taken;
    let ok = false;
    if (copy.valid && copy.onMap) {
      this.use(copy);
      ok = renderer.mapMismatches(this, 1, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
    }
    if (ok) {
      // Marks are filed under the map number taken up with new layouts (a game may change the
      // number before the old map leaves the screen). Cells are counted in plane A's world.
      this.fog.shown(
        copy.map,
        copy.columns << 2,
        copy.rows << 2,
        copy.cameraX[0],
        copy.cameraY[0],
        !this.hadGood || layoutsDiffer(copy, this.spare),
      );
      this.hadGood = true;
      this.taken = this.spare;
      this.spare = copy;
    }
    this.fog.settled(ok);
    this.settledOk = ok;
    this.matched = ok;
    return ok;
  }

  beforeFrame(): boolean {
    const m = this.machine;
    const renderer = wideRenderer(m);
    if (!renderer) return false;
    const first = this.nextFrame < 0;
    const expected = this.nextFrame;
    const jumped = m.frame !== expected;
    this.nextFrame = m.frame + 1;
    if (this.pending && !jumped) this.settle(renderer);
    if (jumped) {
      this.pending = false;
      this.matched = false;
      this.settledOk = false;
      this.hadGood = false;
    }
    this.fog.beforeFrame(jumped, first, expected);
    this.taken.take(m.ram);
    if (this.extra) this.extra.take(m.ram, this.taken.cameraX[0], this.taken.cameraY[0]);
    if (jumped) {
      this.pending = true;
      this.settle(renderer);
      this.taken.take(m.ram);
    }
    const dark = isDark(m);
    const onMap = this.taken.valid && this.taken.onMap;
    const want: SizeClass = !onMap ? "console" : this.matched ? "wide" : dark ? "console" : this.size.current;
    const size = this.size.step(want, dark, jumped);
    if (this.worldMap) this.onWorldMap = size === "wide" && onMap && this.worldMap(m.ram);
    this.pending = true;
    this.settledOk = false;
    renderer.map = this;
    return showSize(this, m, renderer, size);
  }
}
