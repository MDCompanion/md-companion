// Shared pan, zoom and snap-back viewport for game-art area maps. Pure viewport arithmetic
// (`ArtViewport` + functions) is tested directly in Node; `ArtMapCanvas` wires pointer drag,
// two-finger pinch, mouse wheel, smooth snap-back, and nearest-neighbour rendering from a cached
// offscreen canvas.

import { OWN_DRAG_ATTR } from "../../companion-kit/src/pagepanels.ts";
import { cramPaletteRgb, decodeArtMap, renderArtMapRows } from "./artmap.ts";

/**
 * A kept picture (`encodeArtMap`'s bytes) as a canvas, drawn in bands of at most 256 K pixels so no
 * buffer holds it whole; null if the bytes are not a picture. Drawn in one go. Phantasy Star IV's
 * open field (4096 x 4096) yields between bands instead (its pagepanels.ts).
 */
export function artMapCanvas(bytes: Uint8Array): HTMLCanvasElement | null {
  const pic = decodeArtMap(bytes);
  if (!pic) return null;
  const canvas = document.createElement("canvas");
  canvas.width = pic.width;
  canvas.height = pic.height;
  const ctx = canvas.getContext("2d")!;
  const rgb = cramPaletteRgb(pic.cram);
  const rows = Math.max(1, Math.min(pic.cellsY, Math.floor(262144 / (pic.width * 8))));
  const band = new ImageData(pic.width, rows * 8);
  for (let row = 0; row < pic.cellsY; row += rows) {
    const end = Math.min(pic.cellsY, row + rows);
    renderArtMapRows(pic, rgb, row, end, band.data);
    ctx.putImageData(band, 0, row * 8, 0, 0, pic.width, (end - row) * 8);
  }
  return canvas;
}

/** The least maximum zoom, in CSS pixels per game pixel: a map that opens closer may go further (viewportLimits). */
export const MAX_ZOOM = 3;
/** Default snap-back animation duration when the player starts moving (ms). */
export const SNAP_MS = 180;
/**
 * A drag or a pinch is ignored until the player has stood still this long (ms): while the player
 * moves, the view follows, and a drag would be undone by the snap-back on every frame.
 */
export const STILL_MS = 250;
/** A step of the target longer than this (game pixels) is a jump (a door, a warp): drawn at once, not glided. */
export const GLIDE_MAX = 32;
const WHEEL_FACTOR = 1.25;

/**
 * Starting and snap-back zoom. A number gives CSS pixels per game pixel. A cover
 * multiple starts relative to the smallest scale that fills the entire view.
 * "one" starts at 1:1 and "fit" shows the whole area.
 */
export type DefaultScaleMode = "one" | "fit" | number | { cover: number };

export interface Point {
  x: number;
  y: number;
}

/** Pure state of an art-map viewport in game-pixel coordinates. */
export interface ArtViewport {
  /** Key of the currently shown area (changing it resets pan/zoom to default). */
  areaKey: string;
  /** Area picture size in game pixels. */
  mapW: number;
  mapH: number;
  /** Viewport canvas size in CSS pixels. */
  viewW: number;
  viewH: number;
  /** Default view mode: "one" = 1x centred on player; "fit" = whole area fits. */
  defaultMode: DefaultScaleMode;
  /** Current centre of the viewport in game pixels. */
  cx: number;
  cy: number;
  /** Current zoom scale (CSS pixels per game pixel vertically). */
  scale: number;
  /** How wide a game pixel is drawn relative to its height (1 = square; 32/35 or 8/7 = TV). */
  pixelAspect?: number;
  /** True while automatically following the player; false while the user has panned or zoomed. */
  following: boolean;
  /** The area wraps east and west (a planet): the centre goes round instead of stopping at an edge. */
  wrapX?: boolean;
  /** Last observed player position in game pixels (used to detect movement for snap-back). */
  lastTarget: Point | null;
  /** Active snap-back animation, or null when settled. */
  snap: {
    startMs: number;
    durationMs: number;
    fromCx: number;
    fromCy: number;
    fromScale: number;
  } | null;
}

