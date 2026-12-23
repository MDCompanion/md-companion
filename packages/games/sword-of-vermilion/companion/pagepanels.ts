// Sword of Vermilion's panels: on the second screen, over the game (the Map button), and beside the
// game on the PC. Map: streets, floors, overworld and cave rooms, only what the hero has seen or
// the game revealed, with + / - / Centre, drag, pinch and wheel (shared/mapzoom.ts). Party: level,
// HP, MP, the five stats, kims, experience, kit, items and spells. Browser only.

import { OWN_DRAG_ATTR } from "../../../companion-kit/src/pagepanels.ts";
import type { PagePanel, PagePanels, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { attachZoom } from "../../shared/mapzoom.ts";
import { snapToParty, type SnapToParty } from "../../shared/snaptoparty.ts";
import type { MapZoom, PlanOf, ZoomPlan } from "../../shared/mapzoom.ts";
import { openCompanion } from "../companion.ts";
import type { MapView, PartyView, SovViews } from "../panels.ts";
import { SOV_LOOK as look } from "./panelstyle.ts";
import { el } from "../../shared/dom.ts";

const STYLE = `
  .sov { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); width: 100%; height: 100%; overflow: hidden; font-size: calc(var(--mm) * 4.2); line-height: calc(var(--mm) * 5.4); color: #dfe4ec; }
  .sov > * { flex: none; }
  .sov .title { line-height: 1.25; font-weight: 650; color: #f2d488; font-size: calc(var(--mm) * 4.8); }
  .sov .sub { color: #9aa3b5; font-size: calc(var(--mm) * 3.6); line-height: calc(var(--mm) * 4.6); }
  .sov canvas { display: block; flex: 1 1 auto; min-height: 0; width: 100%; background: #0b0d12; image-rendering: pixelated; touch-action: none; }
  .pp-surface:has(.sov) .pp-title { line-height: 1.3; }
  .sov .bar { display: flex; flex-wrap: wrap; align-items: center; gap: calc(var(--mm) * 1.5); }
  .sov button { min-height: calc(var(--mm) * 12); min-width: calc(var(--mm) * 12); border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; padding: 0 calc(var(--mm) * 2); cursor: pointer; }
  .sov.party { overflow: auto; container-type: inline-size; }
  .sov .columns { display: grid; grid-template-columns: 13fr 7fr; gap: calc(var(--mm) * 3); align-items: start; }
  .sov .columns > * { min-width: 0; overflow-wrap: anywhere; }
  @container (max-width: 27em) { .sov .columns { grid-template-columns: 1fr; } }
  @container (max-width: 27em) {
    .sov.party .columns > .inventory { display: grid; grid-template-columns: auto 1fr; column-gap: calc(var(--mm) * 2); }
    .sov.party .inventory h4 { margin: 0; }
  }
  @container (max-width: 11em) { .sov.party .columns .rows, .sov.party .columns > .inventory { grid-template-columns: 1fr; } }
  .sov .bar .snap-party { min-height: calc(var(--mm) * 12); }
  .sov .rows { display: grid; grid-template-columns: auto 1fr; column-gap: calc(var(--mm) * 3); font-variant-numeric: tabular-nums; }
  .sov .rows span { color: #9aa3b5; white-space: nowrap; }
  .sov .rows b { font-weight: 600; min-width: 0; overflow-wrap: anywhere; }
  .sov .rows b.bad { color: #e08a8a; }
  .sov h4 { margin: calc(var(--mm) * 1) 0 0; font-size: calc(var(--mm) * 3.8); color: #9aa3b5; font-weight: 650; }
  .sov.journey { font-size: calc(var(--mm) * 3.7); font-variant-numeric: tabular-nums; }
  .sov.journey canvas { flex: none; width: 100%; aspect-ratio: 1; }
  .sov .track { height: calc(var(--mm) * 1.6); background: #292e38; }
  .sov .track > div { height: 100%; }
  .sov .list { color: #dfe4ec; }
`;

/** Colour of each square kind (world.ts GROUND_LETTER); unknown squares stay the canvas's own. */
export const SQUARE_COLOUR: Record<string, string> = {
  ".": "#8a7550",
  T: "#2f6b34",
  "^": "#6e6e78",
  "#": "#3d3d46",
  H: "#a0522d",
  c: "#e0a030",
  "@": "#f2d488",
  X: "#8fc8ff",
  o: "#4f5866",
  D: "#7ee8aa",
  L: "#d09368",
};

/** Close enough on the overworld to tell squares apart: what the map opens at there. */
export const OVERWORLD_CELL = 8;

/** The window for a zoom: null is the whole map; a closer look is centred on `centre`, or on the hero. Pure. */
export function mapPlan(view: MapView, width: number, height: number, zoom: MapZoom | null): ZoomPlan {
  const fit = Math.max(1, Math.floor(Math.min(width / Math.max(1, view.width), height / Math.max(1, view.height))));
  const middle = { x: view.width / 2, y: view.height / 2 };
  if (!zoom || zoom.cell <= fit) return { cell: fit, centre: middle, zoomed: false };
  const want = zoom.centre ?? (view.hero ? { x: view.hero.x + 0.5, y: view.hero.y + 0.5 } : middle);
  const keep = (v: number, side: number, room: number) => {
    const half = room / zoom.cell / 2;
    return side <= half * 2 ? side / 2 : Math.min(side - half, Math.max(half, v));
  };
  return { cell: zoom.cell, centre: { x: keep(want.x, view.width, width), y: keep(want.y, view.height, height) }, zoomed: true };
}

function drawMap(canvas: HTMLCanvasElement, view: MapView, plan: ZoomPlan): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.fillStyle = "#0b0d12";
  ctx.fillRect(0, 0, width, height);
  const cell = plan.cell;
  const left = width / 2 - plan.centre.x * cell;
  const top = height / 2 - plan.centre.y * cell;
  const c0 = Math.max(0, Math.floor(-left / cell));
  const c1 = Math.min(view.width, Math.ceil((width - left) / cell));
  const r0 = Math.max(0, Math.floor(-top / cell));
  const r1 = Math.min(view.height, Math.ceil((height - top) / cell));
  for (let r = r0; r < r1; r++) {
    const row = view.rows[r] ?? "";
    for (let c = c0; c < c1; c++) {
      const colour = SQUARE_COLOUR[row[c]];
      if (!colour) continue;
      ctx.fillStyle = colour;
      ctx.fillRect(Math.floor(left + c * cell), Math.floor(top + r * cell), Math.ceil(cell), Math.ceil(cell));
    }
  }
  if (!view.local && view.place !== "cave" && cell >= 4) {
    // Sector edges, as the game's own area map shows one sector at a time.
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1;
    for (let c = Math.ceil(c0 / 16) * 16; c <= c1; c += 16) ctx.strokeRect(Math.floor(left + c * cell) + 0.5, 0, 0, height);
    for (let r = Math.ceil(r0 / 16) * 16; r <= r1; r += 16) ctx.strokeRect(0, Math.floor(top + r * cell) + 0.5, width, 0);
  }
  if (!view.hero) return;
  const s = Math.max(cell, 6);
  const x = left + (view.hero.x + 0.5) * cell;
  const y = top + (view.hero.y + 0.5) * cell;
  const turn = { north: 0, east: Math.PI / 2, south: Math.PI, west: -Math.PI / 2 }[view.hero.facing];
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.6);
  ctx.lineTo(s * 0.45, s * 0.45);
  ctx.lineTo(-s * 0.45, s * 0.45);
  ctx.closePath();
  ctx.fillStyle = "#ff5a4a";
  ctx.strokeStyle = "#000";
  ctx.lineWidth = Math.max(1, s / 8);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** The line over the map (the tab names the place). Pure. */
