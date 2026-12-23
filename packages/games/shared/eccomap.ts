// The level map panel shared by Ecco the Dolphin and Ecco: The Tides of Time: the whole level drawn
// small from the level's cells, in the colours the console shows, with Ecco as an arrow facing his
// way and the console's picture as an outline.
//
// Two halves, because the colours need video memory and the page host sees only work RAM:
//   - the watcher (`eccoMapWatch`, made by the game module's `watch`) runs on the machine. While the
//     wide view's guard says a level is on screen, it builds the level's picture once per level from
//     the cells (the same reading the wide view draws its margins with, EccoMapFacts.cell) and the
//     tiles and palette in video memory, a few rows a frame, and sends it as one "ecco_map" event;
//     it also sends "ecco_scene" with on 1 or 0 whenever the guard changes;
//   - the observer (`EccoMapObserver`, the page host's and the Node host's) keeps the latest
//     picture and adds Ecco and the camera from each work-RAM snapshot.
//
// A square is 16 by 16 pixels (two by two cells), or 32 by 32 in a level too big for that. Its colour
// is the average of what the two planes show there: plane A's opaque pixels, plane B's behind them,
// the backdrop behind both. A square is "rock" when most of its cells are mostly plane A pixels in the
// rock's palette line (plane A also holds plants, the surface's waves and the scenery above it, in
// other lines: classing by plane alone would put a dolphin among corals "in rock"), "air" above the
// water's surface, and water otherwise.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";

/** What one game gives the map: all of it read, never written. */
export interface EccoMapFacts {
  /** The level's size in pixels (plane A's map), or null when no level is in memory. */
  levelSize(ram: Uint8Array): [number, number] | null;
  /** The name-table word of a cell inside the level (0 <= x < width / 8), plane A (0) or B (1). */
  cell(rom: Uint8Array, ram: Uint8Array, layer: number, cellX: number, cellY: number): number;
  /** Plane A's world pixel at the console picture's top left, inside the level. */
  camera(ram: Uint8Array): [number, number];
  /** Ecco's own position (world pixels, inside the level) and facing (degrees, 0 east, 90 south), or null. */
  ecco(ram: Uint8Array): { x: number; y: number; angle: number } | null;
  /** The wide view's guard: a level is on screen and both planes are that level. */
  inPlay(machine: Genesis): boolean;
  /**
   * The palette lines (a bit each) that plane A's rock is drawn in; plane A's other lines are plants
   * and scenery. 0 when no rule is known (Tides of Time draws rock, cave walls behind Ecco and its
   * water in plane A, in lines that change from level to level): then nothing is classed as rock.
   */
  rockLines: number;
  /** The water's surface (world pixel row; above it is air), or null when the level has none known. */
  surface?(ram: Uint8Array): number | null;
  /** Changes whenever another level is put in memory. */
  levelKey(ram: Uint8Array): string;
  /** Optional: far objects for the panel to mark, each in world pixels. */
  objects?(ram: Uint8Array): { x: number; y: number }[];
}

/** What the panel draws. Positions are world pixels. */
export interface EccoMapView {
  /** A level is on screen (the wide view's guard) and its picture is built. */
  on: boolean;
  /** The level's size in pixels, and the picture's size in squares of `square` pixels. */
  levelWidth: number;
  levelHeight: number;
  width: number;
  height: number;
  square: number;
  /** Three hex digits a square (red, green, blue), row by row. */
  colours: string;
  /** One character a square: 1 rock, 2 air (above the surface), 0 water. */
  rock: string;
  /** The palette lines (a bit each) counted as rock in this level. */
  rockLines: number;
  /** Ecco: his position and the way he faces (degrees, 0 east, 90 south). */
  at: { x: number; y: number; angle: number } | null;
  /** The console's picture: its top left and size. */
  screen: { x: number; y: number; width: number; height: number } | null;
}

export const MAP_OFF: EccoMapView = {
  on: false,
  levelWidth: 0,
  levelHeight: 0,
  width: 0,
  height: 0,
  square: 16,
  colours: "",
  rock: "",
  rockLines: 0,
  at: null,
  screen: null,
};

