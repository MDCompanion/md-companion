import type { MapRecord } from "../../panels.ts";
import { pictureSource } from "../ui.ts";
import { decodeSquares } from "../../seen.ts";

/** Pixels per map square in the host's picture. */
export const SQUARE_PX = 24;
/** A player's choice of map holds this long against following the game to a new map. */
export const FOLLOW_AFTER_MS = 60_000;
const MAP_SIDE = 64;
export const MAX_ZOOM = 8;
/** At least this much of the picture stays inside the view when panning (screen pixels). */
const KEEP_VISIBLE = 48;

export const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The view's maps, with anything malformed left out or made safe. Never throws. */
export function cleanMaps(raw: unknown): MapRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: MapRecord[] = [];
  const seenIds = new Set<number>();
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const m = r as Record<string, unknown>;
    if (!isInt(m.map) || m.map < 0 || seenIds.has(m.map)) continue;
    seenIds.add(m.map);
    const b = m.bounds as Record<string, unknown> | null;
    const bounds =
      b && typeof b === "object" && isInt(b.x0) && isInt(b.y0) && isInt(b.x1) && isInt(b.y1) && b.x1 >= b.x0 && b.y1 >= b.y0
        ? { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }
        : null;
    const p = m.lastPosition as Record<string, unknown> | null;
    const lastPosition = p && typeof p === "object" && isNum(p.x) && isNum(p.y) ? { x: p.x, y: p.y } : null;
    out.push({
      map: m.map,
      squares: isNum(m.squares) ? Math.max(0, m.squares) : 0,
      seen: typeof m.seen === "string" ? m.seen : "",
      bounds,
      visits: isNum(m.visits) ? Math.max(0, m.visits) : 0,
      lastPosition,
      firstAt: typeof m.firstAt === "string" ? m.firstAt : null,
      lastAt: typeof m.lastAt === "string" ? m.lastAt : null,
      picture: m.picture === true,
      battles: Array.isArray(m.battles) ? m.battles.filter(isInt) : [],
      chests: Array.isArray(m.chests) ? (m.chests as MapRecord["chests"]) : [],
    });
  }
  return out;
}

const timeOf = (iso: string | null): number => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : -Infinity;
};

/** The list's order: the current map first, then the most recently visited, then by index. */
export function orderMaps(maps: readonly MapRecord[], current: number | null): MapRecord[] {
  return maps.slice().sort((a, b) => {
    if (a.map === current && b.map !== current) return -1;
    if (b.map === current && a.map !== current) return 1;
    const ta = timeOf(a.lastAt);
    const tb = timeOf(b.lastAt);
    if (ta !== tb) return tb > ta ? 1 : -1;
    return a.map - b.map;
  });
}

/** The map to show when nothing was chosen: the current one, else the most recent. */
export function defaultMap(maps: readonly MapRecord[], current: number | null): number | null {
  const ids = new Set(maps.map((m) => m.map));
  if (current !== null && ids.has(current)) return current;
  const first = orderMaps(maps, null)[0];
  return first ? first.map : null;
}

export interface Selection {
  /** The map shown. */
  selected: number | null;
  /** When the player chose it; null while it follows the game. */
  chosenAt: number | null;
  /** The current map as last seen in the list (to notice a change). */
  lastCurrent: number | null;
}

export const NO_SELECTION: Selection = { selected: null, chosenAt: null, lastCurrent: null };

/**
 * The selection after new data: a selection no longer in the list falls back to the default; a change of current map is followed unless the player chose
 * another map less than `FOLLOW_AFTER_MS` ago.
 */
export function nextSelection(prev: Selection, maps: readonly MapRecord[], current: number | null, now: number): Selection {
  const ids = new Set(maps.map((m) => m.map));
  const here = current !== null && ids.has(current) ? current : null;
  // A current map not yet in the list is noticed once it arrives.
  const lastCurrent = here !== null ? here : prev.lastCurrent;
  if (prev.selected === null || !ids.has(prev.selected)) return { selected: defaultMap(maps, current), chosenAt: null, lastCurrent };
  if (here !== null && here !== prev.lastCurrent && here !== prev.selected) {
    if (prev.chosenAt === null || now - prev.chosenAt >= FOLLOW_AFTER_MS) return { selected: here, chosenAt: null, lastCurrent };
  }
  return { selected: prev.selected, chosenAt: prev.chosenAt, lastCurrent };
}

/** The selection after the player picked a map. */
export function choose(prev: Selection, map: number, current: number | null, now: number): Selection {
  return { selected: map, chosenAt: map === current ? null : now, lastCurrent: prev.lastCurrent };
}

/** A rectangle of map squares: corner and size. */
export interface Frame {
  x0: number;
  y0: number;
  w: number;
  h: number;
}

