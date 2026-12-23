// Gauntlet IV's Map and Status panels (the whole maze as a map), on the Duo's bottom screen and
// beside the game on one screen. This game has no Node companion host, so the PC shows this panel
// in the standalone page.
//
// Two looks, flipped by one button and kept in the page's storage (the game's art by default):
// - the game's art (artmap.ts): the whole maze as the game paints it, with keys, things to pick up,
//   the players and the console's picture drawn over it; pinch, drag and wheel zoom it, and it
//   goes back to the whole maze when player 1 walks (shared/artmappanel.ts, as Phantasy Star IV);
// - the simple map (draw.ts): walls, exits, doors, keys and things in plain colours with a swatch
//   key; −, +, a pinch, the wheel and a drag zoom and move it, Centre goes back to player 1
//   (shared/mapzoom.ts).
// Until the first picture is built the simple map is shown.
//
// Laid out for the Duo's bottom screen: the map on
// the left as large as the height allows, buttons and the key in a column on the right; in a much
// taller panel (beside the game) they go under the map. Settings live in the panel, never in the
// views.
//
// Status: a card for each player in play (hero, health, score, keys, potions; status.ts), two
// cards a row, and the maze's number: at most nine rows of body text, which fit the Duo's bottom
// screen and the one-screen box.
//
// Both panels wear the game's own look by default (panelstyle.ts); Display > Second screen theme
// gives the Standard look.

import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { OWN_DRAG_ATTR } from "../../../companion-kit/src/pagepanels.ts";
import { recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../../shared/artmappanel.ts";
import type { ArtOverlayContext } from "../../shared/artmappanel.ts";
import { attachZoom } from "../../shared/mapzoom.ts";
import { snapToParty, type SnapToParty } from "../../shared/snaptoparty.ts";
import type { MapZoom, PlanOf } from "../../shared/mapzoom.ts";
import { G4PanelObserver } from "../artmap.ts";
import type { G4Views } from "../artmap.ts";
import { SQUARE } from "../panels.ts";
import type { MazeView } from "../panels.ts";
import { MAZE_COLOURS, MAZE_KEY, PLAYER_COLOURS, artMarks, drawMaze, mazeReady } from "./draw.ts";
import type { MazeWindow } from "./draw.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { HEROES } from "../status.ts";
import type { PlayerStatus } from "../status.ts";
import { look } from "./panelstyle.ts";

const STYLE = `
  .g4 { display: flex; gap: calc(var(--mm) * 3); width: 100%; height: 100%; }
  .g4 .box { flex: none; position: relative; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .g4 canvas { flex: none; display: block; background: #0b0d12; image-rendering: pixelated; }
  .g4 .side { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); overflow: hidden; }
  .g4 .row { display: flex; gap: calc(var(--mm) * 1.5); }
  .g4 .row button { flex: 1; }
  .g4 button { min-height: calc(var(--mm) * 10); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 4.4); padding: 0 calc(var(--mm) * 1); cursor: pointer; }
  .g4 .key { display: grid; grid-template-columns: 1fr 1fr; column-gap: calc(var(--mm) * 2); row-gap: calc(var(--mm) * 0.6); font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #c5cad6; }
  .g4 .who { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.6); font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #c5cad6; }
  .g4 .key span, .g4 .who span { display: flex; align-items: center; gap: calc(var(--mm) * 1.5); white-space: nowrap; overflow: hidden; }
  .g4 .key i, .g4 .who i { flex: none; display: inline-block; width: calc(var(--mm) * 3.5); height: calc(var(--mm) * 3.5); box-sizing: border-box; }
  .g4 .note { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #9aa3b5; }
  .g4 [hidden] { display: none !important; }
  .g4.tall { flex-direction: column; }
  .g4.tall .side { flex-direction: row; flex-wrap: wrap; align-content: flex-start; }
  .g4.tall .side > * { flex: 1 1 auto; }
  .g4.tall .key, .g4.tall .who, .g4.tall .note { flex-basis: 100%; }
  .g4.tall .key { grid-template-columns: repeat(3, auto); justify-content: start; }
  .g4s { display: flex; flex-direction: column; gap: calc(var(--mm) * 2); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #dfe4ec; }
  .g4s .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(max(calc(var(--mm) * 42), 40%), 1fr)); gap: calc(var(--mm) * 2); }
  .g4s .card { border-left: calc(var(--mm) * 1.2) solid; padding-left: calc(var(--mm) * 2); min-width: 0; }
  .g4s .card > div { overflow-wrap: break-word; }
  .g4s .hero { font-weight: 650; }
  .g4s .health { font-size: calc(var(--mm) * 6); line-height: calc(var(--mm) * 7.5); color: #f2d488; }
  .g4s .label, .g4s .note { color: #9aa3b5; }
  .g4s .health .label { font-size: calc(var(--mm) * 4); }
  .g4s .health .label { font-size: calc(var(--mm) * 4); }
`;

/** The right-hand column, in layout units. */
const SIDE_MM = 40;
/** In a panel much taller than wide (beside the game on one screen), the buttons and key go under the map in this many units instead. */
const UNDER_MM = 34;
/** The page's key for the look: the game's art (the default) or the simple map. */
export const LOOK_KEY = "sfp.gauntlet-4.map-look";

function kept(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // no storage: the setting lasts until the page closes
  }
}

