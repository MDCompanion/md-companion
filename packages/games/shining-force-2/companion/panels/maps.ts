// The map: the place the force is in, drawn where the screen has shown it, with the leader's own
// sprite where the force stands and the chests still closed on ground already seen. It opens close
// up and follows the force; the list at the top goes back to any place visited before. Browser
// only; the sums are in mapview.ts.
//
// The picture comes from pictureSource (ui.ts), cropped to the record's `bounds`, 24 pixels a
// square. Until it is there, or when there is none, the squares seen are drawn as a plain grid.
// Panels are drawn again several times a second: each part only when what it shows changed.

import type { MapRecord } from "../../panels.ts";
import type { Panel, PanelContext } from "../ui.ts";
import { esc } from "../ui.ts";
import { art, pixels } from "../pixels.ts";
import { dragZoom } from "./dragzoom.ts";
import {
  bigStartZoom,
  centreOn,
  choose,
  clampView,
  cleanMaps,
  fitView,
  type Frame,
  isInt,
  MAX_ZOOM,
  nextSelection,
  NO_SELECTION,
  orderMaps,
  pictureUrl,
  seenCells,
  type Selection,
  squareCentre,
  SQUARE_PX,
  type ViewTransform,
  zoomAt,
} from "./mapview.ts";
import { dressed, paint } from "./style.ts";

const ZOOM_STEP = 1.4;

const STYLE = `
#p-maps .mp-view { flex: 1; min-height: 0; position: relative; overflow: hidden; background: #05060a; touch-action: none; user-select: none; -webkit-user-select: none; }
#p-maps .mp-stage { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
#p-maps .mp-stage img, #p-maps .mp-stage canvas { position: absolute; left: 0; top: 0; image-rendering: pixelated; pointer-events: none; }
#p-maps .mp-mark { position: absolute; transform: translate(-50%, -50%); pointer-events: none; }
#p-maps .mp-mark.me { display: grid; place-items: center; }
#p-maps .mp-mark.me::before { content: ""; position: absolute; inset: -12%; border: calc(var(--u) * 0.6) solid #ffd84a; border-radius: 50%; box-shadow: 0 0 0 1px #000, inset 0 0 0 1px #000; }
#p-maps .mp-mark.me .px { width: 100% !important; height: 100% !important; }
#p-maps .mp-mark.chest { background: linear-gradient(#b9661c 0 38%, #3a1c06 38% 48%, #d98a2a 48%); border: 2px solid #000; outline: 2px solid #ffd84a; }
#p-maps .mp-list { flex: 1; min-height: 0; overflow-y: auto; touch-action: pan-y; display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--u) * 60), 1fr)); gap: calc(var(--u) * 1.5); align-content: start; }
#p-maps .mp-list button { display: flex; align-items: center; min-height: calc(var(--u) * 12); }
#p-maps .mp-chests { position: absolute; left: calc(var(--u) * 1.5); top: calc(var(--u) * 1.5); background: rgba(0, 0, 0, 0.7); color: #ffd84a; padding: calc(var(--u) * 1) calc(var(--u) * 2); }
#p-maps .mp-ctl { position: absolute; left: calc(var(--u) * 1.5); right: calc(var(--u) * 1.5); pointer-events: none; bottom: calc(var(--u) * 1.5); display: flex; gap: calc(var(--u) * 1.5); }
#p-maps .mp-ctl button { min-width: calc(var(--u) * 13); pointer-events: auto; }
#p-maps .mp-ctl [data-z="places"] { margin-right: auto; }
`;

