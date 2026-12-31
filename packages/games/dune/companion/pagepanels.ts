// Dune's Map panel, for the bottom screen while the battle is on the top one.
//
// The whole battlefield in the game's own art (artmap.ts: ground, buildings and the shroud as the
// game draws them, ground never uncovered black), every unit in its own sprite picture with its
// facing (sprites.ts, sent once a second; others' only where the ground is uncovered), and a thin
// white box for the part the top screen shows. Nothing else is drawn over it. It pinches, drags and
// wheels (shared/artmappanel.ts); "Whole map" goes back to the
// whole battlefield. A tap or click on a place makes the camera jump there at once (jump.ts, which
// writes the game's memory): the panel asks the game page's companion (`tools.act`), which makes the
// jump between two frames, or refuses it outside the battlefield in play and says why in the note.
// Until the first picture is built, and when "Simple" is chosen, the flat map of ground kinds is drawn
// instead, with its key (draw.ts, as the page beside the game on the PC), and a tap there jumps as
// well. As in the game, the map waits for the radar (an Outpost with enough power, panels.ts radarOn)
// and says so meanwhile; the Display row "Map needs a powered Outpost" (on by default) turns that off.
//
// Both styles use the whole panel. Simple keeps its controls and key behind one button.

import type { PagePanel, PagePanels, PanelDisplaySetting, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { base64ToBytes, cramPaletteRgb, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../../shared/artmappanel.ts";
import type { ArtOverlayContext } from "../../shared/artmappanel.ts";
import { fitSquares } from "../../shared/panelfit.ts";
import { DunePanelObserver } from "../artmap.ts";
import type { DuneViews } from "../artmap.ts";
import { CLEAR, decodeUnits } from "../sprites.ts";
import { SQUARE_PIXELS } from "../panels.ts";
import { MARK_COLOURS, drawDune, duneReady, nearView, wholeMap } from "./draw.ts";
import { buildPanel } from "./buildpanel.ts";
import { PAGES_STYLE, goalPanel, rulesPanel } from "./pages.ts";
import { statusPanel } from "./statuspanel.ts";
import { el } from "../../shared/dom.ts";
import { look } from "./panelstyle.ts";

const STYLE = `
  .dune { position: relative; display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; }
  .dune .box { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .dune canvas { flex: none; display: block; background: #0b0d12; image-rendering: pixelated; cursor: crosshair; }
  .dune .controls, .dune .whole { position: absolute; bottom: 0; right: 0; max-width: 100%; max-height: 100%; overflow: auto; }
  .dune .controls { display: flex; flex-direction: column; align-items: end; }
  .dune .options { display: grid; gap: calc(var(--mm) * 0.6); padding: var(--mm); background: var(--gs-back, #0b0d12); }
  .dune button { min-height: calc(var(--mm) * 10); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 4.4); padding: 0 calc(var(--mm) * 1); cursor: pointer; }
  .dune .key { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.6); font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #c5cad6; }
  .dune .key span { display: flex; align-items: center; gap: calc(var(--mm) * 1.5); white-space: nowrap; overflow: hidden; }
  .dune .key i + i { margin-left: calc(var(--mm) * -0.8); }
  .dune .key i { flex: none; display: inline-block; width: calc(var(--mm) * 3.2); height: calc(var(--mm) * 3.2); box-sizing: border-box; }
  .dune .note { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #9aa3b5; }
  .dune .note.refused { position: absolute; top: 0; background: #0b0d12; color: #ffb38a; pointer-events: none; }
  .dune .warn { position: absolute; top: 0; left: 0; max-width: 100%; color: #ffb38a; border-color: #ffb38a; z-index: 1; }
  .dune [hidden] { display: none !important; }
`;

/** The flat map's near view in squares (the console's picture is 10 by 7). */
export const NEAR = { width: 16, height: 12 };
/** The PC page's key for "show the ground under the shroud" on the flat map (page.ts). */
const ALL_KEY = "sfp.dune.map-all";
/** The panel's own key for the look: the game's art (the default) or the flat map. */
const LOOK_SETTING = "dune.map-look";
const LOOK_KEY = `sfp.${LOOK_SETTING}`;
let lookFallback = "art";
/** A press that moves less than this (layout units) and lasts less than TAP_MS is a tap. */
export const TAP_MM = 2;
export const TAP_MS = 600;
/** After a drag, pinch or wheel the map holds its view this long, then follows the top screen again. */
export const HOLD_MS = 5000;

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

/** Display-menu row, remembered by the player as "sfp.<key>": on by default, as the original has no radar without a powered Outpost. */
const RADAR_SETTING = "dune.map-needs-radar";
const RADAR_KEY = `sfp.${RADAR_SETTING}`;
let needsRadarFallback = "on";
export const DISPLAY_SETTINGS: readonly PanelDisplaySetting[] = [
  {
    key: RADAR_SETTING,
    label: "Map needs a powered Outpost",
    choices: [
      { value: "on", label: "On" },
      { value: "off", label: "Off" },
    ],
    normal: "on",
    hint: () => "Off shows the map even when your radar is down.",
    changed: (value) => {
      needsRadarFallback = value;
      keep(RADAR_KEY, value);
      refreshMaps();
    },
  },
  {
    key: LOOK_SETTING,
    label: "Map style",
    choices: [
      { value: "art", label: "Game art" },
      { value: "flat", label: "Simple" },
    ],
    normal: "art",
    hint: () => "Show the battlefield in the game's art or as a simple map with coloured markers.",
    changed: (value) => {
      lookFallback = value;
      keep(LOOK_KEY, value);
      refreshMaps();
    },
  },
];

// A paused panel may have no incoming frames. Refresh here and in other windows sharing storage.
function refreshMaps(): void {
  if (typeof document === "undefined") return;
  for (const box of document.querySelectorAll<HTMLElement>(".dune")) {
    const state = box.parentElement && states.get(box.parentElement);
    if (state) paint(state);
  }
}

if (typeof window !== "undefined")
  window.addEventListener("storage", (e) => {
    if (e.key === LOOK_KEY || e.key === RADAR_KEY) refreshMaps();
  });

/** The line shown in place of the map while it waits for the radar. */
export const NO_RADAR = "No radar: build an Outpost and keep it powered.";

/** True when the map waits for the game's radar: the option on (the default) and the radar off. */
export function waitsForRadar(view: Pick<DuneViews, "radar">, option: string | null = kept(RADAR_KEY) ?? needsRadarFallback): boolean {
  return option !== "off" && !view.radar;
}

let near = false;
/** Bumped by "Whole map": the art canvas starts again at the whole battlefield. */
let whole = 0;

interface MapState {
  box: HTMLElement;
  artBox: HTMLElement;
  artCanvas: HTMLCanvasElement;
  art: ArtMapCanvas;
  flat: HTMLCanvasElement;
  controls: HTMLElement;
  zoom: HTMLButtonElement;
  ground: HTMLButtonElement;
  wholeBtn: HTMLButtonElement;
  note: HTMLElement;
  /** The most urgent warning over the map; a tap takes the top screen there. */
  warn: HTMLButtonElement;
  view: DuneViews | null;
  size: PanelSize | null;
  tools: PanelTools | undefined;
  flatWin: { x: number; y: number; width: number; height: number; cell: number } | null;
  loadingKey: string;
}

const states = new WeakMap<HTMLElement, MapState>();
/** The decoded picture (one battlefield at a time, so only the latest is kept). */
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

/** Asks for the jump to a place in the picture's pixels. */
function jumpTo(s: MapState, x: number, y: number): void {
  if (!s.tools || !s.view || x < 0 || y < 0 || x >= s.view.map.width * SQUARE_PIXELS || y >= s.view.map.height * SQUARE_PIXELS) return;
  s.tools.act({ jump: { x: Math.round(x), y: Math.round(y) } });
}

/** Calls `tap(x, y)` (CSS pixels from the element's top left) for a press that is a tap, not a drag or pinch. */
export function onTap(target: HTMLElement, mm: () => number, tap: (x: number, y: number) => void): void {
  const downs = new Map<number, { x: number; y: number; t: number }>();
  let many = false;
  target.addEventListener("pointerdown", (e) => {
    downs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
    if (downs.size > 1) many = true;
  });
  const end = (e: PointerEvent, up: boolean) => {
    const d = downs.get(e.pointerId);
    downs.delete(e.pointerId);
    const wasMany = many;
    if (downs.size === 0) many = false;
    if (!up || !d || wasMany) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_MM * mm() || performance.now() - d.t > TAP_MS) return;
    const r = target.getBoundingClientRect();
    tap(e.clientX - r.left, e.clientY - r.top);
  };
  target.addEventListener("pointerup", (e) => end(e, true));
  target.addEventListener("pointercancel", (e) => end(e, false));
}

function makeState(root: HTMLElement): MapState {
  const box = el("div", "dune");
  const artBox = el("div", "box");
  const artCanvas = el("canvas");
  const flat = el("canvas");
  artBox.append(artCanvas, flat);
  const controls = el("div", "controls");
  const toggle = el("button", "toggle", "Options");
  const options = el("div", "options");
  const wholeBtn = el("button", "whole", "Whole map");
  const zoom = el("button", "zoom");
  const ground = el("button", "ground");
  const warn = el("button", "warn");
  for (const b of [toggle, wholeBtn, zoom, ground, warn]) b.type = "button";
  const key = el("div", "key");
  // A dot a unit, a square a building; blue the player's, red others'; the white box the top screen.
  const rows: [string, string[]][] = [
    ["Yours", [MARK_COLOURS[1]!, MARK_COLOURS[3]!]],
    ["Others'", [MARK_COLOURS[2]!, MARK_COLOURS[4]!]],
    ["Top screen", [""]],
  ];
  for (const [label, colours] of rows) {
    const row = el("span");
    colours.forEach((colour, i) => {
      const swatch = el("i");
      if (!colour) swatch.style.border = "2px solid #ffffff";
      else {
        swatch.style.background = colour;
        if (i === 0) swatch.style.borderRadius = "50%";
      }
      row.append(swatch);
    });
    row.append(label);
    key.append(row);
  }
  const note = el("div", "note");
  options.append(zoom, ground, key);
  options.hidden = true;
  toggle.setAttribute("aria-expanded", "false");
  toggle.addEventListener("click", () => {
    options.hidden = !options.hidden;
    toggle.setAttribute("aria-expanded", String(!options.hidden));
  });
  controls.append(options, toggle);
  box.append(artBox, controls, wholeBtn, note, warn);
  root.replaceChildren(box);
  const s: MapState = {
    box,
    artBox,
    artCanvas,
    art: new ArtMapCanvas(artCanvas, "fit"),
    flat,
    controls,
    zoom,
    ground,
    wholeBtn,
    note,
    warn,
    view: null,
    size: null,
    tools: undefined,
    flatWin: null,
    loadingKey: "",
  };
  const mm = () => s.size?.mm ?? 4;
  const gestured = () => setTimeout(() => showWhole(s), 0);
  artCanvas.addEventListener("pointerup", gestured);
  artCanvas.addEventListener("wheel", gestured);
  warn.addEventListener("click", () => {
    const w = s.view?.warnings?.[0];
    if (w) jumpTo(s, w.x, w.y);
  });
  wholeBtn.addEventListener("click", () => {
    whole++;
    paint(s);
  });
  zoom.addEventListener("click", () => {
    near = !near;
    paint(s);
  });
  ground.addEventListener("click", () => {
    keep(ALL_KEY, kept(ALL_KEY) === "1" ? "0" : "1");
    paint(s);
  });
  // A tap on the art: the place under it, from the canvas's own view (ArtMapCanvas.paint sets these).
  onTap(artCanvas, mm, (x, y) => {
    const scale = Number(artCanvas.dataset.scale),
      cx = Number(artCanvas.dataset.cx),
      cy = Number(artCanvas.dataset.cy);
    if (!(scale > 0)) return;
    const vw = parseFloat(artCanvas.style.width) || artCanvas.clientWidth,
      vh = parseFloat(artCanvas.style.height) || artCanvas.clientHeight;
    jumpTo(s, (x - vw / 2) / scale + cx, (y - vh / 2) / scale + cy);
  });
  onTap(flat, mm, (x, y) => {
    const w = s.flatWin;
    if (!w) return;
    const dpr = globalThis.devicePixelRatio || 1;
    jumpTo(s, (w.x + (x * dpr) / w.cell) * SQUARE_PIXELS, (w.y + (y * dpr) / w.cell) * SQUARE_PIXELS);
  });
  states.set(root, s);
  return s;
}

/** "Whole map" is offered only while the map is zoomed in. */
function showWhole(s: MapState): void {
  const v = s.art.state();
  const fit = v.mapW > 0 ? Math.min(v.viewW / v.mapW, v.viewH / v.mapH) : 0;
  s.wholeBtn.hidden = s.artCanvas.hidden || !(v.scale > fit * 1.01);
}

/** The units' pictures decoded (one battlefield at a time, so only the latest is kept). */
let unitArt: { key: string; images: (HTMLCanvasElement | null)[]; places: { x: number; y: number; image: number }[] } | null = null;

function unitCanvases(units: DuneViews["units"]): typeof unitArt {
  if (!units) return null;
  if (unitArt?.key === units.key) return unitArt;
  const bytes = base64ToBytes(units.b64);
  const pic = bytes ? decodeUnits(bytes) : null;
  if (!pic) return unitArt;
  const rgb = cramPaletteRgb(pic.cram);
  const images = pic.images.map((img) => {
    if (img.width === 0 || img.height === 0) return null;
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const data = new ImageData(img.width, img.height);
    for (let i = 0; i < img.pixels.length; i++) {
      const v = img.pixels[i];
      if (v === CLEAR) continue;
      data.data[i * 4] = rgb[v * 3];
      data.data[i * 4 + 1] = rgb[v * 3 + 1];
      data.data[i * 4 + 2] = rgb[v * 3 + 2];
      data.data[i * 4 + 3] = 255;
    }
    c.getContext("2d")!.putImageData(data, 0, 0);
    return c;
  });
  unitArt = { key: units.key, images, places: pic.places };
  return unitArt;
}

/** The units in their own pictures, scaled with the ground, and the top screen's thin box. */
function drawUnits(o: ArtOverlayContext, units: DuneViews["units"], screen: DuneViews["screen"], mm: number): void {
  const { ctx, dpr, scale } = o;
  const art = unitCanvases(units);
  if (art) {
    ctx.imageSmoothingEnabled = false;
    for (const p of art.places) {
      const img = art.images[p.image];
      if (!img) continue;
      const a = o.toCanvas(p.x, p.y);
      ctx.drawImage(
        img,
        Math.round(a.x),
        Math.round(a.y),
        Math.max(1, Math.round(img.width * scale * dpr)),
        Math.max(1, Math.round(img.height * scale * dpr)),
      );
    }
  }
  if (screen) {
    const a = o.toCanvas(screen.x, screen.y);
    const b = o.toCanvas(screen.x + screen.width, screen.y + screen.height);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(1, 0.25 * mm) * dpr;
    ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  }
}

function paint(s: MapState): void {
  const view = s.view,
    size = s.size;
  if (!view || !size) return;
  const mission = duneReady(view.map);
  const noRadar = mission && waitsForRadar(view);
  // With no radar the panel keeps its place and says why, as with no mission.
  const ready = mission && !noRadar;
  const flatLook = (kept(LOOK_KEY) ?? lookFallback) === "flat";
  const picture = ready && !flatLook ? pictureFor(s) : null;
  const useArt = picture !== null;
  s.artBox.hidden = !ready;
  s.controls.hidden = !ready || useArt;
  if (!ready) s.wholeBtn.hidden = true;
  s.zoom.textContent = near ? "Zoom: near the view" : "Zoom: whole map";
  s.ground.textContent = kept(ALL_KEY) === "1" ? "Ground: shown" : "Ground: as the game";
  const warning = mission ? view.warnings?.[0] : undefined;
  s.warn.hidden = !warning || !!view.jump.note;
  s.warn.textContent = warning?.text ?? "";
  s.note.hidden = ready && !view.jump.note;
  s.note.classList.toggle("refused", ready && !!view.jump.note);
  s.note.textContent = noRadar ? NO_RADAR : !ready ? "No mission: the map shows during one." : view.jump.note;
  if (!ready) return;
  if (useArt) {
    s.flat.hidden = true;
    s.flatWin = null;
    s.artCanvas.hidden = false;
    const pic = picture!;
    const { width: viewW, height: viewH } = size;
    const target = view.screen ? { x: view.screen.x + view.screen.width / 2, y: view.screen.y + view.screen.height / 2 } : null;
    const units = view.units,
      screen = view.screen,
      mm = size.mm;
    s.art.update({
      areaKey: `dune:${view.map.left},${view.map.top},${view.map.width}x${view.map.height}:${whole}:${viewW}x${viewH}`,
      picture: pic,
      viewW,
      viewH,
      target,
      // The view follows the top screen at the scale chosen; a drag or pinch holds it a while.
      holdMs: HOLD_MS,
      overlay: (o) => drawUnits(o, units, screen, mm),
    });
    showWhole(s);
    return;
  }
  s.artCanvas.hidden = true;
  s.wholeBtn.hidden = true;
  s.flat.hidden = false;
  const win = near ? nearView(view.map, NEAR.width, NEAR.height) : wholeMap(view.map);
  const cell = fitSquares(s.flat, win.width, win.height, size, size.mm, Infinity);
  s.flatWin = { ...win, cell };
  drawDune(s.flat.getContext("2d")!, view.map, cell, kept(ALL_KEY) === "1", win);
}

const mapPanel: PagePanel<DuneViews> = {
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

/** Seconds of the game's clock a mission's Goal comes forward, and until when the map follows it. */
export const GOAL_SECONDS = 25;
const MAP_SECONDS = 30;

export function followed(views: DuneViews): string | null {
  if (views.build?.menu.open) return "build";
  const goal = views.goal;
  if (!goal?.on || !views.playing) return null;
  if (goal.seconds < GOAL_SECONDS) return "goal";
  return goal.seconds < MAP_SECONDS && !waitsForRadar(views) ? "map" : null;
}

export const pagePanels: PagePanels<DuneViews> = {
  oneScreenTabs: { side: "left" },
  observe: async (context) => new DunePanelObserver(context.store, context.rom),
  style: STYLE + PAGES_STYLE + look.css,
  // The Build panel (buildpanel.ts): what the buildings offer, compared. The Status panel (statuspanel.ts):
  // warnings and both sides. Goal and Rules (pages.ts): the mission, and the rules the game does not tell.
  // Every panel wears the game's own look by default (panelstyle.ts); Display > Second screen theme gives the Standard look.
  panels: [mapPanel, buildPanel, statusPanel, goalPanel, rulesPanel].map((p) => look.wrap(p)),
  dress: (p) => look.wrap(p),
  // A building's menu brings the Build panel, a mission's first seconds the Goal, then the map where it
  // can be seen; otherwise the panel on show stays.
  follow: (views) => followed(views),
  displaySettings: [...DISPLAY_SETTINGS, look.display],
};
