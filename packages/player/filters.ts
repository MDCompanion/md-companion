// Picture filters and screen effects as plain logic: the choices in the menu's Display section,
// which of them a browser without WebGL can still show, where the picture goes on the page, and
// the source of the WebGL shaders that draw it. Nothing here touches the page; tested in
// Node (test/filters.test.ts). The page side, which owns the WebGL context, is present.ts.
//
// The algorithm each shader follows is named beside it.

import type { MenuChoice } from "./menu.ts";

/** How the picture reaches the screen: through WebGL (every choice), or a plain 2D canvas stretched by CSS. */
export type PresentMode = "gl" | "css";

/**
 * The shape of a game pixel on the screen. The console sent its picture to a television, which
 * showed both of its picture widths, 320 and 256 pixels, across the same screen: so its pixels
 * were never square. In the 256-wide mode a pixel is wider than it is tall (8:7); in the
 * 320-wide mode a little narrower (32:35). Games were drawn for those shapes: a circle drawn to
 * look round on a television is not round when every pixel is made a square.
 *   "tv"      pixels have the shape they had on a television (the default);
 *   "square"  every pixel is a square: a little sharper, the picture a little too narrow (256)
 *             or too wide (320).
 * The figures come from the pixel rates: a square pixel on an NTSC television is 6.1364 MHz,
 * the console's are 5.3693 MHz (256 wide) and 6.7116 MHz (320 wide).
 */
export const SHAPES: MenuChoice[] = [
  { value: "tv", label: "As on a TV" },
  { value: "square", label: "Square pixels" },
];
export const SHAPE_DEFAULT = "tv";

/** How wide one game pixel is shown, for its height, in a picture `width` pixels wide (256 or 320). */
export function pixelAspect(shape: string, width: number): number {
  if (shape !== "tv") return 1;
  return width <= 256 ? 8 / 7 : 32 / 35;
}

/** How game pixels are enlarged. The first is the default unless TV_FILTER_DEFAULT applies. */
export const FILTERS: MenuChoice[] = [
  { value: "sharp", label: "Sharp" },
  { value: "sharp-bilinear", label: "Sharp bilinear" },
  { value: "bilinear", label: "Bilinear" },
  { value: "scale2x", label: "Scale2x" },
  { value: "xbr", label: "xBR" },
];
export const FILTER_DEFAULT = "sharp";
/**
 * The filter a first visit starts with when pixels have their television shape and WebGL is
 * there to draw it. Pixels that are not square never cover a whole number of screen pixels both
 * ways, and Sharp then shows columns of uneven width; Sharp bilinear evens them out, and is
 * exactly Sharp wherever a game pixel does cover a whole number of screen pixels.
 */
export const TV_FILTER_DEFAULT = "sharp-bilinear";

/** What is laid over the enlarged picture. Separate from the filter so the two combine. */
export const EFFECTS: MenuChoice[] = [
  { value: "none", label: "None" },
  { value: "scanlines", label: "Scanlines" },
  { value: "crt", label: "CRT" },
];
export const EFFECT_DEFAULT = "none";

/** How strong the screen effect is. */
export const STRENGTHS: MenuChoice[] = [
  { value: "light", label: "Light" },
  { value: "strong", label: "Strong" },
];
export const STRENGTH_DEFAULT = "light";

/** The number the shaders are given for each strength. */
export function strengthAmount(strength: string): number {
  return strength === "strong" ? 1 : 0.55;
}

/** What CSS alone can do to a canvas: nearest neighbour ("pixelated") or the browser's smoothing. */
const CSS_FILTERS = ["sharp", "bilinear"];

/** The filters offered in this mode. Without WebGL only what CSS can do is shown; the rest are hidden. */
export function filterChoices(mode: PresentMode): MenuChoice[] {
  return mode === "gl" ? FILTERS : FILTERS.filter((c) => CSS_FILTERS.includes(c.value));
}

/** The screen effects offered in this mode. CSS cannot draw any, so then there is only None (and the row is hidden). */
export function effectChoices(mode: PresentMode): MenuChoice[] {
  return mode === "gl" ? EFFECTS : EFFECTS.slice(0, 1);
}

