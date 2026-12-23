// Reads the text currently on the game screen from a copy of video memory.
//
// The game draws text as background tiles. Its routine at $014BE6 (REV01) turns a character into
// a glyph number, then adds a font base that varies by screen:
//   '0'-'9' -> 1-10,  'A'-'Z' -> 11-36,  other characters -> looked up in two small ROM tables
//   tile word = glyph + ($FF89F0) + ($FF89EE) + ($FF89F2)
// Decoding is that in reverse. The tables are read from the user's ROM, found by the routine's
// byte pattern, so this works on both revisions.

export const SCREEN_COLS = 40;
export const SCREEN_ROWS = 28;
export const PLANE_STRIDE = 128; // bytes per row: the planes are 64 cells wide
export const PLANE_BYTES = SCREEN_ROWS * PLANE_STRIDE;
/** Video-memory addresses of the two tile planes that carry text (starport screens, flight screens). */
export const TEXT_PLANES = [0x0000, 0x2000] as const;
/** Font bases seen so far: flight screens, starport screens. Tried when the live value decodes poorly. */
export const KNOWN_FONT_BASES = [0x201, 0x556] as const;

const SIGNATURE = [0x02, 0x42, 0x00, 0xff, 0xb4, 0x7c, 0x00, 0x30, 0x6d, 0x00, 0x00, 0x12];

export interface Font {
  /** Glyph number -> character. Lower-case letters stand for the game's special symbols. */
  glyphs: Map<number, string>;
}

export function findFont(rom: Uint8Array): Font | null {
  let at = -1;
  outer: for (let i = 0x200; i + SIGNATURE.length < rom.length; i += 2) {
    for (let k = 0; k < SIGNATURE.length; k++) if (rom[i + k] !== SIGNATURE[k]) continue outer;
    at = i;
    break;
  }
  if (at < 0) return null;
  // Immediately before the routine: characters..., $FF, glyphs..., $FF.
  const end = at - 1;
  if (rom[end] !== 0xff) return null;
  let mid = end - 1;
  while (mid > at - 0x80 && rom[mid] !== 0xff) mid--;
  const count = end - mid - 1;
  const charsStart = mid - count;
  if (count < 4 || rom[mid] !== 0xff) return null;

  const glyphs = new Map<number, string>();
  for (let d = 0; d <= 9; d++) glyphs.set(d + 1, String(d));
  for (let l = 0; l < 26; l++) glyphs.set(l + 11, String.fromCharCode(65 + l));
  for (let i = 0; i < count; i++) {
    const ch = rom[charsStart + i],
      g = rom[mid + 1 + i];
    if (!glyphs.has(g)) glyphs.set(g, String.fromCharCode(ch));
  }
  return { glyphs };
}

/** Decodes one plane (PLANE_BYTES of video memory) with a given font base. Unknown tiles become spaces. */
export function decodePlane(plane: Uint8Array, fontBase: number, font: Font): string[] {
  const rows: string[] = [];
  const base = fontBase & 0x7ff;
  for (let r = 0; r < SCREEN_ROWS; r++) {
    let row = "";
    for (let c = 0; c < SCREEN_COLS; c++) {
      const o = r * PLANE_STRIDE + c * 2;
      const tile = ((plane[o] << 8) | plane[o + 1]) & 0x7ff;
      const ch = tile === 0 ? undefined : font.glyphs.get(tile - base);
      row += ch !== undefined && ch >= " " && ch <= "Z" ? ch : " ";
    }
    rows.push(row);
  }
  return rows;
}

function score(rows: string[]): number {
  // Words count double; short letter-and-digit runs (a HUD showing only numbers) still count.
  // Isolated single characters are what stray graphics tiles decode to, so they count for nothing.
  let n = 0;
  for (const r of rows) {
    for (const m of r.matchAll(/[A-Z0-9]{2,}/g)) n += m[0].length;
    for (const m of r.matchAll(/[A-Z]{3,}/g)) n += m[0].length;
  }
  return n;
}

/**
 * Best reading of the screen: tries each plane with each candidate font base and keeps the
 * combination with the most word-like text. Returns 28 rows of 40 characters.
 */
