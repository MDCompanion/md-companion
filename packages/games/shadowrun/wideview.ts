// Shadowrun's wide view: the console's picture, and around it the area from work RAM (the
// renderer's "map" source), while the party walks an area. Pure. Never writes the game's memory.
//
// The game keeps the whole current area in work RAM as two grids of 32 x 32 pixel blocks
// (map.ts) and streams a band of it into 64 x 32 cell planes as the camera moves. The margins
// are drawn from the grids with the tiles the game has in video memory, so anything the game
// changes in a grid or animates in a tile shows there too. The party panel (the window plane's
// right 48 pixels) is drawn at the right edge of the bigger picture and the area where it was,
// unless the player keeps it where the game puts it.
//
// People and objects outside the console's picture: the game keeps every record's place, frame
// and graphics up to date and only leaves those outside its picture out of the sprite table
// (objects.ts), so they are drawn in the margins from the game's own records. The sprite table
// the chip shows was built from the records as they were one frame earlier, so the list drawn
// in a frame is the one read before the frame before it.
//
// Fog ("Unexplored areas: Hidden"; shown by default, as in the other games): a cell of the area
// counts as seen once the console's own picture has shown it on a lit frame (the 272 pixels
// left of the panel), kept per area by the shared record (shared/fog.ts). What is not seen is
// covered, and so is anyone standing there.
//
// The bigger picture is used only while both planes show what the grids say (every cell wholly
// inside the console's picture, compared before each frame is drawn): the title, the menus, a
// talk screen, the Matrix and anything else keep the console's own size.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { FogOfWar, isDark } from "../shared/fog.ts";
import { placedRecords } from "./objects.ts";
import { FIELD_WIDTH, PANEL_WIDTH, SCREEN_HEIGHT, SCREEN_WIDTH, areaLoaded, areaNumber, areaSize, camera, cellEntry, word } from "./map.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

/** Work RAM copies of the scroll values that go with the camera: plane A's x and y, plane B's x and y. */
export const SCROLL = 0xdd08;
/** The size grows at a dark frame, or after this many frames of an area in a row. */
export const GROW_AFTER = 30;
/** The size goes back to the console's at a dark frame, or after this many lit frames in a row whose planes show something else. */
export const SHRINK_AFTER = 20;

/** Cover colours: 1 outside the area (black), 2 not yet seen. */
const COVER_OUTSIDE = 1;
const COVER_UNSEEN = 2;

/** True when the chip has the layout of an area: 320 wide, 64 x 32 planes at $C000 and $E000, one scroll value, the window at the right. */
export function areaLayout(machine: Genesis): boolean {
  const r = machine.vdp.reg;
  return (r[12] & 0x81) === 0x81 && r[16] === 0x01 && (r[11] & 7) === 0 && (r[2] & 0x38) === 0x30 && (r[4] & 7) === 7 && r[17] === 0x91;
}

