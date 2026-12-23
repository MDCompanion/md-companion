// Game-art area maps for tile-based Mega Drive games with a map in memory or ROM. Pure TypeScript,
// zero dependencies: runs in Node (tests, tools) and in the browser page (page host, second screen,
// over layer).
//
// How it works:
//   1. `artMapWatch(facts)` runs in the machine's watch hook. Once the map is in play, lit, and
//      its total CRAM brightness has held steady for `settleFrames` (so fades finish first, while
//      in-place water/sand palette cycling does not reset the timer), it composes plane A + plane B
//      cells incrementally (`rowsPerFrame` cell rows a frame, so play is not held up) into
//      deduplicated 8 x 8 composed tiles + a uint16 cell grid, matching `machine/src/render.ts`
//      pixel for pixel. A new area key is trusted only after a dark frame or once the layouts
//      themselves are new (`layoutStamp`): a game may change its map number while the old map is
//      still fading out. A build is dropped, not sent, if the brightness changes or play stops
//      before it ends.
//   2. The finished picture is encoded in a compact binary format (`AMAP`) and emitted once per map
//      load. After a dark screen (a battle) it is built again, and sent again only if it differs
//      from the one already sent: an unchanged picture keeps its key.
//   3. `decodeArtMap` and `renderArtMapRgba` unpack the picture once on the panel side into an
//      offscreen canvas so panning and zooming never touch the game or re-decode the picture.

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import { isDark } from "./fog.ts";

/** Event kinds emitted by `artMapWatch`. */
export const ART_MAP_EVENT = "art_map";
export const ART_SCENE_EVENT = "art_scene";
/** Emitted by the player whenever the top screen's margins, bitmap size or pixel shape change. */
export const PICTURE_VIEW_EVENT = "picture_view";
/** Fixed PanelStore key holding the current area's binary AMAP picture. */
export const ART_STORE_KEY = "artmap.bin";

/** Exact VDP 3-bit channel levels from `packages/machine/src/render.ts`. */
export const VDP_LEVELS = [0, 34, 68, 102, 136, 170, 204, 238] as const;

const MAGIC = [0x41, 0x4d, 0x41, 0x50] as const;
const FORMAT_VERSION = 1;
const FLAG_SH = 1;
const FLAG_RLE = 2;

/** Most different tiles a picture holds: its tile count and grid entries are 16 bits. */
const MAX_TILES = 0xffff;
/** Default incremental build pace: 24 cell rows (192 pixel rows) per frame. */
export const DEFAULT_ROWS_PER_FRAME = 24;
/** Default settle delay after fade-in or state load: 12 frames (~0.2 s) of steady lit CRAM brightness. */
export const DEFAULT_SETTLE_FRAMES = 12;

/** What a game module must provide to build a full-area game-art map. */
export interface ArtMapFacts {
  /** Area size in game pixels [width, height] (multiples of 8), or null when no map is loaded. */
  areaSize(rom: Uint8Array, ram: Uint8Array): [number, number] | null;
  /** Name-table entry for 8 x 8 cell (cellX, cellY) of layer 0 (plane A) or layer 1 (plane B). */
  cell(rom: Uint8Array, ram: Uint8Array, layer: number, cellX: number, cellY: number): number;
  /** True while a map is live on screen and safe to read (not title, battle, loading, or dark). */
  inPlay(machine: Genesis): boolean;
  /** Stable identifier for the currently loaded area; changing it triggers a fresh build. */
  areaKey(rom: Uint8Array, ram: Uint8Array): string;
  /** Optional snapshot/validation step run once when a build starts; returning false defers the build. */
  prepare?(machine: Genesis): boolean;
  /**
   * Optional: a value that changes when the map data in memory is another map's (not when the
   * same map scrolls). With it, a changed area key on a screen that never went dark is believed
   * only once this value differs from the one the last picture was built from. Without it a
   * changed key is believed as soon as the screen has settled again.
   */
  layoutStamp?(rom: Uint8Array, ram: Uint8Array): number;
  /** Optional background-layer cell offset [dx, dy] relative to foreground (default [0, 0]). */
  bgOffset?(ram: Uint8Array): [number, number];
  /**
   * Optional: the brightness the build waits to hold steady, for a game whose palette cycling
   * changes the whole sum (default: `cramBrightnessSum` of all 64 colours). Darkness is still
   * judged on the whole sum.
   */
  settleSum?(cram: Uint16Array): number;
}