export function readScreenText(planes: ReadonlyArray<Uint8Array | null>, liveFontBase: number, font: Font): string[] {
  let best: string[] = Array.from({ length: SCREEN_ROWS }, () => " ".repeat(SCREEN_COLS));
  let bestScore = 0;
  const bases = [liveFontBase & 0x7ff, ...KNOWN_FONT_BASES.filter((b) => b !== (liveFontBase & 0x7ff))];
  for (const plane of planes) {
    if (!plane || plane.length < PLANE_BYTES) continue;
    for (const base of bases) {
      const rows = decodePlane(plane, base, font);
      const s = score(rows);
      if (s > bestScore) {
        best = rows;
        bestScore = s;
      }
    }
  }
  return best;
}

export interface Readout {
  label: string;
  values: string[];
}

/** True while the Science officer's readout is on the screen, also right after Scan, when every line of it still says "???". */
export const readoutShown = (rows: string[]): boolean =>
  rows.some((r) => /\bATMOSPHERE:/.test(r)) && rows.some((r) => /\bLITHOSPHERE:/.test(r));

/**
 * Finds "LABEL: value" lines, with indented continuation lines added to the label above them.
 * Values still hidden by the game ("???") are left out: only what the player was shown counts.
 */
export function parseReadouts(rows: string[]): Readout[] {
  const out: Readout[] = [];
  let current: Readout | null = null;
  let valueCol = -1;
  for (const raw of rows) {
    const m = raw.match(/^([^A-Z]*)([A-Z][A-Z ]{2,15}):(\s*)(.*)$/);
    if (m) {
      const value = m[4].replace(/[^A-Z0-9 ,.%+\-?]+/g, " ").trim();
      valueCol = m[1].length + m[2].length + 1 + m[3].length;
      current = { label: m[2].trim(), values: [] };
      out.push(current);
      if (value && !/^\?+$/.test(value)) current.values.push(value);
      continue;
    }
    const text = raw.replace(/[^A-Z0-9 ,.%+\-?]+/g, " ");
    const lead = text.length - text.trimStart().length;
    if (current && text.trim() && valueCol >= 0 && Math.abs(lead - valueCol) <= 1) {
      if (!/^\?+$/.test(text.trim())) current.values.push(text.trim());
    } else if (text.trim()) {
      current = null; // unrelated text ends the block
    }
  }
  return out.filter((r) => r.values.length > 0);
}

/** Planet maps are 128 by 64 cells; one cell is 2.8125 degrees. */
export const PLANET_MAP_WIDTH = 128;
export const PLANET_MAP_HEIGHT = 64;
export const DEGREES_PER_CELL = 360 / PLANET_MAP_WIDTH;

export interface SurfacePosition {
  /** Degrees as the HUD shows them. */
  lat: number;
  latHemisphere: "N" | "S";
  lon: number;
  lonHemisphere: "E" | "W";
  /** The same place as a cell on the planet map: x 0-127 from 180 W eastward, y 0-63 from 90 N southward. */
  cellX: number;
  cellY: number;
}

/**
 * Reads the latitude/longitude box at the top left of the flight screen (shown while choosing a
 * landing site and while on the surface). Returns null when the box is not on screen.
 */
export function parseSurfacePosition(rows: string[]): SurfacePosition | null {
  let lat: [number, "N" | "S"] | null = null,
    lon: [number, "E" | "W"] | null = null;
  for (const raw of rows.slice(3, 9)) {
    const box = raw.slice(0, 20);
    const a = box.match(/(\d{1,2}) ?([NS])(?![A-Z])/);
    const o = box.match(/(\d{1,3}) ?([EW])(?![A-Z])/);
    if (a && !lat) lat = [Number(a[1]), a[2] as "N" | "S"];
    if (o && !lon) lon = [Number(o[1]), o[2] as "E" | "W"];
  }
  if (!lat || !lon || lat[0] > 90 || lon[0] > 180) return null;
  const east = lon[1] === "E" ? lon[0] : -lon[0];
  const north = lat[1] === "N" ? lat[0] : -lat[0];
  return {
    lat: lat[0],
    latHemisphere: lat[1],
    lon: lon[0],
    lonHemisphere: lon[1],
    cellX: Math.min(PLANET_MAP_WIDTH - 1, Math.max(0, (east + 180) / DEGREES_PER_CELL)),
    cellY: Math.min(PLANET_MAP_HEIGHT - 1, Math.max(0, (90 - north) / DEGREES_PER_CELL)),
  };
}
