// The Faery Tale Adventure's second-screen pages on the page: the pictures of picture.ts on a canvas,
// and the finger. The map takes drags and pinches itself; everything else is a tap.
import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { ArtMapCanvas } from "../../shared/artmappanel.ts";
import type { ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { Sheet } from "../../shared/sheet.ts";
import { FaeryObserver, WORLD_KEY } from "../panels.ts";
import type { FaeryViews } from "../panels.ts";
import {
  Letters,
  bagLayout,
  drawBag,
  drawHero,
  drawLand,
  drawMapFrame,
  drawMarks,
  mapFrameKey,
  mapLayout,
  pressed,
  topButton,
} from "../picture.ts";
import type { Button, MapLayout } from "../picture.ts";
import { Places } from "../places.ts";
import { CELLS_ACROSS, CELL_ROWS, unpackBits } from "../seen.ts";
import { ACROSS, INSIDE_Y, OUTSIDE_ROWS, ROWS, SQUARE, World } from "../world.ts";

const STYLE = `
  .faery { position: relative; width: 100%; height: 100%; overflow: hidden; }
  .faery canvas { display: block; cursor: pointer; }
  .faery .land { position: absolute; left: 0; }
  .faery .land canvas { cursor: grab; }
  .faery .note { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; font-size: calc(var(--mm) * 5.2); line-height: 1.4; }
  .faery [hidden] { display: none !important; }
`;
/** Pixels of the world across the map to begin with: ten of the game's pictures outside, five under a roof. */
const LAND_ACROSS = 3200;
const UNDER_ACROSS = 1600;
/** A map moved by hand stays there this long, or until "Back to me". */
const HOLD_MS = 60_000;
const LAND = { width: ACROSS * SQUARE, height: OUTSIDE_ROWS * SQUARE };
const UNDER = { width: ACROSS * SQUARE, height: (ROWS - OUTSIDE_ROWS) * SQUARE };

/** What every page draws from, read once from the store the game's page filled. */
interface Book {
  world: World;
  letters: Letters;
  places: Places;
}
let book: Book | null = null;
let reading = false;
function openBook(tools: PanelTools | undefined, ready: boolean): Book | null {
  if (book || reading || !ready || !tools?.store) return book;
  reading = true;
  void tools.store
    .get(WORLD_KEY)
    .then((pack) => {
      reading = false;
      if (!pack) return;
      const world = new World(pack);
      book = { world, letters: new Letters(pack), places: new Places(world) };
      tools.redraw();
    })
    .catch(() => {
      reading = false;
    });
  return null;
}

/** One page: its canvas, the note shown instead, and the buttons on it now. */
interface Page {
  box: HTMLElement;
  canvas: HTMLCanvasElement;
  note: HTMLElement;
  sheet: Sheet | null;
  dpr: number;
  buttons: readonly Button[];
  press: (b: Button) => void;
  tools: PanelTools | undefined;
}
function makePage(): Page {
  const page: Page = {
    box: el("div", "faery"),
    canvas: el("canvas"),
    note: el("div", "note"),
    sheet: null,
    dpr: 1,
    buttons: [],
    press: () => {},
    tools: undefined,
  };
  page.box.append(page.canvas, page.note);
  page.canvas.addEventListener("click", (e) => {
    const r = page.canvas.getBoundingClientRect();
    const b = pressed(page.buttons, (e.clientX - r.left) * page.dpr, (e.clientY - r.top) * page.dpr);
    if (b?.ask) page.tools?.act(b.ask);
    else if (b) page.press(b);
  });
  return page;
}
/** The page in its place and at its size, or null while there is nothing to draw: then a note says why. */
function lay(
  root: HTMLElement,
  page: Page,
  views: FaeryViews,
  size: PanelSize,
  tools: PanelTools | undefined,
): { sheet: Sheet; book: Book } | null {
  if (!root.contains(page.box)) root.replaceChildren(page.box);
  page.tools = tools;
  const open = views.on ? openBook(tools, views.world) : null;
  page.note.hidden = !!open;
  page.canvas.hidden = !open;
  page.note.textContent = views.on ? "Unrolling the map…" : "Start a game.";
  if (!open) return null;
  page.dpr = globalThis.devicePixelRatio || 1;
  const w = Math.max(1, Math.floor(size.width * page.dpr)),
    h = Math.max(1, Math.floor(size.height * page.dpr));
  if (page.sheet?.w !== w || page.sheet.h !== h) {
    page.sheet = new Sheet(w, h);
    page.canvas.width = w;
    page.canvas.height = h;
    page.canvas.style.width = `${w / page.dpr}px`;
    page.canvas.style.height = `${h / page.dpr}px`;
  }
  return { sheet: page.sheet, book: open };
}
function show(ctx: CanvasRenderingContext2D | null, s: Sheet): void {
  ctx?.putImageData(new ImageData(new Uint8ClampedArray(s.px.buffer), s.w, s.h), 0, 0);
}

interface MapState extends Page {
  land: HTMLElement;
  /** The land and what is under a roof, each with the place and zoom the player left it at. */
  maps: [ArtMapCanvas, ArtMapCanvas] | null;
  width: number;
  /** While he is under a roof: the player asked for the land. */
  outside: boolean;
  seen: { key: number; bits: Uint8Array };
  sheets: (Sheet | null)[];
  drawn: string;
  at: MapLayout | null;
  views: FaeryViews | null;
}
const mapStates = new WeakMap<HTMLElement, MapState>();
function mapState(root: HTMLElement): MapState {
  let s = mapStates.get(root);
  if (!s) {
    const land = el("div", "land");
    const made: MapState = Object.assign(makePage(), {
      land,
      maps: null,
      width: 0,
      outside: false,
      seen: { key: -1, bits: new Uint8Array((CELLS_ACROSS * CELL_ROWS) / 8) },
      sheets: [null, null],
      drawn: "",
      at: null,
      views: null,
    });
    made.box.insertBefore(land, made.note);
    made.press = (b) => {
      if (b.page === "centre") made.maps?.[under(made) ? 1 : 0].centre();
      else made.outside = !made.outside;
      made.tools?.redraw();
    };
    mapStates.set(root, (s = made));
  }
  return s;
}
const roofed = (v: FaeryViews) => v.hero.y >= INSIDE_Y;
const under = (s: MapState) => !!s.views && roofed(s.views) && !s.outside;

/** The line on top and the commands, when something on them changed. */
function frame(s: MapState): void {
  const { views: v, at, sheet, maps } = s;
  if (!v || !at || !sheet || !maps || !book) return;
  const map = maps[under(s) ? 1 : 0];
  const button = !map.state().following
    ? topButton(book.letters, at, "centre", s.outside)
    : roofed(v)
      ? topButton(book.letters, at, "other", s.outside)
      : null;
  s.buttons = button ? [button, ...at.commands] : at.commands;
  const key = `${sheet.w}x${sheet.h}|${mapFrameKey(v, button)}`;
  if (key === s.drawn) return;
  s.drawn = key;
  drawMapFrame(sheet, book.letters, book.world, v, at, button);
  show(s.canvas.getContext("2d"), sheet);
}

function overlay(s: MapState, which: 0 | 1, o: ArtOverlayContext): void {
  const v = s.views;
  if (!v || !book || !s.at) return;
  const { width: w, height: h } = o.ctx.canvas;
  let sheet = s.sheets[which];
  if (sheet?.w !== w || sheet.h !== h) s.sheets[which] = sheet = new Sheet(w, h);
  const a = o.toCanvas(0, 0),
    b = o.toCanvas(o.mapW, o.mapH);
  const scale = (b.x - a.x) / o.mapW;
  const cam = { scale, x: -a.x / scale, y: -a.y / scale + (which ? INSIDE_Y : 0) };
  const more = drawLand(sheet, book.world, s.seen.bits, cam, !!which, v.city);
  drawMarks(sheet, book.places, v, cam, !!which, s.at.scale);
  show(o.ctx, sheet);
  if (more) requestAnimationFrame(() => s.maps?.[which].paint());
  frame(s);
}

const mapPanel: PagePanel<FaeryViews> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, views, size, tools) {
    const s = mapState(root);
    s.views = views;
    const laid = lay(root, s, views, size, tools);
    s.land.hidden = !laid;
    if (!laid) return;
    if (!roofed(views)) s.outside = false;
    if (s.seen.key !== views.seen.key) {
      const packed = base64ToBytes(views.seen.b64);
      const bits = packed && unpackBits(packed, s.seen.bits.length);
      if (bits) s.seen = { key: views.seen.key, bits };
    }
    const at = mapLayout(laid.sheet.w, laid.sheet.h, size.mm * s.dpr);
    s.at = at;
    if (!s.maps || s.width !== size.width) {
      s.maps = [new ArtMapCanvas(el("canvas"), size.width / LAND_ACROSS), new ArtMapCanvas(el("canvas"), size.width / UNDER_ACROSS)];
      s.width = size.width;
    }
    s.land.style.top = `${at.map.y / s.dpr}px`;
    const which = under(s) ? 1 : 0;
    const map = s.maps[which];
    if (!s.land.contains(map.canvas)) s.land.replaceChildren(map.canvas);
    const target = which || !roofed(views) ? views.hero : views.outside;
    map.update({
      areaKey: which ? "under" : "land",
      picture: which ? UNDER : LAND,
      viewW: at.map.w / s.dpr,
      viewH: at.map.h / s.dpr,
      target: target && { x: target.x, y: target.y - (which ? INSIDE_Y : 0) },
      holdMs: HOLD_MS,
      overlay: (o) => overlay(s, which, o),
    });
    frame(s);
  },
};