/** The largest picture at 16-pixel squares; a bigger level uses 32-pixel squares. */
const MAX_SQUARES = 24000;
/** Cell rows built per frame (the build is spread out, so no frame takes long). */
const ROWS_PER_FRAME = 24;
/** How often the guard is asked, in frames. */
const GUARD_EVERY = 8;
/** Frames the guard must have been on before the level's colours are read (a fade-in is about 30). */
const SETTLE = 90;

export function squareFor(width: number, height: number): number {
  return (width / 16) * (height / 16) <= MAX_SQUARES ? 16 : 32;
}

/**
 * Per tile (2,048) and palette line (4): the average colour of its opaque pixels as 0 to 255 per
 * channel, and per tile how many of its 64 pixels are opaque. From video memory and the palette.
 */
export function tileColours(vram: Uint8Array, cram: Uint16Array): { rgb: Float32Array; opaque: Uint8Array } {
  const rgb = new Float32Array(2048 * 4 * 3);
  const opaque = new Uint8Array(2048);
  const count = new Uint8Array(16);
  for (let t = 0; t < 2048; t++) {
    count.fill(0);
    const base = t * 32;
    for (let i = 0; i < 32; i++) {
      const b = vram[base + i];
      count[b >> 4]++;
      count[b & 15]++;
    }
    const n = 64 - count[0];
    opaque[t] = n;
    if (n === 0) continue;
    for (let p = 0; p < 4; p++) {
      let r = 0,
        g = 0,
        bl = 0;
      for (let c = 1; c < 16; c++) {
        if (!count[c]) continue;
        const w = cram[p * 16 + c];
        r += count[c] * (((w >> 1) & 7) * 36);
        g += count[c] * (((w >> 5) & 7) * 36);
        bl += count[c] * (((w >> 9) & 7) * 36);
      }
      const o = (t * 4 + p) * 3;
      rgb[o] = r / n;
      rgb[o + 1] = g / n;
      rgb[o + 2] = bl / n;
    }
  }
  return { rgb, opaque };
}

class Builder {
  readonly key: string;
  readonly levelWidth: number;
  readonly levelHeight: number;
  readonly square: number;
  readonly width: number;
  readonly height: number;
  /** Per square: summed red, green, blue, and how many of its cells are rock. */
  private readonly sums: Float32Array;
  private readonly rocks: Uint8Array;
  private row = 0;
  private readonly tiles: { rgb: Float32Array; opaque: Uint8Array };
  private readonly backdrop: [number, number, number];
  private readonly bWidth: number;
  private readonly bHeight: number;

  private readonly facts: EccoMapFacts;

  constructor(machine: Genesis, facts: EccoMapFacts, key: string, size: [number, number], bSize: [number, number]) {
    this.facts = facts;
    this.key = key;
    [this.levelWidth, this.levelHeight] = size;
    this.square = squareFor(size[0], size[1]);
    this.width = Math.ceil(size[0] / this.square);
    this.height = Math.ceil(size[1] / this.square);
    this.sums = new Float32Array(this.width * this.height * 3);
    this.rocks = new Uint8Array(this.width * this.height * 4);
    this.tiles = tileColours(machine.vdp.vram, machine.vdp.cram);
    const bd = machine.vdp.cram[machine.vdp.reg[7] & 63];
    this.backdrop = [((bd >> 1) & 7) * 36, ((bd >> 5) & 7) * 36, ((bd >> 9) & 7) * 36];
    [this.bWidth, this.bHeight] = bSize;
  }

