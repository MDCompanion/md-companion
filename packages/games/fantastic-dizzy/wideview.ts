// Fantastic Dizzy's wide view: in play, the area drawn left and right of the console's picture
// through the renderer's "map" source. Off on the title, the story card, the subgame menu, while
// an area loads and in area 44.
//
// Plane A (layer 0) is read from the tables the game's own column drawer reads ($EB0): the area's
// layout at $FF0100 (a column of 6 cell numbers, top to bottom, per 32-pixel column; width in
// cells at $FF8048) and its cells at $FF0B00 (4 by 4 name-table words each, column by column).
// They are the area as layout.ts unpacks it from the ROM, with the game's own changes after the
// load (area 40's four bytes, palette 3 in areas 9 and 44). Every tile they name is in video
// memory while the area runs. The game shows area pixel camera + 1 ($FF8044) at the picture's
// left edge; plane A's scroll is -(camera + 1), 9 bits.
//
// Plane B (layer 1) is a fixed picture the game never rewrites while an area runs. Its scroll is
// plane A's halved ((scroll A & 511) >> 1), so it is drawn twice across the 64-cell plane (it
// repeats every 32 cells) and the plane's own wrap is the far layer continued at half speed. It is
// drawn from video memory, repeated sideways; if its two halves ever differ it is left out.
//
// Below the 192-line area the console draws a strip made of window tiles and
// sprites. Its finished pixels stay right under the area, as the console has
// them, widened to the whole picture, item slides and the damage display
// included. See placeStrip. The world itself never grows vertically: the
// margins above and below are black. When the zoom shows fewer than the
// console's 224 lines, the picture gets extra lines under the strip so that
// what the screen shows ends with the whole strip, and the area loses its top
// lines rather than its ground (viewMargins).

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { journal } from "./journal.ts";
import { isDark } from "../shared/fog.ts";
import { ACTOR_PASS, ActorPass } from "./actors.ts";
import { pickups, placePickups, putPicture } from "./pickups.ts";
import type { Pickup } from "./pickups.ts";
import { AREA, CAMERA_X, IN_PLAY, LOADED_WIDTH, OBJECTS_RAM, OBJECT_COUNT } from "./companion.ts";
import { AREA_ROWS, CELL_TILES, areaRecord } from "./layout.ts";
import { u16 as word } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows, or goes back to the console's size, at a dark frame or after this many frames in a row. */
const SETTLE = 60;

/** The area's layout (layer 0) and cells, as the game unpacks them at a load. */
export const LAYOUT = 0x0100;
export const CELLS = 0x0b00;
/** The area's height in tiles. */
export const AREA_TILES_HIGH = AREA_ROWS * CELL_TILES;
/** The one area whose layout is not an Imploder block in the ROM: not checked, so left at the console's size. */
export const UNCHECKED_AREA = 44;
/** Plane B repeats every this many cells. */
const FAR_PERIOD = 32;

/** The name-table entry plane A shows at tile (tx, ty) of the area loaded, or 0 outside it. */
export function areaEntry(ram: Uint8Array, width: number, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= width * CELL_TILES || ty >= AREA_TILES_HIGH) return 0;
  const cell = ram[LAYOUT + (tx >> 2) * AREA_ROWS + (ty >> 2)];
  return word(ram, CELLS + cell * 32 + ((tx & 3) * 4 + (ty & 3)) * 2);
}

/** True when the game is in play in an area whose tables are loaded: the play byte, a known area with its width in place, the chip as in play. */
export function areaLoaded(machine: Genesis): boolean {
  const ram = machine.ram;
  if (ram[IN_PLAY] !== 1) return false;
  const area = word(ram, AREA);
  if (area === UNCHECKED_AREA) return false;
  const rec = areaRecord(machine.rom, area);
  if (!rec || rec.width === 0 || word(ram, LOADED_WIDTH) !== rec.width) return false;
  const reg = machine.vdp.reg;
  return (reg[11] & 7) === 0 && (reg[12] & 0x81) === 0x81 && (reg[16] & 0x33) === 0x01;
}

/** Plane A's or B's horizontal scroll (full-screen scroll), 0 to 1023. */
function hScroll(machine: Genesis, layer: number): number {
  const v = machine.vdp;
  const at = ((v.reg[13] & 0x3f) << 10) + layer * 2;
  return word(v.vram, at) & 0x3ff;
}

