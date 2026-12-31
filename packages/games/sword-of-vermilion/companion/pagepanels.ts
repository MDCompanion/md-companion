// Sword of Vermilion's panels: on the second screen, over the game (the Map button), and beside the
// game on the PC. Map: streets, floors, overworld and cave rooms, only what the hero has seen or
// the game revealed, with + / - / Centre, drag, pinch and wheel (shared/mapzoom.ts). Party: level,
// HP, MP, the five stats, kims, experience, kit, items and spells. Goals: the story's next step, how at
// a tap. Fight: the foes' strength against yours. Towns: which lies where. Compare (../compare.ts) comes
// forward by itself at a counter, in the menus, at a thing found and at a level gained. Browser only.

import { caveName } from "../atlas.ts";
import { OWN_DRAG_ATTR } from "../../../companion-kit/src/pagepanels.ts";
import type { PagePanel, PagePanels, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { comparePanel } from "../../shared/comparetable.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { attachZoom } from "../../shared/mapzoom.ts";
import { snapToParty, type SnapToParty } from "../../shared/snaptoparty.ts";
import type { MapZoom, PlanOf, ZoomPlan } from "../../shared/mapzoom.ts";
import { openCompanion } from "../companion.ts";
import type { SovCompare } from "../compare.ts";
import { QUIET, unpackLand, type Guide, type MapView, type PartyView, type SovViews } from "../panels.ts";
import { drawFight, drawGoals, drawLand, drawMark, drawSigns, GOLD, penFor, placer, SIGN_COLOUR, type Pen } from "./pages.ts";
import { compareHelper } from "./helper.ts";
import { SOV_LOOK as look } from "./panelstyle.ts";
import { el } from "../../shared/dom.ts";

const STYLE = `
  .sov { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); width: 100%; height: 100%; overflow: hidden; font-size: calc(var(--mm) * 4.2); line-height: calc(var(--mm) * 5.4); color: #dfe4ec; }
  .sov > * { flex: none; }
  .sov .title { line-height: 1.25; font-weight: 650; color: #f2d488; font-size: calc(var(--mm) * 4.8); }
  .sov .sub { color: #dfe4ec; }
  .sov canvas { display: block; flex: 1 1 0; min-height: 0; width: 100%; background: #000; image-rendering: pixelated; touch-action: none; }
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
  .sov button[aria-pressed="true"] { border-color: #f2d488; }
  .sov.page { gap: calc(var(--mm) * 1.2); }
  .sov.page canvas { background: none; touch-action: auto; }
  .sov .bar .snap-party { min-height: calc(var(--mm) * 12); }
  .sov .rows { display: grid; grid-template-columns: auto 1fr; column-gap: calc(var(--mm) * 3); font-variant-numeric: tabular-nums; }
  .sov .rows span { color: #dfe4ec; white-space: nowrap; }
  .sov .rows b { font-weight: 600; min-width: 0; overflow-wrap: anywhere; }
  .sov .rows b.bad { color: #e08a8a; }
  .sov h4 { margin: calc(var(--mm) * 1) 0 0; font-size: inherit; color: #f2d488; font-weight: 650; }
  .sov.journey { font-size: calc(var(--mm) * 3.7); font-variant-numeric: tabular-nums; }
  .sov.journey canvas { flex: none; width: 100%; aspect-ratio: 1; }
  .sov .track { height: calc(var(--mm) * 1.6); background: #292e38; }
  .sov .track > div { height: 100%; }
  .sov .list { color: #dfe4ec; }
`;

/** Colour of each square kind (world.ts GROUND_LETTER); unknown squares stay the canvas's own. */
export const SQUARE_COLOUR: Record<string, string> = {
  ".": "#a89066",
  T: "#2f7a38",
  "^": "#7d7d8c",
  "#": "#5b5f7a",
  H: "#a0522d",
  c: SIGN_COLOUR.stairs,
  "@": "#f2d488",
  X: SIGN_COLOUR.out,
  o: SIGN_COLOUR.door,
  D: "#7ee8aa",
  L: "#d09368",
};
/** Land not seen yet: near black, with the frame round it showing how far the map goes. */
const UNSEEN = "#0a0b12";

/** Close enough on the overworld to tell squares apart: what the map opens at there. */
export const OVERWORLD_CELL = 20;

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

/** The road from so far off that marks and names must be fewer. */
const wholeLand = (view: MapView, plan: ZoomPlan) => !view.local && view.place !== "cave" && plan.cell < 10;

function drawMap(canvas: HTMLCanvasElement, view: MapView, plan: ZoomPlan, pen: Pen | null = null, width = canvas.width): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { height } = canvas;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, width, height);
  const cell = plan.cell;
  const left = width / 2 - plan.centre.x * cell;
  const top = height / 2 - plan.centre.y * cell;
  ctx.fillStyle = UNSEEN;
  ctx.fillRect(left, top, view.width * cell, view.height * cell);
  if (!plan.zoomed) {
    ctx.strokeStyle = "#5b5f7a";
    ctx.lineWidth = 2;
    ctx.strokeRect(left - 1, top - 1, view.width * cell + 2, view.height * cell + 2);
  }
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
  if (pen && wholeLand(view, plan)) {
    // Too small for numbers: a dot for each chest, and the towns.
    const dot = Math.round(pen.body * 0.3);
    for (const sign of view.signs ?? []) {
      const [x, y] = [left + (sign.x + 0.5) * cell - dot / 2, top + (sign.y + 0.5) * cell - dot / 2];
      pen.fill(x - 2, y - 2, dot + 4, dot + 4, "#000000");
      pen.fill(x, y, dot, dot, SIGN_COLOUR[sign.kind]);
    }
    const name = placer(pen, left, top, view.width * cell, view.height * cell, cell, pen.body * 0.3);
    if (view.goal) name(view.goal.name, view.goal.x, view.goal.y, GOLD);
    for (const t of view.towns ?? []) if (t.name !== view.goal?.name) name(t.name, t.x, t.y, "#ffffff");
    if (view.signs) pen.text("Gold square: a chest. Close by names them.", left, top + view.height * cell + pen.body * 0.2, GOLD);
  } else if (pen) {
    const box = Math.max(cell, Math.round(pen.body * 0.8));
    const at = (x: number, y: number) => [left + (x + 0.5) * cell, top + (y + 0.5) * cell] as const;
    const name = (words: string, x: number, y: number, colour: string) => {
      const [cx, cy] = at(x, y);
      if (cx < 0 || cy < 0 || cx > width || cy > height) return;
      const w = pen.measure(words);
      const lx = Math.min(width - w - 4, Math.max(4, cx - w / 2));
      // Over its gate: he stands under it when he leaves.
      const ly = cy - cell < pen.body ? cy + cell : cy - cell * 0.7 - pen.body * 0.85;
      pen.fill(lx - 4, ly - 4, w + 6, pen.body * 0.95, "#000000");
      pen.text(words, lx, ly, colour);
    };
    for (const sign of view.signs ?? []) {
      const [cx, cy] = at(sign.x, sign.y);
      if (cx < 0 || cy < 0 || cx > width || cy > height) continue;
      drawMark(pen, Math.round(cx - box / 2), Math.round(cy - box / 2), box, sign);
    }
    for (const t of view.towns ?? []) if (t.name !== view.goal?.name) name(t.name, t.x, t.y, "#ffffff");
    if (view.goal) name(view.goal.name, view.goal.x, view.goal.y, GOLD);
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
  const facing = view.hero ? `Facing ${view.hero.facing}` : "";
  if (view.local) return "Green: entrance  Copper: closed  Blue: exit";
  if (view.place === "cave") return facing;
  const known = `${view.revealed} of 128 parts of the land mapped`;
  return view.place === "town" ? `In a town, shown at its gate  ${known}` : `${facing}  ${known}`;
}

