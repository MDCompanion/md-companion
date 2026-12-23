// Herzog Zwei's panels: the whole battlefield and the battle's figures, for the bottom screen while
// the battle is on the top one (or over the game, or beside it).
//
// Map: the whole battlefield in the game's own art (artmap.ts, built by the shared builder as
// Dune's is), with every base in its owner's colour (an HQ larger), every unit as a dot, both mechs
// ringed, and a thin white box for the part the console shows. Dune's layout: the map on the left
// as large as the height allows, a column on the right with "Whole map", the key and a note; in a
// much taller panel they go under the map. It pinches, drags and wheels (shared/artmappanel.ts),
// follows the player's mech, and holds a dragged view a few seconds. A tap flies the jet there by
// the pad (touch.ts); "Lift" or "Drop" first makes the next tap lift the own unit there or put down
// the carried one. The Buy panel (buypanel.ts) orders units through the game's own menu.
//
// Status: both sides' armour, energy, ammo, money, HQ, bases, units and what each HQ is building,
// and the unit the player's jet carries. Text of 4 layout units, as Dune's Status panel.

import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../../shared/artmappanel.ts";
import type { ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { HzPanelObserver } from "../artmap.ts";
import type { HzPageViews } from "../artmap.ts";
import type { Errand } from "../touch.ts";
import { onTap } from "../../dune/companion/pagepanels.ts";
import { BUY_STYLE, buyPanel } from "./buypanel.ts";
import { HZ_PANEL_STYLE } from "./panelstyle.ts";
import { MAX, SQUARE_PIXELS, VIEW } from "../panels.ts";
import type { SideView } from "../panels.ts";

/** Neutral, player 1 (blue), player 2 (red): Dune's map colours for yours and others'. */
export const SIDE_COLOURS = ["#c8c8c8", "#4fc3ff", "#ff4040"] as const;

const STYLE = `
  .hz { display: flex; gap: calc(var(--mm) * 3); width: 100%; height: 100%; }
  .hz .box { flex: none; position: relative; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .hz canvas { flex: none; display: block; background: #0b0d12; image-rendering: pixelated; }
  .hz .side { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--mm); }
  .hz button { min-height: calc(var(--mm) * 10); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; font-size: calc(var(--mm) * 4); padding: 0 calc(var(--mm) * 1); cursor: pointer; }
  .hz .key { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.6); font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #c5cad6; }
  .hz .key span { display: flex; align-items: center; gap: calc(var(--mm) * 1.5); white-space: nowrap; overflow: hidden; }
  .hz .key i { flex: none; display: inline-block; width: calc(var(--mm) * 3.2); height: calc(var(--mm) * 3.2); box-sizing: border-box; }
  .hz .note { flex: 1; min-height: 0; overflow: hidden; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #9aa3b5; }
  .hz [hidden] { display: none !important; }
  .hz .modes { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 1); }
  .hz .modes button { flex: 1 0 auto; padding-inline: max(var(--mm), var(--gs-button-fw, 0px)); }
  .hz .modes button.lit { border-color: #ffd36b; }
  .hz.tall { flex-direction: column; }
  .hz.tall .side { flex-direction: row; flex-wrap: wrap; align-content: flex-start; }
  .hz.tall .note, .hz.tall .key { flex-basis: 100%; }
  .hz-status { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: 1.3; color: #e8ebf2; }
  .hz-status table { border-collapse: collapse; width: 100%; }
  .hz-status th, .hz-status td { padding: calc(var(--mm) * 0.8) calc(var(--mm) * 1.5); text-align: right; white-space: nowrap; }
  .hz-status th:first-child, .hz-status td:first-child { text-align: left; color: #9aa3b5; }
  .hz-status th.you { color: ${SIDE_COLOURS[1]}; }
  .hz-status th.cpu { color: ${SIDE_COLOURS[2]}; }
  .hz-status .low { color: #ffb38a; }
  .hz-status .note { color: #9aa3b5; }
`;

/** The right-hand column, in layout units; in a much taller panel the same height goes under the map. */
const SIDE_MM = 30;
/** After a drag, pinch or wheel the map holds its view this long, then follows the mech again. */
export const HOLD_MS = 5000;
/** A bar under this share of its maximum is shown in orange. */
export const LOW = 0.25;

export interface StatusRow {
  label: string;
  cells: [string, string];
  low: [boolean, boolean];
}

export interface StatusLayout {
  rows: StatusRow[];
  notes: string[];
}

function building(s: SideView): string {
  if (!s.building) return "Nothing";
  if (s.production === "ready") return `${s.building.type} ready`;
  if (s.production === "short") return `${s.building.type}: short of money`;
  return s.building.type;
}

/** The Status panel's rows: plain data, tested in Node. */
export function statusLayout(view: HzPageViews): StatusLayout {
  if (!view.on || !view.sides) return { rows: [], notes: ["Shown during a battle."] };
  const [a, b] = view.sides;
  const bar = (label: string, get: (s: SideView) => number, max: number): StatusRow => ({
    label,
    cells: [`${get(a)} / ${max}`, `${get(b)} / ${max}`],
    low: [get(a) < max * LOW, get(b) < max * LOW],
  });
  const plain = (label: string, get: (s: SideView) => string): StatusRow => ({ label, cells: [get(a), get(b)], low: [false, false] });
  const rows = [
    plain("Mech", (s) => (s.destroyed ? "Destroyed" : s.form === "robot" ? "Robot" : "Jet")),
    bar("Armour", (s) => s.armour, MAX.armour),
    bar("Energy", (s) => s.fuel, MAX.fuel),
    bar("Ammo", (s) => s.ammo, MAX.ammo),
    plain("Money", (s) => `${s.money}G`),
    bar("HQ", (s) => s.hq, MAX.hq),
    plain("Bases", (s) => String(s.bases)),
    plain("Units", (s) => String(s.units)),
    plain("Building", building),
  ];
  const notes = [view.carried ? `Carrying: ${view.carried.type} (${view.carried.order})` : "Carrying nothing."];
  if (view.demo) notes.unshift("The attract demo: Start ends it.");
  return { rows, notes };
}

const statusPanel: PagePanel<HzPageViews> = {
  id: "status",
  title: "Status",
  draw(root: HTMLElement, view: HzPageViews, _size: PanelSize) {
    const layout = statusLayout(view);
    const key = JSON.stringify(layout);
    if (root.dataset.layout === key && root.firstChild) return;
    root.dataset.layout = key;
    const box = el("div", "hz-status");
    if (layout.rows.length) {
      const table = el("table");
      const head = el("tr");
      head.append(el("th"), el("th", "you", "You"), el("th", "cpu", "Other side"));
      table.append(head);
      for (const r of layout.rows) {
        const tr = el("tr");
        tr.append(el("td", "", r.label), el("td", r.low[0] ? "low" : "", r.cells[0]), el("td", r.low[1] ? "low" : "", r.cells[1]));
        table.append(tr);
      }
      box.append(table);
    }
    for (const n of layout.notes) box.append(el("div", "note", n));
    root.replaceChildren(box);
  },
};

interface MapState {
  box: HTMLElement;
  artBox: HTMLElement;
  canvas: HTMLCanvasElement;
  art: ArtMapCanvas;
  wholeBtn: HTMLButtonElement;
  modes: HTMLElement;
  /** What the next tap on the map does; Lift and Drop go back to Fly once sent. */
  mode: Errand;
  key: HTMLElement;
  note: HTMLElement;
  view: HzPageViews | null;
  size: PanelSize | null;
  tools: PanelTools | undefined;
  loadingKey: string;
}

const states = new WeakMap<HTMLElement, MapState>();
/** The decoded picture (one battlefield at a time). */
let decoded: { key: string; canvas: HTMLCanvasElement } | null = null;
/** Bumped by "Whole map": the canvas starts again at the whole battlefield. */
let whole = 0;

function pictureCanvas(bytes: Uint8Array, key: string): HTMLCanvasElement | null {
  const c = artMapCanvas(bytes);
  if (c) decoded = { key, canvas: c };
  return c;
}

/** The view's picture, from memory (the game page) or the store (a panel page); the last one while a new one loads. */
function pictureFor(s: MapState): HTMLCanvasElement | null {
  const art = s.view?.art;
  if (!art?.on) return null;
  if (decoded?.key === art.key) return decoded.canvas;
  const inMemory = recallArtPicture(art.key);
  if (inMemory) return pictureCanvas(inMemory, art.key);
  const store = s.tools?.store;
  if (!store || !art.storeReady || s.loadingKey === art.key) return null;
  const key = art.key;
  s.loadingKey = key;
  void store
    .get(art.storeKey)
    .then((bytes) => {
      if (s.loadingKey === key) s.loadingKey = "";
      if (bytes && pictureCanvas(bytes, key)) s.tools?.redraw();
    })
    .catch(() => {
      if (s.loadingKey === key) s.loadingKey = "";
    });
  return null;
}

/** Bases, units, both mechs and the console's view, sized in layout units until zoomed in past that. */
export function drawMarks(o: ArtOverlayContext, view: HzPageViews, mm: number): void {
  const { ctx, dpr, scale } = o;
  const square = SQUARE_PIXELS * scale * dpr;
  const size = (least: number, share: number) => Math.round(Math.max(least * mm * dpr, square * share));
  const at = (x: number, y: number) => {
    const p = o.toCanvas(x, y);
    return [Math.round(p.x), Math.round(p.y)] as const;
  };
  const edge = Math.max(1, Math.round(0.3 * mm * dpr));
  for (const p of view.posts) {
    const n = size(p.hq ? 3.2 : 2.2, p.hq ? 1.2 : 0.8);
    const [x, y] = at(p.x, p.y);
    ctx.fillStyle = "#000000";
    ctx.fillRect(x - n / 2 - edge, y - n / 2 - edge, n + edge * 2, n + edge * 2);
    ctx.fillStyle = SIDE_COLOURS[p.owner];
    ctx.fillRect(x - n / 2, y - n / 2, n, n);
  }
  const dot = size(1.1, 0.35);
  for (const u of view.units) {
    if (u.carried) continue;
    const [x, y] = at(u.x, u.y);
    ctx.fillStyle = SIDE_COLOURS[u.side];
    ctx.beginPath();
    ctx.arc(x, y, dot / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  const ring = size(2.4, 0.7);
  view.sides?.forEach((s, i) => {
    if (s.destroyed) return;
    const [x, y] = at(s.x, s.y);
    ctx.lineWidth = edge * 2;
    ctx.strokeStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(x, y, ring / 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = SIDE_COLOURS[i + 1];
    ctx.fill();
  });
  if (view.camera) {
    const [x0, y0] = at(view.camera.x, view.camera.y);
    const [x1, y1] = at(view.camera.x + VIEW.width, view.camera.y + VIEW.height);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(1, 0.25 * mm) * dpr;
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  }
}

function makeState(root: HTMLElement): MapState {
  const box = el("div", "hz");
  const artBox = el("div", "box");
  const canvas = el("canvas");
  artBox.append(canvas);
  const side = el("div", "side");
  const wholeBtn = el("button", "whole", "Whole map");
  wholeBtn.type = "button";
  const modes = el("div", "modes");
  const key = el("div", "key");
  const rows: [string, string, boolean][] = [
    ["Yours", SIDE_COLOURS[1], false],
    ["Other side", SIDE_COLOURS[2], false],
    ["Free base", SIDE_COLOURS[0], false],
    ["Top screen", "", true],
  ];
  for (const [label, colour, frame] of rows) {
    const row = el("span");
    const swatch = el("i");
    if (frame) swatch.style.border = "2px solid #ffffff";
    else swatch.style.background = colour;
    row.append(swatch, label);
    key.append(row);
  }
  const note = el("div", "note");
  side.append(wholeBtn, modes, key, note);
  box.append(artBox, side);
  root.replaceChildren(box);
  const s: MapState = {
    box,
    artBox,
    canvas,
    art: new ArtMapCanvas(canvas, "fit"),
    wholeBtn,
    modes,
    mode: "fly",
    key,
    note,
    view: null,
    size: null,
    tools: undefined,
    loadingKey: "",
  };
  wholeBtn.addEventListener("click", () => {
    whole++;
    paint(s);
  });
  for (const [mode, label] of [
    ["fly", "Fly"],
    ["lift", "Lift"],
    ["drop", "Drop"],
  ] as const) {
    const b = el("button", "", label);
    b.type = "button";
    b.dataset.mode = mode;
    b.addEventListener("click", () => {
      s.mode = s.mode === mode ? "fly" : mode;
      paint(s);
    });
    modes.append(b);
  }
  // A tap on the art: the place under it, from the canvas's own view (ArtMapCanvas.paint sets these).
  onTap(
    canvas,
    () => s.size?.mm ?? 4,
    (x, y) => {
      const scale = Number(canvas.dataset.scale),
        cx = Number(canvas.dataset.cx),
        cy = Number(canvas.dataset.cy);
      if (!(scale > 0) || !s.tools) return;
      const vw = parseFloat(canvas.style.width) || canvas.clientWidth,
        vh = parseFloat(canvas.style.height) || canvas.clientHeight;
      s.tools.act({ errand: s.mode, x: Math.round((x - vw / 2) / scale + cx), y: Math.round((y - vh / 2) / scale + cy) });
      s.mode = "fly";
      paint(s);
    },
  );
  states.set(root, s);
  return s;
}

function paint(s: MapState): void {
  const view = s.view,
    size = s.size;
  if (!view || !size) return;
  const picture = view.on ? pictureFor(s) : null;
  const tall = size.height > size.width * 1.2;
  s.box.classList.toggle("tall", tall);
  const room = tall
    ? { width: size.width, height: Math.max(1, size.height - (SIDE_MM + 3) * size.mm) }
    : { width: Math.max(1, size.width - (SIDE_MM + 3) * size.mm), height: size.height };
  s.artBox.hidden = !picture;
  s.wholeBtn.hidden = s.key.hidden = s.modes.hidden = !picture;
  for (const b of s.modes.children) (b as HTMLElement).classList.toggle("lit", (b as HTMLElement).dataset.mode === s.mode);
  s.note.textContent = !view.on
    ? "Shown during a battle."
    : !picture
      ? "Drawing the battlefield..."
      : s.mode !== "fly"
        ? s.mode === "lift"
          ? "Tap one of your units (blue dot) to lift it."
          : "Tap open ground to put the carried unit down."
        : view.touch.note || "Tap to fly there. Blue rings: your mech; red: the other. Squares are bases, dots units.";
  if (!picture) return;
  const side = Math.floor(Math.min(room.width, room.height));
  s.artBox.style.width = `${side}px`;
  s.artBox.style.height = `${side}px`;
  const me = view.sides?.[0];
  const mm = size.mm;
  s.art.update({
    areaKey: `${view.art.key}:${whole}`,
    picture,
    viewW: side,
    viewH: side,
    target: me && !me.destroyed ? { x: me.x, y: me.y } : null,
    holdMs: HOLD_MS,
    overlay: (o) => drawMarks(o, view, mm),
  });
}

const mapPanel: PagePanel<HzPageViews> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, view, size, tools) {
    const s = states.get(root) ?? makeState(root);
    if (!root.contains(s.box)) root.replaceChildren(s.box);
    s.view = view;
    s.size = size;
    s.tools = tools;
    paint(s);
  },
};

const look = HZ_PANEL_STYLE;

export const pagePanels: PagePanels<HzPageViews> = {
  oneScreenTabs: {},
  observe: async (context) => new HzPanelObserver(context.store, context.rom),
  style: STYLE + BUY_STYLE + look.css,
  panels: [mapPanel, buyPanel, statusPanel].map((p) => look.wrap(p)),
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
};