/** Scale limits [minScale, defaultScale, maxScale] for an area of `mapW x mapH` in `viewW x viewH`. Pure. */
export function viewportLimits(
  mapW: number,
  mapH: number,
  viewW: number,
  viewH: number,
  defaultMode: DefaultScaleMode = "one",
  pixelAspect = 1,
): { fitScale: number; minScale: number; defaultScale: number; maxScale: number } {
  if (mapW <= 0 || mapH <= 0 || viewW <= 0 || viewH <= 0) {
    return { fitScale: 1, minScale: 1, defaultScale: 1, maxScale: MAX_ZOOM };
  }
  const aspect = pixelAspect > 0 ? pixelAspect : 1;
  const fitScale = Math.min(viewW / (mapW * aspect), viewH / mapH);
  if (typeof defaultMode === "object") {
    const cover = Math.max(viewW / (mapW * aspect), viewH / mapH);
    const defaultScale = cover * defaultMode.cover;
    return { fitScale, minScale: cover, defaultScale, maxScale: Math.max(MAX_ZOOM, defaultScale * MAX_ZOOM) };
  }
  if (typeof defaultMode === "number" && defaultMode > 0) {
    const scale = Math.max(defaultMode, Math.min(fitScale, 1));
    return { fitScale, minScale: Math.min(scale, fitScale), defaultScale: scale, maxScale: Math.max(MAX_ZOOM, scale) };
  }
  const minScale = defaultMode === "fit" ? fitScale : Math.min(1, fitScale);
  const defaultScale = defaultMode === "fit" ? fitScale : 1;
  const maxScale = defaultMode === "fit" ? Math.max(MAX_ZOOM, fitScale * MAX_ZOOM) : Math.max(MAX_ZOOM, minScale);
  return { fitScale, minScale, defaultScale, maxScale };
}

/**
 * Clamps viewport centre `(cx, cy)` so the map never scrolls off screen.
 * When the scaled map is smaller than the viewport along an axis, centres it along that axis. Pure.
 */
export function clampCenter(
  cx: number,
  cy: number,
  scale: number,
  mapW: number,
  mapH: number,
  viewW: number,
  viewH: number,
  pixelAspect = 1,
  wrapX = false,
): Point {
  if (scale <= 0 || mapW <= 0 || mapH <= 0) return { x: mapW / 2, y: mapH / 2 };
  const aspect = pixelAspect > 0 ? pixelAspect : 1;
  const visW = viewW / (scale * aspect);
  const visH = viewH / scale;
  const x = wrapX ? ((cx % mapW) + mapW) % mapW : visW >= mapW ? mapW / 2 : Math.max(visW / 2, Math.min(mapW - visW / 2, cx));
  const y = visH >= mapH ? mapH / 2 : Math.max(visH / 2, Math.min(mapH - visH / 2, cy));
  return { x, y };
}

/** Creates a fresh viewport centred on `target` (or map middle) at the default scale. Pure. */
export function createViewport(
  areaKey: string,
  mapW: number,
  mapH: number,
  viewW: number,
  viewH: number,
  target: Point | null,
  defaultMode: DefaultScaleMode = "one",
  pixelAspect = 1,
  wrapX = false,
): ArtViewport {
  const aspect = pixelAspect > 0 ? pixelAspect : 1;
  const { defaultScale } = viewportLimits(mapW, mapH, viewW, viewH, defaultMode, aspect);
  const c = clampCenter(target ? target.x : mapW / 2, target ? target.y : mapH / 2, defaultScale, mapW, mapH, viewW, viewH, aspect, wrapX);
  return {
    areaKey,
    mapW,
    mapH,
    viewW,
    viewH,
    defaultMode,
    cx: c.x,
    cy: c.y,
    scale: defaultScale,
    pixelAspect: aspect,
    following: true,
    wrapX,
    lastTarget: target ? { x: target.x, y: target.y } : null,
    snap: null,
  };
}