/**
 * The filter actually used for a chosen one. With WebGL it is the choice itself. Without it the
 * choice is kept (it comes back with WebGL) but drawn as the nearest thing CSS can do: the smooth
 * filters smooth, the pixel-art enlargers sharp, because they exist to keep pixels crisp.
 */
export function effectiveFilter(filter: string, mode: PresentMode): string {
  const known = FILTERS.some((c) => c.value === filter) ? filter : FILTER_DEFAULT;
  if (mode === "gl") return known;
  return known === "bilinear" || known === "sharp-bilinear" ? "bilinear" : "sharp";
}

export function effectiveEffect(effect: string, mode: PresentMode): string {
  const known = EFFECTS.some((c) => c.value === effect) ? effect : EFFECT_DEFAULT;
  return mode === "gl" ? known : "none";
}

/** Whether the shader for a filter wants the texture sampled smoothly (bilinear) by the hardware. */
export function smoothSampling(filter: string): boolean {
  return filter === "bilinear" || filter === "sharp-bilinear";
}

const FILTER_HINTS: Record<string, string> = {
  sharp: "Sharp: crisp, hard-edged pixels, as the console drew them. Can look uneven when Scaling is Fit.",
  "sharp-bilinear": "Sharp bilinear: crisp pixels with softened edges, so a stretched image does not shimmer.",
  bilinear: "Bilinear: the whole image smoothed. Soft, like an enlarged video.",
  scale2x: "Scale2x: each pixel split in four and the corners of staircases filled in. Crisp, a little rounder.",
  xbr: "xBR: slopes and curves drawn smooth, straight edges kept crisp. Can round off small lettering.",
};
const EFFECT_HINTS: Record<string, string> = {
  none: "None: the image as it is.",
  scanlines: "Scanlines: dark lines between the rows of pixels, as on a television of the time.",
  crt: "CRT: scanlines, a picture tube's fine coloured stripes and a faint glow.",
};

/** The line of explanation for the Filter row: what the choice in force does. */
export function filterHint(filter: string, mode: PresentMode): string {
  const text = FILTER_HINTS[effectiveFilter(filter, mode)];
  return mode === "gl" ? text : `${text} (Without WebGL only Sharp and Bilinear can be shown.)`;
}
export function effectHint(effect: string): string {
  return EFFECT_HINTS[EFFECTS.some((c) => c.value === effect) ? effect : EFFECT_DEFAULT];
}
export const STRENGTH_HINT = "How strong the screen effect is. Strong is darker between the lines.";

export interface PlaceInput {
  /** The space the picture goes in, in CSS pixels. */
  stageWidth: number;
  stageHeight: number;
  /** The picture the runtime made, in game pixels. */
  srcWidth: number;
  srcHeight: number;
  /** Screen pixels per CSS pixel (window.devicePixelRatio). */
  dpr: number;
  /** "fit" or "whole" (the Scaling setting). */
  scaling: string;
  /** A zoom chosen for the Original view, screen pixels per row of game pixels; 0 when none applies. */
  chosenZoom: number;
  /** How wide a game pixel is shown, for its height (pixelAspect). Default 1: square. */
  pixelAspect?: number;
}

/**
 * Rows of game pixels the Auto zoom aims to show in the bigger picture: 270, so a 1080-row
 * screen gets 4x and others the zoom in proportion (2160 rows 8x, 1440 rows 5x). The console's
 * own picture is 224 rows; largestZoom keeps it fitting whatever these say.
 */
const AUTO_ROWS = 270;
const AUTO_ROWS_LEAST = 240;
const AUTO_ROWS_MOST = 300;

const isWhole = (v: number) => Math.abs(v - Math.round(v)) < 1e-6;