/**
 * The simple map's window for a zoom (null: the whole maze), as mapzoom.ts plans it: `fit` is the
 * cell that fits the whole maze in the room. The window stays inside the maze. Pure.
 */
export function simplePlan(
  side: number,
  fit: number,
  room: { width: number; height: number },
  player: { col: number; row: number } | null,
  zoom: MapZoom | null,
): { cell: number; centre: { x: number; y: number }; zoomed: boolean; win: MazeWindow } {
  if (!zoom || zoom.cell <= fit)
    return { cell: fit, centre: { x: side / 2, y: side / 2 }, zoomed: false, win: { x: 0, y: 0, width: side, height: side } };
  const cell = zoom.cell;
  const width = Math.min(side, Math.max(1, Math.floor(room.width / cell)));
  const height = Math.min(side, Math.max(1, Math.floor(room.height / cell)));
  const want = zoom.centre ?? (player ? { x: player.col + 0.5, y: player.row + 0.5 } : { x: side / 2, y: side / 2 });
  const x = Math.max(0, Math.min(side - width, Math.round(want.x - width / 2)));
  const y = Math.max(0, Math.min(side - height, Math.round(want.y - height / 2)));
  return { cell, centre: { x: x + width / 2, y: y + height / 2 }, zoomed: true, win: { x, y, width, height } };
}

interface MapState {
  box: HTMLElement;
  artBox: HTMLElement;
  artCanvas: HTMLCanvasElement;
  art: ArtMapCanvas;
  snap: SnapToParty;
  flat: HTMLCanvasElement;
  look: HTMLButtonElement;
  zooms: HTMLElement;
  key: HTMLElement;
  who: HTMLElement;
  note: HTMLElement;
  view: G4Views | null;
  size: PanelSize | null;
  tools: PanelTools | undefined;
  zoom: MapZoom | null;
  room: { width: number; height: number };
  loadingKey: string;
}

const states = new WeakMap<HTMLElement, MapState>();
/** The decoded picture (one maze at a time, so only the latest is kept). */
let decoded: { key: string; canvas: HTMLCanvasElement } | null = null;

function pictureCanvas(bytes: Uint8Array, key: string): HTMLCanvasElement | null {
  const c = artMapCanvas(bytes);
  if (c) decoded = { key, canvas: c };
  return c;
}

/** The decoded picture for the view's key, from memory (the game page) or the store (a panel page); the last one while a new one loads. */
function pictureFor(s: MapState): HTMLCanvasElement | null {
  const art = s.view?.art;
  if (!art?.on) return null;
  if (decoded?.key === art.key) return decoded.canvas;
  const inMemory = recallArtPicture(art.key);
  if (inMemory) return pictureCanvas(inMemory, art.key);
  const store = s.tools?.store;
  if (!store || !art.storeReady || s.loadingKey === art.key) return decoded?.canvas ?? null;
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
  return decoded?.canvas ?? null;
}

const fitCell = (side: number, room: { width: number; height: number }, dpr: number) =>
  Math.max(1, Math.floor((Math.min(room.width, room.height) * dpr) / side));

function planOf(s: MapState): PlanOf | null {
  const v = s.view?.maze;
  if (!v || !mazeReady(v)) return null;
  const dpr = globalThis.devicePixelRatio || 1;
  const room = { width: s.room.width * dpr, height: s.room.height * dpr };
  const fit = fitCell(v.side, s.room, dpr);
  return (zoom) => simplePlan(v.side, fit, room, v.players[0] ?? null, zoom);
}

