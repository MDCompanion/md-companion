// Starflight's wide view. Decides, scene by scene, how big the picture is and what
// the area around the console's own 320 by 224 shows. Pure.
//
// It can move status panels (`movesPanels`, so the player offers "Status bars"), and it tells the
// renderer where this game parks a hidden sprite ($161, `parkedSpriteY`); the panel hold it relies on
// is the renderer's (packages/machine/src/panelhold.ts).
//
// The caller says how big a picture it would like (`viewWidth` by `viewHeight`, in game pixels).
// What the game is doing decides how much of that can be filled with something true:
//   - planet surface: all of it. The ground beyond the console's picture is asked of the game's
//     own terrain routine (terrain.ts); status panels go to the edges;
//   - flight (in a system, hyperspace, orbit, encounters): all of it. The star plane repeats and
//     is simply continued; status panels go to the edges;
//   - starport corridor: wider only. The game keeps the whole corridor in a 1,024-pixel plane;
//   - anything else (title, menus, rooms): the console's picture and nothing more.
// The picture is placed so that the player's ship or vehicle is in the middle of it.
//
// Objects on the surface are sprites. The game's routine that places a sprite hides any that lies
// outside the console's picture by moving it to one line below the screen; the horizontal position
// is kept, the vertical one is thrown away. We watch that routine (without changing what the game
// does) and note the vertical position it was about to throw away, so a bigger picture can show
// the object where the game had worked out it should be.
//
// The fixed sites of a surface (sites.ts) get no sprite at all outside the console's picture: the
// game holds the whole planet's list in memory, and the ones it leaves out are drawn from it.
// The mineral deposits (minerals.ts, the pick marks) the same way: the game keeps the ones it has
// made in a short list, wherever they are, and gives a sprite only to those near the picture.

import { addressesOf } from "./addresses.ts";
import type { Addresses } from "./addresses.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { SCREEN_HEIGHT, SCREEN_WIDTH } from "../../machine/src/render.ts";
import { SurfaceDeposits } from "./minerals.ts";
import { SurfaceSites } from "./sites.ts";
import { SurfaceTerrain } from "./terrain.ts";
import { NO_TRUE_Y, wideRenderer } from "../../wideview/render.ts";

/**
 * The bounds test in the game's sprite-placing routine, up to the instruction that loads the
 * parking position: compare X with $60 and $1C0, Y with $60 and $160, else Y := $161.
 * Found by its bytes so that another revision of the game either matches or is left alone.
 */
export const PLACE_SPRITE_TEST = [
  0xb0, 0x7c, 0x00, 0x60, 0x6d, 0x16, 0xb0, 0x7c, 0x01, 0xc0, 0x6e, 0x10, 0xb2, 0x7c, 0x00, 0x60, 0x6d, 0x0a, 0xb2, 0x7c, 0x01, 0x60, 0x6e,
  0x04, 0x60, 0x00, 0x00, 0x06, 0x32, 0x3c, 0x01, 0x61,
];
/** Offsets within that sequence: the branch taken when the sprite is inside, and the parking instruction. */
const INSIDE_AT = 24;
const PARK_AT = 28;
/** The vertical position (as the chip counts, 128 = top line) the routine parks a sprite at: one line below the screen. */
export const PARKED_SPRITE_Y = 0x161;
const MAX_SPRITES = 80;

function find(rom: Uint8Array, bytes: number[], limit: number): number {
  outer: for (let at = 0; at + bytes.length <= limit; at += 2) {
    for (let i = 0; i < bytes.length; i++) if (rom[at + i] !== bytes[i]) continue outer;
    return at;
  }
  return -1;
}

/** Plane size register value the game uses in the starport's corridor and rooms (128 by 32 cells). */
const CORRIDOR_PLANE_SIZE = 0x03;
/** The corridor's plane is 1,024 pixels wide; showing more than this would show it twice. */
const CORRIDOR_MAX_WIDTH = 960;
/** Where the game draws the player's ship, and the terrain vehicle, on the console's screen (middle of the sprite). */
const SHIP_AT = [197, 107];
const VEHICLE_AT = [176, 128];
const SCREEN_MIDDLE = [SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2];