/**
 * The zoom "Auto" stands for in the bigger picture, for a space of that many real screen
 * pixels. A zoom n means a game pixel is n screen pixels high and n times `aspect` wide (the
 * pixel's shape, pixelAspect: 1 for square pixels, 8/7 for the 256-wide picture as on a TV).
 *
 * It looks for the cleanest whole number that shows between 240 and 300 rows, nearest to
 * AUTO_ROWS among equals:
 *   1. every game pixel a whole number of screen pixels both ways, and the picture fills the
 *      screen's width and height exactly (with square pixels: n divides both; 3840 by 2160
 *      gives 8, 480 by 270 game pixels; 3440 by 1440 gives 5, 688 by 288; 1920 by 1080 gives 4,
 *      480 by 270);
 *   2. the same, but with less than one game pixel of height left over (television-shaped
 *      pixels at n = 7 are exactly 8 by 7 screen pixels; on a 3840 by 2160 screen that shows
 *      308 rows, more than the range allows);
 *   3. the picture fills the width and the height exactly, with pixels a whole number high but
 *      not wide (television shape on most screens: 3840 by 2160 gives 8, 420 by 270; 3440 by
 *      1440 gives 5, 602 by 288 game pixels, each 5.71 screen pixels wide; 1920 by 1080 gives
 *      4, 420 by 270; the Sharp bilinear filter evens such columns out).
 * Where none of these exists (a window of an odd size) it takes the whole number nearest to
 * AUTO_ROWS. Never so big that the console's own picture (`minWidth` by `minHeight`) would not fit.
 */
export function autoZoom(deviceWidth: number, deviceHeight: number, minWidth: number, minHeight: number, aspect = 1): number {
  const a = aspect > 0 ? aspect : 1;
  const most = largestZoom(deviceWidth, deviceHeight, minWidth, minHeight, a);
  let best = 0;
  let bestRank = Infinity;
  for (let n = 1; n <= most; n++) {
    const rows = deviceHeight / n;
    if (rows < AUTO_ROWS_LEAST || rows > AUTO_ROWS_MOST) continue;
    if (!isWhole(deviceWidth / (n * a))) continue; // the width must be filled exactly
    const evenPixels = isWhole(n * a);
    const fillsHeight = deviceHeight % n === 0;
    if (!evenPixels && !fillsHeight) continue;
    const kind = evenPixels && fillsHeight ? 0 : evenPixels ? 1 : 2;
    const rank = kind * 1000 + Math.abs(rows - AUTO_ROWS);
    if (rank < bestRank) {
      bestRank = rank;
      best = n;
    }
  }
  return best || Math.max(1, Math.min(most, Math.round(deviceHeight / AUTO_ROWS)));
}

/** The largest zoom at which a picture of `minWidth` by `minHeight` game pixels still fits the space (at least 1). */
export function largestZoom(deviceWidth: number, deviceHeight: number, minWidth: number, minHeight: number, aspect = 1): number {
  const a = aspect > 0 ? aspect : 1;
  return Math.max(1, Math.min(Math.floor(deviceHeight / minHeight), Math.floor(deviceWidth / (minWidth * a) + 1e-6)));
}

/** How many game pixels fill a space of that many screen pixels at a zoom (autoZoom explains zoom and aspect). */
export function viewSize(deviceWidth: number, deviceHeight: number, zoom: number, aspect = 1): { width: number; height: number } {
  const a = aspect > 0 ? aspect : 1;
  return { width: Math.floor(deviceWidth / (zoom * a) + 1e-6), height: Math.floor(deviceHeight / zoom) };
}

/** Seconds in a row of running slow in Fill before the player names a bigger zoom. */
export const SLOW_ZOOM_SECONDS = 4;
/** A second counts as slow because of the work only when the page was busy for at least this share of it. */
const SLOW_ZOOM_BUSY = 0.5;
/** A second is slow below this share of the frames asked for (50 of 60), as the player's "slow" log line counts. */
const SLOW_ZOOM_SHARE = 5 / 6;