/** The list beside the map: every sign on it, or what a cave's colours are while signs are off. */
function besideMap(pen: Pen, view: MapView, plan: ZoomPlan, room: number, x: number, w: number): void {
  if (view.signs) {
    const within = (at: number, centre: number, side: number) => Math.abs(at + 0.5 - centre) * plan.cell <= side / 2;
    const shown = view.signs.filter((s) => within(s.x, plan.centre.x, room) && within(s.y, plan.centre.y, pen.h));
    if (shown.length) drawSigns(pen, x, 0, w, shown);
    else {
      pen.y = 0;
      pen.para(view.place === "cave" ? "Nothing left to find here" : "No chest on this part of the land", { x, w: x + w });
    }
    return;
  }
  pen.y = 0;
  for (const [colour, words] of [
    [SIGN_COLOUR.out, "Way out"],
    [SIGN_COLOUR.stairs, "Stairs"],
    [SIGN_COLOUR.door, "Door"],
  ] as const) {
    pen.fill(x, pen.y, pen.body * 0.8, pen.body * 0.8, colour);
    pen.text(words, x + pen.body * 1.4, pen.y + pen.body * 0.05);
    pen.y += pen.line * 1.15;
  }
  pen.gap();
  pen.para("Show signs marks ways out, stairs, gates and chests, seen or not.", { x, w: x + w });
}