export type Scene = "console" | "corridor" | "flight" | "surface";

export class WideView implements WideViewRules {
  readonly terrain: SurfaceTerrain;
  /** The surface's fixed sites that the game holds but leaves out of its picture. */
  readonly sites: SurfaceSites;
  /** The surface's mineral deposits that the game holds but leaves out of its picture. */
  readonly deposits: SurfaceDeposits;
  /** Draw those sites and deposits round the console's picture (true), or leave the margins as the game's sprites alone make them. */
  farSites = true;
  /** What the margins get, four numbers per thing (render.ts `fieldExtraEntry`): the sites first, then the deposits. */
  readonly farEntry = new Int16Array((64 + 16) * 4);
  /** Of those, how many are sites and how many deposits (last frame). */
  farSitesDrawn = 0;
  farDepositsDrawn = 0;
  /** Per sprite: the vertical position the game discarded when it parked the sprite, or NO_TRUE_Y. */
  readonly spriteTrueY = new Int16Array(MAX_SPRITES).fill(NO_TRUE_Y);
  /**
   * The same table as it stood when the frame under way began, which is what the renderer is
   * given. The game works out its sprites during one frame and sends the sprite table to the
   * video chip at that frame's end; the next frame's picture is drawn from that table. Read
   * live, the positions noted here would be one frame ahead of the table being drawn, and on the
   * frames where the game hands a sprite number to another object (every fourth frame in
   * hyperspace) the parked sprite would get the other object's position, and stars would flash.
   */
  private readonly shownTrueY = new Int16Array(MAX_SPRITES).fill(NO_TRUE_Y);
  /** True when the game's sprite-placing routine was found and is being watched. */
  readonly watchingSprites: boolean;
  /** The picture size wanted, in game pixels. 320 by 224 means the console's own picture. */
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  /** Status panels at the edges of a bigger picture (true), or left in the middle (false). */
  panelsAtEdges = true;
  /** The player offers "Status bars": in flight and on a surface the panels can go to the edges. */
  readonly movesPanels = true;
  /** While true the picture is the console's own, whatever the scene (used to take a plain picture of the screen). */
  forceConsole = false;
  /** What the last frame was taken to be. */
  scene: Scene = "console";
  private readonly machine: Genesis;
  private nextFrame = -1;
  /** The addresses of this ROM's revision. */
  private readonly a: Addresses;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.terrain = new SurfaceTerrain(machine);
    this.sites = new SurfaceSites(machine);
    this.deposits = new SurfaceDeposits(machine);
    this.a = addressesOf(machine.rom);
    const at = find(machine.rom, PLACE_SPRITE_TEST, Math.min(machine.rom.length, 0x20000));
    this.watchingSprites = at >= 0;
    if (at >= 0) {
      const trueY = this.spriteTrueY;
      // D6 = sprite number, D1 = vertical position, at both places.
      machine.onExec(at + PARK_AT, (m) => {
        const n = m.cpu.r[6] & 0xffff;
        if (n < MAX_SPRITES) trueY[n] = (m.cpu.r[1] << 16) >> 16;
      });
      machine.onExec(at + INSIDE_AT, (m) => {
        const n = m.cpu.r[6] & 0xffff;
        if (n < MAX_SPRITES) trueY[n] = NO_TRUE_Y;
      });
    }
  }

  /** Call before each frame is run. Returns true when the renderer's pixel buffer was replaced. */
  beforeFrame(): boolean {
    const m = this.machine;
    const renderer = wideRenderer(m);
    if (!renderer) return false;
    const cls = m.ram[this.a.ram.LOCATION_CLASS + 1]; // the high byte is $FF after a load from a save slot (module.ts)
    const surface = this.terrain.update();
    const flight = cls === 2 || cls === 3;
    const corridor = cls === 1 && m.vdp.reg[16] === CORRIDOR_PLANE_SIZE && this.inCorridor();
    // After a saved position is loaded, what was noted about the sprites no longer applies, nor
    // do the panel places of the frames before.
    if (m.frame !== this.nextFrame) {
      this.spriteTrueY.fill(NO_TRUE_Y);
      renderer.forgetPanels();
      this.terrain.forget();
    }
    this.nextFrame = m.frame + 1;
    this.shownTrueY.set(this.spriteTrueY);
    renderer.spriteTrueY = (surface || flight) && this.watchingSprites ? this.shownTrueY : null;
    renderer.parkedSpriteY = PARKED_SPRITE_Y;
    renderer.panelsAtEdges = this.panelsAtEdges;
    if (surface) {
      renderer.terrain = this.terrain.tile;
      renderer.terrainWorldX = this.terrain.worldX;
      renderer.terrainWorldY = this.terrain.worldY;
      renderer.terrainScrollX = this.terrain.scrollX;
      renderer.terrainScrollY = this.terrain.scrollY;
    } else {
      renderer.terrain = null;
    }
    let width = Math.max(SCREEN_WIDTH, this.viewWidth | 0);
    let height = Math.max(SCREEN_HEIGHT, this.viewHeight | 0);
    let middle = SCREEN_MIDDLE;
    if (this.forceConsole) {
      renderer.around = "none";
      width = SCREEN_WIDTH;
      height = SCREEN_HEIGHT;
    } else if (surface) {
      this.scene = "surface";
      renderer.around = "playfield";
      middle = VEHICLE_AT;
    } else if (flight) {
      this.scene = "flight";
      renderer.around = "playfield";
      middle = SHIP_AT;
    } else if (corridor) {
      this.scene = "corridor";
      renderer.around = "planes";
      width = Math.min(width, CORRIDOR_MAX_WIDTH);
      height = SCREEN_HEIGHT;
    } else {
      this.scene = "console";
      renderer.around = "none";
      width = SCREEN_WIDTH;
      height = SCREEN_HEIGHT;
    }
    // Margins that put `middle` in the middle of the picture, as far as the size allows.
    const left = Math.min(width - SCREEN_WIDTH, Math.max(0, (width >> 1) - middle[0]));
    const top = Math.min(height - SCREEN_HEIGHT, Math.max(0, (height >> 1) - middle[1]));
    const right = width - SCREEN_WIDTH - left;
    const bottom = height - SCREEN_HEIGHT - top;
    this.farSitesDrawn = 0;
    this.farDepositsDrawn = 0;
    if (this.scene === "surface" && surface && this.farSites && !this.forceConsole) {
      this.farSitesDrawn = this.sites.collect(left, right, top, bottom);
      this.farEntry.set(this.sites.entry.subarray(0, this.farSitesDrawn * 4));
      this.farDepositsDrawn = this.deposits.collect(left, right, top, bottom, this.farEntry, this.farSitesDrawn);
    }
    renderer.fieldExtraEntry = this.farEntry;
    renderer.fieldExtraCount = this.farSitesDrawn + this.farDepositsDrawn;
    return renderer.setView(left, right, top, bottom);
  }

  /**
   * True when the starport's loop is in its corridor code, false in a room or when neither return
   * address is on the stack (then the picture stays the console's own, which is always right).
   * A room keeps the corridor's plane size but fills the plane's tiles with its own pictures, so
   * what lies beside the console's picture there is scraps. The starport's loop calls the corridor
   * from one place and a room from another, and the return address stays near the base of the stack
   * for as long as the player is there (CORRIDOR and ROOM in addresses.ts; the same addresses the
   * companion uses to name the screen).
   */
  private inCorridor(): boolean {
    const ram = this.machine.ram;
    const top = this.a.ram.STACK_TOP;
    for (let at = top; at >= top - 16; at -= 2) {
      const v = ((ram[at] << 24) | (ram[at + 1] << 16) | (ram[at + 2] << 8) | ram[at + 3]) >>> 0;
      if (v === this.a.rom.CORRIDOR) return true;
      if (v === this.a.rom.ROOM) return false;
    }
    return false;
  }
}

/** The module's wide view (game.ts, `wideView`): one per machine. */
export function wideView(machine: Genesis): WideView {
  return new WideView(machine);
}