/** One whole second of play, as the player's frame counter saw it. */
export interface PlaySecond {
  /** The zoom the bigger picture is drawn at (the chosen one, or the one Auto stands for). */
  zoom: number;
  /** The largest zoom at which the console's own picture still fits the space. */
  mostZoom: number;
  /** True when the picture really was bigger than the console's this second (a wide scene in Fill). */
  big: boolean;
  /** Frames run, and the frames the steady game speed asks for in a second (60 at full speed in a 60 Hz game). */
  frames: number;
  expected: number;
  /** Milliseconds of the second the page spent running frames and handing them to the screen. */
  busyMs: number;
  /** False when the game stood still for part of the second (paused, menu, rewind) or the page was hidden. */
  counts: boolean;
}

/**
 * Notices a zoom too small for the device. The renderer draws every game pixel of the bigger
 * picture in software, every frame, so its work grows with the pixel count: zoom n draws about
 * 1/n² of what zoom 1 draws (zoom 1 on a 1920 by 1080 screen is about 29 times the
 * console's picture). After SLOW_ZOOM_SECONDS seconds in a row below full speed in a big picture, with the
 * page busy (so the work, not the browser, held it back), `second` returns the zoom to offer:
 * the one whose picture is small enough for the speed reached (pixels scale with 1/n²), at least
 * one up, at most `mostZoom`. Once per zoom; it never changes the setting itself.
 */
export class ZoomAdvisor {
  private slowSeconds = 0;
  private readonly offered = new Set<number>();

  /** Takes one second of play; returns the zoom to offer now, or 0. */
  second(s: PlaySecond): number {
    const slow = s.counts && s.big && s.frames < s.expected * SLOW_ZOOM_SHARE && s.busyMs >= 1000 * SLOW_ZOOM_BUSY;
    if (!slow) {
      this.slowSeconds = 0;
      return 0;
    }
    if (++this.slowSeconds < SLOW_ZOOM_SECONDS) return 0;
    this.slowSeconds = 0;
    if (s.zoom >= s.mostZoom || this.offered.has(s.zoom)) return 0;
    this.offered.add(s.zoom);
    const needed = Math.ceil(s.zoom * Math.sqrt(s.expected / Math.max(1, s.frames)) - 1e-9);
    return Math.min(s.mostZoom, Math.max(s.zoom + 1, needed));
  }
}

/** The words the player shows when ZoomAdvisor offers a zoom. */
export function slowZoomMessage(zoom: number, auto: boolean, width: number, height: number, frames: number, offer: number): string {
  const now = auto ? `Zoom Auto (${zoom}x)` : `Zoom ${zoom}x`;
  return `Running slow (${frames} fps): ${now} draws ${width} x ${height} game pixels, more than this device keeps up with. Try Zoom ${offer}x in Display.`;
}

/** Consecutive frames the world-map signal must hold a new value before auto zoom switches. */
export const WORLD_ZOOM_HOLD = 4;

/**
 * Tracks whether the automatic world-map zoom is active. Switches only when the game's world-map
 * signal holds a new value for WORLD_ZOOM_HOLD frames in a row (so a one-frame blip never causes
 * flicker), or at once when asked (on a state load, rewind, or setting change). Never touches
 * the player's own zoom choice.
 */
export class WorldZoom {
  active = false;
  private pending = 0;

  /**
   * Advances by one frame's signal. Returns true only when `active` changed.
   * When `enabled` is false, `active` turns off at once.
   */
  step(onWorldMap: boolean, enabled: boolean, immediate = false): boolean {
    const want = enabled && onWorldMap;
    if (want === this.active) {
      this.pending = 0;
      return false;
    }
    if (immediate || !enabled || ++this.pending >= WORLD_ZOOM_HOLD) {
      this.active = want;
      this.pending = 0;
      return true;
    }
    return false;
  }

  reset(): void {
    this.active = false;
    this.pending = 0;
  }
}

export interface Placement {
  /** The picture's size on the page, in CSS pixels (centred by the page's layout). */
  cssWidth: number;
  cssHeight: number;
  /** The size of the drawing surface, in screen pixels. */
  deviceWidth: number;
  deviceHeight: number;
  /** True when every row of game pixels is the same whole number of screen pixels high (and, with square pixels, as wide). */
  exact: boolean;
}