const pages = new WeakMap<HTMLElement, Page & { turned: number; drawn: string }>();
function pageOf(root: HTMLElement) {
  let page = pages.get(root);
  if (!page) {
    const made = Object.assign(makePage(), { turned: 0, drawn: "" });
    pages.set(root, (page = made));
  }
  return page;
}

const heroPanel: PagePanel<FaeryViews> = {
  id: "hero",
  title: "Hero",
  tabLabel: (v) => v.figures?.brother || null,
  draw(root, views, size, tools) {
    const page = pageOf(root);
    const laid = lay(root, page, views, size, tools);
    if (!laid) return;
    drawHero(laid.sheet, laid.book.letters, views, size.mm * page.dpr);
    show(page.canvas.getContext("2d"), laid.sheet);
  },
};

const bagPanel: PagePanel<FaeryViews> = {
  id: "bag",
  title: "Bag",
  draw(root, views, size, tools) {
    const page = pageOf(root);
    const laid = lay(root, page, views, size, tools);
    if (!laid) return;
    const draw = () => {
      const at = bagLayout(views, laid.sheet.w, laid.sheet.h, size.mm * page.dpr, page.turned);
      page.buttons = at.buttons;
      drawBag(laid.sheet, laid.book.letters, laid.book.world, views, at);
      show(page.canvas.getContext("2d"), laid.sheet);
    };
    page.press = () => {
      page.turned++;
      draw();
    };
    draw();
  },
};

export const pagePanels: PagePanels<FaeryViews> = {
  oneScreenTabs: {},
  observe: async (context) => new FaeryObserver(context),
  style: STYLE,
  panels: [mapPanel, heroPanel, bagPanel],
  quick: { panel: "map", key: "n", label: "Map" },
};
