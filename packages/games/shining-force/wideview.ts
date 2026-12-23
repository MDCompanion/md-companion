// The two Shining Force games share the block geometry and index bits. The
// first game's town blocks live in four ROM banks, while battle maps arrive
// already expanded. In both cases plane B is the check, leaving windows on A.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { wideRenderer, type MapSource, type WideRenderer } from "../../wideview/render.ts";
import { BLOCK_INDEX, BLOCK_PIXELS, SCREEN_TOP } from "../shining-force-2/map.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { areaKey, COMBATANT_DATA, fieldLayout } from "./panels.ts";
import { FogOfWar, isDark } from "../shared/fog.ts";

const SIDE = BLOCK_PIXELS / 8;
const WIDTH = 256;
const HEIGHT = 224;

// SF1DISASM MAP_DATA. ROM $10C00 selects the bank, $116F0 copies
// three rows of three words including priority, palette and flips.
export function townCell(rom: Uint8Array, ram: Uint8Array, x: number, y: number): number {
  const at = 0x52ea + 2 * (Math.floor(y / SIDE) * ram[0xf800] + Math.floor(x / SIDE));
  const entry = u16(ram, at);
  const group = entry & 0x7000;
  let bank = 0xf910;
  let block = entry & BLOCK_INDEX;
  if (group && group !== u16(ram, 0xf8d2)) {
    bank = 0xf918;
    block = u16(ram, at + 0x2000) & 63;
  } else if (entry & 0xc00) {
    bank = 0xf91c;
    block = (u16(ram, at + 0x2000) >> 6) & 15;
  } else if (block >= 0x294) {
    bank = 0xf914;
    block -= 0x294;
  }
  const offset = (block * SIDE + (y % SIDE)) * SIDE + (x % SIDE);
  return u16(rom, u32(ram, bank) + offset * 2);
}

export class ForceView implements WideViewRules, MapSource {
  viewWidth = WIDTH;
  viewHeight = HEIGHT;
  panelsAtEdges = false;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  readonly primary = 1;
  // Colour 1 is off the map, 2 is ground not yet seen; both black.
  readonly coverRgb = new Uint8Array(9);
  readonly maskLeft = 0;
  get parkedY() {
    return this.battle ? 1 : -1;
  }
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(320);
  private columns = 0;
  private rows = 0;
  private battle = false;
  private readonly machine: Genesis;
  private readonly fog: FogOfWar;
  private expected = -1;
  town: { key: number; columns: number; rows: number; version: number } | null = null;
  // Town and field ground only: a fight's battlefield is never fogged.
  private fogged = false;
  get explored() {
    return this.fog.explored;
  }
  get showUnexplored(): boolean {
    return this.fog.showUnexplored;
  }
  set showUnexplored(v: boolean) {
    this.fog.showUnexplored = v;
  }
  stateSave() {
    return this.fog.stateSave();
  }
  stateLoad(text: string | null) {
    this.fog.stateLoad(text);
    this.town = null;
  }

  constructor(machine: Genesis) {
    this.machine = machine;
    this.fog = new FogOfWar(machine, { mapIndex: () => areaKey(machine.ram), slotInRam: () => -1 });
  }

