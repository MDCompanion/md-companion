// "Second screen theme: Game": a game's own window look (font, colours, frame) read from the running
// console, so panels can wear it. No game data is in these files: the letters, colours and frame
// are read at run time, and only the last look read is kept, in the page's own storage on the
// player's device (panelstyle.ts). Pure: runs in Node (tests) and in the browser page. A game
// supplies `GameStyleFacts`.
//
// The watcher looks twice a second. Once a window is open (a frame of mirrored corner tiles on a
// plane) and the colours have held still for two looks (no fade under way), it sends one
// `game_style` event: the letter tiles as bit rows, the window's palette line, and the frame as a
// 24 x 24 picture of colour numbers (corner, edge and fill tiles laid out as a nine-slice). It sends
// again only when that changes.

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import { base64ToBytes, bytesToBase64, VDP_LEVELS } from "./artmap.ts";
import type { PixelGlyph } from "./pixelfont.ts";

/** What a game supplies: where its window font is and how its codes map to letters. */
export interface GameStyleFacts {
  /** Video-memory tile of character code 0; code c is tile `fontTile + c`. */
  fontTile: number;
  /** Highest character code read (codes 1 to this). */
  lastCode: number;
  /**
   * For letters two tiles tall (8 x 16): the lower half of code c is tile `fontTile + c + lowerTile`.
   * Their glyphs are 16 rows, the baseline under the 8th; without it a letter is one 8 x 8 tile.
   */
  lowerTile?: number;
  /** The Unicode character of a code, or "" when it is not one the panels can use. */
  charOf(code: number): string;
  /** Colour number of the letters and of the window behind them (in the window's palette line). */
  textColour: number;
  backColour: number;
  /** More colours drawn as part of the letters (Desert Strike's lit right edge). */
  edgeColours?: number[];
  /** Colours a letter tile may hold that are not drawn (Desert Strike's drop shadow). */
  shadowColours?: number[];
  /**
   * For windows that are not mirrored-corner nine-slices: the window's nine tiles (corner, top edge,
   * corner, left edge, fill, right edge, corner, bottom edge, corner), found on a plane as laid out.
   */
  frameTiles?: number[];
  /**
   * For a game whose frame tiles stay in video memory while no window is on a plane (the Shining
   * Force games): the palette line the window is drawn in. `frameTiles` are then read as they are,
   * with no window to find, so the look reaches the panels before the player opens a menu.
   */
  frameLine?: number;
  /**
   * More of the game's colours for the panels to use as the game does (its figures, its warnings):
   * a name each, with the palette line and colour number it is read from while the window shows.
   */
  accents?: Record<string, [line: number, colour: number]>;
  /**
   * The palette lines that must hold still before a look is read (a fade under way). Absent: all
   * four. For a game that animates colours of another line all the time (Herzog Zwei's line 0).
   */
  stillLines?: number[];
  /** The game's own test of a look read before it is sent (Shining Force's windows are blue, never a fade's black). */
  accept?(look: GameStyleView): boolean;
}

export const GAME_STYLE_EVENT = "game_style";
const EVERY = 30;

export interface GameStyleView {
  /** 8 bytes per code from 1 (16 for a font two tiles tall; bit 7 the leftmost pixel): the letter tiles. */
  glyphs: string;
  /** The window's 16 colours, "#rrggbb" joined by commas ("" for colour 0, see-through). */
  palette: string;
  /** 24 x 24 colour numbers (base64): the frame's corner, edge and fill tiles as a nine-slice. */
  frame: string;
  back: string;
  text: string;
  /** The game's named colours (GameStyleFacts.accents): "name=#rrggbb" joined by commas; absent when it names none. */
  accents?: string;
}

export function isSolidFill(vram: Uint8Array, tile: number, colour: number): boolean {
  const pair = (colour << 4) | colour;
  const off = tile * 32;
  for (let i = 0; i < 32; i++) if (vram[off + i] !== pair) return false;
  return true;
}

