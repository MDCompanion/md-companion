// Drawing the two panels: the party rows and the area map (town, dungeon floor or open field).
// drawParty and drawArea need a browser; the layout and pixel helpers are pure, so the Node
// pictures (tools) and the tests use the very same colours and frame. Shared by the page
// beside the game on the PC (page.ts, fed by the Node host) and by the panels (pagepanels.ts, fed
// by the page host); each page styles the elements its own way.

import type { AreaView, EnemyView, MemberView } from "../panels.ts";
import { ZOOM_MAX_CELL, dragStep as sharedDragStep } from "../../shared/mapzoom.ts";
import type { MapDrag, MapZoom } from "../../shared/mapzoom.ts";

export { ZOOM_MAX_CELL };
export type { MapDrag, MapZoom };

function esc(s: string): string {
  return s.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));
}

/** A whole number with comma thousands separators: 5200 is "5,200". Pure. */
export function thousands(n: number): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** "Next: 5,200", the experience still needed for the next level; "Next: -" at the top level. Pure. */
export function nextText(next: number | null): string {
  return `Next: ${next === null ? "-" : thousands(next)}`;
}

/**
 * One `.member` row per member: name, level, hit and technique points, experience to the next level (with the ROM), a bar, and any flags.
 * In battle (`enemies` given) a row per enemy follows: its name, hit points and a bar.
 */
export function drawParty(host: HTMLElement, members: MemberView[], enemies?: EnemyView[]): void {
  if (!members.length) {
    host.textContent = "No party";
    return;
  }
  host.replaceChildren();
  for (const m of members) {
    const row = document.createElement("div");
    row.className = `member${m.poisoned ? " poisoned" : ""}${m.down ? " down" : ""}`;
    const flags = [m.poisoned ? "Poisoned" : "", m.down ? "Down" : "", ...(m.conditions ?? []).map((c) => c[0].toUpperCase() + c.slice(1))]
      .filter(Boolean)
      .join(", ");
    const fill = m.hpMax > 0 ? Math.max(0, Math.min(100, Math.round((m.hp / m.hpMax) * 100))) : 0;
    row.innerHTML = `<b>${esc(m.name)}</b><span>Lv ${m.level}</span><span class="nums">HP ${m.hp} / ${m.hpMax}</span><span class="nums">TP ${m.tp} / ${m.tpMax}</span>${m.next !== undefined ? `<span class="nums">${nextText(m.next)}</span>` : ""}${flags ? `<span class="flag${m.down ? " down" : ""}">${esc(flags)}</span>` : ""}<i class="bar"><i style="width:${fill}%"></i></i>`;
    host.appendChild(row);
  }
  for (const e of enemies ?? []) {
    const row = document.createElement("div");
    row.className = `member foe${e.hp === 0 ? " down" : ""}`;
    row.innerHTML = `<b>${esc(e.name)}</b><span class="nums">HP ${e.hp} / ${e.hpMax}</span><i class="bar"><i style="width:${barFill(e.hp, e.hpMax)}%"></i></i>`;
    host.appendChild(row);
  }
}

/** The words after a name: poisoned, down and any other condition read. */
export function conditionWords(m: MemberView): string[] {
  return [m.down ? "down" : "", m.poisoned ? "poisoned" : "", ...(m.conditions ?? [])].filter(Boolean);
}

/** A bar's fill in per cent, 0 to 100. Pure. */
export function barFill(now: number, most: number): number {
  return most > 0 ? Math.max(0, Math.min(100, Math.round((now / most) * 100))) : 0;
}

/**
 * The party as the panel surface draws it (read at arm's length): one `.card` per member with the name,
 * level and conditions, then a hit point bar and a technique point bar, each tall enough to carry its
 * numbers inside it, and (with the ROM) the experience still needed under the bars. Sizes come from the
 * page's style.
 */