/** A decoded game-art area picture: deduplicated composed 8 x 8 tiles + cell index grid + CRAM. */
export interface ArtMapPicture {
  key: string;
  width: number;
  height: number;
  cellsX: number;
  cellsY: number;
  /** 64 VDP CRAM words (exact 9-bit colour entries). */
  cram: Uint16Array;
  /** `tileCount * 64` palette indices (0..63 normal, 64..127 shadow, 128..191 highlight). */
  tiles: Uint8Array;
  tileCount: number;
  /** `cellsX * cellsY` tile indices (0..tileCount-1), row by row. */
  grid: Uint16Array;
  shadowHighlight: boolean;
}

/** Built picture metadata emitted alongside the binary payload. */
export interface BuiltArtMap {
  key: string;
  width: number;
  height: number;
  bytes: Uint8Array;
  totalMs: number;
  maxFrameMs: number;
  frames: number;
}

/**
 * Sum of the three 3-bit channels across the CRAM entries from `from` to 63 (all 64 by default).
 * Steps steadily up/down during a fade, while in-place palette cycling (water/sand shimmer)
 * rotates existing colours and keeps this sum unchanged.
 */
export function cramBrightnessSum(cram: Uint16Array, from = 0): number {
  let s = 0;
  for (let i = from; i < 64; i++) {
    const v = cram[i]!;
    s += ((v >> 1) & 7) + ((v >> 5) & 7) + ((v >> 9) & 7);
  }
  return s;
}

/** Expands 64 CRAM words into 192 RGB triples (normal 0..63, shadow 64..127, highlight 128..191). */
export function cramPaletteRgb(cram: Uint16Array): Uint8Array {
  const out = new Uint8Array(192 * 3);
  const half = VDP_LEVELS[7] >> 1;
  for (let i = 0; i < 64; i++) {
    const v = cram[i]!;
    const r = VDP_LEVELS[(v >> 1) & 7]!;
    const g = VDP_LEVELS[(v >> 5) & 7]!;
    const b = VDP_LEVELS[(v >> 9) & 7]!;
    const o0 = i * 3;
    out[o0] = r;
    out[o0 + 1] = g;
    out[o0 + 2] = b;
    const o1 = (64 + i) * 3;
    out[o1] = r >> 1;
    out[o1 + 1] = g >> 1;
    out[o1 + 2] = b >> 1;
    const o2 = (128 + i) * 3;
    out[o2] = (r >> 1) + half;
    out[o2 + 1] = (g >> 1) + half;
    out[o2 + 2] = (b >> 1) + half;
  }
  return out;
}

/**
 * Composes one 8 x 8 cell from plane A (`wordA`) and plane B (`wordB`) against `backdrop`,
 * writing 64 palette indices into `out` starting at `offset`. Matches `render.ts` `mapSpan`
 * and `mapLayer` bit-for-bit (no sprites).
 */