interface State {
  root: HTMLElement;
  /** The places visited, to go back to; `listing` while it is open in place of the map. */
  list: HTMLElement;
  listing: boolean;
  view: HTMLElement;
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  marks: HTMLElement;
  chests: HTMLElement;
  whole: HTMLButtonElement;
  empty: HTMLElement;
  ctx: PanelContext | null;
  playthrough: string;
  sel: Selection;
  picKey: string;
  map: number | null;
  frame: Frame | null;
  img: HTMLImageElement | null;
  imgAt: { x0: number; y0: number } | null;
  imgToken: number;
  tf: ViewTransform;
  /** The whole map; else a view of the player's or one that follows the force. */
  fitted: boolean;
  follow: boolean;
  fresh: boolean;
  me: { x: number; y: number } | null;
}
const states = new WeakMap<HTMLElement, State>();

function build(body: HTMLElement): State {
  const root = document.createElement("div");
  root.className = "sf";
  root.innerHTML = `<p class="note mp-empty">The map fills in as you walk.</p><div class="mp-view" role="group" aria-label="The map: drag to move, pinch to zoom"><div class="mp-stage" role="img" aria-label="The map, drawn where seen"><canvas></canvas></div><div class="mp-marks"></div><span class="mp-chests t3" hidden></span><div class="mp-ctl"><button type="button" class="fr" data-z="places">Places</button><button type="button" class="fr" data-z="whole">Whole</button><button type="button" class="fr" data-z="out" aria-label="Zoom out">-</button><button type="button" class="fr" data-z="in" aria-label="Zoom in">+</button></div></div><div class="mp-list" hidden></div>`;
  body.replaceChildren(root);
  const q = <T extends Element>(sel: string) => root.querySelector(sel) as T;
  const st: State = {
    root,
    list: q(".mp-list"),
    view: q(".mp-view"),
    stage: q(".mp-stage"),
    canvas: q("canvas"),
    marks: q(".mp-marks"),
    chests: q(".mp-chests"),
    whole: q('[data-z="whole"]'),
    empty: q(".mp-empty"),
    ctx: null,
    playthrough: "",
    sel: { ...NO_SELECTION },
    picKey: "",
    map: null,
    frame: null,
    img: null,
    imgAt: null,
    imgToken: 0,
    tf: { z: 1, tx: 0, ty: 0 },
    fitted: true,
    listing: false,
    follow: true,
    fresh: false,
    me: null,
  };
  st.list.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-map]");
    if (!b) return;
    st.sel = choose(st.sel, Number(b.dataset.map), st.ctx?.live.map ?? null, Date.now());
    st.listing = false;
    update(st);
  });
  q<HTMLElement>(".mp-ctl").addEventListener("click", (e) => {
    const z = (e.target as HTMLElement).closest<HTMLElement>("[data-z]")?.dataset.z;
    if (!z) return;
    if (z === "places") {
      st.listing = true;
      return update(st);
    }
    if (z === "whole") {
      // One button for both ways: the whole place, or close up on the force again.
      st.fresh = st.fitted || !st.follow;
      st.fitted = st.follow = true;
    } else {
      st.fitted = false;
      st.tf = zoomAt(st.tf, z === "in" ? ZOOM_STEP : 1 / ZOOM_STEP, st.view.clientWidth / 2, st.view.clientHeight / 2, ...range(st));
    }
    apply(st);
  });
  dragZoom(st.view, {
    view: () => st.tf,
    range: () => range(st),
    ready: () => st.frame !== null,
    moved: (view, dragged) => {
      st.fitted = false;
      if (dragged) st.follow = false;
      st.tf = view;
      apply(st);
    },
  });
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => apply(st)).observe(st.view);
  return st;
}

const content = (st: State) => ({ cw: (st.frame?.w ?? 0) * SQUARE_PX, ch: (st.frame?.h ?? 0) * SQUARE_PX });

function range(st: State): [number, number] {
  const { cw, ch } = content(st);
  return [Math.max(0.01, Math.min(fitView(cw, ch, st.view.clientWidth, st.view.clientHeight).z * 0.7, 1)), MAX_ZOOM];
}