/**
 * Where the picture goes: a chosen zoom for the Original view, else as big as fits keeping its
 * shape (Fit), or the largest whole number (Whole pixels). Everything whole is counted in real
 * screen pixels, not CSS pixels: on a screen set to 150% a CSS-pixel scale of 5 is 7.5 screen
 * pixels, uneven again. With pixels that are not square the zoom counts rows: a game pixel is k
 * high and k times its aspect wide, so the width can only be whole where k times the aspect is.
 */
export function placePicture(p: PlaceInput): Placement {
  const dpr = p.dpr > 0 ? p.dpr : 1;
  const aspect = p.pixelAspect && p.pixelAspect > 0 ? p.pixelAspect : 1;
  // With pixels that are not square the picture is `shownWidth` square pixels wide.
  const shownWidth = p.srcWidth * aspect;
  const ratio = Math.min(p.stageWidth / shownWidth, p.stageHeight / p.srcHeight);
  // The surface at exactly k screen pixels per row of game pixels; the CSS size follows from it.
  const at = (k: number): Placement => {
    const deviceWidth = Math.round(shownWidth * k);
    return { cssWidth: deviceWidth / dpr, cssHeight: (p.srcHeight * k) / dpr, deviceWidth, deviceHeight: p.srcHeight * k, exact: true };
  };
  if (!p.chosenZoom && p.scaling === "whole") return at(Math.max(1, Math.floor(ratio * dpr + 1e-6)));
  // A chosen zoom is counted in screen pixels too, so "4x" is four of them on any screen.
  if (p.chosenZoom) return at(p.chosenZoom);
  // Fit, where the picture was made to fill the space at a whole number of screen pixels (the
  // bigger picture): the space is given in CSS pixels, which on a screen at 150% are rounded (a
  // 3440-wide screen is "2293"), so the scale can come out as 4.999. Within two screen pixels
  // across the whole picture, take the whole number: the picture then has even rows.
  const near = Math.round(ratio * dpr);
  if (near >= 1 && Math.abs(ratio * dpr - near) * Math.max(shownWidth, p.srcHeight) <= 2) return at(near);
  const k = Math.max(0.25, ratio);
  const cssWidth = Math.floor(shownWidth * k);
  const cssHeight = Math.floor(p.srcHeight * k);
  return {
    cssWidth,
    cssHeight,
    deviceWidth: Math.max(1, Math.round(cssWidth * dpr)),
    deviceHeight: Math.max(1, Math.round(cssHeight * dpr)),
    exact: false,
  };
}

/** Vertex shader: one triangle pair over the whole surface; texture row 0 is the picture's top. */
export function vertexSource(gl2: boolean): string {
  const io = gl2 ? "#version 300 es\nin vec2 aPos;\nout vec2 vTex;\n" : "attribute vec2 aPos;\nvarying vec2 vTex;\n";
  return `${io}void main() {\n  vTex = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);\n  gl_Position = vec4(aPos, 0.0, 1.0);\n}\n`;
}

/** The uniforms every fragment shader declares, in the order the page looks them up. */
export const UNIFORMS = ["uTex", "uSrc", "uOut", "uStrength"];