export function mapLine(view: MapView): string {
  const facing = view.hero ? `, facing ${view.hero.facing}` : "";
  const seen = `${view.seen} ${view.seen === 1 ? "square" : "squares"} seen`;
  if (view.local) return `Green entrance · Copper closed · Blue exit${facing}`;
  if (view.place === "cave") return `${seen}${view.revealed ? ", room revealed" : ""}${facing}`;
  const at =
    view.place === "town" ? "In a town (shown at its gate)" : view.sector ? `Sector ${view.sector.x}, ${view.sector.y}${facing}` : "";
  return `${at} · ${seen} · ${view.revealed} of 128 sectors revealed`;
}

interface MapBox {
  snap: SnapToParty;
  box: HTMLElement;
  canvas: HTMLCanvasElement;
  view: MapView;
  zoom: MapZoom | null;
  /** Which map the zoom belongs to: a new map opens again at its own start. */
  key: string;
}

const boxes = new WeakMap<HTMLElement, MapBox>();

function render(s: MapBox): void {
  const rect = s.canvas.getBoundingClientRect();
  const width = Math.max(64, Math.floor(rect.width));
  const height = Math.max(64, Math.floor(rect.height));
  if (s.canvas.width !== width) s.canvas.width = width;
  if (s.canvas.height !== height) s.canvas.height = height;
  if (!s.view.on) s.canvas.getContext("2d")?.clearRect(0, 0, width, height);
  else drawMap(s.canvas, s.view, mapPlan(s.view, width, height, s.zoom));
}