export class AreaWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  /** The Display row "Status panel": at the right edge of a bigger picture unless the player says otherwise. */
  panelAtRight = true;
  readonly panelAtRightByDefault = true;
  rightPanel = 0;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 1;
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0, 10, 12, 18]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  extraCount = 0;
  readonly extraEntry = new Int16Array(80 * 4);
  /** The sprites left out by the game, as read before the last frame (four numbers each), and the scroll copies read with them. */
  private readonly later = new Int16Array(80 * 4);
  private laterCount = 0;
  private laterScrollX = 0;
  private laterScrollY = 0;
  private on = false;
  private waited = 0;
  private wasDark = false;
  private settled = true;
  private readonly bounds = { left: 0, top: 0, right: 0, bottom: 0 };
  private nextFrame = -1;
  private lastArea = -1;
  private readonly machine: Genesis;
  private readonly fog: FogOfWar;

  constructor(machine: Genesis) {
    this.machine = machine;
    // The game's own saves are not followed: a record is kept per playthrough and per saved state.
    this.fog = new FogOfWar(machine, { mapIndex: () => areaNumber(machine.ram), slotInRam: () => -1 });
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
  stateSave(): string {
    return this.fog.stateSave();
  }
  stateLoad(text: string | null): void {
    this.fog.stateLoad(text);
  }

  /** True when the game is showing an area the grids describe (as far as memory says; `ready` then looks at the planes). */
  inArea(): boolean {
    return areaLayout(this.machine) && areaLoaded(this.machine.ram, this.machine.rom.length);
  }

  cover(cellX: number, cellY: number): number {
    const b = this.bounds;
    if (cellX * 8 < b.left || cellY * 8 < b.top || cellX * 8 >= b.right || cellY * 8 >= b.bottom) return COVER_OUTSIDE;
    return this.fog.covers(cellX, cellY) ? COVER_UNSEEN : 0;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    // Beyond the area's edge (under the party panel when the camera is at the area's right end)
    // the planes hold whatever the game left there; it is never shown (covered as outside), so
    // it must not count against the area either.
    const b = this.bounds;
    if (cellX * 8 < b.left || cellY * 8 < b.top || cellX * 8 >= b.right || cellY * 8 >= b.bottom)
      return wideRenderer(this.machine)?.mapPlaneEntry(layer, cellX, cellY) ?? 0;
    return cellEntry(this.machine.rom, this.machine.ram, layer, cellX, cellY);
  }

  ready(renderer: WideRenderer): boolean {
    const ok = this.on && !isDark(this.machine) && renderer.mapMismatches(this, 1, 0) === 0 && renderer.mapMismatches(this, 0, 0) === 0;
    this.settle(ok);
    return ok;
  }

  /** The frame's picture is known: when the planes showed the area, what the console's own picture showed of it is seen. */
  private settle(fits: boolean): void {
    if (this.settled) return;
    this.settled = true;
    if (fits) {
      const ram = this.machine.ram;
      const area = areaNumber(ram);
      // Where the chip's scroll puts the picture: the camera read, moved by the scroll's difference from the copies read with it.
      const vdp = this.machine.vdp;
      const at = (vdp.reg[13] & 0x3f) << 10;
      const chipX = ((vdp.vram[at + 2] << 8) | vdp.vram[at + 3]) & 0x3ff;
      const chipY = vdp.vsram[1] & 0x3ff;
      const x = this.originX[1] + ((((this.scrollX[1] - chipX + 512) & 0x3ff) - 512) | 0);
      const y = this.originY[1] + ((((chipY - this.scrollY[1] + 512) & 0x3ff) - 512) | 0);
      this.fog.shown(area, this.bounds.right >> 3, this.bounds.bottom >> 3, x, y, area !== this.lastArea, FIELD_WIDTH);
      this.lastArea = area;
    }
    this.fog.settled(fits);
  }

  beforeFrame(): boolean {
    const machine = this.machine;
    const renderer = wideRenderer(machine);
    if (!renderer) return false;
    const first = this.nextFrame < 0;
    const expected = this.nextFrame;
    const jumped = machine.frame !== expected;
    this.nextFrame = machine.frame + 1;
    if (jumped) {
      // A saved state or a step back in time: nothing read before it goes with it.
      this.laterCount = 0;
      this.wasDark = false;
      this.lastArea = -1;
    }
    this.fog.beforeFrame(jumped, first, expected);
    this.settled = false;
    const want = this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT;
    const inArea = this.inArea();
    if (inArea) this.place();
    const area = inArea && want && !this.forceConsole;
    if (!area) {
      this.on = false;
      this.waited = 0;
    } else {
      const dark = isDark(machine);
      const fits = renderer.mapMismatches(this, 1, 0) === 0 && renderer.mapMismatches(this, 0, 0) === 0;
      if (!this.on) {
        // Grow while the screen is dark, on the first lit frame after that, or once the planes have shown the area for a while.
        if (fits && (dark || this.wasDark || ++this.waited > GROW_AFTER)) {
          this.on = true;
          this.waited = 0;
        } else if (!fits) this.waited = 0;
      } else if (fits) this.waited = 0;
      else if (dark || ++this.waited > SHRINK_AFTER) {
        // The planes hold something else (the character screens): back to the console's size.
        this.on = false;
        this.waited = 0;
      }
      this.wasDark = dark;
    }
    this.scene = this.on ? "area" : "console";
    renderer.around = this.on ? "map" : "none";
    renderer.map = this.on ? this : null;
    if (!this.on) {
      this.rightPanel = 0;
      this.extraCount = 0;
      this.laterCount = 0;
      // At the console's size the picture still counts as seen while the planes show the area.
      this.settle(inArea && !isDark(machine) && renderer.mapMismatches(this, 1, 0) === 0 && renderer.mapMismatches(this, 0, 0) === 0);
      return renderer.setView(0, 0, 0, 0);
    }
    this.far();
    const wide = Math.max(SCREEN_WIDTH, this.viewWidth | 0);
    const high = Math.max(SCREEN_HEIGHT, this.viewHeight | 0);
    // The panel moves only when there is a right margin to move it into.
    this.rightPanel = this.panelAtRight && wide > SCREEN_WIDTH ? PANEL_WIDTH : 0;
    const left = (wide - SCREEN_WIDTH) >> 1;
    const top = (high - SCREEN_HEIGHT) >> 1;
    return renderer.setView(left, wide - SCREEN_WIDTH - left, top, high - SCREEN_HEIGHT - top);
  }

  /** The camera is the area's pixel at the console picture's top-left; the scroll values are the game's own copies, written with it. */
  private place(): void {
    const ram = this.machine.ram;
    const cam = camera(ram);
    for (let layer = 0; layer < 2; layer++) {
      this.originX[layer] = cam.x;
      this.originY[layer] = cam.y;
      this.scrollX[layer] = word(ram, SCROLL + layer * 4) & 0x3ff;
      this.scrollY[layer] = word(ram, SCROLL + layer * 4 + 2) & 0x3ff;
    }
    const size = areaSize(ram);
    this.bounds.left = size.left;
    this.bounds.top = size.top;
    this.bounds.right = size.right;
    this.bounds.bottom = size.bottom;
  }

  /**
   * The sprites of everyone the game left out of its own table: this frame's list is the one
   * read before the last frame (the table the chip shows is that old), moved by however much
   * the chip's scroll differs from the scroll copies read with it. Then reads the next list.
   */
  private far(): void {
    const machine = this.machine;
    const vdp = machine.vdp;
    const ram = machine.ram;
    const at = (vdp.reg[13] & 0x3f) << 10;
    const chipX = ((vdp.vram[at + 2] << 8) | vdp.vram[at + 3]) & 0x3ff;
    const chipY = vdp.vsram[1] & 0x3ff;
    const dx = (((chipX - this.laterScrollX + 512) & 0x3ff) - 512) | 0;
    const dy = (((this.laterScrollY - chipY + 512) & 0x3ff) - 512) | 0;
    for (let i = 0; i < this.laterCount; i++) {
      const k = i << 2;
      this.extraEntry[k] = this.later[k] + dx;
      this.extraEntry[k + 1] = this.later[k + 1] + dy;
      this.extraEntry[k + 2] = this.later[k + 2];
      this.extraEntry[k + 3] = this.later[k + 3];
    }
    this.extraCount = this.laterCount;
    // The next list: whoever stands lowest first, so that they are in front.
    const left = placedRecords(machine.rom, ram).filter((r) => r.leftOut);
    left.sort((a, b) => b.pieces[0].y - a.pieces[0].y);
    let n = 0;
    for (const record of left) {
      for (const piece of record.pieces) {
        if (n >= 80) break;
        const k = n++ << 2;
        this.later[k] = piece.x;
        this.later[k + 1] = piece.y;
        this.later[k + 2] = piece.size;
        this.later[k + 3] = piece.attr;
      }
    }
    this.laterCount = n;
    this.laterScrollX = word(ram, SCROLL + 4) & 0x3ff;
    this.laterScrollY = word(ram, SCROLL + 6) & 0x3ff;
  }
}

export function wideView(machine: Genesis): AreaWideView {
  return new AreaWideView(machine);
}