const HEADER_GL2 = `#version 300 es
precision highp float;
in vec2 vTex;
out vec4 outColor;
#define TEX(c) texture(uTex, c)
#define FRAG outColor
`;
const HEADER_GL1 = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vTex;
#define TEX(c) texture2D(uTex, c)
#define FRAG gl_FragColor
`;

// Shared helpers. px() fetches one game pixel by its whole-number position (the texture is
// clamped at its edges, so positions outside the picture repeat the border). dist() is a colour
// difference weighted towards brightness, which is what the eye follows along an edge; same()
// treats colours closer than the console's smallest step (1/7 per channel) as equal.
const COMMON = `uniform sampler2D uTex;
uniform vec2 uSrc;
uniform vec2 uOut;
uniform float uStrength;
vec3 px(vec2 cell) { return TEX((cell + 0.5) / uSrc).rgb; }
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float dist(vec3 a, vec3 b) {
  vec3 d = a - b;
  float y = dot(d, vec3(0.299, 0.587, 0.114));
  float u = dot(d, vec3(-0.169, -0.331, 0.5));
  float v = dot(d, vec3(0.5, -0.419, -0.081));
  return 4.0 * abs(y) + abs(u) + abs(v);
}
bool same(vec3 a, vec3 b) { return dist(a, b) < 0.05; }
`;

// Nearest neighbour, done by hand rather than by the sampler so the game pixel chosen for each
// screen pixel is exactly the one under its centre: at a whole-number scale the output is the
// game's own pixels, unchanged.
const SHARP = `vec3 picture(vec2 t) { return px(floor(t)); }
`;

// Bilinear: the hardware's smooth sampling of the whole picture.
const BILINEAR = `vec3 picture(vec2 t) { return TEX(t / uSrc).rgb; }
`;

// Sharp bilinear: the picture as if first enlarged by the largest whole number with nearest
// neighbour, then smoothly stretched by the small remainder. Done in one pass: inside each game
// pixel the sample stays on the pixel's centre, and only across the outer 1/(2n) of it does it
// slide to the neighbour's centre, so the hardware's bilinear sampling blends just that strip.
const SHARP_BILINEAR = `vec3 picture(vec2 t) {
  vec2 n = max(vec2(1.0), floor(uOut / uSrc + 0.001));
  vec2 cell = floor(t);
  vec2 off = t - cell - 0.5;
  vec2 keep = 0.5 - 0.5 / n;
  vec2 slide = (off - clamp(off, -keep, keep)) * n;
  return TEX((cell + 0.5 + slide) / uSrc).rgb;
}
`;

// Scale2x (Andrea Mazzoleni's refinement of EPX): each game pixel E becomes four, and a quarter
// takes the colour of its two outer neighbours when they agree with each other and the pixels
// across from them do not, which fills in the inner corner of a staircase. Worked out here for
// the quarter that the screen pixel falls in, so no 2x picture is made first.
const SCALE2X = `vec3 picture(vec2 t) {
  vec2 cell = floor(t);
  vec2 f = t - cell;
  vec3 E = px(cell);
  float sx = f.x < 0.5 ? -1.0 : 1.0;
  float sy = f.y < 0.5 ? -1.0 : 1.0;
  vec3 side = px(cell + vec2(sx, 0.0));
  vec3 across = px(cell + vec2(-sx, 0.0));
  vec3 vert = px(cell + vec2(0.0, sy));
  vec3 opposite = px(cell + vec2(0.0, -sy));
  if (same(side, vert) && !same(side, across) && !same(vert, opposite)) return side;
  return E;
}
`;

/**
 * xBR (Hyllian's "scale by rules" edge detection), written for any output size. For each of the
 * four corners of game pixel E the rule compares how much the colours change along the two
 * diagonals of the surrounding pixels. If they change less along the diagonal that cuts off the
 * corner, an edge runs there, and the part of E beyond it takes the neighbouring colour. The cut
 * is at 45 degrees, or shallower or steeper when the edge continues two pixels in one direction
 * (the "level 2" rule). The boundary is antialiased over one screen pixel, so it is smooth but not
 * blurred. Corners of solid shapes are kept unless the diagonal clearly continues, so that boxes
 * and lettering are not all rounded off.
 *
 * The corner rule is written once, for the bottom-right corner. The other three corners use it
 * with the neighbourhood turned through 90, 180 and 270 degrees; that turning is done here, in
 * TypeScript, by naming the right pixel for each argument.
 */
const XBR_CORNER = `float corner(vec3 E, vec3 B, vec3 C, vec3 D, vec3 F, vec3 G, vec3 H, vec3 I, vec3 F4, vec3 I4, vec3 C4, vec3 H5, vec3 I5, vec3 G5, vec2 p, float w, out vec3 colour) {
  colour = E;
  if (same(E, F) || same(E, H)) return 0.0;
  // change along the diagonal of the cut (the C-to-G way) against change along the other one (the A-to-I way)
  float slash = dist(E, C) + dist(E, G) + dist(I, F4) + dist(I, H5) + 4.0 * dist(H, F);
  float back = dist(D, H) + dist(B, F) + dist(H, I5) + dist(F, I4) + 4.0 * dist(E, I);
  if (slash >= back) return 0.0;
  // a right-angled corner of a solid shape stays square unless the diagonal clearly goes on
  bool keepsCorner = same(F, B) && same(H, D);
  if (keepsCorner && !(same(E, I) && !same(F, I4) && !same(H, I5)) && !same(E, G) && !same(E, C)) return 0.0;
  colour = dist(E, F) <= dist(E, H) ? F : H;
  bool shallow = 2.0 * dist(F, G) <= dist(H, C) && !same(E, G) && !same(D, G);
  bool steep = 2.0 * dist(H, C) <= dist(F, G) && !same(E, C) && !same(B, C);
  // signed distance past the cut, in screen pixels (w is game pixels per screen pixel)
  float a = (p.x + p.y - 1.5) / (1.41421 * w);
  if (shallow) a = max(a, (p.x + 2.0 * p.y - 2.0) / (2.23607 * w));
  if (steep) a = max(a, (2.0 * p.x + p.y - 2.0) / (2.23607 * w));
  return clamp(a + 0.5, 0.0, 1.0);
}
`;

/** The neighbours the corner rule takes, by their offset from E for the bottom-right corner. */
const XBR_ARGS: [number, number][] = [
  [0, 0], // E
  [0, -1], // B
  [1, -1], // C
  [-1, 0], // D
  [1, 0], // F
  [-1, 1], // G
  [0, 1], // H
  [1, 1], // I
  [2, 0], // F4
  [2, 1], // I4
  [2, -1], // C4
  [0, 2], // H5
  [1, 2], // I5
  [-1, 2], // G5
];

/** Turns an offset by `quarter` quarter turns: (1, 1), the bottom-right, goes to bottom-left, top-left, top-right. */
export function turn(offset: [number, number], quarter: number): [number, number] {
  let [x, y] = offset;
  for (let q = 0; q < quarter; q++) [x, y] = [-y, x];
  return [x + 0, y + 0]; // + 0 turns -0 into 0
}

const cellName = ([x, y]: [number, number]) => `p${x < 0 ? "m" : ""}${Math.abs(x)}_${y < 0 ? "m" : ""}${Math.abs(y)}`;
const vecLiteral = (v: number) => (Number.isInteger(v) ? `${v}.0` : String(v));

/** Every pixel position the four corners of the xBR rule read, round E. */
export function xbrCells(): [number, number][] {
  const seen = new Map<string, [number, number]>();
  for (let q = 0; q < 4; q++) for (const o of XBR_ARGS) seen.set(cellName(turn(o, q)), turn(o, q));
  return [...seen.values()];
}

function xbrPicture(): string {
  const fetches = xbrCells()
    .map((c) => `  vec3 ${cellName(c)} = px(cell + vec2(${vecLiteral(c[0])}, ${vecLiteral(c[1])}));`)
    .join("\n");
  const calls: string[] = [];
  for (let q = 0; q < 4; q++) {
    const args = XBR_ARGS.map((o) => cellName(turn(o, q))).join(", ");
    // The point inside E seen from the turned corner: turn it back the other way round the centre.
    const [ux, uy] = turn([1, 0], (4 - q) % 4);
    const [vx, vy] = turn([0, 1], (4 - q) % 4);
    const p = `vec2(${vecLiteral(ux)} * c.x + ${vecLiteral(vx)} * c.y, ${vecLiteral(uy)} * c.x + ${vecLiteral(vy)} * c.y) + 0.5`;
    calls.push(`  a = corner(${args}, ${p}, w, colour);\n  result = mix(result, colour, a);`);
  }
  return `${XBR_CORNER}vec3 picture(vec2 t) {
  vec2 cell = floor(t);
  vec2 c = t - cell - 0.5;
  float w = max(uSrc.x / uOut.x, uSrc.y / uOut.y);
${fetches}
  vec3 result = p0_0;
  vec3 colour;
  float a;
${calls.join("\n")}
  return result;
}
`;
}

// Screen effects take the filtered colour and the position in game pixels.
const NO_EFFECT = `vec3 effect(vec3 c, vec2 t) { return c; }
`;

// Scanlines: each row of game pixels is a lit line that darkens towards its top and bottom
// edges, a little less for bright colours (a brighter beam is wider). Below two screen rows per
// game row there is no room for a line and the effect fades out instead of making stripes of
// uneven width. The half-screen-pixel shift puts the darkest point on a screen row, not between
// two, so that at exactly two rows per line one is lit and one dark.
const SCANLINES = `float scan(vec3 c, vec2 t) {
  float rows = uOut.y / uSrc.y;
  float s = uStrength * 0.6 * smoothstep(1.3, 2.0, rows);
  float f = fract(t.y + 0.5 / rows);
  float edge = abs(f - 0.5) * 2.0;
  float dark = edge * edge * (1.0 - 0.45 * luma(c));
  return (1.0 - s * dark) * (1.0 + s * 0.3);
}
`;

const SCANLINE_EFFECT = `${SCANLINES}vec3 effect(vec3 c, vec2 t) { return clamp(c * scan(c, t), 0.0, 1.0); }
`;

// CRT: scanlines, plus an aperture grille (the red, green and blue stripes of a picture tube,
// one screen pixel each) and a faint glow of light spreading from bright areas. The glow is a
// small blur of the game picture, sampled by hand so that it does not depend on the filter. No
// curvature: it bends straight lines of text and cuts off the corners of the picture.
const CRT_EFFECT = `${SCANLINES}vec3 soft(vec2 t) {
  vec2 q = t - 0.5;
  vec2 cell = floor(q);
  vec2 f = q - cell;
  vec3 top = mix(px(cell), px(cell + vec2(1.0, 0.0)), f.x);
  vec3 bottom = mix(px(cell + vec2(0.0, 1.0)), px(cell + vec2(1.0, 1.0)), f.x);
  return mix(top, bottom, f.y);
}
vec3 effect(vec3 c, vec2 t) {
  float across = uOut.x / uSrc.x;
  float m = uStrength * 0.28 * smoothstep(1.3, 2.0, across);
  float stripe = mod(floor(gl_FragCoord.x), 3.0);
  vec3 grille = stripe < 0.5 ? vec3(1.0, 1.0 - m, 1.0 - m) : stripe < 1.5 ? vec3(1.0 - m, 1.0, 1.0 - m) : vec3(1.0 - m, 1.0 - m, 1.0);
  vec3 glow = (soft(t + vec2(1.5, 0.0)) + soft(t - vec2(1.5, 0.0)) + soft(t + vec2(0.0, 1.5)) + soft(t - vec2(0.0, 1.5))) * 0.25;
  vec3 lit = c * scan(c, t) * grille * (1.0 + m * 0.6);
  return clamp(lit + glow * glow * uStrength * 0.22, 0.0, 1.0);
}
`;

const MAIN = `void main() {
  vec2 t = vTex * uSrc;
  FRAG = vec4(effect(picture(t), t), 1.0);
}
`;

/** The fragment shader for a filter and an effect, for WebGL2 (GLSL ES 3.00) or WebGL1 (GLSL ES 1.00). */
export function fragmentSource(filter: string, effect: string, gl2: boolean): string {
  const f = effectiveFilter(filter, "gl");
  const picture =
    f === "bilinear" ? BILINEAR : f === "sharp-bilinear" ? SHARP_BILINEAR : f === "scale2x" ? SCALE2X : f === "xbr" ? xbrPicture() : SHARP;
  const e = effectiveEffect(effect, "gl");
  const fx = e === "scanlines" ? SCANLINE_EFFECT : e === "crt" ? CRT_EFFECT : NO_EFFECT;
  return (gl2 ? HEADER_GL2 : HEADER_GL1) + COMMON + picture + fx + MAIN;
}