const mapPanel: PagePanel<SovViews> = {
  id: "map",
  title: "Map",
  tabLabel: (views) =>
    !views.map.on ? null : (views.map.local ?? (views.map.place === "cave" ? `Cave room ${views.map.room}` : "Overworld")),
  ownDrags: true,
  draw(root, views, size: PanelSize) {
    let s = boxes.get(root);
    if (!s || !root.contains(s.box)) {
      const box = el("div", "sov map");
      const canvas = el("canvas");
      canvas.setAttribute(OWN_DRAG_ATTR, "");
      const bar = el("div", "bar");
      const minus = el("button", "", "−");
      const plus = el("button", "", "+");
      const centre = el("button", "", "Centre");
      for (const b of [minus, plus, centre]) b.type = "button";
      const snap = snapToParty("sword-of-vermilion");
      bar.append(minus, plus, centre, snap.el);
      box.append(el("div", "sub"), canvas, bar);
      root.replaceChildren(box);
      const made: MapBox = { snap, box, canvas, view: views.map, zoom: null, key: "" };
      s = made;
      boxes.set(root, made);
      const plan = (): PlanOf | null => (made.view.on ? (z) => mapPlan(made.view, made.canvas.width, made.canvas.height, z) : null);
      const zoomBy = attachZoom(canvas, {
        plan,
        get: () => made.zoom,
        set: (z) => (made.zoom = z),
        render: () => render(made),
        snap: () => snap.on(),
      });
      minus.addEventListener("click", () => zoomBy(false));
      plus.addEventListener("click", () => zoomBy(true));
      centre.addEventListener("click", () => {
        made.zoom = made.zoom ? { cell: made.zoom.cell, centre: null } : null;
        render(made);
      });
    }
    const v = views.map;
    s.view = v;
    const key = v.local ?? (v.place === "cave" ? `cave ${v.room}` : "overworld");
    if (key !== s.key) {
      s.key = key;
      s.zoom = v.local || v.place === "cave" ? null : { cell: OVERWORLD_CELL, centre: null };
    }
    if (drewAlready(s.box, [v, s.zoom], size)) return;
    const sub = s.box.querySelector<HTMLElement>(".sub")!;
    sub.textContent = v.on ? mapLine(v) : "Start a game to see this.";
    render(s);
  },
};

/** The party panel's rows: label, value, and "bad" when it needs care. Pure. */
export function partyRows(p: PartyView): [string, string, string?][] {
  return [
    ["Level", `${p.level}`],
    ["HP", `${p.hp} / ${p.maxHp}`, p.hp * 4 <= p.maxHp ? "bad" : undefined],
    ["MP", `${p.mp} / ${p.maxMp}`],
    ["Kims", p.kims.toLocaleString("en")],
    ["Exp / next", `${p.exp.toLocaleString("en")} / ${p.next.toLocaleString("en")}`],
    ["STR / AC", `${p.str} / ${p.ac}`],
    ["INT/DEX/LUK", `${p.int}/${p.dex}/${p.luk}`],
    ...(p.poisoned ? ([["Poisoned", "yes", "bad"]] as [string, string, string][]) : []),
    ["Sword", p.sword ?? "none"],
    ["Shield", p.shield ?? "none"],
    ["Armour", p.armour ?? "none"],
    ["Readied", p.readied ?? "none"],
  ];
}