export function composeCell(
  vram: Uint8Array,
  wordA: number,
  wordB: number,
  backdrop: number,
  sh: boolean,
  out: Uint8Array,
  offset: number,
): void {
  const flagsA = ((wordA >> 8) & 0x80) | ((wordA >> 9) & 0x30);
  const flagsB = ((wordB >> 8) & 0x80) | ((wordB >> 9) & 0x30);
  const flipAX = (wordA & 0x0800) !== 0;
  const flipBX = (wordB & 0x0800) !== 0;
  const flipAY = (wordA & 0x1000) !== 0;
  const flipBY = (wordB & 0x1000) !== 0;
  const baseA = (wordA & 0x7ff) << 5;
  const baseB = (wordB & 0x7ff) << 5;
  const back = backdrop & 0x3f;

  for (let py = 0; py < 8; py++) {
    const rowA = (baseA + ((flipAY ? 7 - py : py) << 2)) & 0xffff;
    const rowB = (baseB + ((flipBY ? 7 - py : py) << 2)) & 0xffff;
    const bitsA = (vram[rowA]! << 24) | (vram[(rowA + 1) & 0xffff]! << 16) | (vram[(rowA + 2) & 0xffff]! << 8) | vram[(rowA + 3) & 0xffff]!;
    const bitsB = (vram[rowB]! << 24) | (vram[(rowB + 1) & 0xffff]! << 16) | (vram[(rowB + 2) & 0xffff]! << 8) | vram[(rowB + 3) & 0xffff]!;
    const rowOut = offset + (py << 3);
    for (let px = 0; px < 8; px++) {
      const av = flagsA | ((bitsA >>> ((flipAX ? px : 7 - px) << 2)) & 15);
      const bv = flagsB | ((bitsB >>> ((flipBX ? px : 7 - px) << 2)) & 15);
      let picked: number;
      if ((av & 0x8f) > 0x80) picked = av & 0x3f;
      else if ((bv & 0x8f) > 0x80) picked = bv & 0x3f;
      else if (av & 0x0f) picked = av & 0x3f;
      else if (bv & 0x0f) picked = bv & 0x3f;
      else picked = back;
      if (sh) {
        const shade = (av | bv) & 0x80 ? 0 : 64;
        out[rowOut + px] = shade + picked;
      } else {
        out[rowOut + px] = picked;
      }
    }
  }
}

/** Encodes a uint16 grid with high-bit run-length encoding when all tile indices < 32768. */
function rleEncodeGrid(grid: Uint16Array): Uint8Array | null {
  const n = grid.length;
  const limit = n * 2;
  const buf = new Uint8Array(limit);
  let p = 0;
  let i = 0;
  while (i < n) {
    const val = grid[i]!;
    let run = 1;
    while (i + run < n && grid[i + run] === val && run < 32767) run++;
    if (run >= 3) {
      if (p + 4 >= limit) return null;
      const tag = 0x8000 | (run - 2);
      buf[p++] = (tag >> 8) & 0xff;
      buf[p++] = tag & 0xff;
      buf[p++] = (val >> 8) & 0xff;
      buf[p++] = val & 0xff;
      i += run;
    } else {
      if (p + 2 >= limit) return null;
      buf[p++] = (val >> 8) & 0xff;
      buf[p++] = val & 0xff;
      i++;
    }
  }
  return buf.subarray(0, p);
}

export function encodeArtMap(pic: ArtMapPicture): Uint8Array {
  const keyBytes = new TextEncoder().encode(pic.key);
  const rle = pic.tileCount < 0x8000 ? rleEncodeGrid(pic.grid) : null;
  const gridBytesLen = rle ? rle.length : pic.grid.length * 2;
  const flags = (pic.shadowHighlight ? FLAG_SH : 0) | (rle ? FLAG_RLE : 0);
  const tilesBytesLen = pic.tileCount * 64;
  const total = 16 + keyBytes.length + 128 + tilesBytesLen + gridBytesLen;
  const out = new Uint8Array(total);
  const put16 = (at: number, v: number) => {
    out[at] = (v >> 8) & 0xff;
    out[at + 1] = v & 0xff;
  };
  out[0] = MAGIC[0];
  out[1] = MAGIC[1];
  out[2] = MAGIC[2];
  out[3] = MAGIC[3];
  put16(4, FORMAT_VERSION);
  put16(6, pic.cellsX);
  put16(8, pic.cellsY);
  put16(10, pic.tileCount);
  put16(12, flags);
  put16(14, keyBytes.length);
  let p = 16;
  out.set(keyBytes, p);
  p += keyBytes.length;
  for (let i = 0; i < 64; i++) {
    put16(p, pic.cram[i]!);
    p += 2;
  }
  out.set(pic.tiles.subarray(0, tilesBytesLen), p);
  p += tilesBytesLen;
  if (rle) {
    out.set(rle, p);
  } else {
    for (let i = 0; i < pic.grid.length; i++) {
      put16(p, pic.grid[i]!);
      p += 2;
    }
  }
  return out;
}

