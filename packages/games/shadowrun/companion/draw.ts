// Drawing Shadowrun's panels: the party's status and the area map. drawParty and drawAreaMap
// need a browser; the plan and the pixels are pure, so the tests use the same crop and colours.
// Shared by the page beside the game on the PC (page.ts, fed by the Node host) and by the panels
// (pagepanels.ts, fed by the page host); sizes come from STYLE in `var(--mm)`.
//
// The map shows the area's own picture where the console's picture has been and a flat dark
// colour elsewhere, cut to what has been seen and drawn with every sample a whole number of
// screen pixels: as big as the room allows. When even one pixel a cell is too big for the room,
// a window of the room's size follows the player character.

import { pictureBytes } from "../areamap.ts";
import { ATTRIBUTE_NAMES, seenCells } from "../panels.ts";
import type { AreaMapView, MapMark, StatusView } from "../panels.ts";
import { ZOOM_MAX_CELL, stepZoom as sharedStepZoom } from "../../shared/mapzoom.ts";
import type { MapZoom, PlanOf } from "../../shared/mapzoom.ts";

export { ZOOM_MAX_CELL };
export type { MapZoom };

export const STYLE = `
  .sr-party { display: flex; flex-direction: column; gap: calc(var(--mm) * 2); }
  .sr-member { border-top: 1px solid #262c3a; padding-top: calc(var(--mm) * 1.5); }
  .sr-member:first-child { border-top: 0; padding-top: 0; }
  .sr-member b { font-weight: 650; }
  .sr-health { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 1.5); margin: calc(var(--mm) * 1) 0; }
  .sr-bar { position: relative; display: block; height: calc(var(--mm) * 6); background: #2a2f3b; border-radius: calc(var(--mm) * 1); overflow: hidden; }
  .sr-bar i { position: absolute; left: 0; top: 0; bottom: 0; background: #3f8a52; }
  .sr-bar.mental i { background: #3d6aa8; }
  .sr-bar.hurt i { background: #a8873d; }
  .sr-bar.down i { background: #a04848; }
  .sr-bar em { position: relative; display: block; font-style: normal; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 6); padding: 0 calc(var(--mm) * 1.2); white-space: nowrap; color: #f2f4f8; text-shadow: 0 0 2px #000, 0 0 2px #000; font-variant-numeric: tabular-nums; }
  .sr-rows { display: grid; grid-template-columns: auto 1fr auto 1fr; gap: calc(var(--mm) * 0.6) calc(var(--mm) * 2.5); font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5); font-variant-numeric: tabular-nums; }
  .sr-rows span:nth-child(odd) { color: #8a93a6; }
  .sr-party.narrow .sr-rows { grid-template-columns: auto 1fr; }
  .sr-dim { color: #8a93a6; font-size: calc(var(--mm) * 4); }
  .sr-head { display: flex; flex-wrap:wrap; align-items: center; gap: calc(var(--mm) * 1.5); min-height: calc(var(--mm) * 10); margin-bottom: calc(var(--mm) * 1); }
  .sr-where { flex: 1; min-width: 5ch; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5); color: #9aa3b5; }
  .sr-head button { flex: none; min-width:calc(var(--mm)*12); height: calc(var(--mm) * 12); border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; font-size: calc(var(--mm) * 4); cursor: pointer; padding: 0 calc(var(--mm) * 2); }
  .sr-head label{display:inline-flex;align-items:center;min-width:calc(var(--mm)*12);min-height:calc(var(--mm)*12)}
  .sr-head.skinny{gap:calc(var(--mm)*.8)}
  .sr-mapstage{display:flex; align-items:center;justify-content:space-between;gap:calc(var(--mm)*1.7);min-height:0;min-width:0}
  .sr-mapinfo{height:100%;min-width:0;flex:none;}
  .sr-compass{border-left:1px solid var(--gs-steel,#7493aa);padding-left:calc(var(--mm)*2);box-sizing:border-box}
  .sr-deck.sr-compass .sr-person{padding:calc(var(--mm)*1.2) 0;gap:calc(var(--mm)*1.6)}
  .sr-deck.sr-compass .sr-line:first-child{justify-content:flex-start}
  .sr-compass .sr-mp{color:#89bbff}
  .sr-compass .sr-hp{color:#6adb8b}
  .sr-deck.sr-compass .sr-photo{max-width:42%}
  .sr-next{color:var(--gs-amber,#ffc95b);background:var(--gs-screen,#142431);border-left:calc(var(--mm)*.8) solid currentColor;padding:calc(var(--mm)*1.6);font-size:calc(var(--mm)*4.4);line-height:1.2}
  .sr-arrow{width:calc(var(--mm)*7);height:calc(var(--mm)*7);background:var(--gs-text,#64dcff);clip-path:polygon(50% 0%,100% 50%,64% 50%,64% 100%,36% 100%,36% 50%,0 50%)}
  .sr-map { display: block; margin: 0 auto; background: #0b0d12; image-rendering: pixelated; }
`;