interface MapBox {
  snap: SnapToParty;
  box: HTMLElement;
  canvas: HTMLCanvasElement;
  signs: HTMLButtonElement;
  whole: HTMLButtonElement;
  view: MapView;
  size: PanelSize;
  zoom: MapZoom | null;
  /** The part of the canvas the map has, in its own pixels: a list stands beside it in a wide box. */
  room: number;
  /** Which map the zoom belongs to: a new map opens again at its own start. */
  key: string;
}

const boxes = new WeakMap<HTMLElement, MapBox>();
const near = (view: MapView): MapZoom | null => (view.local || view.place === "cave" ? null : { cell: OVERWORLD_CELL, centre: null });

function render(s: MapBox): void {
  const pen = penFor(s.box, s.canvas, s.size);
  if (!pen) return;
  if (!s.view.on) {
    s.canvas.getContext("2d")?.clearRect(0, 0, pen.w, pen.h);
    return;
  }
  const far = wholeLand(s.view, mapPlan(s.view, pen.w, pen.h, s.zoom));
  const list = !far && !s.view.local && (s.view.place === "cave" || s.view.signs !== undefined) && pen.w > pen.h * 1.45;
  s.room = list ? Math.min(pen.w - pen.body * 9, Math.round(pen.h * 1.02)) : pen.w;
  const plan = mapPlan(s.view, s.room, pen.h, s.zoom);
  drawMap(s.canvas, s.view, plan, pen, s.room);
  if (list) {
    pen.fill(s.room, 0, pen.w - s.room, pen.h, "#000000");
    besideMap(pen, s.view, plan, s.room, s.room + pen.body * 0.6, pen.w - s.room - pen.body * 0.6);
  }
  s.whole.textContent = s.zoom ? "Whole map" : "Close by";
}

/** A button that asks the game's page to tell more or less, kept for next time. */
function guideButton(
  key: keyof Guide,
  show: string,
  hide: string,
): HTMLButtonElement & { set(g: Guide, act?: (a: unknown) => void): void } {
  const button = el("button");
  button.type = "button";
  return Object.assign(button, {
    set(g: Guide, act?: (a: unknown) => void) {
      button.textContent = g[key] ? hide : show;
      button.setAttribute("aria-pressed", String(g[key]));
      button.onclick = () => act?.({ guide: { [key]: !g[key] } });
    },
  });
}

const mapPanel: PagePanel<SovViews> = {
  id: "map",
  title: "Map",
  tabLabel: (views) =>
    !views.map.on ? null : (views.map.local ?? (views.map.place === "cave" ? caveName(views.map.room ?? -1) : "Overworld")),
  ownDrags: true,
  draw(root, views, size: PanelSize, tools) {
    let s = boxes.get(root);
    if (!s || !root.contains(s.box)) {
      const box = el("div", "sov map");
      const canvas = el("canvas");
      canvas.setAttribute(OWN_DRAG_ATTR, "");
      const bar = el("div", "bar");
      const signs = guideButton("signs", "Show signs", "Hide signs");
      const whole = el("button", "", "Whole map");
      const centre = el("button", "", "Centre");
      for (const b of [whole, centre]) b.type = "button";
      const snap = snapToParty("sword-of-vermilion");
      bar.append(signs, whole, centre, snap.el);
      box.append(el("div", "sub"), canvas, bar);
      root.replaceChildren(box);
      const made: MapBox = { snap, box, canvas, signs, whole, view: views.map, size, zoom: null, room: 0, key: "" };
      s = made;
      boxes.set(root, made);
      const plan = (): PlanOf | null =>
        made.view.on ? (z) => mapPlan(made.view, made.room || made.canvas.width, made.canvas.height, z) : null;
      attachZoom(canvas, {
        plan,
        get: () => made.zoom,
        set: (z) => (made.zoom = z),
        render: () => render(made),
        snap: () => snap.on(),
      });
      whole.addEventListener("click", () => {
        made.zoom = made.zoom
          ? null
          : { cell: Math.max(OVERWORLD_CELL, mapPlan(made.view, made.room, made.canvas.height, null).cell * 2), centre: null };
        render(made);
      });
      centre.addEventListener("click", () => {
        made.zoom = made.zoom ? { cell: made.zoom.cell, centre: null } : null;
        render(made);
      });
    }
    const v = views.map;
    s.view = v;
    s.size = size;
    const guide = views.guide ?? QUIET;
    (s.signs as ReturnType<typeof guideButton>).set(guide, tools?.act.bind(tools));
    // Indoors nothing is marked.
    s.signs.hidden = v.local === "Indoors" || v.local === "Upstairs";
    const key = v.local ?? (v.place === "cave" ? `cave ${v.room}` : "overworld");
    if (key !== s.key) {
      s.key = key;
      s.zoom = near(v);
    }
    if (drewAlready(s.box, [v, s.zoom], size)) return;
    const sub = s.box.querySelector<HTMLElement>(".sub")!;
    sub.textContent = v.on ? mapLine(v) : "Start a game.";
    render(s);
  },
};