/** Updates area/size/player target; snaps back to default scale centred on target as soon as target moves. Pure. */
export function syncViewport(
  v: ArtViewport,
  areaKey: string,
  mapW: number,
  mapH: number,
  viewW: number,
  viewH: number,
  target: Point | null,
  nowMs: number,
  snapMs = SNAP_MS,
  keepView = false,
  pixelAspect = v.pixelAspect ?? 1,
): ArtViewport {
  const aspect = pixelAspect > 0 ? pixelAspect : 1;
  if (areaKey !== v.areaKey || mapW !== v.mapW || mapH !== v.mapH) {
    return createViewport(areaKey, mapW, mapH, viewW, viewH, target, v.defaultMode, aspect, v.wrapX);
  }
  const { minScale, defaultScale, maxScale } = viewportLimits(mapW, mapH, viewW, viewH, v.defaultMode, aspect);
  const moved =
    !keepView &&
    target !== null &&
    v.lastTarget !== null &&
    (Math.abs(target.x - v.lastTarget.x) > 0.01 || Math.abs(target.y - v.lastTarget.y) > 0.01);

  let following = v.following;
  let snap = v.snap;
  let scale = Math.max(minScale, Math.min(maxScale, v.scale));
  let cx = v.cx;
  let cy = v.cy;

  if (moved && !following) {
    following = true;
    if (snapMs > 0) {
      snap = { startMs: nowMs, durationMs: snapMs, fromCx: cx, fromCy: cy, fromScale: scale };
    } else {
      snap = null;
      scale = defaultScale;
    }
  }

  if (following && !snap) {
    scale = defaultScale;
    const goal = clampCenter(target ? target.x : mapW / 2, target ? target.y : mapH / 2, scale, mapW, mapH, viewW, viewH, aspect, v.wrapX);
    cx = goal.x;
    cy = goal.y;
  } else if (!snap) {
    const clamped = clampCenter(cx, cy, scale, mapW, mapH, viewW, viewH, aspect, v.wrapX);
    cx = clamped.x;
    cy = clamped.y;
  }

  return {
    ...v,
    viewW,
    viewH,
    cx,
    cy,
    scale,
    pixelAspect: aspect,
    following,
    lastTarget: target ? { x: target.x, y: target.y } : v.lastTarget,
    snap,
  };
}

/** Evaluates the active viewport `(cx, cy, scale)` at `nowMs`, advancing any snap-back animation. Pure. */
export function sampleViewport(v: ArtViewport, nowMs: number): { cx: number; cy: number; scale: number; animating: boolean } {
  const aspect = v.pixelAspect && v.pixelAspect > 0 ? v.pixelAspect : 1;
  if (!v.snap) {
    const c = clampCenter(v.cx, v.cy, v.scale, v.mapW, v.mapH, v.viewW, v.viewH, aspect, v.wrapX);
    return { cx: c.x, cy: c.y, scale: v.scale, animating: false };
  }
  const { defaultScale } = viewportLimits(v.mapW, v.mapH, v.viewW, v.viewH, v.defaultMode, aspect);
  const goal = clampCenter(
    v.lastTarget ? v.lastTarget.x : v.mapW / 2,
    v.lastTarget ? v.lastTarget.y : v.mapH / 2,
    defaultScale,
    v.mapW,
    v.mapH,
    v.viewW,
    v.viewH,
    aspect,
    v.wrapX,
  );
  const rawT = v.snap.durationMs > 0 ? (nowMs - v.snap.startMs) / v.snap.durationMs : 1;
  if (rawT >= 1) {
    v.snap = null;
    v.cx = goal.x;
    v.cy = goal.y;
    v.scale = defaultScale;
    return { cx: goal.x, cy: goal.y, scale: defaultScale, animating: false };
  }
  const t = 1 - (1 - Math.max(0, rawT)) ** 3;
  const scale = v.snap.fromScale + (defaultScale - v.snap.fromScale) * t;
  const cx = v.snap.fromCx + (goal.x - v.snap.fromCx) * t;
  const cy = v.snap.fromCy + (goal.y - v.snap.fromCy) * t;
  const clamped = clampCenter(cx, cy, scale, v.mapW, v.mapH, v.viewW, v.viewH, aspect, v.wrapX);
  return { cx: clamped.x, cy: clamped.y, scale, animating: true };
}