/** Place a window on a private plane for the frame reader. The line may include the priority bit (4). */
export function layoutFrame(vram: Uint8Array, nine: readonly number[], line = 0, base = 0, width = 32): void {
  nine.forEach((tile, i) => {
    const at = base + 2 * (Math.floor(i / 3) * width + (i % 3));
    const entry = (line << 13) | tile;
    vram[at] = entry >> 8;
    vram[at + 1] = entry;
  });
}

/** For a resident font without a box, give the reader empty frame tiles in a private copy.
 * Only codes 1 through lastCode are read. Leave the original plane and tile memory alone. */
export function readUnframedStyle(facts: GameStyleFacts, source: Uint8Array, cram: Uint16Array, line: number): GameStyleView | null {
  const vram = new Uint8Array(65536);
  const start = (facts.fontTile + 1) * 32;
  vram.set(source.subarray(start, start + facts.lastCode * 32), start);
  layoutFrame(vram, facts.frameTiles!, line);
  return readGameStyle(facts, { vram, cram, reg: new Uint8Array(24) });
}

export function parseHex(hex: string): [number, number, number] | null {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const rgb = Number.parseInt(hex.slice(1), 16);
  return [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
}

// These readers check the finished look. Unrelated palette entries may still be cycling.
function keyOf(look: GameStyleView): string {
  return look.text + look.back + look.frame + (look.accents ?? "") + look.glyphs;
}

type StyleReader = (vram: Uint8Array, cram: Uint16Array) => GameStyleView | null;

/** A hidden console may supply a missing look. Its samples must agree independently of live play. */
export function steadyStyleWatch(
  machine: Genesis,
  feed: WatchFeed,
  read: StyleReader,
  options: {
    ready?: () => boolean;
    resetOnRewind?: boolean;
    countMiss?: () => boolean;
    fallback?: (misses: number, sample: (hidden: Genesis) => boolean) => void;
    clearFallback?: () => void;
  } = {},
): GameWatch {
  let lastFrame = -1;
  let sent = "";
  let misses = 0;
  let previous = new WeakMap<Genesis, string>();

  const reset = () => {
    previous = new WeakMap();
    sent = "";
    misses = 0;
    options.clearFallback?.();
  };
  function sample(source: Genesis): boolean {
    const live = source === machine;
    const look = read(source.vdp.vram, source.vdp.cram);
    const key = look ? keyOf(look) : "";
    const steady = key === previous.get(source);
    previous.set(source, key);
    if (live && !look && !sent && (options.countMiss?.() ?? true)) misses++;
    if (!look || !steady) return false;
    if (key !== sent) {
      sent = key;
      feed.push(GAME_STYLE_EVENT, { ...look });
    }
    return true;
  }
  return {
    reset,
    afterFrame() {
      if (feed.holding) return;
      if (options.resetOnRewind && machine.frame < lastFrame) reset();
      lastFrame = machine.frame;
      if (machine.frame % EVERY === 0 && (options.ready?.() ?? true)) {
        const first = !sent;
        if (sample(machine) && first) options.clearFallback?.();
      }
      if (!sent) options.fallback?.(misses, sample);
    },
  };
}

function css(word: number): string {
  const c = (shift: number) => VDP_LEVELS[(word >> shift) & 7]!.toString(16).padStart(2, "0");
  return `#${c(1)}${c(5)}${c(9)}`;
}

/** A tile's 64 colour numbers, drawn with a name-table entry's flips. */
function tilePixels(vram: Uint8Array, entry: number): Uint8Array {
  const out = new Uint8Array(64);
  const tile = entry & 0x7ff;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const sx = entry & 0x800 ? 7 - x : x;
      const sy = entry & 0x1000 ? 7 - y : y;
      const b = vram[(tile * 32 + sy * 4 + (sx >> 1)) & 0xffff]!;
      out[y * 8 + x] = sx & 1 ? b & 15 : b >> 4;
    }
  }
  return out;
}

interface Frame {
  /** Name-table entries: corners, edges and fill, rows top to bottom. */
  nine: number[];
  line: number;
}

/**
 * The first window on plane A or the window plane: a cell whose tile comes back mirrored across
 * (horizontal flip) and down (vertical flip) on the same row and column, and with both flips at the
 * far corner. The fill is the commonest plain tile inside.
 */