/** A page drawn on a canvas, with buttons under it. */
interface Drawn {
  id: string;
  title: string;
  buttons: () => ReturnType<typeof guideButton>[];
  /** What it shows, or null before a game runs. */
  of(views: SovViews): unknown;
  /** False when it did not fit: it is drawn again in smaller letters, in a box smaller than a handheld's screen. */
  paint(pen: Pen, views: SovViews): boolean;
}
function drawnPage({ id, title, buttons, of, paint }: Drawn): PagePanel<SovViews> {
  return {
    id,
    title,
    draw(root, views, size, tools) {
      let box = root.querySelector<HTMLElement>(`.sov.page.${id}`);
      if (!box) {
        box = el("div", `sov page ${id}`);
        const row = el("div", "bar");
        const made = buttons();
        row.append(...made);
        box.append(el("canvas"), ...(made.length ? [row] : []));
        root.replaceChildren(box);
      }
      const canvas = box.querySelector("canvas")!;
      const guide = views.guide ?? QUIET;
      const row = box.querySelector(".bar");
      for (const b of row ? Array.from(row.children) : []) (b as ReturnType<typeof guideButton>).set(guide, tools?.act.bind(tools));
      const shown = of(views);
      if (drewAlready(box, [shown, guide], size)) return;
      const pen = penFor(box, canvas, size);
      if (!pen) return;
      if (!shown) {
        pen.para("Start a game.");
        return;
      }
      for (let p: Pen | null = pen; p && !paint(p, views); ) p = p.smaller();
    },
  };
}
const goalsPanel = drawnPage({
  id: "goals",
  title: "Goals",
  buttons: () => [guideButton("how", "Show how", "Hide how")],
  of: (v) => v.story,
  paint: (pen, v) => drawGoals(pen, v.story!, (v.guide ?? QUIET).how),
});
const fightPanel = drawnPage({
  id: "fight",
  title: "Fight",
  buttons: () => [],
  of: (v) => v.fight,
  paint: (pen, v) => drawFight(pen, v.fight!, v.party),
});
const townsPanel = drawnPage({
  id: "towns",
  title: "Towns",
  buttons: () => [
    guideButton("towns", "Name every town", "Only towns I know"),
    guideButton("how", "Show the next goal", "Hide the next goal"),
  ],
  of: (v) => v.land,
  paint: (pen, v) => {
    drawLand(pen, v.land!, unpackLand(v.land!.squares), SQUARE_COLOUR, UNSEEN);
    return true;
  },
});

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
      box.replaceChildren(el("div", "title", "Party"), el("div", "sub", "Start a game."));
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

const TABS: Record<SovCompare["kind"], string> = {
  buy: "Shop",
  idle: "Shop",
  sell: "Sell",
  equip: "Equip",
  use: "Item",
  cast: "Magic",
  ready: "Magic",
  drop: "Drop",
  found: "Found",
  level: "Level",
  rest: "Inn",
  church: "Church",
};
/** What a tap on the comparison asks: a level gained is put away. */
export const tapOf = (view: SovCompare): unknown => (view.kind === "level" ? { levelSeen: true } : null);
const compare = look.wrap<SovViews>(comparePanel<SovCompare>({ tab: (view) => TABS[view.kind], tap: tapOf, band: "box", noDim: true }));

export const pagePanels: PagePanels<SovViews> = {
  oneScreenTabs: {},
  // At a counter, in the menus, at a thing found or a level gained: the comparison comes forward.
  temporary: (views) => (views.compare ? compare : null),
  // On one screen: a small box beside the highlighted line.
  beside: compareHelper,
  margin,
  open: openCompanion,
  style: STYLE + look.css,
  panels: [mapPanel, partyPanel, goalsPanel, fightPanel, townsPanel].map((panel) => look.wrap(panel)),
  displaySettings: [look.display],
  dress: (panel) => look.wrap(panel),
  follow: (views) => (views.fight?.now ? "fight" : views.travel.place && views.map.on ? "map" : null),
  quick: { label: "Map", panel: "map", key: "n" },
};