/** Puts the picture and the marks where the view says. */
function apply(st: State): void {
  const vw = st.view.clientWidth;
  const vh = st.view.clientHeight;
  const { cw, ch } = content(st);
  if (cw && vw && vh) {
    if (st.fresh) {
      // A place just entered: close up on the force when the whole of it would be too small to read.
      st.fresh = false;
      const z = bigStartZoom(fitView(cw, ch, vw, vh).z, pixels.mm, !!st.me);
      if (z !== null) {
        st.fitted = false;
        // Whole device pixels to a game pixel.
        st.tf = { z: Math.max(1, Math.round(z * pixels.dpr)) / pixels.dpr, tx: 0, ty: 0 };
      }
    }
    if (!st.fitted && st.follow && st.me) st.tf = centreOn(st.tf, st.me.x, st.me.y, vw, vh);
    st.tf = st.fitted ? fitView(cw, ch, vw, vh) : clampView(st.tf, cw, ch, vw, vh);
  }
  // Nothing to choose between when the whole place is as close up already.
  st.whole.hidden = st.fitted && bigStartZoom(fitView(cw, ch, vw, vh).z, pixels.mm, !!st.me) === null;
  st.whole.textContent = st.me && (st.fitted || !st.follow) ? "Follow" : "Whole";
  st.stage.style.transform = `translate(${st.tf.tx}px, ${st.tf.ty}px) scale(${st.tf.z})`;
  const least = pixels.mm * 4;
  for (const m of st.marks.querySelectorAll<HTMLElement>("[data-x]")) {
    const size = Math.max(least, SQUARE_PX * st.tf.z) * (m.dataset.small ? 0.62 : 1);
    m.style.left = `${st.tf.tx + Number(m.dataset.x) * st.tf.z}px`;
    m.style.top = `${st.tf.ty + Number(m.dataset.y) * st.tf.z}px`;
    m.style.width = m.style.height = `${size}px`;
  }
}

function drawGrid(st: State, grid: { frame: Frame; cells: { x: number; y: number }[] }): void {
  const c = st.canvas;
  const S = 8;
  c.width = grid.frame.w * S;
  c.height = grid.frame.h * S;
  c.style.width = `${grid.frame.w * SQUARE_PX}px`;
  c.style.height = `${grid.frame.h * SQUARE_PX}px`;
  const g = c.getContext("2d");
  if (!g) return;
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = "#33405e";
  for (const cell of grid.cells) g.fillRect(cell.x * S, cell.y * S, S - 1, S - 1);
}

function placeImg(st: State): void {
  if (!st.img || !st.frame || !st.imgAt) return;
  st.img.style.left = `${(st.imgAt.x0 - st.frame.x0) * SQUARE_PX}px`;
  st.img.style.top = `${(st.imgAt.y0 - st.frame.y0) * SQUARE_PX}px`;
}

function dropImg(st: State): void {
  st.img?.remove();
  st.img = null;
  st.imgAt = null;
  st.canvas.hidden = false;
}

function renderPicture(st: State, rec: MapRecord): void {
  const b = rec.bounds;
  // "" while a picture is not ready yet (the standalone page draws its own: ui.ts pictureSource).
  const url = rec.picture ? pictureUrl(rec.map, rec.squares) : "";
  const key = `${rec.map}|${rec.squares}|${b ? `${b.x0},${b.y0},${b.x1},${b.y1}` : "-"}|${rec.seen.length}|${url}`;
  if (key === st.picKey) return;
  st.picKey = key;
  const token = ++st.imgToken; // a picture still loading for an older key is not wanted now
  if (st.map !== rec.map) {
    st.map = rec.map;
    st.fitted = st.follow = st.fresh = true;
    dropImg(st);
  }
  const grid = seenCells(rec.seen, rec.bounds);
  st.frame = grid ? grid.frame : null;
  st.stage.hidden = !grid;
  if (!grid) {
    dropImg(st);
    return;
  }
  drawGrid(st, grid);
  placeImg(st);
  if (!url) {
    dropImg(st);
    return;
  }
  const origin = { x0: grid.frame.x0, y0: grid.frame.y0 };
  const next = new Image();
  next.alt = "";
  next.draggable = false;
  next.decoding = "async";
  // Swapped in only once decoded: an image put on screen before that shows blank for a frame (a flash).
  const swap = () => {
    if (token !== st.imgToken) return;
    next.style.width = `${next.naturalWidth}px`;
    next.style.height = `${next.naturalHeight}px`;
    if (st.img) st.img.replaceWith(next);
    else st.stage.appendChild(next);
    st.img = next;
    st.imgAt = origin;
    st.canvas.hidden = true;
    placeImg(st);
  };
  next.onload = () => (typeof next.decode === "function" ? void next.decode().then(swap, swap) : swap());
  next.onerror = () => {
    if (token === st.imgToken) dropImg(st);
  };
  next.src = url;
}