/** Pans the viewport by `(dxCss, dyCss)` CSS pixels, clamping at the map edges. Pure. */
export function panViewport(v: ArtViewport, dxCss: number, dyCss: number): ArtViewport {
  if (v.scale <= 0) return v;
  const aspect = v.pixelAspect && v.pixelAspect > 0 ? v.pixelAspect : 1;
  const next = clampCenter(
    v.cx - dxCss / (v.scale * aspect),
    v.cy - dyCss / v.scale,
    v.scale,
    v.mapW,
    v.mapH,
    v.viewW,
    v.viewH,
    aspect,
    v.wrapX,
  );
  return { ...v, cx: next.x, cy: next.y, following: false, snap: null };
}

/** Zooms the viewport to `newScale` keeping the game pixel at CSS point `(anchorX, anchorY)` stationary. Pure. */
export function zoomViewportAt(v: ArtViewport, newScale: number, anchorX: number, anchorY: number): ArtViewport {
  const aspect = v.pixelAspect && v.pixelAspect > 0 ? v.pixelAspect : 1;
  const { minScale, maxScale } = viewportLimits(v.mapW, v.mapH, v.viewW, v.viewH, v.defaultMode, aspect);
  const clampedScale = Math.max(minScale, Math.min(maxScale, newScale));
  const gx = v.cx + (anchorX - v.viewW / 2) / (v.scale * aspect);
  const gy = v.cy + (anchorY - v.viewH / 2) / v.scale;
  const rawCx = gx - (anchorX - v.viewW / 2) / (clampedScale * aspect);
  const rawCy = gy - (anchorY - v.viewH / 2) / clampedScale;
  const next = clampCenter(rawCx, rawCy, clampedScale, v.mapW, v.mapH, v.viewW, v.viewH, aspect, v.wrapX);
  return { ...v, cx: next.x, cy: next.y, scale: clampedScale, following: false, snap: null };
}

/** Converts a game-pixel coordinate `(gx, gy)` to viewport CSS pixels. Pure. */
export function gameToScreen(
  gx: number,
  gy: number,
  cx: number,
  cy: number,
  scale: number,
  viewW: number,
  viewH: number,
  pixelAspect = 1,
): Point {
  const aspect = pixelAspect > 0 ? pixelAspect : 1;
  return {
    x: (gx - cx) * scale * aspect + viewW / 2,
    y: (gy - cy) * scale + viewH / 2,
  };
}

/** Draw callback invoked after the cached offscreen picture is blitted onto the viewport canvas. */
export interface ArtOverlayContext {
  ctx: CanvasRenderingContext2D;
  /** CSS pixels per game pixel. */
  scale: number;
  dpr: number;
  /** Viewport size in CSS pixels. */
  viewW: number;
  viewH: number;
  /** Map picture size in game pixels. */
  mapW: number;
  mapH: number;
  /** Current viewport centre in game pixels. */
  cx: number;
  cy: number;
  /** The target where it is drawn now: between two updates under `glideMs`, on its way to the latest. */
  target: Point | null;
  /** Convert game-pixel coordinates to device pixels on `ctx`. */
  toCanvas(gx: number, gy: number): Point;
}

export interface ArtUpdate {
  areaKey: string;
  picture: HTMLCanvasElement;
  viewW: number;
  viewH: number;
  target: Point | null;
  overlay?: (o: ArtOverlayContext) => void;
  snapMs?: number;
  /** The player turned "Track" off: a drag or pinch stays put when the target moves. */
  keepView?: boolean;
  /**
   * For a target that is always moving (a helicopter): the view follows it at the scale the
   * player chose, a drag, pinch or wheel holds the view for this many milliseconds after the
   * last of them (or until `centre()`), and the target moving never ends a gesture. Without it,
   * the rule above: the view snaps back as soon as the target moves.
   */
  holdMs?: number;
  /**
   * Glide the target (and a view that follows it) from where it is drawn to its new place over
   * the time since it last moved, at most this many milliseconds, drawing every animation frame:
   * the companion's updates come a few times a second, the screen 60. The overlay draws the
   * party at `ArtOverlayContext.target`. A step longer than `GLIDE_MAX` is drawn at once.
   */
  glideMs?: number;
  /** How wide a game pixel is drawn relative to its height (default 1: square). */
  pixelAspect?: number;
  /** The area wraps east and west: drag and follow go round it, and the picture repeats beside itself. */
  wrapX?: boolean;
  /** The scale to start at and snap back to (DefaultScaleMode), when it is to change from the one given at construction. */
  baseScale?: DefaultScaleMode;
}