/** Decodes a binary `AMAP` payload back into an `ArtMapPicture`, or null if malformed. */
export function decodeArtMap(bytes: Uint8Array): ArtMapPicture | null {
  if (bytes.length < 16) return null;
  if (bytes[0] !== MAGIC[0] || bytes[1] !== MAGIC[1] || bytes[2] !== MAGIC[2] || bytes[3] !== MAGIC[3]) return null;
  const get16 = (at: number) => (bytes[at]! << 8) | bytes[at + 1]!;
  if (get16(4) !== FORMAT_VERSION) return null;
  const cellsX = get16(6);
  const cellsY = get16(8);
  const tileCount = get16(10);
  const flags = get16(12);
  const keyLen = get16(14);
  if (cellsX === 0 || cellsY === 0 || tileCount === 0) return null;
  const tilesBytesLen = tileCount * 64;
  const gridOffset = 16 + keyLen + 128 + tilesBytesLen;
  if (gridOffset > bytes.length) return null;
  const key = new TextDecoder().decode(bytes.subarray(16, 16 + keyLen));
  const cram = new Uint16Array(64);
  let p = 16 + keyLen;
  for (let i = 0; i < 64; i++) {
    cram[i] = get16(p);
    p += 2;
  }
  const tiles = bytes.slice(p, p + tilesBytesLen);
  p += tilesBytesLen;
  const cellCount = cellsX * cellsY;
  const grid = new Uint16Array(cellCount);
  if (flags & FLAG_RLE) {
    let g = 0;
    while (p + 2 <= bytes.length && g < cellCount) {
      const w = get16(p);
      p += 2;
      if (w & 0x8000) {
        if (p + 2 > bytes.length) return null;
        const run = (w & 0x7fff) + 2;
        const val = get16(p);
        p += 2;
        const end = Math.min(cellCount, g + run);
        grid.fill(val, g, end);
        g = end;
      } else {
        grid[g++] = w;
      }
    }
    if (g !== cellCount) return null;
  } else {
    if (p + cellCount * 2 > bytes.length) return null;
    for (let i = 0; i < cellCount; i++) {
      grid[i] = get16(p);
      p += 2;
    }
  }
  return {
    key,
    width: cellsX * 8,
    height: cellsY * 8,
    cellsX,
    cellsY,
    cram,
    tiles,
    tileCount,
    grid,
    shadowHighlight: (flags & FLAG_SH) !== 0,
  };
}

/** Renders a decoded `ArtMapPicture` into RGBA pixels (`width * height * 4`), top-to-bottom. */
export function renderArtMapRgba(pic: ArtMapPicture): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pic.width * pic.height * 4);
  renderArtMapRows(pic, cramPaletteRgb(pic.cram), 0, pic.cellsY, out);
  return out;
}

/**
 * Renders cell rows `row0` up to (not including) `row1` of a picture into `out`, RGBA, from its
 * first byte: `width * (row1 - row0) * 8 * 4` bytes. `rgb` is `cramPaletteRgb(pic.cram)`. A big
 * picture is drawn a band at a time with this, so that no single step is long and no buffer
 * holds the whole picture (the open field is 64 MB as RGBA).
 */