export function drawPartyCard(host: HTMLElement, members: MemberView[]): void {
  if (!members.length) {
    host.textContent = "No party";
    return;
  }
  host.replaceChildren();
  for (const m of members) {
    const card = document.createElement("div");
    const words = conditionWords(m);
    card.className = `card${m.poisoned ? " poisoned" : ""}${m.down ? " down" : ""}${words.length && !m.down && !m.poisoned ? " other" : ""}`;
    const bar = (kind: string, now: number, most: number) =>
      `<span class="bar ${kind}"><i style="width:${barFill(now, most)}%"></i><em>${kind.toUpperCase()} ${most > 0 ? `${now} / ${most}` : "-"}</em></span>`;
    // With the ROM, "Next: 5,200" goes on a short line under the two bars (the page's style places it).
    if (m.next !== undefined) card.classList.add("next-row");
    const next = m.next !== undefined ? `<small class="next">${nextText(m.next)}</small>` : "";
    card.innerHTML = `<span class="who"><b>${esc(m.name)}</b><small>Lv ${m.level}${words.length ? `, <span class="cond">${esc(words.join(", "))}</span>` : ""}</small></span>${bar("hp", m.hp, m.hpMax)}${bar("tp", m.tp, m.tpMax)}${next}`;
    host.appendChild(card);
  }
}

/**
 * The compact battle view: one short `.card` row per member (name and any condition, then the hit
 * and technique point bars), then one per enemy (its name, then a hit point bar under the
 * members' hit point bars). The words "HP" and "TP" are in an `<s>` the page's style may hide where room is short.
 */
export function drawBattle(host: HTMLElement, members: MemberView[], enemies: EnemyView[]): void {
  host.replaceChildren();
  const bar = (kind: string, now: number, most: number) =>
    `<span class="bar ${kind}"><i style="width:${barFill(now, most)}%"></i><em><s>${kind.toUpperCase()} </s>${most > 0 ? `${now}/${most}` : "-"}</em></span>`;
  for (const m of members) {
    const card = document.createElement("div");
    const words = conditionWords(m);
    card.className = `card${m.poisoned ? " poisoned" : ""}${m.down ? " down" : ""}${words.length && !m.down && !m.poisoned ? " other" : ""}`;
    card.innerHTML = `<span class="who"><b>${esc(m.name)}</b>${words.length ? `<small class="cond">${esc(words.join(", "))}</small>` : ""}</span>${bar("hp", m.hp, m.hpMax)}${bar("tp", m.tp, m.tpMax)}`;
    host.appendChild(card);
  }
  for (const e of enemies) {
    const card = document.createElement("div");
    card.className = `card foe${e.hp === 0 ? " down" : ""}`;
    card.innerHTML = `<span class="who"><b>${esc(e.name)}</b></span>${bar("hp", e.hp, e.hpMax)}`;
    host.appendChild(card);
  }
}

/** How big a map may be drawn: the room in CSS pixels, and the smallest and largest cell. */
export interface MapFit {
  width: number;
  height: number;
  minCell: number;
  maxCell: number;
  /** On the open field, about this many cells along the room's shorter side (FIELD_VIEW when absent). */
  fieldCells?: number;
  /** The party's arrow is at least this long from its centre to its tip, in CSS pixels. */
  arrowMin?: number;
}

export interface CellBox {
  x0: number;
  y0: number;
  w: number;
  h: number;
}

/**
 * A window of `w` x `h` cells centred on `centre` (in cells), held inside the map. The party's
 * cell when there is one, else the map's middle. Pure.
 */
function windowOn(v: AreaView, w: number, h: number, centre: { x: number; y: number } | null): CellBox {
  w = Math.max(1, Math.min(v.width, w));
  h = Math.max(1, Math.min(v.height, h));
  const c = centre ?? (v.party ? { x: v.party.x + 0.5, y: v.party.y + 0.5 } : { x: v.width / 2, y: v.height / 2 });
  return {
    x0: Math.max(0, Math.min(v.width - w, Math.round(c.x - w / 2))),
    y0: Math.max(0, Math.min(v.height - h, Math.round(c.y - h / 2))),
    w,
    h,
  };
}

/** Unseen, open, blocked, a way in or out (stairs, an entrance), seen but not known to be open or blocked: one colour per cell value. */
export const AREA_COLOURS: [number, number, number][] = [
  [0x16, 0x18, 0x1f],
  [0x3d, 0x5c, 0x45],
  [0x6d, 0x5a, 0x46],
  [0xd9, 0xb4, 0x4a],
  [0x3a, 0x40, 0x52],
];