/** The seen squares as cells relative to the frame (the record's bounds, else the cells' own), or null when none. */
export function seenCells(seen: string, bounds: MapRecord["bounds"]): { frame: Frame; cells: { x: number; y: number }[] } | null {
  const abs = decodeSquares(typeof seen === "string" ? seen : "").map((s) => ({ x: s % MAP_SIDE, y: Math.floor(s / MAP_SIDE) }));
  let frame: Frame;
  if (bounds) frame = { x0: bounds.x0, y0: bounds.y0, w: bounds.x1 - bounds.x0 + 1, h: bounds.y1 - bounds.y0 + 1 };
  else {
    if (!abs.length) return null;
    let x0 = MAP_SIDE,
      y0 = MAP_SIDE,
      x1 = -1,
      y1 = -1;
    for (const c of abs) {
      if (c.x < x0) x0 = c.x;
      if (c.y < y0) y0 = c.y;
      if (c.x > x1) x1 = c.x;
      if (c.y > y1) y1 = c.y;
    }
    frame = { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  if (!(frame.w > 0 && frame.h > 0)) return null;
  const cells = abs
    .map((c) => ({ x: c.x - frame.x0, y: c.y - frame.y0 }))
    .filter((c) => c.x >= 0 && c.y >= 0 && c.x < frame.w && c.y < frame.h);
  return { frame, cells };
}

/** The centre of map square position `pos` (fractions allowed) in the picture's pixels, its top-left being square `origin`. */
export function squareCentre(
  pos: { x: number; y: number } | null | undefined,
  origin: { x0: number; y0: number },
): { x: number; y: number } | null {
  if (!pos || !isNum(pos.x) || !isNum(pos.y)) return null;
  return { x: (pos.x + 0.5 - origin.x0) * SQUARE_PX, y: (pos.y + 0.5 - origin.y0) * SQUARE_PX };
}

/** How the picture sits in the view: scale, then offset in screen pixels. */
export interface ViewTransform {
  z: number;
  tx: number;
  ty: number;
}

/** The whole picture (cw x ch) centred in the view (vw x vh), with a small margin. */
export function fitView(cw: number, ch: number, vw: number, vh: number, pad = 8): ViewTransform {
  if (!(cw > 0 && ch > 0 && vw > 0 && vh > 0)) return { z: 1, tx: 0, ty: 0 };
  const z = Math.min(MAX_ZOOM, Math.max(0.01, Math.min((vw - 2 * pad) / cw, (vh - 2 * pad) / ch)));
  return { z, tx: (vw - cw * z) / 2, ty: (vh - ch * z) / 2 };
}

/** Zooms by `factor` around the view point (px, py), keeping that point still; the scale stays within [minZ, maxZ]. */
export function zoomAt(v: ViewTransform, factor: number, px: number, py: number, minZ = 0.01, maxZ = MAX_ZOOM): ViewTransform {
  if (!(factor > 0) || !isNum(px) || !isNum(py)) return v;
  const z = Math.min(maxZ, Math.max(minZ, v.z * factor));
  const cx = (px - v.tx) / v.z;
  const cy = (py - v.ty) / v.z;
  return { z, tx: px - cx * z, ty: py - cy * z };
}

/** Keeps at least `keep` pixels of the picture inside the view. */
export function clampView(v: ViewTransform, cw: number, ch: number, vw: number, vh: number, keep = KEEP_VISIBLE): ViewTransform {
  if (!(vw > 0 && vh > 0)) return v;
  const kx = Math.min(keep, (cw * v.z) / 2, vw / 2);
  const ky = Math.min(keep, (ch * v.z) / 2, vh / 2);
  const tx = Math.min(vw - kx, Math.max(kx - cw * v.z, v.tx));
  const ty = Math.min(vh - ky, Math.max(ky - ch * v.z, v.ty));
  return { z: v.z, tx, ty };
}

/** Moves the view so that the picture point (px, py) is at the view's middle (the party followed while zoomed). */
export function centreOn(v: ViewTransform, px: number, py: number, vw: number, vh: number): ViewTransform {
  if (!isNum(px) || !isNum(py)) return v;
  return { z: v.z, tx: vw / 2 - px * v.z, ty: vh / 2 - py * v.z };
}

/** The handheld's surface opens a map this close when its whole fit would make a square smaller than BIG_MIN_SQUARE_MM. */
export const BIG_START_SQUARE_MM = 3.5;
export const BIG_MIN_SQUARE_MM = 2.5;

/**
 * The zoom a map opens at on the handheld's surface: null to fit the whole of it, or the scale
 * that makes a square BIG_START_SQUARE_MM when the fit would make it smaller than
 * BIG_MIN_SQUARE_MM (and the party is on it to follow). Pure.
 */
export function bigStartZoom(fitZ: number, mm: number, partyHere: boolean): number | null {
  if (!(mm > 0) || !(fitZ > 0) || !partyHere) return null;
  if (fitZ * SQUARE_PX >= BIG_MIN_SQUARE_MM * mm) return null;
  return Math.min(MAX_ZOOM, (BIG_START_SQUARE_MM * mm) / SQUARE_PX);
}

/** The picture's address; `squares` makes a new address whenever more of the map was seen. */
export function pictureUrl(map: number, squares: number): string {
  if (pictureSource.url) return pictureSource.url(map, squares);
  return `/companion/map/${map}.png?v=${squares}`;
}