export function renderArtMapRows(pic: ArtMapPicture, rgb: Uint8Array, row0: number, row1: number, out: Uint8ClampedArray): void {
  const { width, cellsX, tiles, grid } = pic;
  const rowStride = width * 4;
  for (let cy = row0; cy < row1; cy++) {
    const baseY = (cy - row0) * 8 * rowStride;
    const gridRow = cy * cellsX;
    for (let cx = 0; cx < cellsX; cx++) {
      const tileIdx = grid[gridRow + cx]!;
      const tileOff = tileIdx * 64;
      const baseX = cx * 32;
      for (let py = 0; py < 8; py++) {
        let dst = baseY + py * rowStride + baseX;
        const src = tileOff + (py << 3);
        for (let px = 0; px < 8; px++) {
          const ci = tiles[src + px]! * 3;
          out[dst++] = rgb[ci]!;
          out[dst++] = rgb[ci + 1]!;
          out[dst++] = rgb[ci + 2]!;
          out[dst++] = 255;
        }
      }
    }
  }
}

/** Same-window in-memory cache of the most recent binary AMAP pictures (zero-delay lookup for quickView / over layer). */
const memoryPictures = new Map<string, Uint8Array>();

export function rememberArtPicture(key: string, bytes: Uint8Array): void {
  if (memoryPictures.size >= 4 && !memoryPictures.has(key)) {
    const first = memoryPictures.keys().next().value;
    if (first !== undefined) memoryPictures.delete(first);
  }
  memoryPictures.set(key, bytes);
}

export function recallArtPicture(key: string): Uint8Array | null {
  return memoryPictures.get(key) ?? null;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_REV = new Int16Array(128).fill(-1);
for (let i = 0; i < B64.length; i++) B64_REV[B64.charCodeAt(i)] = i;

export function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const n = bytes.length;
  for (let i = 0; i < n; i += 3) {
    const b0 = bytes[i]!;
    const b1 = i + 1 < n ? bytes[i + 1]! : 0;
    const b2 = i + 2 < n ? bytes[i + 2]! : 0;
    const v = (b0 << 16) | (b1 << 8) | b2;
    chunks.push(B64[(v >> 18) & 63]! + B64[(v >> 12) & 63]! + (i + 1 < n ? B64[(v >> 6) & 63]! : "=") + (i + 2 < n ? B64[v & 63]! : "="));
  }
  return chunks.join("");
}

export function base64ToBytes(text: string): Uint8Array | null {
  const len = text.length;
  if (len === 0 || (len & 3) !== 0) return null;
  const pad = text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0;
  const out = new Uint8Array((len >> 2) * 3 - pad);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const c0 = text.charCodeAt(i);
    const c1 = text.charCodeAt(i + 1);
    const c2 = text.charCodeAt(i + 2);
    const c3 = text.charCodeAt(i + 3);
    const v0 = c0 < 128 ? B64_REV[c0]! : -1;
    const v1 = c1 < 128 ? B64_REV[c1]! : -1;
    const v2 = c2 === 61 ? 0 : c2 < 128 ? B64_REV[c2]! : -1;
    const v3 = c3 === 61 ? 0 : c3 < 128 ? B64_REV[c3]! : -1;
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) return null;
    const v = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[p++] = (v >> 16) & 0xff;
    if (p < out.length) out[p++] = (v >> 8) & 0xff;
    if (p < out.length) out[p++] = v & 0xff;
  }
  return out;
}

/** True when two encoded pictures hold the same cells, tiles and colours (their keys may differ). */
function samePicture(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length < 16 || b.length < 16) return false;
  for (let i = 4; i < 14; i++) if (a[i] !== b[i]) return false;
  const bodyA = 16 + ((a[14]! << 8) | a[15]!);
  const bodyB = 16 + ((b[14]! << 8) | b[15]!);
  const n = a.length - bodyA;
  if (n !== b.length - bodyB) return false;
  for (let i = 0; i < n; i++) if (a[bodyA + i] !== b[bodyB + i]) return false;
  return true;
}