function makeState(root: HTMLElement): MapState {
  const box = el("div", "g4");
  const artBox = el("div", "box");
  const artCanvas = el("canvas");
  const flat = el("canvas");
  flat.setAttribute(OWN_DRAG_ATTR, "");
  flat.style.touchAction = "none";
  artBox.append(artCanvas, flat);
  const side = el("div", "side");
  const look = el("button", "look");
  look.type = "button";
  look.setAttribute("aria-label", "Map style");
  const zooms = el("div", "row");
  const out = el("button", "", "−");
  const inn = el("button", "", "+");
  const centre = el("button", "", "Centre");
  for (const b of [out, inn, centre]) b.type = "button";
  zooms.append(out, inn, centre);
  const key = el("div", "key");
  for (const k of MAZE_KEY) {
    const row = el("span");
    const swatch = el("i");
    if (k.shape === "box") swatch.style.border = `2px solid ${k.colour}`;
    else {
      swatch.style.background = k.colour;
      if (k.shape === "dot") swatch.style.borderRadius = "50%";
    }
    row.append(swatch, k.label);
    key.append(row);
  }
  const who = el("div", "who");
  const note = el("div", "note");
  const snap = snapToParty("gauntlet-4");
  side.append(look, snap.el, zooms, key, who, note);
  box.append(artBox, side);
  root.replaceChildren(box);
  const s: MapState = {
    box,
    artBox,
    artCanvas,
    art: new ArtMapCanvas(artCanvas, "fit"),
    snap,
    flat,
    look,
    zooms,
    key,
    who,
    note,
    view: null,
    size: null,
    tools: undefined,
    zoom: null,
    room: { width: 1, height: 1 },
    loadingKey: "",
  };
  look.addEventListener("click", () => {
    keep(LOOK_KEY, kept(LOOK_KEY) === "simple" ? "art" : "simple");
    paint(s);
  });
  const zoomBy = attachZoom(flat, {
    plan: () => planOf(s),
    get: () => s.zoom,
    set: (z) => (s.zoom = z),
    render: () => paint(s),
    ratio: () => globalThis.devicePixelRatio || 1,
    snap: () => snap.on(),
  });
  out.addEventListener("click", () => zoomBy(false));
  inn.addEventListener("click", () => zoomBy(true));
  centre.addEventListener("click", () => {
    if (s.zoom) s.zoom = { cell: s.zoom.cell, centre: null };
    paint(s);
  });
  states.set(root, s);
  return s;
}

/** Keys, things, the console's picture and the players over the art, scaled with it. */
function drawMarks(o: ArtOverlayContext, v: MazeView, mm: number): void {
  const { ctx, dpr, scale } = o;
  const m = artMarks(v, SQUARE);
  const r = Math.max(2, SQUARE * 0.3 * scale * dpr);
  const dot = (p: { x: number; y: number }, colour: string) => {
    const a = o.toCanvas(p.x, p.y);
    ctx.beginPath();
    ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.lineWidth = Math.max(1, dpr);
    ctx.strokeStyle = "#000000";
    ctx.stroke();
  };
  for (const p of m.keys) dot(p, MAZE_COLOURS[3]);
  for (const p of m.things) dot(p, MAZE_COLOURS[5]);
  if (m.screen) {
    // The maze wraps: the box is drawn again across the edge it runs past.
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(1, 0.4 * mm) * dpr;
    for (const dx of [0, -o.mapW]) {
      for (const dy of [0, -o.mapH]) {
        const a = o.toCanvas(m.screen.x + dx, m.screen.y + dy);
        const b = o.toCanvas(m.screen.x + dx + m.screen.width, m.screen.y + dy + m.screen.height);
        ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      }
    }
  }
  const half = Math.max(3, SQUARE * 0.45 * scale * dpr);
  m.players.forEach((p, n) => {
    const a = o.toCanvas(p.x, p.y);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(a.x - half - 2 * dpr, a.y - half - 2 * dpr, 2 * half + 4 * dpr, 2 * half + 4 * dpr);
    ctx.fillStyle = PLAYER_COLOURS[n] ?? PLAYER_COLOURS[0];
    ctx.fillRect(a.x - half, a.y - half, 2 * half, 2 * half);
  });
}