export function findFrame(vdp: { vram: Uint8Array; reg: Uint8Array }): Frame | null {
  const r = vdp.reg;
  const width = [32, 64, 32, 128][r[16]! & 3]!;
  const height = [32, 64, 32, 128][(r[16]! >> 4) & 3]!;
  const planes: [number, number, number][] = [[(r[2]! & 0x38) << 10, width, height]];
  // The window plane only while the console shows one (registers 17 and 18 not both zero).
  if (r[17]! & 0x1f || r[18]! & 0x1f) planes.push([(r[3]! & 0x3e) << 10, r[12]! & 0x81 ? 64 : 32, 32]);
  for (const [base, w, h] of planes) {
    const at = (x: number, y: number) =>
      (vdp.vram[(base + 2 * (y * w + x)) & 0xffff]! << 8) | vdp.vram[(base + 2 * (y * w + x) + 1) & 0xffff]!;
    for (let y = 0; y + 2 < h; y++) {
      for (let x = 0; x + 2 < w; x++) {
        const e = at(x, y);
        const tile = e & 0x7ff;
        if (!tile || e & 0x1800) continue;
        const same = (f: number, flips: number) => (f & 0x7ff) === tile && (f & 0x1800) === flips;
        let x2 = x + 2;
        while (x2 < w && !same(at(x2, y), 0x800)) x2++;
        let y2 = y + 2;
        while (y2 < h && !same(at(x, y2), 0x1000)) y2++;
        if (x2 >= w || y2 >= h || !same(at(x2, y2), 0x1800)) continue;
        const counts = new Map<number, number>();
        for (let fy = y + 1; fy < y2; fy++) for (let fx = x + 1; fx < x2; fx++) counts.set(at(fx, fy), (counts.get(at(fx, fy)) ?? 0) + 1);
        // The fill is the commonest plain (one-colour) tile inside; a window holding only text is passed over.
        const fill = [...counts]
          .sort((a, b) => b[1] - a[1])
          .find(([f]) => tilePixels(vdp.vram, f).every((c, _i, all) => c === all[0]))?.[0];
        if (fill === undefined) continue;
        const nine = [e, at(x + 1, y), at(x2, y), at(x, y + 1), fill, at(x2, y + 1), at(x, y2), at(x + 1, y2), at(x2, y2)];
        return { nine, line: (e >> 13) & 3 };
      }
    }
  }
  return null;
}

/**
 * A window drawn with the nine tiles a game names: a cell with the top-left tile, the top edge to
 * its right and the left edge below it, closed by the other three corners. Any plane. The tiles
 * are matched whatever their flips; flip bits given in `nine` are kept for drawing the frame
 * (Starflight mirrors one corner, edge and side tile with them).
 */
export function findNamedFrame(vdp: { vram: Uint8Array; reg: Uint8Array }, nine: number[]): Frame | null {
  const r = vdp.reg;
  const width = [32, 64, 32, 128][r[16]! & 3]!;
  const height = [32, 64, 32, 128][(r[16]! >> 4) & 3]!;
  const planes: [number, number, number][] = [
    [(r[2]! & 0x38) << 10, width, height],
    [(r[4]! & 7) << 13, width, height],
  ];
  // The window plane only while the console shows one (Phantasy Star III draws its boxes there).
  if (r[17]! & 0x1f || r[18]! & 0x1f) planes.push([(r[3]! & 0x3e) << 10, r[12]! & 0x81 ? 64 : 32, 32]);
  for (const [base, width, height] of planes) {
    const at = (x: number, y: number) =>
      (vdp.vram[(base + 2 * (y * width + x)) & 0xffff]! << 8) | vdp.vram[(base + 2 * (y * width + x) + 1) & 0xffff]!;
    const tile = (x: number, y: number) => at(x, y) & 0x7ff;
    const [c0, top, c2, left, , , c6, , c8] = nine.map((t) => t & 0x7ff);
    for (let y = 0; y + 2 < height; y++) {
      for (let x = 0; x + 2 < width; x++) {
        if (tile(x, y) !== c0 || tile(x + 1, y) !== top || tile(x, y + 1) !== left) continue;
        let x2 = x + 1;
        while (x2 < width && tile(x2, y) === top) x2++;
        let y2 = y + 1;
        while (y2 < height && tile(x, y2) === left) y2++;
        if (x2 >= width || y2 >= height || tile(x2, y) !== c2 || tile(x, y2) !== c6 || tile(x2, y2) !== c8) continue;
        return { nine: [...nine], line: (at(x, y) >> 13) & 3 };
      }
    }
  }
  return null;
}