/** The world pixel congruent to `plane` (mod `page`) nearest to `want`. */
function nearest(want: number, plane: number, page: number): number {
  let x = (want & ~(page - 1)) + (plane & (page - 1));
  if (x - want > page >> 1) x -= page;
  if (want - x > page >> 1) x += page;
  return x;
}

export class DizzyWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  readonly movesPanels = true;
  readonly aid = {
    id: "far-objects",
    label: "Far objects",
    normal: "Original",
    changed: "Show more",
    hint: "Show creatures, stars, fruit and loose items beyond the console picture in a wide view.",
  };
  aidOn = false;
  readonly extraEntry = new Int16Array((OBJECT_COUNT + 32 + 160) * 4);
  extraCount = 0;
  private actors: ActorPass | null = null;
  private area = -1;
  private list: Pickup[] = [];
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  /** Cover colour 1: black, outside the area. */
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  /** The picture is wider than the console's (its margins are drawn when `ready` says so). */
  private on = false;
  /** Frames in a row that disagreed with `on`. */
  private waited = 0;
  /** This frame: the area loaded and plane A equal to its tables at the scroll the chip has. */
  private good = false;
  /** Width of the area loaded, in cells. */
  private width = 0;
  /** Plane B's name table, and whether its two halves are the same picture. */
  private bBase = 0;
  private farRepeats = false;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  stateSave(): string {
    return journal(this.machine).save();
  }

  stateLoad(text: string | null): void {
    journal(this.machine).load(text);
  }

  cover(cellX: number, cellY: number): number {
    return cellX < 0 || cellY < 0 || cellX >= this.width * CELL_TILES || cellY >= AREA_TILES_HIGH ? 1 : 0;
  }

  ready(renderer: WideRenderer): boolean {
    if (!this.on || !this.good || isDark(this.machine)) return false;
    if (renderer.mapMismatches(this, 0, 0) !== 0) return false;
    if (this.panelsAtEdges && this.machine.vdp.reg[18] === 0x98 && renderer.pictureHeight === SCREEN_HEIGHT) this.moveStrip(renderer);
    return true;
  }

  // The window is at the bottom, unlike the renderer's top panel. Hook only
  // this frame, after the regular scanline, without changing the chip's data.
  private moveStrip(renderer: WideRenderer): void {
    const vdp = this.machine.vdp,
      draw = vdp.onLine;
    if (!draw) return;
    vdp.onLine = (line) => {
      draw(line);
      if (line === SCREEN_HEIGHT - 1) {
        vdp.onLine = draw;
        placeStrip(renderer);
      }
    };
  }

  /** Layer 0: the area from its tables. Layer 1: plane B from video memory, repeated sideways. */
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 0) return areaEntry(this.machine.ram, this.width, cellX, cellY);
    if (!this.farRepeats || cellY < 0 || cellY >= AREA_TILES_HIGH) return 0;
    return word(this.machine.vdp.vram, this.bBase + (cellY * 64 + (cellX & 63)) * 2);
  }

  /** In play, and plane A shows the area's tables. Asked between frames: compares with what the chip holds now. */
  private inArea(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer || !areaLoaded(this.machine)) return false;
    this.place();
    return renderer.mapMismatches(this, 0, 0) === 0;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    this.good = want && this.inArea();
    this.extraCount = 0;
    if (!want) {
      this.on = false;
      this.waited = 0;
    } else if (this.good === this.on) this.waited = 0;
    else if (isDark(this.machine) || ++this.waited > SETTLE) {
      // The size changes only on a dark frame, or once the new scene has lasted a second.
      this.on = this.good;
      this.waited = 0;
    }
    this.scene = this.on ? (this.good ? "area" : "area, margins dark") : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (this.actors && (!this.good || !this.aidOn)) this.actors.count = 0;
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    if (this.good && this.aidOn) {
      if (!this.actors) {
        const actors = (this.actors = new ActorPass(this.machine.rom));
        this.machine.onExec(ACTOR_PASS, (live) => {
          if (this.aidOn && this.good) actors.draw(live);
        });
      }
      const ram = this.machine.ram;
      const area = word(ram, AREA);
      if (area !== this.area) {
        this.area = area;
        this.list = pickups(this.machine.rom, area);
      }
      // $2B16 draws the objects assigned a picture on this load. The
      // camera word is one pixel behind the left edge used for tiles.
      // The chip still holds the preceding frame's scroll here. The camera in RAM
      // goes to the chip with the sprite table during the coming blank.
      const camera = word(ram, CAMERA_X);
      let n = placePickups(this.extraEntry, ram, this.list, camera);
      for (let i = 0; i < OBJECT_COUNT; i++) {
        const p = OBJECTS_RAM + 16 * i;
        if (word(ram, p) !== area) continue;
        const x = word(ram, p + 2) - camera,
          y = word(ram, p + 4);
        if ((x > -16 && x < 320) || y >= 192 || word(ram, p + 2) >= 0xff00) continue;
        n = putPicture(this.extraEntry, n, ram, word(ram, p + 10), x, y);
      }
      this.extraCount = this.actors.append(this.extraEntry, n, area, camera);
      this.actors.count = 0;
    }
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const [top, bottom] = viewMargins(this.viewHeight, renderer.seenHeight);
    return renderer.setView(w >> 1, w - (w >> 1), top, bottom);
  }

  /** Where each layer's world sits at the picture's top-left, with the scroll the chip has now. */
  private place(): void {
    const m = this.machine;
    const ram = m.ram;
    const vram = m.vdp.vram;
    this.width = word(ram, LOADED_WIDTH);
    const hsA = hScroll(m, 0);
    const vsA = m.vdp.vsram[0] & 0x3ff;
    this.originX[0] = nearest(word(ram, CAMERA_X) + 1, -hsA, 512);
    this.originY[0] = vsA & 0xff;
    this.scrollX[0] = hsA;
    this.scrollY[0] = vsA;
    const hsB = hScroll(m, 1);
    const vsB = m.vdp.vsram[1] & 0x3ff;
    this.originX[1] = -hsB & 511;
    this.originY[1] = vsB & 0xff;
    this.scrollX[1] = hsB;
    this.scrollY[1] = vsB;
    this.bBase = (m.vdp.reg[4] & 0x07) << 13;
    let repeats = true;
    for (let row = 0; row < AREA_TILES_HIGH && repeats; row++) {
      const at = this.bBase + row * 128;
      for (let c = 0; c < FAR_PERIOD; c++) {
        if (word(vram, at + c * 2) !== word(vram, at + (c + FAR_PERIOD) * 2)) {
          repeats = false;
          break;
        }
      }
    }
    this.farRepeats = repeats;
  }
}