function paint(s: MapState): void {
  const view = s.view,
    size = s.size;
  if (!view || !size) return;
  const v = view.maze;
  const ready = mazeReady(v);
  const simpleLook = kept(LOOK_KEY) === "simple";
  const picture = ready && !simpleLook ? pictureFor(s) : null;
  const useArt = picture !== null;
  const tall = size.height > size.width * 1.2;
  s.box.classList.toggle("tall", tall);
  // Beside the game the map stays square, so a zoom never moves the buttons under it.
  s.room = tall
    ? { width: size.width, height: Math.max(1, Math.min(size.width, size.height - (UNDER_MM + 3) * size.mm)) }
    : { width: Math.max(1, size.width - (SIDE_MM + 3) * size.mm), height: size.height };
  s.artBox.hidden = !ready;
  s.look.hidden = !ready;
  s.look.textContent = simpleLook ? "Simple" : "Game art";
  s.zooms.hidden = !ready || useArt;
  s.key.hidden = !ready || useArt;
  s.who.replaceChildren();
  s.note.textContent = !ready
    ? "No maze: the map shows while one is in play."
    : useArt
      ? "Pinch, drag or wheel to look closer; walking goes back to the whole maze."
      : simpleLook
        ? ""
        : "The game's art comes once the maze has been on screen a moment.";
  if (!ready) return;
  v.players.forEach((p, n) => {
    const line = el("span");
    const swatch = el("i");
    swatch.style.background = PLAYER_COLOURS[n] ?? PLAYER_COLOURS[0];
    swatch.style.border = "2px solid #ffffff";
    line.append(swatch, `Player ${n + 1}: ${p.col}, ${p.row}`);
    s.who.append(line);
  });
  if (useArt) {
    s.flat.hidden = true;
    s.artCanvas.hidden = false;
    const pic = picture!;
    const side = Math.floor(Math.min(s.room.width, s.room.height));
    s.artBox.style.width = `${side}px`;
    s.artBox.style.height = `${side}px`;
    const p = v.players[0];
    const target = p ? { x: p.col * SQUARE + SQUARE / 2, y: p.row * SQUARE + SQUARE / 2 } : null;
    const mm = size.mm;
    s.art.update({
      areaKey: view.art.key.split("#")[0],
      picture: pic,
      viewW: side,
      viewH: side,
      target,
      keepView: !s.snap.on(),
      overlay: (o) => drawMarks(o, v, mm),
    });
    return;
  }
  s.artCanvas.hidden = true;
  s.flat.hidden = false;
  s.artBox.style.width = "";
  s.artBox.style.height = "";
  const plan = planOf(s)!;
  const now = plan(s.zoom) as ReturnType<typeof simplePlan>;
  const dpr = globalThis.devicePixelRatio || 1;
  s.flat.width = now.win.width * now.cell;
  s.flat.height = now.win.height * now.cell;
  s.flat.style.width = `${s.flat.width / dpr}px`;
  s.flat.style.height = `${s.flat.height / dpr}px`;
  drawMaze(s.flat.getContext("2d")!, v, now.cell, now.win);
}

const mapPanel: PagePanel<G4Views> = {
  id: "maze",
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

/** A player's card, plain (also what a test reads). */
export function playerLines(p: PlayerStatus): { hero: string; health: string; score: string; held: string } {
  return {
    hero: HEROES[p.hero],
    health: String(p.health),
    score: `Score ${p.score}`,
    held: `Keys ${p.keys} · Potions ${p.potions}`,
  };
}

const statusPanel: PagePanel<G4Views> = {
  id: "status",
  title: "Status",
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".g4s");
    if (!box) {
      box = el("div", "g4s");
      box.append(el("div", "level"), el("div", "cards"));
      root.replaceChildren(box);
    }
    if (drewAlready(box, views.status, size)) return;
    const s = views.status;
    box.querySelector(".level")!.textContent = s ? `Level ${s.level}` : "Not in a maze: the cards fill once one starts.";
    box.querySelector(".level")!.className = s ? "level" : "level note";
    box.querySelector(".cards")!.replaceChildren(
      ...(s?.players ?? []).map((p, n) => {
        const lines = playerLines(p);
        const card = el("div", "card");
        card.style.borderColor = PLAYER_COLOURS[n];
        const health = el("div", "health", lines.health);
        health.prepend(el("span", "label", "Health "));
        card.append(el("div", "hero", `${n + 1} ${lines.hero}`), health, el("div", "", lines.score), el("div", "", lines.held));
        return card;
      }),
    );
  },
};

export const pagePanels: PagePanels<G4Views> = {
  // At the left edge, as the wide view puts the status panel at the right.
  oneScreenTabs: { side: "left" },
  observe: async (context) => new G4PanelObserver(context.store),
  style: STYLE + look.css,
  panels: [mapPanel, statusPanel].map((p) => look.wrap(p)),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
};