/**
 * Interactive art-map canvas controller: handles one-finger/mouse drag, two-finger pinch,
 * mouse wheel zoom, smooth snap-back on movement, and nearest-neighbour rendering from a cached
 * offscreen canvas. Marks the canvas with `OWN_DRAG_ATTR` so drags never trigger panel swipes.
 */
export class ArtMapCanvas {
  readonly canvas: HTMLCanvasElement;
  private viewport: ArtViewport;
  private picture: HTMLCanvasElement | null = null;
  private overlay: ((o: ArtOverlayContext) => void) | null = null;
  private raf = 0;
  private readonly pointers = new Map<number, Point>();
  private dragStart: { x: number; y: number; base: ArtViewport } | null = null;
  private pinchStart: { dist: number; midX: number; midY: number; base: ArtViewport } | null = null;
  /** When the player last moved (`performance.now()`), or -Infinity. */
  private movedAt = Number.NEGATIVE_INFINITY;
  /** When a drag, pinch or wheel last changed the view (`performance.now()`), or -Infinity: for `holdMs`. */
  private heldAt = Number.NEGATIVE_INFINITY;
  /** The `holdMs` last given to `update` (-1: none), and the timer that ends a hold when no update comes. */
  private holdMs = -1;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  /** The last `update`, replayed each animation frame while the target glides. */
  private given: ArtUpdate | null = null;
  /** The target's way from where it was drawn to the latest (`glideMs`), and when the target last moved. */
  private glide: { from: Point; to: Point; start: number; ms: number } | null = null;
  private targetAt = Number.NEGATIVE_INFINITY;
  private shown: Point | null = null;

  constructor(canvas: HTMLCanvasElement, defaultMode: DefaultScaleMode = "one") {
    this.canvas = canvas;
    this.viewport = createViewport("", 0, 0, 0, 0, null, defaultMode);
    canvas.setAttribute(OWN_DRAG_ATTR, "");
    canvas.style.touchAction = "none";
    this.bindInput();
  }

  /** Exposes current viewport state (useful for diagnostics and browser tests). */
  state(): ArtViewport {
    return this.viewport;
  }

  update(opts: ArtUpdate): void {
    const now = performance.now();
    const before = this.given;
    this.given = opts;
    const to = opts.target;
    const moved = !!to && !!before?.target && (to.x !== before.target.x || to.y !== before.target.y);
    const from = this.shown;
    if (moved && opts.glideMs && from && before?.areaKey === opts.areaKey && Math.hypot(to.x - from.x, to.y - from.y) <= GLIDE_MAX) {
      // Over about the time since the last step, so the target arrives as the next one comes.
      this.glide = { from, to, start: now, ms: Math.min(opts.glideMs, now - this.targetAt) };
    } else if (moved || !to || before?.areaKey !== opts.areaKey) this.glide = null;
    if (moved) this.targetAt = now;
    this.apply(now);
  }

  /** Where the target is drawn at `now`: on its glide, or where the last update put it. */
  private targetNow(now: number): Point | null {
    const g = this.glide;
    if (!g) return this.given?.target ?? null;
    const t = g.ms > 0 ? Math.min(1, (now - g.start) / g.ms) : 1;
    return { x: g.from.x + (g.to.x - g.from.x) * t, y: g.from.y + (g.to.y - g.from.y) * t };
  }