function add(host: HTMLElement, tag: string, cls: string, text = ""): HTMLElement {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  el.textContent = text;
  host.appendChild(el);
  return el;
}

/** The party: for each member the name, two health bars that carry their numbers, and the rest in rows. */
export function drawParty(host: HTMLElement, party: StatusView[], narrow: boolean): void {
  host.textContent = "";
  host.className = `sr-party${narrow ? " narrow" : ""}`;
  if (!party.length) {
    add(host, "div", "sr-dim", "Start a game to see this.");
    return;
  }
  party.forEach((s, n) => {
    const card = add(host, "div", "sr-member");
    add(card, "b", "", s.name);
    const health = add(card, "div", "sr-health");
    const bar = (kind: string, label: string, tenths: number) => {
      const el = add(health, "span", `sr-bar ${kind}${tenths === 0 ? " down" : tenths <= 5 ? " hurt" : ""}`);
      add(el, "i", "").style.width = `${Math.max(0, Math.min(100, tenths * 10))}%`;
      add(el, "em", "", `${label} ${tenths * 10}%`);
    };
    bar("physical", "Physical", s.physical);
    bar("mental", "Mental", s.mental);
    const rows = add(card, "div", "sr-rows");
    const pair = (k: string, v: string) => {
      add(rows, "span", "", k);
      add(rows, "span", "", v);
    };
    pair("Rounds", String(s.rounds));
    pair("Clips", String(s.clips));
    pair("Karma", String(s.karma));
    // Nuyen is the party's, kept in one place: shown with the player character.
    if (n === 0) pair("Nuyen", s.nuyen.toLocaleString("en-US"));
    pair("Essence", (s.essenceTenths / 10).toFixed(1));
    pair("Magic", String(s.magic));
    s.attributes.forEach((v, i) => {
      pair(ATTRIBUTE_NAMES[i], String(v));
    });
  });
}

export const UNSEEN: [number, number, number] = [0x16, 0x18, 0x1f];
/** Cells kept round what has been seen. */
export const MARGIN = 3;
/** The most screen pixels one sample gets. */
export const MAX_SCALE = 12;