/** The style now on screen, or null: no window open, or the font tiles are not the font. */
export function readGameStyle(facts: GameStyleFacts, vdp: { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array }): GameStyleView | null {
  const frame = facts.frameTiles
    ? facts.frameLine !== undefined
      ? { nine: [...facts.frameTiles], line: facts.frameLine & 3 }
      : findNamedFrame(vdp, facts.frameTiles)
    : findFrame(vdp);
  if (!frame) return null;
  const lit = new Set([facts.textColour, ...(facts.edgeColours ?? [])]);
  const allowed = new Set([...lit, facts.backColour, ...(facts.shadowColours ?? [])]);
  const rows = glyphRows(facts);
  const glyphs = new Uint8Array(facts.lastCode * rows);
  for (let code = 1; code <= facts.lastCode; code++) {
    // A code with no character is left blank: the game may keep something else in that tile
    // (Desert Strike's changes from one pause to the next, and the font would be made again each time).
    const ch = facts.charOf(code);
    if (!ch) continue;
    // A letter or digit drawn with anything but the text and back colours is not the font.
    const checked = /[A-Za-z0-9]/.test(ch);
    let any = 0;
    for (let half = 0; half * 8 < rows; half++) {
      const px = tilePixels(vdp.vram, facts.fontTile + code + half * (facts.lowerTile ?? 0));
      for (let i = 0; i < 64; i++) {
        if (checked && !allowed.has(px[i]!)) return null;
        if (lit.has(px[i]!)) {
          glyphs[(code - 1) * rows + half * 8 + (i >> 3)]! |= 0x80 >> (i & 7);
          any = 1;
        }
      }
    }
    if (checked && !any) return null;
  }
  const words = [...vdp.cram.subarray(frame.line * 16, frame.line * 16 + 16)];
  const picture = new Uint8Array(24 * 24);
  frame.nine.forEach((entry, i) => {
    const px = tilePixels(vdp.vram, entry);
    for (let p = 0; p < 64; p++) picture[(Math.floor(i / 3) * 8 + (p >> 3)) * 24 + (i % 3) * 8 + (p & 7)] = px[p]!;
  });
  return {
    glyphs: bytesToBase64(glyphs),
    palette: words.map((w, i) => (i ? css(w) : "")).join(","),
    frame: bytesToBase64(picture),
    back: css(words[facts.backColour]!),
    text: css(words[facts.textColour]!),
    ...(facts.accents
      ? {
          accents: Object.entries(facts.accents)
            .map(([name, [line, colour]]) => `${name}=${css(vdp.cram[(line & 3) * 16 + (colour & 15)]!)}`)
            .join(","),
        }
      : {}),
  };
}

/**
 * Sends the style once a window is open and the colours are still, and again when it changes or
 * after a reset: for a font read from the ROM, a second after power-on. `facts` may be a function
 * of the machine, for a game whose font moves (Starflight's, by screen). `vdpOf` may give the video
 * memory to read instead of the console's own (a font kept in the ROM laid out beside live colours,
 * Landstalker); null while the game shows nothing to read.
 */
