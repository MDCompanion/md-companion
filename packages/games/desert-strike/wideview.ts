// The Strike games' wide view: in flight, the level drawn past the console's picture from the
// ROM's level tables (level.ts) through the renderer's "map" source. Off everywhere else (title,
// briefings, the game's own map screen). Pure. Never writes the game's memory.
//
// The console's own picture stays the middle, drawn by the unchanged console path, so it is exact.
// The margins show the terrain and, where the game's object records are known (Desert Strike,
// objects.ts), the structures the game stamps on the other plane: buildings, tents, pads, the
// ship, and the rubble of what was destroyed. The game loads a set of tiles only when something
// near needs it; a set not in video memory is unpacked from the ROM into a bank of tiles of this
// view's own (`mapTiles`). Where the game's live objects are
// known (sprites.ts), the moving things it keeps alive past the picture are drawn there too, as its
// own sprite routine would draw them; the game draws those within 64 pixels of the picture itself.
// The things it has not woken yet (it holds the whole level's list from the start) are drawn
// where they stand in their first frame, its tiles unpacked from the ROM into the same bank.
// The view is on only while most of the console's picture agrees with the level as read
// (STRIKE_AGREE), which keeps it off on every other screen.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { agreement, LevelCache, nearest, planeScroll, setRecord, setTiles, worldOrigin } from "./level.ts";
import type { StrikeFacts, StrikeLevel } from "./level.ts";
import { readStructures, readThings, stamp, tileBase } from "./objects.ts";
import { frameTiles, placeFar, placeSleeping, SpriteWatch } from "./sprites.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames of flight in a row. */
const GROW_AFTER = 60;
/**
 * It also grows when flight is first seen this soon after a dark frame: a campaign fades in over a
 * few frames before the game's state says flight (measured in Desert Strike: 4 frames after the
 * last dark one), and waiting a second then changed the picture's width in plain sight.
 */
const SOON_AFTER_DARK = 8;
/** The structures' plane is followed while it moves no more than this many pixels a frame by itself. */
const PLANE_STEP = 16;
/** Share of the sampled cells that must agree with the level (stamped buildings lower it). */
export const STRIKE_AGREE = 0.8;

/** Cell `n` of a level `size` cells long, mirrored past either end, and whether it is then flipped. */
export function mirrored(n: number, size: number): [number, boolean] {
  const m = ((n % (size * 2)) + size * 2) % (size * 2);
  return m < size ? [m, false] : [size * 2 - 1 - m, true];
}