  /** Builds the next rows; true when the whole picture is done. */
  step(machine: Genesis): boolean {
    const cellsX = this.levelWidth >> 3;
    const cellsY = this.levelHeight >> 3;
    const per = this.square >> 3;
    const { rgb, opaque } = this.tiles;
    const end = Math.min(cellsY, this.row + ROWS_PER_FRAME);
    for (let cy = this.row; cy < end; cy++) {
      const sy = Math.floor(cy / per);
      for (let cx = 0; cx < cellsX; cx++) {
        const a = this.facts.cell(machine.rom, machine.ram, 0, cx, cy);
        const b = this.bWidth > 0 ? this.facts.cell(machine.rom, machine.ram, 1, cx % this.bWidth, cy % this.bHeight) : 0;
        const ta = a & 0x7ff,
          tb = b & 0x7ff;
        const na = opaque[ta],
          nb = opaque[tb];
        const oa = (ta * 4 + ((a >> 13) & 3)) * 3,
          ob = (tb * 4 + ((b >> 13) & 3)) * 3;
        const s = (sy * this.width + Math.floor(cx / per)) * 3;
        for (let k = 0; k < 3; k++) {
          const behind = (nb * rgb[ob + k] + (64 - nb) * this.backdrop[k]) / 64;
          this.sums[s + k] += (na * rgb[oa + k] + (64 - na) * behind) / 64;
        }
        if (na >= 32) {
          this.rocks[(s / 3) * 4 + ((a >> 13) & 3)]++;
        }
      }
    }
    this.row = end;
    return this.row >= cellsY;
  }

  /** The rock's palette lines (none when the game knows no rule). */
  rockLines(): number {
    return this.facts.rockLines;
  }

  /** The finished picture as event data: per square two bytes of 12-bit colour and one of rock (1), air (2) or water (0). */
  data(surface: number | null): Uint8Array {
    const per = (this.square >> 3) ** 2;
    const out = new Uint8Array(this.width * this.height * 3);
    const lines = this.rockLines();
    for (let i = 0; i < this.width * this.height; i++) {
      const c = (k: number) => Math.max(0, Math.min(15, Math.round(this.sums[i * 3 + k] / per / 17)));
      const v = (c(0) << 8) | (c(1) << 4) | c(2);
      out[i * 3] = v >> 8;
      out[i * 3 + 1] = v & 0xff;
      const air = surface !== null && (Math.floor(i / this.width) + 0.5) * this.square < surface;
      let rock = 0;
      for (let l = 0; l < 4; l++) if ((lines >> l) & 1) rock += this.rocks[i * 4 + l];
      out[i * 3 + 2] = rock * 2 > per ? 1 : air ? 2 : 0;
    }
    return out;
  }
}

/**
 * The machine-side half: the game module's `watch`. `bSize` gives plane B's map size in cells (the
 * colour behind plane A's clear pixels), or null.
 */
export function eccoMapWatch(
  facts: EccoMapFacts,
  bSize: (ram: Uint8Array) => [number, number] | null,
): (machine: Genesis, feed: WatchFeed) => GameWatch {
  return (machine, feed) => {
    let frame = 0;
    let on = false;
    let steady = 0;
    let told: boolean | null = null;
    let built = "";
    let building: Builder | null = null;
    const forget = () => {
      told = null;
      built = "";
      building = null;
      steady = 0;
    };
    return {
      afterFrame() {
        frame++;
        if (frame % GUARD_EVERY === 0) on = facts.inPlay(machine);
        steady = on ? steady + 1 : 0;
        if (told !== on) {
          feed.push("ecco_scene", { on: on ? "1" : "0" });
          told = on;
        }
        if (!on) {
          building = null;
          return;
        }
        const key = facts.levelKey(machine.ram);
        if (key === built) return;
        if (!building || building.key !== key) {
          // The level fades in after the guard turns on: colours are taken once the palette is up.
          if (steady < SETTLE) return;
          const size = facts.levelSize(machine.ram);
          if (!size) return;
          building = new Builder(machine, facts, key, size, bSize(machine.ram) ?? [0, 0]);
        }
        if (!building.step(machine)) return;
        const b = building;
        feed.push(
          "ecco_map",
          {
            key: b.key,
            width: String(b.width),
            height: String(b.height),
            square: String(b.square),
            levelWidth: String(b.levelWidth),
            levelHeight: String(b.levelHeight),
            rockLines: String(b.rockLines()),
          },
          b.data(facts.surface ? facts.surface(machine.ram) : null),
        );
        built = key;
        building = null;
      },
      reset: forget,
    };
  };
}