  cover(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.columns || y >= this.rows) return 1;
    return this.fogged && this.fog.covers(x, y) ? 2 : 0;
  }
  tile(layer: number, x: number, y: number): number {
    if (layer !== 1 || this.cover(x, y)) return 0;
    const { ram, rom } = this.machine;
    return this.battle ? u16(ram, 0x5000 + 2 * (y * this.columns + x)) : townCell(rom, ram, x, y);
  }

  private locate(): boolean {
    const {
      ram: r,
      vdp: { reg },
    } = this.machine;
    if (!r[0x9c00] || (reg[12] & 7) !== 0 || (reg[16] & 0x33) !== 1 || (reg[11] & 7) !== 0) return false;
    // The march out of Guardiana still has the town version byte, but
    // already uses the expanded field layout and battle camera.
    this.battle = fieldLayout(r);
    if (this.battle) {
      // $8DE2 copies the camera rectangle from a tightly packed tile array.
      this.columns = u16(r, 0xbc52) * SIDE;
      this.rows = u16(r, 0xbc54) * SIDE;
      if (!this.columns || !this.rows || 0x5000 + this.columns * this.rows * 2 > 0x9c00) return false;
      this.originX[1] = r[0x9c48] * BLOCK_PIXELS + 4;
      this.originY[1] = r[0x9c49] * BLOCK_PIXELS + SCREEN_TOP;
      this.scrollX[1] = -4;
      this.scrollY[1] = SCREEN_TOP;
    } else {
      // $115A4: the ring starts six blocks left of the leader and five up.
      // The chip is 28 pixels across and eight down at rest. Give the
      // renderer that anchor so it also follows partial steps.
      this.columns = r[0xf800] * SIDE;
      this.rows = r[0xf801] * SIDE;
      if (!this.columns || !this.rows || r[0xf800] * r[0xf801] > 4096) return false;
      const ring = u16(r, 0xf8d6);
      this.originX[1] = (r[0x5000] - 6) * BLOCK_PIXELS + 28;
      this.originY[1] = (r[0x5001] - 5) * BLOCK_PIXELS + SCREEN_TOP;
      this.scrollX[1] = -((ring & 126) * 4 + 28);
      this.scrollY[1] = ((ring >> 7) & 31) * 8 + SCREEN_TOP;
    }
    return true;
  }

  private matches(renderer: WideRenderer): boolean {
    return !isDark(this.machine) && renderer.mapMismatches(this, 1, 0) === 0;
  }

  // The chip can take the new block and scroll during vertical blanking.
  // Check again at line zero and only switch if the new rectangle agrees.
  ready(renderer: WideRenderer): boolean {
    if (this.matches(renderer)) return true;
    if (!this.battle || isDark(this.machine)) return false;
    const oldX = this.originX[1],
      oldY = this.originY[1];
    if (!this.locate() || !this.battle) return false;
    if (!this.matches(renderer) && !this.copyInProgress(renderer, oldX, oldY)) return false;
    this.spriteSet.fill(0);
    this.placeUnits(this.left(), this.top());
    return true;
  }

  // At a horizontal block boundary the copy can still be running on
  // line zero. Require whole rows of the new rectangle above whole
  // rows of the old one, with both pieces present and no unknown cell.
  private copyInProgress(renderer: WideRenderer, oldX: number, oldY: number) {
    const dx = oldX - this.originX[1];
    if (Math.abs(dx) !== BLOCK_PIXELS || oldY !== this.originY[1]) return false;
    const left = this.left(),
      top = this.top();
    let fresh = false,
      old = false;
    for (let y = (top + 7) >> 3; y < (top + HEIGHT) >> 3; y++) {
      let current = true,
        previous = true;
      for (let x = (left + 7) >> 3; x < (left + WIDTH) >> 3; x++) {
        const word = renderer.mapPlaneEntry(1, x, y);
        if (word !== this.tile(1, x, y)) current = false;
        if (word !== this.tile(1, x + dx / 8, y)) previous = false;
      }
      if (!current) old = true;
      if (!previous) {
        if (old) return false;
        fresh = true;
      }
    }
    return fresh && old;
  }

  private left() {
    const { vdp } = this.machine;
    const horizontal = u16(vdp.vram, ((vdp.reg[13] & 63) << 10) + 2);
    return this.originX[1] + (((this.scrollX[1] - horizontal + 256) & 511) - 256);
  }
  private top() {
    return this.originY[1] + (((this.machine.vdp.vsram[1] - this.scrollY[1] + 128) & 255) - 128);
  }
  // $98AC parks each axis separately. $9940 parks just Y if either
  // axis is out of range. Keep the chip's actual animation and
  // colours, including the current frame of a unit we have never seen.
  private placeUnits(left: number, top: number) {
    const {
      ram: r,
      vdp: { vram, reg },
    } = this.machine;
    const table = (reg[5] & 127) << 9;
    for (let i = 0; i < 32; i++) {
      const unit = COMBATANT_DATA + i * 16;
      if (r[unit] === 255 || i === r[0xb4d3]) continue;
      const slot = 22 + i,
        at = table + slot * 8;
      // $99CC also scrolls parked coordinates. During a pan 1 can
      // become 5, 9, ... until the next block is drawn.
      const sx = u16(vram, at + 6),
        sy = u16(vram, at);
      if (vram[at + 2] !== 10 || (sx >= BLOCK_PIXELS && sy >= BLOCK_PIXELS)) continue;
      if (r[unit + 1] * SIDE >= this.columns || r[unit + 2] * SIDE >= this.rows) continue;
      const x = r[unit + 1] * BLOCK_PIXELS - left,
        y = r[unit + 2] * BLOCK_PIXELS - top - 8;
      if (x > -BLOCK_PIXELS && x < WIDTH && y > -BLOCK_PIXELS && y < HEIGHT) continue;
      const n = slot * 4;
      this.spriteSet[slot] = 1;
      this.spriteEntry[n] = x;
      this.spriteEntry[n + 1] = y;
      this.spriteEntry[n + 2] = 10;
      this.spriteEntry[n + 3] = u16(vram, at + 4);
    }
  }
  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const w = Math.max(0, this.viewWidth - WIDTH),
      h = Math.max(0, this.viewHeight - HEIGHT);
    const { frame, ram: r } = this.machine;
    this.fog.beforeFrame(frame !== this.expected, this.expected < 0, this.expected);
    this.expected = frame + 1;
    this.spriteSet.fill(0);
    this.town = null;
    this.fogged = false;
    const wasField = this.battle;
    const oldX = this.originX[1],
      oldY = this.originY[1];
    const located = this.locate();
    let matches = located && this.matches(renderer);
    // The game advances the camera block one frame before the chip
    // has the new rectangle. Only accept the old anchor on an exact
    // plane match, including diagonal pans.
    if (!matches && located && this.battle && wasField && !isDark(this.machine)) {
      const dx = this.originX[1] - oldX,
        dy = this.originY[1] - oldY;
      if ((dx || dy) && Math.abs(dx) <= BLOCK_PIXELS && Math.abs(dy) <= BLOCK_PIXELS) {
        this.originX[1] = oldX;
        this.originY[1] = oldY;
        matches = this.matches(renderer);
        if (!matches && dx && dy) {
          this.originX[1] = oldX + dx;
          matches = this.matches(renderer);
          if (!matches) {
            this.originX[1] = oldX;
            this.originY[1] = oldY + dy;
            matches = this.matches(renderer);
          }
        }
      }
    }
    const on = !this.forceConsole && w + h > 0 && matches;
    if (matches) {
      // Same signed plane-ring offsets as the renderer, including a partial step.
      const left = this.left(),
        top = this.top();
      if (this.battle && on) this.placeUnits(left, top);
      let fighting = false;
      if (this.battle)
        for (let i = 0; i < 32; i++) {
          const entity = r[COMBATANT_DATA + i * 16];
          if (entity >= 128 && entity !== 255) {
            fighting = true;
            break;
          }
        }
      if (!fighting) {
        const key = areaKey(r);
        this.fog.shown(key, this.columns, this.rows, left, top, true, WIDTH);
        this.fog.settled(true);
        this.fogged = true;
        this.town = {
          key,
          columns: this.columns,
          rows: this.rows,
          version: this.explored.version,
        };
      }
    }
    this.scene = !on ? "console" : !this.battle ? "town" : this.town ? "field" : "battle";
    renderer.map = this;
    renderer.around = on ? "map" : "none";
    return on ? renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1)) : renderer.setView(0, 0, 0, 0);
  }
}