// The outer frames touch the left and right edges. The four central
// 32-pixel sprites ($307A) span x=104..231, with the inventory over them.
// Keep the middle intact and extend the wood at the two joins.
/**
 * The black lines above and below the console's picture for a wanted height, given the lines the
 * screen shows (the renderer's seenHeight; Infinity when it shows everything). Room to spare: split
 * evenly, so the area and the strip under it sit in the middle, as the console has them. Fewer
 * lines shown than the console's 224: none above and as many below as put the strip's last line
 * at the bottom of what is shown (the screen shows the middle), so the area gives up its top
 * lines, never its ground or the strip.
 */
export function viewMargins(viewHeight: number, seenHeight: number): [number, number] {
  if (seenHeight < SCREEN_HEIGHT) return [0, Math.ceil(SCREEN_HEIGHT - seenHeight)];
  const h = Math.max(0, viewHeight - SCREEN_HEIGHT);
  return [h >> 1, h - (h >> 1)];
}

/** The strip in place under the area: its score at the left edge, its lives at the right, the items in the middle, the score plank's wood between. */
export function placeStrip(r: WideRenderer): void {
  const { pixels, outWidth, top, left } = r;
  for (let y = 0; y < 32; y++) {
    const dst = (top + 192 + y) * outWidth;
    const x = dst + left;
    pixels.copyWithin(dst, x, x + 104);
    pixels.copyWithin(dst + outWidth - 88, x + 232, x + 320);
    for (let i = 104; i < left + 104; i++) pixels[dst + i] = pixels[dst + 96 + (i % 8)];
    // The lives frame begins with its black number box, so the wood after the items is the score
    // frame's plank (the same eight columns, mirrored), never the box repeated.
    for (let i = left + 232; i < outWidth - 88; i++) pixels[dst + i] = pixels[dst + 103 - ((i - left - 232) % 8)];
  }
}

export function wideView(machine: Genesis): DizzyWideView {
  return new DizzyWideView(machine);
}