/** The force's place (now, or when it was last here) and the closed chests, as elements placed by `apply`. */
function renderMarks(st: State, ctx: PanelContext, rec: MapRecord): void {
  const f = st.frame;
  const live = ctx.live;
  // In a battle the leader's square counts from the battlefield's corner.
  const corner = live.battle?.area ?? { x: 0, y: 0 };
  const now = live.map === rec.map && live.position ? { x: live.position.x + corner.x, y: live.position.y + corner.y } : null;
  st.me = f ? squareCentre(now ?? rec.lastPosition, f) : null;
  const closed = (rec.chests ?? []).filter((c) => !c.taken);
  const mark = (p: { x: number; y: number } | null, cls: string, inner: string, small = false) =>
    p ? `<span class="mp-mark ${cls}" data-x="${p.x}" data-y="${p.y}"${small ? ` data-small="1"` : ""}>${inner}</span>` : "";
  const leader = ctx.view.roster.find((m) => m.index === 0);
  paint(
    st.marks,
    (f ? closed.map((c) => mark(squareCentre(c, f), "chest", "", true)).join("") : "") +
      mark(st.me, "me", leader?.sprite === undefined ? "" : art(`s${leader.sprite}`, 8)),
  );
  st.chests.hidden = !closed.length;
  st.chests.textContent = closed.length === 1 ? "1 chest left" : `${closed.length} chests left`;
}

function update(st: State): void {
  const ctx = st.ctx;
  if (!ctx) return;
  const maps = cleanMaps(ctx.view?.maps);
  const current = isInt(ctx.live?.map) ? ctx.live.map : null;
  if (ctx.view.playthrough !== st.playthrough) {
    st.playthrough = ctx.view.playthrough;
    st.sel = { ...NO_SELECTION };
  }
  st.sel = nextSelection(st.sel, maps, current, Date.now());
  const rec = maps.find((m) => m.map === st.sel.selected);
  st.empty.hidden = !!rec;
  st.view.hidden = !rec || st.listing;
  st.list.hidden = !rec || !st.listing;
  if (!rec) {
    st.picKey = "";
    st.map = st.frame = null;
    dropImg(st);
    return;
  }
  if (st.listing) {
    paint(
      st.list,
      orderMaps(maps, current)
        .map(
          (m) =>
            `<button type="button" class="card${m.map === rec.map ? " on" : ""}" data-map="${m.map}"><span class="grow">${esc(ctx.mapLabel(m.map))}</span>${m.map === current ? `<span class="t3 gold">Here</span>` : ""}</button>`,
        )
        .join(""),
    );
    return;
  }
  renderPicture(st, rec);
  renderMarks(st, ctx, rec);
  apply(st);
}

export const panel: Panel = {
  id: "maps",
  title: "Map",
  render(body, ctx) {
    dressed("p-maps-style", STYLE);
    let st = states.get(body);
    if (!st || !body.contains(st.root)) {
      st = build(body);
      states.set(body, st);
    }
    st.ctx = ctx;
    update(st);
  },
};