/** On the open field (256 cells wide) the window shows about this many cells along the room's shorter side. */
export const FIELD_VIEW = 64;

/**
 * Which cells to draw and how many pixels each gets. Pure: the panels and the Node pictures share it.
 * Nothing here depends on which cells have been seen, so the frame and the scale stay put as more of
 * the map is uncovered (unseen cells are drawn dark):
 * - a town or dungeon floor: the whole map at the largest cell that fits the room; when that cell
 *   would be under `minCell`, cells of `minCell` and a window of the room's size centred on the
 *   party (held inside the map), which moves with the party while the scale stays;
 * - the open field: a fixed cell (about `fieldCells` cells along the room's shorter side) and a
 *   window centred on the party, held inside the field.
 */
export function areaLayout(v: AreaView, fit: MapFit): { box: CellBox; cell: number } {
  const whole = { x0: 0, y0: 0, w: v.width, h: v.height };
  const low = Math.max(1, fit.minCell);
  if (v.width <= 0 || v.height <= 0) return { box: whole, cell: low };
  if (v.field) {
    const cell = Math.max(low, Math.min(fit.maxCell, Math.floor(Math.min(fit.width, fit.height) / (fit.fieldCells ?? FIELD_VIEW))));
    return { box: windowOn(v, Math.floor(fit.width / cell), Math.floor(fit.height / cell), null), cell };
  }
  const fits = Math.floor(Math.min(fit.width / v.width, fit.height / v.height));
  const cell = Math.max(low, Math.min(fit.maxCell, fits));
  if (v.width * cell <= fit.width && v.height * cell <= fit.height) return { box: whole, cell };
  return { box: windowOn(v, Math.floor(fit.width / cell), Math.floor(fit.height / cell), null), cell };
}

/**
 * Which cells to draw and how big: the fit (areaLayout) when there is no zoom or it is no bigger
 * than the fit, otherwise a window of the room's size at the zoom's cell, kept inside the map.
 * `centre` is the window's middle in cells (what a drag moves). The fit's cell does not change as
 * more is seen, so a zoom the player chose stays a zoom. Pure.
 */
export function areaPlan(
  v: AreaView,
  fit: MapFit,
  zoom: MapZoom | null,
): { box: CellBox; cell: number; centre: { x: number; y: number }; zoomed: boolean } {
  const base = areaLayout(v, fit);
  const middle = (b: CellBox) => ({ x: b.x0 + b.w / 2, y: b.y0 + b.h / 2 });
  if (!zoom || zoom.cell <= base.cell) return { ...base, centre: middle(base.box), zoomed: false };
  const cell = Math.min(ZOOM_MAX_CELL, Math.round(zoom.cell));
  const box = windowOn(v, Math.floor(fit.width / cell), Math.floor(fit.height / cell), zoom.centre);
  return { box, cell, centre: middle(box), zoomed: true };
}

/** One pointer move of a drag on this map (shared/mapzoom.ts). Pure. */
export function dragStep(v: AreaView, fit: MapFit, drag: MapDrag, x: number, y: number): { zoom: MapZoom; drag: MapDrag } {
  return sharedDragStep((zoom) => areaPlan(v, fit, zoom), drag, x, y);
}

/** The box's cells as RGBA pixels, one pixel per cell. Pure. */
export function areaPixels(v: AreaView, box: { x0: number; y0: number; w: number; h: number }): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(box.w * box.h * 4);
  for (let y = 0; y < box.h; y++) {
    for (let x = 0; x < box.w; x++) {
      const c = AREA_COLOURS[v.cells.charCodeAt((box.y0 + y) * v.width + box.x0 + x) - 48] ?? AREA_COLOURS[0];
      const k = (y * box.w + x) * 4;
      out[k] = c[0];
      out[k + 1] = c[1];
      out[k + 2] = c[2];
      out[k + 3] = 255;
    }
  }
  return out;
}

/** "Chests 1 / 2 opened" for a map with chests, else "". Pure. */
export function chestLine(v: AreaView): string {
  const c = v.chestCount;
  return c && c.total > 0 ? `Chests ${c.opened} / ${c.total} opened` : "";
}

/**
 * A chest's fill: gold while shut, grey once opened. A light rim and a dark lid line set it apart
 * from a way in or out, which is a gold cell too.
 */