interface Picture {
  /** The level's key (`EccoMapFacts.levelKey`) when the picture was built. */
  key: string;
  levelWidth: number;
  levelHeight: number;
  width: number;
  height: number;
  square: number;
  colours: string;
  rock: string;
  rockLines: number;
}

/** The picture an "ecco_map" event carries, or null when the event is malformed. */
export function pictureOf(e: HookEvent): Picture | null {
  const n = (k: string) => Number(e.fields[k]) || 0;
  const width = n("width"),
    height = n("height");
  if (width <= 0 || height <= 0 || e.data.length !== width * height * 3) return null;
  const colours: string[] = new Array(width * height);
  const rock: string[] = new Array(width * height);
  for (let i = 0; i < width * height; i++) {
    colours[i] = (((e.data[i * 3] & 15) << 8) | e.data[i * 3 + 1]).toString(16).padStart(3, "0");
    rock[i] = String(e.data[i * 3 + 2] & 3);
  }
  return {
    key: e.fields.key ?? "",
    levelWidth: n("levelWidth"),
    levelHeight: n("levelHeight"),
    width,
    height,
    square: n("square") || 16,
    colours: colours.join(""),
    rock: rock.join(""),
    rockLines: n("rockLines"),
  };
}

/**
 * The page-side half: events and work-RAM snapshots in, the view out. Off until a picture has come
 * and while the last "ecco_scene" said off.
 */
export class EccoMapObserver {
  private picture: Picture | null = null;
  private scene = false;
  private ram: Uint8Array | null = null;
  private stamp = 0;
  private readonly facts: EccoMapFacts;

  constructor(facts: EccoMapFacts) {
    this.facts = facts;
  }

  take(_frame: number, ram: Uint8Array | null, events: HookEvent[]): void {
    for (const e of events) {
      if (e.kind === "ecco_scene") {
        this.scene = e.fields.on === "1";
        this.stamp++;
      } else if (e.kind === "ecco_map") {
        const p = pictureOf(e);
        if (p) this.picture = p;
        this.stamp++;
      }
    }
    if (ram) {
      this.ram = ram;
      this.stamp++;
    }
  }

  version(): string {
    return String(this.stamp);
  }

  views(): EccoMapView {
    const p = this.picture;
    const ram = this.ram;
    if (!p || !this.scene || !ram) return MAP_OFF;
    const size = this.facts.levelSize(ram);
    // A picture of another level than the one in memory (another size, or another key at the same size) waits for the new one.
    if (!size || size[0] !== p.levelWidth || size[1] !== p.levelHeight || this.facts.levelKey(ram) !== p.key) return MAP_OFF;
    const [cx, cy] = this.facts.camera(ram);
    return { on: true, ...p, at: this.facts.ecco(ram), screen: { x: cx, y: cy, width: 320, height: 224 } };
  }
}

/**
 * True when the cell under world pixel (x, y) is rock: plane A in one of the rock's palette lines,
 * at least half its pixels opaque (the rule the picture's squares use, cell by cell). For tests.
 */
export function rockAt(machine: Genesis, facts: EccoMapFacts, x: number, y: number, rockLines = facts.rockLines): boolean {
  const word = facts.cell(machine.rom, machine.ram, 0, x >> 3, y >> 3);
  if (!((rockLines >> ((word >> 13) & 3)) & 1)) return false;
  const w = word & 0x7ff;
  let clear = 0;
  for (let i = 0; i < 32; i++) {
    const b = machine.vdp.vram[w * 32 + i];
    if (!(b >> 4)) clear++;
    if (!(b & 15)) clear++;
  }
  return clear <= 32;
}

/** A value modulo a size, from 0 up to it. */
export function wrap(n: number, size: number): number {
  return ((n % size) + size) % size;
}