  /** The last update with the target where it is drawn at `now`. */
  private apply(now: number): void {
    const opts = { ...this.given!, target: this.targetNow(now) };
    this.shown = opts.target;
    this.picture = opts.picture;
    this.overlay = opts.overlay ?? null;
    this.holdMs = opts.holdMs ?? -1;
    if (opts.holdMs !== undefined) {
      this.updateHeld(opts, now, opts.holdMs);
      return;
    }
    if (opts.baseScale !== undefined && opts.baseScale !== this.viewport.defaultMode) {
      // A new starting scale: the view starts again from it, round the target.
      this.endGesture();
      this.viewport = createViewport(
        opts.areaKey,
        opts.picture.width,
        opts.picture.height,
        Math.max(1, Math.floor(opts.viewW)),
        Math.max(1, Math.floor(opts.viewH)),
        opts.target,
        opts.baseScale,
        opts.pixelAspect ?? 1,
        opts.wrapX,
      );
    }
    const was = this.viewport.lastTarget;
    if (opts.areaKey !== this.viewport.areaKey) this.endGesture();
    else if (!opts.keepView && opts.target && was && (Math.abs(opts.target.x - was.x) > 0.01 || Math.abs(opts.target.y - was.y) > 0.01)) {
      // The player moves: the snap-back wins. A drag or pinch under way ends here, and the
      // fingers still down do nothing more until they are lifted and put down again.
      this.movedAt = now;
      this.endGesture();
    }
    this.viewport = syncViewport(
      this.viewport,
      opts.areaKey,
      opts.picture.width,
      opts.picture.height,
      Math.max(1, Math.floor(opts.viewW)),
      Math.max(1, Math.floor(opts.viewH)),
      opts.target,
      now,
      opts.snapMs ?? SNAP_MS,
      opts.keepView,
      opts.pixelAspect ?? 1,
    );
    this.paint(now);
  }

  /** The `holdMs` rule (see `update`): follow at the player's scale; a gesture holds the view for a while. */
  private updateHeld(
    opts: {
      areaKey: string;
      picture: HTMLCanvasElement;
      viewW: number;
      viewH: number;
      target: Point | null;
      pixelAspect?: number;
      wrapX?: boolean;
    },
    now: number,
    holdMs: number,
  ): void {
    const v = this.viewport;
    const viewW = Math.max(1, Math.floor(opts.viewW));
    const viewH = Math.max(1, Math.floor(opts.viewH));
    const mapW = opts.picture.width;
    const mapH = opts.picture.height;
    const aspect = opts.pixelAspect && opts.pixelAspect > 0 ? opts.pixelAspect : 1;
    if (opts.areaKey !== v.areaKey || mapW !== v.mapW || mapH !== v.mapH) {
      this.endGesture();
      this.heldAt = Number.NEGATIVE_INFINITY;
      this.viewport = createViewport(opts.areaKey, mapW, mapH, viewW, viewH, opts.target, v.defaultMode, aspect, opts.wrapX);
      this.paint(now);
      return;
    }
    const { minScale, maxScale } = viewportLimits(mapW, mapH, viewW, viewH, v.defaultMode, aspect);
    const scale = Math.max(minScale, Math.min(maxScale, v.scale));
    const following = v.following || (this.pointers.size === 0 && now - this.heldAt >= holdMs);
    const at = following && opts.target ? opts.target : { x: v.cx, y: v.cy };
    const c = clampCenter(at.x, at.y, scale, mapW, mapH, viewW, viewH, aspect, opts.wrapX);
    this.viewport = {
      ...v,
      wrapX: opts.wrapX,
      viewW,
      viewH,
      scale,
      pixelAspect: aspect,
      cx: c.x,
      cy: c.y,
      following,
      snap: null,
      lastTarget: opts.target ? { x: opts.target.x, y: opts.target.y } : v.lastTarget,
    };
    this.paint(now);
  }