export class StrikeWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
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
  /** The far objects' pieces (their tiles the game's, in video memory), then the sleeping things' (tiles in `mapTiles`), drawn behind the game's own sprites. */
  extraCount = 0;
  readonly extraEntry = new Int16Array(512 * 4);
  /** The game's draw loop, watched (null where the objects are not known or the ROM is another). */
  readonly objects: SpriteWatch | null;
  private on = false;
  private waited = 0;
  private sinceDark = 0;
  /** The world pixel the structures' plane shows at the picture's top-left, while the game scrolls it by itself (null: the terrain's). */
  private apart: { x: number; y: number } | null = null;
  private followed = false;
  private level: StrikeLevel | null = null;
  /** The structures' plane for the level in play: one entry a cell, 0 for none; and what it was made from. */
  private built: Int32Array | null = null;
  /** One byte a cell of the level: 1 inside the rectangle of a structure on the map (made with `built`). */
  private footprint: Uint8Array | null = null;
  private builtFrom = "";
  /** Tiles of the sets not in video memory, unpacked from the ROM, for the campaign `bankFor` (only where the facts name tile sets). */
  readonly mapTiles?: Uint8Array;
  private readonly banked = new Map<number, number>();
  private bankUsed = 0;
  private bankFor = -1;
  private levels: LevelCache;
  private readonly machine: Genesis;
  private readonly facts: StrikeFacts;
  private readonly flying: (ram: Uint8Array) => boolean;

  constructor(machine: Genesis, facts: StrikeFacts, flying: (ram: Uint8Array) => boolean) {
    this.machine = machine;
    this.facts = facts;
    this.flying = flying;
    this.levels = new LevelCache(machine.rom, facts);
    if (facts.sets) this.mapTiles = new Uint8Array(0x10000);
    this.primary = facts.layer;
    const watch = facts.sprites ? new SpriteWatch(machine, facts.sprites) : null;
    this.objects = watch && watch.known ? watch : null;
    // A building is known to stand inside a structure's rectangle (the game's own height map holds
    // the world modulo 512 pixels, so far off its cell can be another place's).
    if (this.objects) this.objects.covered = (x, y) => this.standsOn(x, y);
  }

  /** This world pixel is inside a structure's rectangle, as last built (false when none is built). */
  private standsOn(x: number, y: number): boolean {
    const level = this.level;
    const feet = this.footprint;
    if (!level || !feet) return false;
    const cx = x >> 3;
    const cy = y >> 3;
    return cx >= 0 && cy >= 0 && cx < level.width && cy < level.height && feet[cy * level.width + cx] !== 0;
  }

  /**
   * Where a tile set not in video memory starts in `mapTiles` (unpacked from the ROM on first
   * use), or -1. The bank is filled afresh for each campaign.
   */
  private inBank(set: number): number {
    if (set < 0) return -1;
    const rom = this.machine.rom;
    return this.toBank(set, () => setTiles(rom, long(rom, set + 0x1a)));
  }

  /** Where these tiles (keyed by their ROM address, unpacked on first use) start in `mapTiles`, or -1. */
  private toBank(key: number, unpack: () => Uint16Array): number {
    const bank = this.mapTiles;
    if (!bank) return -1;
    const had = this.banked.get(key);
    if (had !== undefined) return had;
    const tiles = unpack();
    const count = tiles.length >> 4;
    // A campaign whose sets not loaded pass 2,048 tiles leaves the rest blank.
    if (count === 0 || this.bankUsed + count > 2048) return -1;
    const at = this.bankUsed;
    for (let i = 0; i < tiles.length; i++) {
      bank[at * 32 + i * 2] = tiles[i] >> 8;
      bank[at * 32 + i * 2 + 1] = tiles[i] & 0xff;
    }
    this.bankUsed += count;
    this.banked.set(key, at);
    return at;
  }

  /** A loaded position: the far sprites seen before it are not drawn on its first frame. */
  stateLoad(): void {
    this.objects?.reset();
  }

  cover(): number {
    return 0;
  }

  ready(): boolean {
    return this.on;
  }

  /** The terrain layer from the level; the other layer holds the structures, where they are known. */
  tile(layer: number, cellX: number, cellY: number): number {
    const level = this.level;
    // The other plane's empty cell is the game's own blank tile: tile 0 is not blank in these games
    // (Desert Strike keeps its scroll table there, which showed as a line of specks every 8 rows).
    const blank = this.facts.byteZero;
    if (!level) return blank;
    const out = cellX < 0 || cellY < 0 || cellX >= level.width || cellY >= level.height;
    // The structures stop at the level's edge (blank past it: tile 0 showed as lines of specks
    // above a Jungle Strike level).
    if (layer !== this.facts.layer) return (!out && this.built && this.built[cellY * level.width + cellX]) || blank;
    // The game has nothing past the edge (its camera stops there and the helicopter flies on to
    // the picture's side), so the terrain is mirrored past it.
    const [x, flipX] = mirrored(cellX, level.width);
    const [y, flipY] = mirrored(cellY, level.height);
    // A cell no piece fills, or whose tile set is not in video memory now, is the blank tile.
    const e = level.cells[y * level.width + x];
    return e < 0 ? blank : e ^ (flipX ? 0x0800 : 0) ^ (flipY ? 0x1000 : 0);
  }

  /**
   * The structures as the game would stamp them now, from its records; made again only when a
   * record's placement or a tile set's place in video memory changed.
   */
  structures(): Int32Array | null {
    const facts = this.facts.objects;
    const level = this.level;
    if (!facts || !level) return (this.built = this.footprint = null);
    const m = this.machine;
    const list = readStructures(m.ram, m.rom, facts);
    const bases = list.map((s) => {
      const base = tileBase(m.ram, m.rom, facts, s.piece);
      if (base >= 0 || !s.present) return base;
      const at = this.inBank(setRecord(m.ram, m.rom, facts.tileSets, s.piece));
      return at < 0 ? -1 : at | 0x10000;
    });
    const from = `${level.campaign}:${list.map((s, i) => `${s.placement},${s.present ? bases[i] : -1}`).join(";")}`;
    if (this.built && from === this.builtFrom) return this.built;
    const cells = new Int32Array(level.width * level.height);
    const feet = new Uint8Array(level.width * level.height);
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!s.present) continue;
      if (bases[i] >= 0) stamp(cells, level.width, level.height, m.rom, s, bases[i]);
      const pw = (m.rom[s.piece] << 8) | m.rom[s.piece + 1];
      const ph = (m.rom[s.piece + 2] << 8) | m.rom[s.piece + 3];
      for (let y = Math.max(0, s.cellY); y < Math.min(level.height, s.cellY + ph); y++)
        feet.fill(1, y * level.width + Math.max(0, s.cellX), y * level.width + Math.min(level.width, s.cellX + pw));
    }
    this.footprint = feet;
    this.builtFrom = from;
    return (this.built = cells);
  }

  /** In flight, and the console's picture agrees with the level read from the ROM. */
  inFlight(): boolean {
    const m = this.machine;
    if (!this.flying(m.ram)) return false;
    if ((m.vdp.reg[12] & 1) === 0 || (m.vdp.reg[11] & 7) !== 0) return false;
    const campaign = word(m.ram, this.facts.campaign);
    if (this.mapTiles && campaign !== this.bankFor) {
      this.bankFor = campaign;
      this.banked.clear();
      this.bankUsed = 0;
      this.levels = new LevelCache(m.rom, this.facts, (set) => this.inBank(set));
    }
    const level = this.levels.now(m.ram);
    if (!level) return false;
    this.level = level;
    const a = agreement(m, this.facts, level);
    return a.agree >= a.of * STRIKE_AGREE;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && this.inFlight();
    const dark = isDark(this.machine);
    this.sinceDark = dark ? 0 : this.sinceDark + 1;
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (dark || this.sinceDark <= SOON_AFTER_DARK || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "flight" : "console";
    const objects = this.objects ? this.objects.beforeFrame() : [];
    this.extraCount = 0;
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on || !this.level) {
      this.apart = null;
      this.followed = false;
      return renderer.setView(0, 0, 0, 0);
    }
    const mine = planeScroll(this.machine, this.facts.layer);
    const other = planeScroll(this.machine, 1 - this.facts.layer);
    const o = worldOrigin(this.machine, this.facts, this.level);
    // While the ship sails off at a campaign's start the game scrolls the structures' plane by
    // itself: the two planes are then not one world. The structures keep their own place, followed
    // from where the planes last agreed (the plane holds the world modulo 512 pixels). A jump (the
    // game puts a message on that plane) leaves the margins the terrain alone until they agree again.
    const was = this.apart ?? { x: o.x, y: o.y };
    const a = { x: nearest(was.x, -other.h & 511), y: nearest(was.y, other.v & 511) };
    const same = mine.h === other.h && mine.v === other.v;
    const followed = same || (this.followed && Math.abs(a.x - was.x) <= PLANE_STEP && Math.abs(a.y - was.y) <= PLANE_STEP);
    this.followed = followed;
    this.apart = same || !followed ? null : a;
    if (followed) this.structures();
    else this.built = this.footprint = null;
    for (let layer = 0; layer < 2; layer++) {
      const own = layer !== this.facts.layer && this.apart;
      this.originX[layer] = own ? own.x : o.x;
      this.originY[layer] = own ? own.y : o.y;
      this.scrollX[layer] = own ? other.h : o.h;
      this.scrollY[layer] = own ? other.v : o.v;
    }
    this.extraCount = placeFar(objects, this.extraEntry);
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    const m = this.machine;
    if (this.objects && this.facts.objects && this.facts.sprites)
      this.extraCount = placeSleeping(
        m.rom,
        m.ram,
        this.facts.sprites,
        readThings(m.ram, m.rom, this.facts.objects),
        this.extraEntry,
        this.extraCount,
        (frame) => this.toBank(frame, () => frameTiles(m.rom, frame)),
        [-(w >> 1), -(h >> 1), SCREEN_WIDTH + w - (w >> 1), SCREEN_HEIGHT + h - (h >> 1)],
        this.objects.covered,
        objects,
      );
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }
}