export interface PictureView {
  left: number;
  top: number;
  width: number;
  height: number;
  pixelAspect: number;
}

/** Fallback when the player has not reported a picture view yet: the 320 x 224 console window, square pixels. */
export const DEFAULT_PICTURE_VIEW: PictureView = {
  left: 0,
  top: 0,
  width: 320,
  height: 224,
  pixelAspect: 1,
};

export function pictureViewFromEvent(event: HookEvent): PictureView | null {
  if (event.kind !== PICTURE_VIEW_EVENT) return null;
  const left = Number(event.fields.left);
  const top = Number(event.fields.top);
  const width = Number(event.fields.width);
  const height = Number(event.fields.height);
  const pixelAspect = Number(event.fields.aspect);
  if (!Number.isFinite(left) || !Number.isFinite(top) || !(width > 0) || !(height > 0) || !(pixelAspect > 0)) {
    return null;
  }
  return { left, top, width, height, pixelAspect };
}

/**
 * World rectangle the top screen draws for a foreground camera `(cameraX, cameraY)`:
 * camera minus the wide view's left and top margins, the whole bitmap's size, and its pixel shape.
 */
export function screenRect(
  cameraX: number,
  cameraY: number,
  view: PictureView | null,
): { x: number; y: number; width: number; height: number; pixelAspect: number } {
  const v = view ?? DEFAULT_PICTURE_VIEW;
  return {
    x: cameraX - v.left,
    y: cameraY - v.top,
    width: v.width,
    height: v.height,
    pixelAspect: v.pixelAspect,
  };
}

export function artPictureFromEvent(event: HookEvent): BuiltArtMap | null {
  if (event.kind !== ART_MAP_EVENT) return null;
  const key = event.fields.key;
  const width = Number(event.fields.width);
  const height = Number(event.fields.height);
  if (!key || !(width > 0) || !(height > 0)) return null;
  const bytes = event.data.length > 0 ? event.data : event.fields.b64 ? base64ToBytes(event.fields.b64) : null;
  if (!bytes || bytes.length < 16) return null;
  return {
    key,
    width,
    height,
    bytes,
    totalMs: Number(event.fields.totalMs) || 0,
    maxFrameMs: Number(event.fields.maxFrameMs) || 0,
    frames: Number(event.fields.frames) || 0,
  };
}

interface BuildJob {
  areaKey: string;
  /** Brightness sum on the frame the build began: the build is dropped if it changes. */
  sum: number;
  stamp: number;
  cellsX: number;
  cellsY: number;
  backdrop: number;
  sh: boolean;
  bgDx: number;
  bgDy: number;
  nextRow: number;
  tileMap: Map<number, number>;
  tileBytes: Uint8Array;
  tileCount: number;
  grid: Uint16Array;
  totalMs: number;
  maxFrameMs: number;
  frames: number;
}

/**
 * Creates a `GameModule.watch` builder for any tile-map game described by `facts`.
 * Builds the area's game-art picture incrementally across frames once settled after load or fade,
 * and again after a dark screen in the same area, sending it only if it changed.
 */