export interface MapPlan {
  /** The cells drawn: the first, and how many. */
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** Samples a side for each cell (the picture's own number, or 1 when that is too big for the room). */
  samples: number;
  /** Screen pixels for each sample: a whole number, 1 at least. */
  scale: number;
  /** True when a zoom bigger than the fit is drawn (a window of the area, not all that is seen). */
  zoomed: boolean;
  /** The middle of the cells drawn (what a drag moves), in cells. */
  centre: { x: number; y: number };
}

/** The box round every seen cell and the party, with a margin; the whole area when nothing is seen. Pure. */
export function seenBox(v: AreaMapView, seen: Uint8Array, margin = MARGIN): { x0: number; y0: number; w: number; h: number } {
  let x0 = v.width,
    y0 = v.height,
    x1 = -1,
    y1 = -1;
  for (let i = 0; i < seen.length; i++) {
    if (!seen[i]) continue;
    const x = i % v.width;
    const y = (i - x) / v.width;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < 0) return { x0: 0, y0: 0, w: v.width, h: v.height };
  x0 = Math.max(0, x0 - margin);
  y0 = Math.max(0, y0 - margin);
  x1 = Math.min(v.width - 1, x1 + margin);
  y1 = Math.min(v.height - 1, y1 + margin);
  return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

const middle = (b: { x0: number; y0: number; w: number; h: number }) => ({ x: b.x0 + b.w / 2, y: b.y0 + b.h / 2 });

/** A window `w` by `h` cells inside `box`, its middle as near `c` as it can be. Pure. */
function windowAt(
  box: { x0: number; y0: number; w: number; h: number },
  w: number,
  h: number,
  c: { x: number; y: number },
): { x0: number; y0: number; w: number; h: number } {
  w = Math.max(1, Math.min(box.w, w));
  h = Math.max(1, Math.min(box.h, h));
  const x0 = Math.max(box.x0, Math.min(box.x0 + box.w - w, Math.round(c.x - w / 2)));
  const y0 = Math.max(box.y0, Math.min(box.y0 + box.h - h, Math.round(c.y - h / 2)));
  return { x0, y0, w, h };
}

/**
 * The plan for a room `width` by `height` screen pixels: all that is seen, fitted; or, with a
 * zoom bigger than that, a window at the zoom's size round its centre (or the player character),
 * kept inside what is seen. Pure.
 */
export function mapPlan(v: AreaMapView, seen: Uint8Array, width: number, height: number, zoom: MapZoom | null = null): MapPlan {
  const box = seenBox(v, seen);
  const who = v.party[0] ? { x: v.party[0].x / 8, y: v.party[0].y / 8 } : middle(box);
  let base: MapPlan | null = null;
  for (const samples of v.samples > 1 ? [v.samples, 1] : [1]) {
    const scale = Math.floor(Math.min(width / (box.w * samples), height / (box.h * samples)));
    if (scale >= 1) {
      base = { ...box, samples, scale: Math.min(MAX_SCALE, scale), zoomed: false, centre: middle(box) };
      break;
    }
  }
  // Too big even at one pixel a cell: a window of the room's size round the player character.
  base ??= (() => {
    const b = windowAt(box, Math.floor(width), Math.floor(height), who);
    return { ...b, samples: 1, scale: 1, zoomed: false, centre: middle(b) };
  })();
  if (!zoom || zoom.cell <= base.samples * base.scale) return base;
  const want = Math.min(ZOOM_MAX_CELL, Math.round(zoom.cell));
  const samples = v.samples > 1 && want >= v.samples ? v.samples : 1;
  const scale = Math.max(1, Math.floor(want / samples));
  const cell = samples * scale;
  if (cell <= base.samples * base.scale) return base;
  const b = windowAt(box, Math.floor(width / cell), Math.floor(height / cell), zoom.centre ?? who);
  return { ...b, samples, scale, zoomed: true, centre: middle(b) };
}

/** Start near the player on the street. The game's field is 272 by 224
 * pixels, or 34 by 28 cells. Fit a screen and the usual three-cell margin
 * on every side, with whole pixels for both colour samples. Use the normal
 * fit if it already draws that much detail. A distant patch of explored
 * ground should never reduce the local map to a thumbnail. */
export function neighbourhood(width: number, height: number): MapZoom {
  const step = Math.min(width / (34 + 2 * MARGIN), height / (28 + 2 * MARGIN));
  return { cell: Math.max(2, Math.min(ZOOM_MAX_CELL, 2 * Math.floor(step / 2))), centre: null };
}

/** The plan as shared/mapzoom.ts counts it: one cell is `samples` x `scale` screen pixels. */
export function zoomPlan(v: AreaMapView, seen: Uint8Array, width: number, height: number): PlanOf {
  return (zoom) => {
    const p = mapPlan(v, seen, width, height, zoom);
    return { cell: p.samples * p.scale, centre: p.centre, zoomed: p.zoomed };
  };
}

/** The next zoom from a button (shared/mapzoom.ts). Pure. */
export function stepZoom(
  v: AreaMapView,
  seen: Uint8Array,
  width: number,
  height: number,
  zoom: MapZoom | null,
  inwards: boolean,
): MapZoom | null {
  return sharedStepZoom(zoomPlan(v, seen, width, height), zoom, inwards);
}

/** The plan's cells as RGBA, one pixel a sample: the picture where seen, UNSEEN elsewhere. `picture` is pictureBytes of the view's. Pure. */
export function mapPixels(v: AreaMapView, seen: Uint8Array, picture: Uint8ClampedArray, plan: MapPlan): Uint8ClampedArray<ArrayBuffer> {
  const s = plan.samples;
  const full = v.samples;
  const wide = v.width * full;
  const out = new Uint8ClampedArray(plan.w * s * plan.h * s * 4);
  const has = picture.length === wide * v.height * full * 4;
  for (let cy = 0; cy < plan.h; cy++) {
    for (let cx = 0; cx < plan.w; cx++) {
      const ax = plan.x0 + cx;
      const ay = plan.y0 + cy;
      const lit = seen[ay * v.width + ax] === 1;
      for (let sy = 0; sy < s; sy++) {
        for (let sx = 0; sx < s; sx++) {
          let r = UNSEEN[0],
            g = UNSEEN[1],
            b = UNSEEN[2];
          if (lit && has) {
            if (s === full) {
              const k = ((ay * full + sy) * wide + ax * full + sx) * 4;
              r = picture[k];
              g = picture[k + 1];
              b = picture[k + 2];
            } else {
              // One sample a cell: the mean of the cell's own.
              r = g = b = 0;
              for (let y = 0; y < full; y++) {
                for (let x = 0; x < full; x++) {
                  const k = ((ay * full + y) * wide + ax * full + x) * 4;
                  r += picture[k];
                  g += picture[k + 1];
                  b += picture[k + 2];
                }
              }
              r /= full * full;
              g /= full * full;
              b /= full * full;
            }
          } else if (lit) {
            r = 0x3a;
            g = 0x40;
            b = 0x52;
          }
          const o = ((cy * s + sy) * plan.w * s + cx * s + sx) * 4;
          out[o] = r;
          out[o + 1] = g;
          out[o + 2] = b;
          out[o + 3] = 255;
        }
      }
    }
  }
  return out;
}

/** The area's name for the Map tab; null before there is one. Pure. */
export function mapName(v: AreaMapView): string | null {
  return v.on ? v.name || `Area ${v.area}` : null;
}

/** The line above the map (the tab names the area). Pure. */
export function mapTitle(v: AreaMapView): string {
  if (!v.on) return "No area yet: the map shows while you walk one.";
  const part = v.width * v.height > 0 ? Math.round((v.seenCount / (v.width * v.height)) * 100) : 0;
  return `${part}% seen.`;
}

/** What the marks mean, for the line under the run card. Pure. */
export function mapLegend(v: AreaMapView): string {
  if (!v.on) return "";
  return `Gold: a way in or out, named where there is room. Blue: a terminal.${v.marks.some((m) => m.shop) ? " ¥: a shop (Shops tab)." : ""}${v.marks.some((m) => m.goal) ? " Green: the run's next place." : ""}`;
}

/** A place's name drawn beside its gold square. */
export interface PlacedLabel {
  text: string;
  /** The text's left end and its middle line, in canvas pixels. */
  x: number;
  y: number;
  width: number;
  goal: boolean;
}

/** A way in's label: a shop's name begins with the nuyen sign (the Shops tab lists what it sells). Pure. */
export function labelName(m: MapMark): string {
  return m.shop ? `¥ ${m.name}` : m.name;
}

/** The most characters a label keeps (a longer name ends in an ellipsis). */
export const LABEL_CHARS = 22;

/**
 * Where the names of the ways in go: right of the square, else left of it, never over another
 * name or past the canvas; a name with no room is left out (zooming in makes room). The run's
 * next place is placed first. `at` gives a mark's middle in canvas pixels, `measure` a text's
 * width, `size` the square's side and `height` the text's. Pure.
 */
export function labelPlan(
  marks: MapMark[],
  at: (m: MapMark) => { x: number; y: number },
  measure: (text: string) => number,
  size: number,
  height: number,
  width: number,
  canvasHeight: number,
  party: { x: number; y: number }[] = [],
): PlacedLabel[] {
  const out: PlacedLabel[] = [];
  const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
  for (const p of party) boxes.push({ x0: p.x - size * 0.75, y0: p.y - size * 0.75, x1: p.x + size * 0.75, y1: p.y + size * 0.75 });
  // The squares themselves are kept clear as well.
  for (const m of marks) {
    const c = at(m);
    boxes.push({ x0: c.x - size / 2, y0: c.y - size / 2, x1: c.x + size / 2, y1: c.y + size / 2 });
  }
  const order = marks.filter((m) => m.kind === "door" && m.name).sort((a, b) => Number(!!b.goal) - Number(!!a.goal));
  const gap = Math.max(2, size * 0.25);
  for (const m of order) {
    const name = labelName(m);
    const text = name.length > LABEL_CHARS ? `${name.slice(0, LABEL_CHARS - 1).trimEnd()}…` : name;
    const w = measure(text);
    const c = at(m);
    const half = (m.goal ? size * 1.6 : size) / 2;
    const y0 = c.y - height / 2;
    const y1 = c.y + height / 2;
    if (y0 < 0 || y1 > canvasHeight) continue;
    for (const x0 of [c.x + half + gap, c.x - half - gap - w]) {
      const x1 = x0 + w;
      if (x0 < 0 || x1 > width) continue;
      if (boxes.some((b) => x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0)) continue;
      boxes.push({ x0: x0 - 2, y0, x1: x1 + 2, y1 });
      out.push({ text, x: x0, y: c.y, width: w, goal: !!m.goal });
      break;
    }
  }
  return out;
}

let decoded: { stamp: string; bytes: Uint8ClampedArray } | null = null;

/**
 * The area map on `canvas` for a room `width` by `height` CSS pixels, with the party (the player
 * character white, hired runners grey) and the ways in and terminals seen. Every sample is a
 * whole number of the screen's own pixels (the canvas is sized in those and shown at that size),
 * so the picture is sharp at any display scaling. `markMin` is the least size of a mark in CSS
 * pixels; `labelPx` the names' text height in CSS pixels (0: no names). Returns the line to show
 * above it.
 */
export function drawAreaMap(
  canvas: HTMLCanvasElement,
  v: AreaMapView,
  width: number,
  height: number,
  markMin = 6,
  zoom: MapZoom | null = null,
  labelPx = 0,
): string {
  const ctx = canvas.getContext("2d")!;
  if (!v.on || v.width <= 0) {
    canvas.width = canvas.height = 1;
    ctx.clearRect(0, 0, 1, 1);
    return mapTitle(v);
  }
  const ratio = Math.max(1, Number(globalThis.devicePixelRatio) || 1);
  markMin *= ratio;
  if (!decoded || decoded.stamp !== v.stamp || decoded.bytes.length !== v.picture.length * 2)
    decoded = { stamp: v.stamp, bytes: pictureBytes(v.picture, v.width * v.samples, v.height * v.samples) };
  const seen = seenCells(v.seen, v.width * v.height);
  const plan = mapPlan(v, seen, Math.floor(width * ratio), Math.floor(height * ratio), zoom);
  const small = document.createElement("canvas");
  small.width = plan.w * plan.samples;
  small.height = plan.h * plan.samples;
  small.getContext("2d")!.putImageData(new ImageData(mapPixels(v, seen, decoded.bytes, plan), small.width, small.height), 0, 0);
  canvas.width = small.width * plan.scale;
  canvas.height = small.height * plan.scale;
  canvas.style.width = `${canvas.width / ratio}px`;
  canvas.style.height = `${canvas.height / ratio}px`;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
  // Area pixels to canvas pixels.
  const k = (plan.samples * plan.scale) / 8;
  const px = (x: number) => (x - plan.x0 * 8) * k;
  const py = (y: number) => (y - plan.y0 * 8) * k;
  const size = Math.max(markMin, 24 * k);
  ctx.lineWidth = Math.max(2, Math.round(size / 5));
  for (const m of v.marks) {
    const x = px(m.x),
      y = py(m.y);
    if (x < 0 || y < 0 || x > canvas.width || y > canvas.height) continue;
    // The run's next place: bigger, green, and filled a little, so it is seen at a glance.
    const s = m.goal ? size * 1.6 : size;
    ctx.lineWidth = Math.max(2, Math.round(s / (m.goal ? 4 : 5)));
    ctx.strokeStyle = "#0b0d12";
    ctx.strokeRect(x - s / 2 - 1, y - s / 2 - 1, s + 2, s + 2);
    if (m.goal) {
      ctx.fillStyle = "rgba(75, 227, 107, 0.35)";
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
    }
    ctx.strokeStyle = m.goal ? "#4be36b" : m.kind === "door" ? "#f2d16b" : "#6bc7f2";
    ctx.strokeRect(x - s / 2, y - s / 2, s, s);
  }
  if (labelPx > 0) {
    const surface = canvas.closest<HTMLElement>(".pp-surface");
    const themed = !!surface?.dataset.gsScale;
    const css = themed ? getComputedStyle(canvas) : null;
    const gsFont = css?.getPropertyValue("--gs-font").trim();
    const gsSmall = Number.parseFloat(css?.getPropertyValue("--gs-small") ?? "");
    const h = themed && gsSmall > 0 ? Math.round(gsSmall * ratio) : Math.round(labelPx * ratio);
    ctx.font =
      themed && gsFont && gsFont !== "inherit" ? `${h}px ${gsFont}, monospace` : `600 ${h}px system-ui, "Segoe UI", Roboto, sans-serif`;
    ctx.textBaseline = "middle";
    const placed = labelPlan(
      v.marks,
      (m) => ({ x: px(m.x), y: py(m.y) }),
      (t) => ctx.measureText(t).width,
      size,
      h * 1.2,
      canvas.width,
      canvas.height,
      v.party.map((p) => ({ x: px(p.x), y: py(p.y) })),
    );
    ctx.lineJoin = "round";
    for (const l of placed) {
      ctx.lineWidth = Math.max(3, h / 4);
      ctx.strokeStyle = "#0b0d12";
      ctx.strokeText(l.text, l.x, l.y);
      ctx.fillStyle = l.goal ? "#4be36b" : "#f2d16b";
      ctx.fillText(l.text, l.x, l.y);
    }
  }
  // The player character last, so that it is on top.
  for (let n = v.party.length - 1; n >= 0; n--) {
    const p = v.party[n];
    const x = px(p.x),
      y = py(p.y);
    const r = Math.max(markMin * 0.6, 10 * k) * (n === 0 ? 1 : 0.75);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = n === 0 ? "#ffffff" : "#b8c0cf";
    ctx.fill();
    ctx.lineWidth = Math.max(2, r / 3);
    ctx.strokeStyle = "#d23a3a";
    ctx.stroke();
  }
  return mapTitle(v);
}