export const CHEST_SHUT = "#f0b000";
export const CHEST_OPENED = "#8d929c";
const CHEST_RIM = "#fff6dc";
const CHEST_LID = "#14161c";

export function areaTitle(v: AreaView, names?: (map: number) => string | null): string {
  if (!v.on) return "No map yet";
  const place = names?.(v.map) ?? (v.field ? "Open field" : `Map ${v.map}`);
  if (!v.field) {
    const chests = chestLine(v);
    return chests ? `${place}, ${chests}` : place;
  }
  const entered = v.places.length;
  return `${place}${entered ? `, ${entered} ${entered === 1 ? "place" : "places"} entered` : ""}`;
}

/**
 * The area map on `canvas`, each cell a whole number of pixels, with the party's arrow, the chests seen and, on
 * the open field, a ring on each place entered; zoomed and moved when `zoom` is given
 * (areaPlan). Returns the line to show above it.
 */
export function drawArea(canvas: HTMLCanvasElement, v: AreaView, fit: MapFit, zoom: MapZoom | null = null): string {
  const ctx = canvas.getContext("2d")!;
  if (!v.on || v.width <= 0 || v.cells.length !== v.width * v.height) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return areaTitle(v);
  }
  const { box, cell } = areaPlan(v, fit, zoom);
  canvas.width = box.w * cell;
  canvas.height = box.h * cell;
  // One pixel per cell, then scaled up whole: a few thousand rectangles a time are too slow for the
  // field.
  const small = document.createElement("canvas");
  small.width = box.w;
  small.height = box.h;
  small.getContext("2d")!.putImageData(new ImageData(areaPixels(v, box), box.w, box.h), 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
  const mark = Math.max(cell * 1.5, (fit.arrowMin ?? 0) * 0.8, 4);
  ctx.strokeStyle = "#f2d16b";
  ctx.lineWidth = Math.max(1, Math.round(mark / 4));
  for (const p of v.places) {
    if (p.x < box.x0 || p.y < box.y0 || p.x >= box.x0 + box.w || p.y >= box.y0 + box.h) continue;
    ctx.beginPath();
    ctx.arc((p.x - box.x0) * cell + cell / 2, (p.y - box.y0) * cell + cell / 2, mark, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Chests: a square on the cell, gold while shut and grey once opened, never smaller than a few pixels.
  const side = Math.max(4, Math.round(Math.max(cell * 1.6, (fit.arrowMin ?? 0) * 0.9)));
  for (const c of v.chests ?? []) {
    if (c.x < box.x0 || c.y < box.y0 || c.x >= box.x0 + box.w || c.y >= box.y0 + box.h) continue;
    const x = Math.round((c.x - box.x0) * cell + cell / 2 - side / 2);
    const y = Math.round((c.y - box.y0) * cell + cell / 2 - side / 2);
    ctx.fillStyle = CHEST_LID;
    ctx.fillRect(x - 2, y - 2, side + 4, side + 4);
    ctx.fillStyle = CHEST_RIM;
    ctx.fillRect(x - 1, y - 1, side + 2, side + 2);
    ctx.fillStyle = c.opened ? CHEST_OPENED : CHEST_SHUT;
    ctx.fillRect(x, y, side, side);
    // A lid line across the top third, so it reads as a chest and not a stray cell.
    ctx.fillStyle = CHEST_LID;
    ctx.fillRect(x, y + Math.round(side / 3), side, Math.max(1, Math.round(side / 8)));
  }
  if (v.party) {
    const cx = (v.party.x - box.x0) * cell + cell / 2;
    const cy = (v.party.y - box.y0) * cell + cell / 2;
    const d = Math.max(cell * 0.4, fit.arrowMin ?? 0);
    const tip: Record<number, [number, number]> = { 0: [0, d], 4: [0, -d], 8: [d, 0], 12: [-d, 0] };
    const [tx, ty] = tip[v.party.facing] ?? [0, -d];
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(cx + tx, cy + ty);
    ctx.lineTo(cx - ty * 0.7, cy + tx * 0.7);
    ctx.lineTo(cx + ty * 0.7, cy - tx * 0.7);
    ctx.closePath();
    ctx.fill();
  }
  return areaTitle(v);
}