  /** A gesture changed the view: note when, and (under the `holdMs` rule) come back to the target once the hold is over, update or no update. */
  private held(): void {
    this.heldAt = performance.now();
    if (this.holdMs < 0) return;
    if (this.holdTimer !== null) clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => {
      this.holdTimer = null;
      if (this.holdMs < 0 || this.viewport.following) return;
      // A finger still down keeps the hold; look again shortly.
      if (this.pointers.size > 0) this.held();
      else this.centre();
    }, this.holdMs);
  }

  /** Ends a hold now: the view goes back to the target at once (the scale stays). For a "Centre" button. */
  centre(): void {
    this.endGesture();
    this.heldAt = Number.NEGATIVE_INFINITY;
    const v = this.viewport;
    const at = v.lastTarget ?? { x: v.cx, y: v.cy };
    const c = clampCenter(at.x, at.y, v.scale, v.mapW, v.mapH, v.viewW, v.viewH, v.pixelAspect ?? 1, v.wrapX);
    this.viewport = { ...v, cx: c.x, cy: c.y, following: true, snap: null };
    this.paint();
  }

  /** Back to the target at the first scale, or as far out as it goes: for a button that turns between the two. */
  zoomTo(which: "default" | "all"): void {
    const v = this.viewport,
      limits = viewportLimits(v.mapW, v.mapH, v.viewW, v.viewH, v.defaultMode, v.pixelAspect ?? 1);
    this.viewport = { ...v, scale: which === "all" ? limits.minScale : limits.defaultScale };
    this.centre();
  }

  /** Zooms right out (as far as a pinch can), centred on the map, held like a gesture: to show marks spread over the whole map. */
  showAll(): void {
    this.endGesture();
    const v = this.viewport;
    const scale = viewportLimits(v.mapW, v.mapH, v.viewW, v.viewH, v.defaultMode).minScale;
    const c = clampCenter(v.mapW / 2, v.mapH / 2, scale, v.mapW, v.mapH, v.viewW, v.viewH);
    this.viewport = { ...v, scale, cx: c.x, cy: c.y, following: false, snap: null };
    this.held();
    this.paint();
  }

  /** Repaints the current picture and overlay from cache without touching game state. */
  paint(nowMs = performance.now()): void {
    const pic = this.picture;
    if (!pic || this.viewport.viewW <= 0 || this.viewport.viewH <= 0) return;
    const dpr = globalThis.devicePixelRatio || 1;
    const viewW = this.viewport.viewW;
    const viewH = this.viewport.viewH;
    const cw = Math.max(1, Math.round(viewW * dpr));
    const ch = Math.max(1, Math.round(viewH * dpr));
    if (this.canvas.width !== cw) this.canvas.width = cw;
    if (this.canvas.height !== ch) this.canvas.height = ch;
    this.canvas.style.width = `${viewW}px`;
    this.canvas.style.height = `${viewH}px`;

    const sample = sampleViewport(this.viewport, nowMs);
    const { cx, cy, scale, animating } = sample;
    this.canvas.dataset.scale = scale.toFixed(4);
    this.canvas.dataset.cx = cx.toFixed(1);
    this.canvas.dataset.cy = cy.toFixed(1);
    this.canvas.dataset.following = this.viewport.following ? "1" : "0";
    const ctx = this.canvas.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, cw, ch);

    const aspect = this.viewport.pixelAspect && this.viewport.pixelAspect > 0 ? this.viewport.pixelAspect : 1;
    const drawScaleY = scale * dpr;
    const drawScaleX = drawScaleY * aspect;
    const dx = Math.round((0 - cx) * drawScaleX + cw / 2);
    const dy = Math.round((0 - cy) * drawScaleY + ch / 2);
    const dw = Math.round(pic.width * drawScaleX);
    const dh = Math.round(pic.height * drawScaleY);
    ctx.drawImage(pic, 0, 0, pic.width, pic.height, dx, dy, dw, dh);
    if (this.viewport.wrapX && dw > 0) {
      // The area goes on east and west: its copies fill the rest of the width.
      for (let x = dx - dw; x + dw > 0; x -= dw) ctx.drawImage(pic, 0, 0, pic.width, pic.height, x, dy, dw, dh);
      for (let x = dx + dw; x < cw; x += dw) ctx.drawImage(pic, 0, 0, pic.width, pic.height, x, dy, dw, dh);
    }

    if (this.overlay) {
      const stepX = pic.width > 0 ? dw / pic.width : drawScaleX;
      const stepY = pic.height > 0 ? dh / pic.height : drawScaleY;
      this.overlay({
        ctx,
        scale,
        dpr,
        viewW,
        viewH,
        mapW: pic.width,
        mapH: pic.height,
        cx,
        cy,
        target: this.shown,
        toCanvas: (gx, gy) => ({
          x: dx + gx * stepX,
          y: dy + gy * stepY,
        }),
      });
    }

    const gliding = this.glide !== null && nowMs < this.glide.start + this.glide.ms;
    if ((animating || gliding) && !this.raf && typeof requestAnimationFrame === "function") {
      this.raf = requestAnimationFrame((t) => {
        this.raf = 0;
        if (this.glide && this.given) this.apply(t);
        else this.paint(t);
      });
    }
  }

  private endGesture(): void {
    this.pointers.clear();
    this.dragStart = null;
    this.pinchStart = null;
  }

  /** True while the player is moving, or stopped less than `STILL_MS` ago: drags and pinches wait. */
  private playerMoving(now = performance.now()): boolean {
    return now - this.movedAt < STILL_MS;
  }

  private localPoint(e: { clientX: number; clientY: number }): Point {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private pointerPair(): [Point, Point] {
    const it = this.pointers.values();
    return [it.next().value!, it.next().value!];
  }

  private bindInput(): void {
    const c = this.canvas;

    c.addEventListener("pointerdown", (e) => {
      if (this.viewport.mapW <= 0 || this.playerMoving()) return;
      // Settle any in-flight snap at its current position so user gesture takes over smoothly.
      if (this.viewport.snap) {
        const s = sampleViewport(this.viewport, performance.now());
        this.viewport = { ...this.viewport, cx: s.cx, cy: s.cy, scale: s.scale, snap: null, following: false };
      }
      const pt = this.localPoint(e);
      this.pointers.set(e.pointerId, pt);
      this.held();
      try {
        c.setPointerCapture?.(e.pointerId);
      } catch {
        // Synthetic PointerEvents in browser tests may not have an active pointer id to capture.
      }
      if (this.pointers.size === 2) {
        const [a, b] = this.pointerPair();
        this.dragStart = null;
        this.pinchStart = {
          dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
          midX: (a.x + b.x) / 2,
          midY: (a.y + b.y) / 2,
          base: { ...this.viewport },
        };
      } else if (this.pointers.size === 1) {
        this.pinchStart = null;
        this.dragStart = { x: pt.x, y: pt.y, base: { ...this.viewport } };
      }
    });

    c.addEventListener("pointermove", (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      const pt = this.localPoint(e);
      this.pointers.set(e.pointerId, pt);
      this.held();
      if (this.pinchStart && this.pointers.size === 2) {
        const [a, b] = this.pointerPair();
        const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        // Zoom around the initial midpoint, then pan by midpoint translation.
        const zoomed = zoomViewportAt(
          this.pinchStart.base,
          this.pinchStart.base.scale * (dist / this.pinchStart.dist),
          this.pinchStart.midX,
          this.pinchStart.midY,
        );
        this.viewport = panViewport(zoomed, midX - this.pinchStart.midX, midY - this.pinchStart.midY);
        this.paint();
      } else if (this.dragStart && this.pointers.size === 1) {
        this.viewport = panViewport(this.dragStart.base, pt.x - this.dragStart.x, pt.y - this.dragStart.y);
        this.paint();
      }
    });

    const release = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 1) {
        const [remaining] = this.pointers.values();
        this.pinchStart = null;
        this.dragStart = { x: remaining!.x, y: remaining!.y, base: { ...this.viewport } };
      } else if (this.pointers.size === 0) {
        this.pinchStart = null;
        this.dragStart = null;
      }
    };
    // Every way a pointer can end, so none is left behind to turn the next drag into a pinch:
    // lifted, cancelled by the system, capture lost, or (with no capture) gone off the canvas.
    c.addEventListener("pointerup", release);
    c.addEventListener("pointercancel", release);
    c.addEventListener("lostpointercapture", release);
    c.addEventListener("pointerleave", release);

    c.addEventListener(
      "wheel",
      (e) => {
        if (this.viewport.mapW <= 0) return;
        e.preventDefault();
        if (this.viewport.snap) {
          const s = sampleViewport(this.viewport, performance.now());
          this.viewport = { ...this.viewport, cx: s.cx, cy: s.cy, scale: s.scale, snap: null, following: false };
        }
        const pt = this.localPoint(e);
        this.held();
        const factor = e.deltaY < 0 ? WHEEL_FACTOR : 1 / WHEEL_FACTOR;
        this.viewport = zoomViewportAt(this.viewport, this.viewport.scale * factor, pt.x, pt.y);
        this.paint();
      },
      { passive: false },
    );
  }
}