export function gameStyleWatch(
  facts: GameStyleFacts | ((machine: Genesis) => GameStyleFacts),
  vdpOf: (machine: Genesis) => { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array } | null = (machine) => machine.vdp,
) {
  return (machine: Genesis, feed: WatchFeed): GameWatch => {
    let frame = 0;
    let sent = "";
    let lastColours = "";
    return {
      afterFrame() {
        if (++frame % EVERY || feed.holding) return;
        const f = typeof facts === "function" ? facts(machine) : facts;
        const vdp = vdpOf(machine);
        if (!vdp) return;
        const cram = vdp.cram;
        const colours = f.stillLines ? f.stillLines.map((l) => cram.subarray(l * 16, l * 16 + 16).join(",")).join(";") : cram.join(",");
        const still = colours === lastColours;
        lastColours = colours;
        if (!still) return;
        const style = readGameStyle(f, vdp);
        if (!style || (f.accept && !f.accept(style))) return;
        const key = styleKey(style);
        if (key === sent) return;
        sent = key;
        feed.push(GAME_STYLE_EVENT, { ...style });
      },
      reset() {
        sent = "";
        lastColours = "";
      },
    };
  };
}

/**
 * A made-up video memory for `readGameStyle` from a font kept whole and uncompressed in the ROM:
 * the tiles of codes 0 to `lastCode` from `fontAt` laid at `fontTile`, and the 16 palette words at
 * `lineAt` as palette line `line`. Null when the ROM is too short to hold them.
 */
export function romFontVdp(
  rom: Uint8Array,
  where: { fontAt: number; fontTile: number; lastCode: number; lineAt: number; line: number },
): { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array } | null {
  const end = where.fontAt + (where.lastCode + 1) * 32;
  if (rom.length < end || rom.length < where.lineAt + 32) return null;
  const vram = new Uint8Array(0x10000);
  vram.set(rom.subarray(where.fontAt, end), where.fontTile * 32);
  const cram = new Uint16Array(64);
  const line = (where.line & 3) * 16;
  for (let i = 0; i < 16; i++) cram[line + i] = (rom[where.lineAt + 2 * i]! << 8) | rom[where.lineAt + 2 * i + 1]!;
  return { vram, cram, reg: new Uint8Array(24) };
}

/**
 * What makes a style new: everything but the colours of the window's line that neither the frame
 * nor the letters use (a game may flash one of them, as Starflight does in a fight).
 */
function styleKey(style: GameStyleView): string {
  const used = new Set(base64ToBytes(style.frame) ?? []);
  const palette = style.palette
    .split(",")
    .map((c, i) => (used.has(i) ? c : ""))
    .join(",");
  return JSON.stringify({ ...style, palette });
}

/** True when a "#rrggbb" colour is a royal blue window back (the Shining Force games'), not a fade's black. */
export function isBlueBack(hex: string): boolean {
  const rgb = parseHex(hex);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  return b > r && b > g && b >= 0x44 && b <= 0xaa;
}

export function gameStyleFromEvent(ev: HookEvent): GameStyleView | null {
  if (ev.kind !== GAME_STYLE_EVENT) return null;
  const { glyphs, palette, frame, back, text, accents } = ev.fields;
  if (!glyphs || !palette || !frame || !back || !text) return null;
  return { glyphs, palette, frame, back, text, ...(accents ? { accents } : {}) };
}

/** The letters of a style as Unicode characters, for `buildPixelFont`. */
export function styleGlyphs(facts: Pick<GameStyleFacts, "charOf" | "lowerTile">, style: GameStyleView): PixelGlyph[] {
  const bytes = base64ToBytes(style.glyphs);
  if (!bytes) return [];
  const rows = glyphRows(facts);
  const out: PixelGlyph[] = [];
  for (let code = 1; code * rows <= bytes.length; code++) {
    const ch = facts.charOf(code);
    if (ch.length === 1) out.push({ char: ch.charCodeAt(0), rows: bytes.subarray((code - 1) * rows, code * rows) });
  }
  return out;
}

/** Rows a glyph has in a style's `glyphs`: 8, or 16 for letters two tiles tall. */
export function glyphRows(facts: Pick<GameStyleFacts, "lowerTile">): number {
  return facts.lowerTile === undefined ? 8 : 16;
}

/** WCAG contrast ratio of two "#rrggbb" colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = (parseHex(hex) ?? [NaN, NaN, NaN]).map((channel) => {
      const c = channel / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