const partyPanel: PagePanel<SovViews> = {
  id: "party",
  title: "Party",
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".sov.party");
    if (!box) {
      box = el("div", "sov party");
      root.replaceChildren(box);
    }
    if (drewAlready(box, [views.party, views.travel], size)) return;
    const p = views.party;
    if (!p.on) {
      box.replaceChildren(el("div", "title", "Party"), el("div", "sub", "Start a game to see this."));
      return;
    }
    const rows = el("div", "rows");
    for (const [label, value, bad] of partyRows(p)) rows.append(el("span", "", label), el("b", bad ?? "", value));
    const list = (title: string, names: string[]) => [el("h4", "", title), el("div", "list", names.length ? names.join(", ") : "none")];
    const kit = p.equipment.map((e) => e.name + (e.worn ? " (worn)" : "") + (e.cursed ? " (cursed)" : ""));
    const columns = el("div", "columns");
    const inventory = el("div", "inventory");
    inventory.append(...list("Items", p.items), ...list("Spells", p.spells), ...list("Equipment", kit));
    columns.append(rows, inventory);
    box.replaceChildren(el("div", "title", "Party"), ...(views.travel.hint ? [el("div", "sub", views.travel.hint)] : []), columns);
  },
};

/** Also used on the narrowest bar (120 CSS pixels). Keep the two gauges
 * first and add the inset map only if a square still fits. */
export function dashboard(views: SovViews, size: PanelSize) {
  const p = views.party;
  if (!p.on || !views.travel.place) return null;
  const gauge = (title: string, n: number, max: number) => ({
    text: `${title}  ${n} / ${max}`,
    percent: max ? Math.min(100, (100 * n) / max) : 0,
  });
  const units = size.height / size.mm;
  return {
    name: views.travel.place,
    hp: gauge("HP", p.hp, p.maxHp),
    danger: p.hp * 4 <= p.maxHp,
    mp: gauge("MP", p.mp, p.maxMp),
    level: `Level ${p.level}`,
    kims: `${p.kims.toLocaleString("en")} kims`,
    next: p.next > p.exp ? `${(p.next - p.exp).toLocaleString("en")} XP to go` : "",
    hint: units >= 79 ? views.travel.hint : "",
    inset: views.map.on && views.travel.place !== "Battle" && size.height >= size.width + 82 * size.mm,
  };
}

const margin: PagePanel<SovViews> = {
  id: "journey",
  title: "Journey",
  draw(root, views, size) {
    const d = dashboard(views, size);
    if (!d) {
      root.replaceChildren();
      return;
    }
    let box = root.querySelector<HTMLElement>(".sov.journey");
    if (!box) {
      box = el("div", "sov journey");
      root.replaceChildren(box);
    }
    if (drewAlready(box, [d, d.inset && views.map], size)) return;
    const meter = (g: typeof d.hp, colour: string) => {
      const track = el("div", "track");
      const fill = el("div");
      fill.style.width = g.percent + "%";
      fill.style.background = colour;
      track.append(fill);
      return [el("b", "", g.text), track];
    };
    box.replaceChildren(
      el("div", "title", d.name),
      ...meter(d.hp, d.danger ? "#ff7261" : "#76d59c"),
      ...meter(d.mp, "#84b6ff"),
      el("div", "", d.level),
      el("div", "", d.next),
      el("div", "", d.kims),
    );
    if (d.inset) {
      const canvas = el("canvas");
      canvas.width = canvas.height = Math.floor(size.width);
      box.append(canvas);
      const zoom = views.map.local || views.map.place === "cave" ? null : { cell: Math.max(4, Math.floor(size.width / 21)), centre: null };
      drawMap(canvas, views.map, mapPlan(views.map, size.width, size.width, zoom));
    }
    if (d.hint) box.append(el("div", "sub", d.hint));
  },
};

export const pagePanels: PagePanels<SovViews> = {
  oneScreenTabs: {},
  margin,
  open: openCompanion,
  style: STYLE + look.css,
  panels: [mapPanel, partyPanel].map((panel) => look.wrap(panel)),
  displaySettings: [look.display],
  dress: (panel) => look.wrap(panel),
  follow: (views) => (views.travel.place === "Battle" ? "party" : views.travel.place && views.map.on ? "map" : null),
  quick: { label: "Map", panel: "map", key: "n" },
};