export function artMapWatch(
  facts: ArtMapFacts,
  options?: { rowsPerFrame?: number; settleFrames?: number; calmFrames?: number },
): (machine: Genesis, sink: WatchFeed) => GameWatch {
  const rowsPerFrame = Math.max(1, options?.rowsPerFrame ?? DEFAULT_ROWS_PER_FRAME);
  /** Lit frames in a row with the same brightness sum before a build (fades end first). */
  const settleFrames = Math.max(1, options?.settleFrames ?? DEFAULT_SETTLE_FRAMES);
  /** Frames in a row of `inPlay` before a build (the game puts its map memory back first). */
  const calmFrames = Math.max(1, options?.calmFrames ?? settleFrames);

  return (machine: Genesis, sink: WatchFeed): GameWatch => {
    // A value of this page load in every key: a panel window that outlives a reload of the game
    // page would otherwise meet the key "#1" again and show the picture it decoded for the old one.
    const session = Math.floor(Math.random() * 0x7fffffff).toString(36);
    let builtAreaKey = "";
    let builtStamp = 0;
    let seenAreaKey = "";
    let sawDark = false;
    let steady = 0;
    let calm = 0;
    let prevSum = -1;
    let buildSerial = 0;
    let lastSent: { areaKey: string; bytes: Uint8Array } | null = null;
    let lastSceneOn: boolean | null = null;
    let lastSceneKey = "";
    let job: BuildJob | null = null;

    const reset = () => {
      builtAreaKey = "";
      builtStamp = 0;
      seenAreaKey = "";
      lastSent = null;
      sawDark = false;
      steady = 0;
      calm = 0;
      prevSum = -1;
      lastSceneOn = null;
      lastSceneKey = "";
      job = null;
    };

    const emitScene = (on: boolean, areaKey: string) => {
      if (lastSceneOn === on && lastSceneKey === areaKey) return;
      lastSceneOn = on;
      lastSceneKey = areaKey;
      sink.push(ART_SCENE_EVENT, { on: on ? "1" : "0", key: areaKey });
    };

    const ensureTileCapacity = (j: BuildJob, neededTiles: number) => {
      const neededBytes = neededTiles * 64;
      if (neededBytes <= j.tileBytes.length) return;
      const grown = new Uint8Array(Math.max(neededBytes, j.tileBytes.length * 2));
      grown.set(j.tileBytes);
      j.tileBytes = grown;
    };

    const stepJob = (j: BuildJob): boolean => {
      const t0 = performance.now();
      const endRow = Math.min(j.cellsY, j.nextRow + rowsPerFrame);
      const vram = machine.vdp.vram;
      const rom = machine.rom;
      const ram = machine.ram;
      for (let cy = j.nextRow; cy < endRow; cy++) {
        const gridRow = cy * j.cellsX;
        for (let cx = 0; cx < j.cellsX; cx++) {
          const wordA = facts.cell(rom, ram, 0, cx, cy);
          const wordB = facts.cell(rom, ram, 1, cx + j.bgDx, cy + j.bgDy);
          // Key deduplicates identical (wordA, wordB) pairs (both 16-bit unsigned).
          const pairKey = wordA * 65536 + wordB;
          let idx = j.tileMap.get(pairKey);
          if (idx === undefined) {
            // The picture's tile count and grid hold 16 bits: a bigger area is not drawn, rather than drawn garbled.
            if (j.tileCount >= MAX_TILES) return true;
            idx = j.tileCount++;
            ensureTileCapacity(j, j.tileCount);
            composeCell(vram, wordA, wordB, j.backdrop, j.sh, j.tileBytes, idx * 64);
            j.tileMap.set(pairKey, idx);
          }
          j.grid[gridRow + cx] = idx;
        }
      }
      j.nextRow = endRow;
      let dt = performance.now() - t0;
      j.frames++;
      if (j.nextRow < j.cellsY) {
        j.totalMs += dt;
        if (dt > j.maxFrameMs) j.maxFrameMs = dt;
        return false;
      }
      // Finalize on the closing frame using that frame's exact VDP CRAM.
      const cram = new Uint16Array(machine.vdp.cram);
      const key = `${j.areaKey}#${session}.${buildSerial + 1}`;
      const pic: ArtMapPicture = {
        key,
        width: j.cellsX * 8,
        height: j.cellsY * 8,
        cellsX: j.cellsX,
        cellsY: j.cellsY,
        cram,
        tiles: j.tileBytes.subarray(0, j.tileCount * 64),
        tileCount: j.tileCount,
        grid: j.grid,
        shadowHighlight: j.sh,
      };
      const bytes = encodeArtMap(pic);
      dt = performance.now() - t0;
      j.totalMs += dt;
      if (dt > j.maxFrameMs) j.maxFrameMs = dt;
      // The same area built again (after a battle's dark screen) with the same cells and colours:
      // the picture already sent stands, under its own key, and nothing is sent.
      if (lastSent && lastSent.areaKey === j.areaKey && samePicture(lastSent.bytes, bytes)) return true;
      buildSerial++;
      lastSent = { areaKey: j.areaKey, bytes };
      rememberArtPicture(key, bytes);
      sink.push(
        ART_MAP_EVENT,
        {
          key,
          areaKey: j.areaKey,
          width: String(pic.width),
          height: String(pic.height),
          totalMs: j.totalMs.toFixed(2),
          maxFrameMs: j.maxFrameMs.toFixed(2),
          frames: String(j.frames),
        },
        bytes,
      );
      return true;
    };

    const finish = (j: BuildJob, done: boolean) => {
      if (!done) return;
      builtAreaKey = j.areaKey;
      builtStamp = j.stamp;
      sawDark = false;
      job = null;
    };

    return {
      reset,
      afterFrame() {
        const dark = isDark(machine);
        const whole = cramBrightnessSum(machine.vdp.cram);
        const sum = facts.settleSum ? facts.settleSum(machine.vdp.cram) : whole;
        const areaKey = facts.areaKey(machine.rom, machine.ram);
        const playing = !dark && facts.inPlay(machine);
        emitScene(playing, areaKey);

        if (areaKey !== seenAreaKey) {
          // Another area is named: what was counted and what was being built belong to the old one.
          seenAreaKey = areaKey;
          steady = 0;
          calm = 0;
          prevSum = -1;
          job = null;
        }
        if (dark || whole < 16) {
          sawDark = true;
          steady = 0;
          calm = 0;
          prevSum = -1;
          job = null;
          return;
        }
        if (sum === prevSum) steady++;
        else {
          steady = 1;
          prevSum = sum;
        }
        if (!playing) {
          // A box, a menu or a scene: a build under way is dropped, since the game may be using
          // the map's memory and the video memory for something else.
          calm = 0;
          job = null;
          return;
        }
        calm++;

        // A build under way belongs to one palette: a fade that starts in the middle ends it.
        if (job && job.sum !== sum) job = null;
        if (job) {
          finish(job, stepJob(job));
          return;
        }

        // Start a build only when the area changed or CRAM settled after a dark fade.
        if (steady < settleFrames || calm < calmFrames) return;
        const fresh = builtAreaKey !== areaKey;
        if (!fresh && !sawDark) return;
        const stamp = facts.layoutStamp ? facts.layoutStamp(machine.rom, machine.ram) : 0;
        // A new key on a screen that never went dark, with the layouts the last picture was built
        // from: the game has named the next map while the old one is still up. Wait.
        if (fresh && !sawDark && builtAreaKey !== "" && facts.layoutStamp && stamp === builtStamp) return;
        {
          const size = facts.areaSize(machine.rom, machine.ram);
          if (!size || size[0] <= 0 || size[1] <= 0) return;
          if (facts.prepare && !facts.prepare(machine)) return;
          const cellsX = size[0] >> 3;
          const cellsY = size[1] >> 3;
          const [bgDx, bgDy] = facts.bgOffset ? facts.bgOffset(machine.ram) : [0, 0];
          job = {
            areaKey,
            sum,
            stamp,
            cellsX,
            cellsY,
            backdrop: machine.vdp.reg[7]! & 0x3f,
            sh: (machine.vdp.reg[12]! & 0x08) !== 0,
            bgDx,
            bgDy,
            nextRow: 0,
            tileMap: new Map(),
            tileBytes: new Uint8Array(Math.min(2048, cellsX * cellsY) * 64),
            tileCount: 0,
            grid: new Uint16Array(cellsX * cellsY),
            totalMs: 0,
            maxFrameMs: 0,
            frames: 0,
          };
          finish(job, stepJob(job));
        }
      },
    };
  };
}
