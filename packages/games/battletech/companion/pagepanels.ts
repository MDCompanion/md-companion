// BattleTech's panels: the mech, the missions and the mission map / live radar. The page host feeds
// panels.ts's btViews, the same as the Node host's (host.ts); the map is drawn by draw.ts, the same
// as the page beside the game on the PC, and the live radar by radar.ts. Three panels, one at a
// time, with a tab strip. Laid out for a handheld's bottom screen: a slim header row with one
// button to flip between the mission map and the live radar (kept in storage), the map or radar as
// large as the surface allows, and the legend in text of 4 layout units (`--mm`) under it behind a
// Key button (closed at first).
//
// Every panel wears the game's own look by default (panelstyle.ts); Display > Second screen theme
// gives the Standard look.

import type { PagePanel, PagePanels, PanelDisplaySetting, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { drewAlready, fitSquares } from "../../shared/panelfit.ts";
import { btViews } from "../panels.ts";
import type { BtViews, MissionMapView } from "../panels.ts";
import { MISSION_LEGEND, drawMission, mechRows, missionCount, missionReady, missionTitle, objectiveMark } from "./draw.ts";
import { RADAR_LEGEND, drawFullRadar, drawRadar, fullRadarCount, radarCount, radarSweepAngle } from "./radar.ts";
import { el } from "../../shared/dom.ts";
import { gameStyleFromEvent } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { look } from "./panelstyle.ts";

/** The page's storage key for the Map tab's look: the static mission map (default) or the live radar. */
export const LOOK_KEY = "sfp.battletech.map-look";
export type MapLook = "map" | "radar";

/** Display-menu option (remembered by player.ts as "sfp.battletech.radarFull"): off by default (circular sweep). */
export const FULL_RADAR_SETTING = "battletech.radarFull";
export const FULL_RADAR_KEY = `sfp.${FULL_RADAR_SETTING}`;

let fallbackLook: MapLook = "map";
let fallbackFullRadar = false;
const settingListeners = new Set<() => void>();

export function keptLook(): MapLook {
  try {
    return localStorage.getItem(LOOK_KEY) === "radar" ? "radar" : "map";
  } catch {
    return fallbackLook;
  }
}

export function keepLook(look: MapLook): void {
  fallbackLook = look;
  try {
    localStorage.setItem(LOOK_KEY, look);
  } catch {
    // no storage: the setting lasts until the page closes
  }
}

export function keptFullRadar(): boolean {
  try {
    return localStorage.getItem(FULL_RADAR_KEY) === "on";
  } catch {
    return fallbackFullRadar;
  }
}

export function keepFullRadar(on: boolean): void {
  fallbackFullRadar = on;
  try {
    localStorage.setItem(FULL_RADAR_KEY, on ? "on" : "off");
  } catch {
    // no storage: the setting lasts until the page closes
  }
  for (const fn of settingListeners) fn();
}

export const DISPLAY_SETTINGS: readonly PanelDisplaySetting[] = [
  {
    key: FULL_RADAR_SETTING,
    label: "Whole-map radar",
    choices: [
      { value: "off", label: "Off" },
      { value: "on", label: "On" },
    ],
    normal: "off",
    hint: () => "On shows the whole mission map with all marks lit. Off shows the circular radar sweep.",
    changed: (value) => keepFullRadar(value === "on"),
  },
];

const STYLE = `
  .btech { display: flex; flex-direction: column; align-items: center; gap: calc(var(--mm) * 1); width: 100%; height: 100%; }
  .btech-head { display: flex; align-items: center; gap: calc(var(--mm) * 1.5); width: 100%; height: calc(var(--mm) * 12); flex: none; }
  .btech-head .note { flex: 1; min-width: 0; }
  .btech-head button { flex: none; min-width: calc(var(--mm) * 12); height: calc(var(--mm) * 12); border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; font-size: calc(var(--mm) * 4); cursor: pointer; padding: 0 calc(var(--mm) * 1.8); white-space: nowrap; }
  .btech canvas { flex: none; display: block; background: #0b0d12; image-rendering: pixelated; }
  .btech canvas.radar { background: #040805; image-rendering: auto; }
  .btech .note { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5); color: #9aa3b5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  .btech .note.key { flex: none; white-space: normal; text-align: center; }
  .btech [hidden] { display: none !important; }
  .btech.text { align-items: stretch; gap: 0; font-size: calc(var(--mm) * 4.4); line-height: calc(var(--mm) * 5.6); }
  .btech.text > * { flex: none; }
  .btech .title { font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .btech .rows { display: grid; grid-template-columns: 1fr auto 1fr auto; column-gap: calc(var(--mm) * 2.5); font-variant-numeric: tabular-nums; }
  .btech .rows span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .btech .rows b:nth-child(4n+2) { margin-right: calc(var(--mm) * 2); }
  .btech .rows b { font-weight: 650; color: #c5cad6; text-align: right; }
  .btech .warn { color: #ffcc4d !important; }
  .btech .bad { color: #ff6b5e !important; }
  .btech .goal { display: grid; grid-template-columns: calc(var(--mm) * 5) 1fr auto; column-gap: calc(var(--mm) * 1.5); }
  .btech .goal.done { color: #7f8899; }
  .btech .goal.now { color: #ffffff; font-weight: 650; }
  .btech .goal b { font-weight: 650; font-variant-numeric: tabular-nums; }
`;

/** The slim header row (12, a thumb's button) and the gap under it (1), in layout units. */
const CHROME_MM = 13;
/** The gap above the legend while the Key is open. */
const KEY_GAP_MM = 1;

interface MapState {
  box: HTMLElement;
  canvas: HTMLCanvasElement;
  note: HTMLElement;
  key: HTMLElement;
  lookBtn: HTMLButtonElement;
  keyBtn: HTMLButtonElement;
  /** The legend shown; closed at first, so the map has the room. */
  keyOpen: boolean;
  view: MissionMapView | null;
  size: PanelSize | null;
  lastKey: string;
  raf: number | null;
}

const mapStates = new WeakMap<HTMLElement, MapState>();

/** The height the header and gaps take, and the legend as tall as it is drawn while the Key is open. */
export function chromeHeight(s: Pick<MapState, "key">, size: PanelSize): number {
  return CHROME_MM * size.mm + (s.key.hidden ? 0 : KEY_GAP_MM * size.mm + (s.key.offsetHeight || 0));
}

function stopRadarLoop(s: MapState): void {
  if (s.raf !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(s.raf);
  s.raf = null;
}

function paintRadarFrame(s: MapState, nowMs: number): void {
  const view = s.view;
  const size = s.size;
  if (!view || !size || !missionReady(view)) return;
  const availH = Math.max(16, size.height - chromeHeight(s, size));
  const sideCss = Math.max(16, Math.floor(Math.min(size.width, availH)));
  const dpr = globalThis.devicePixelRatio || 1;
  const sidePx = Math.max(16, Math.round(sideCss * dpr));
  if (s.canvas.width !== sidePx || s.canvas.height !== sidePx) {
    s.canvas.width = sidePx;
    s.canvas.height = sidePx;
    s.canvas.style.width = `${sideCss}px`;
    s.canvas.style.height = `${sideCss}px`;
  }
  const ctx = s.canvas.getContext("2d");
  if (ctx) drawRadar(ctx, view, sidePx, radarSweepAngle(nowMs), dpr);
}

function ensureRadarLoop(s: MapState): void {
  if (s.raf !== null || typeof requestAnimationFrame !== "function") return;
  const tick = (t: number) => {
    s.raf = null;
    // Not shown (another panel, or the panels closed over the game): stop. The next draw starts the loop again.
    if (!s.box.getClientRects().length || keptLook() !== "radar" || keptFullRadar() || !s.view || !missionReady(s.view)) return;
    paintRadarFrame(s, t);
    s.raf = requestAnimationFrame(tick);
  };
  s.raf = requestAnimationFrame(tick);
}

function paintFullRadarFrame(s: MapState): void {
  const view = s.view;
  const size = s.size;
  if (!view || !size || !missionReady(view)) return;
  const availH = Math.max(16, size.height - chromeHeight(s, size));
  const scale = Math.min(size.width / view.width, availH / view.height);
  const cssW = Math.max(16, Math.floor(view.width * scale));
  const cssH = Math.max(16, Math.floor(view.height * scale));
  const dpr = globalThis.devicePixelRatio || 1;
  const pxW = Math.max(16, Math.round(cssW * dpr));
  const pxH = Math.max(16, Math.round(cssH * dpr));
  if (s.canvas.width !== pxW || s.canvas.height !== pxH) {
    s.canvas.width = pxW;
    s.canvas.height = pxH;
    s.canvas.style.width = `${cssW}px`;
    s.canvas.style.height = `${cssH}px`;
  }
  const ctx = s.canvas.getContext("2d");
  if (ctx) drawFullRadar(ctx, view, pxW, pxH, dpr);
}

function paintMapPanel(s: MapState, force = false): void {
  const view = s.view;
  const size = s.size;
  if (!view || !size) return;
  const look = keptLook();
  const isRadar = look === "radar";
  const fullRadar = isRadar && keptFullRadar();
  const ready = missionReady(view);
  s.lookBtn.textContent = isRadar ? "Radar" : "Mission";
  s.lookBtn.setAttribute("aria-label", isRadar ? "Switch to mission map" : "Switch to live radar");
  s.canvas.hidden = !ready;
  s.key.hidden = !ready || !s.keyOpen;
  s.keyBtn.hidden = !ready;
  s.keyBtn.setAttribute("aria-expanded", String(s.keyOpen));
  s.canvas.classList.toggle("radar", isRadar);
  s.note.textContent = !ready
    ? "No mission: the map shows while the mech is on one."
    : fullRadar
      ? fullRadarCount(view)
      : isRadar
        ? radarCount(view)
        : missionCount(view);
  s.key.textContent = isRadar ? RADAR_LEGEND : MISSION_LEGEND;
  if (!ready) {
    stopRadarLoop(s);
    s.lastKey = "";
    return;
  }
  if (isRadar && !fullRadar) {
    s.lastKey = "";
    paintRadarFrame(s, typeof performance !== "undefined" ? performance.now() : 0);
    ensureRadarLoop(s);
    return;
  }
  stopRadarLoop(s);
  // The legend's height too: the Game look marks the panel and draws it again with taller letters.
  const drawKey = `${fullRadar ? "full" : "map"}|${size.width}x${size.height}@${size.mm}|${s.key.offsetHeight}|${JSON.stringify(view)}`;
  if (!force && s.lastKey === drawKey) return;
  s.lastKey = drawKey;
  if (fullRadar) {
    paintFullRadarFrame(s);
    return;
  }
  const cell = fitSquares(
    s.canvas,
    view.width,
    view.height,
    { width: size.width, height: Math.max(16, size.height - chromeHeight(s, size)) },
    size.mm,
  );
  // Marks at least 1.5 units across each way from their middle, to be seen at arm's length.
  drawMission(s.canvas.getContext("2d")!, view, cell, 1.5 * size.mm * (globalThis.devicePixelRatio || 1));
}

function buildMapPanel(root: HTMLElement): MapState {
  const box = el("div", "btech mapbox");
  const head = el("div", "btech-head");
  const note = el("div", "note");
  const lookBtn = el("button", "look", "Mission");
  lookBtn.type = "button";
  const keyBtn = el("button", "keyb", "Key");
  keyBtn.type = "button";
  head.append(note, keyBtn, lookBtn);
  const canvas = document.createElement("canvas");
  const key = el("div", "note key");
  box.append(head, canvas, key);
  root.replaceChildren(box);
  const s: MapState = { box, canvas, note, key, lookBtn, keyBtn, keyOpen: false, view: null, size: null, lastKey: "", raf: null };
  keyBtn.addEventListener("click", () => {
    s.keyOpen = !s.keyOpen;
    paintMapPanel(s, true);
  });
  lookBtn.addEventListener("click", () => {
    keepLook(keptLook() === "radar" ? "map" : "radar");
    paintMapPanel(s, true);
  });
  const onSetting = () => {
    if (!s.box.isConnected) {
      settingListeners.delete(onSetting);
      return;
    }
    paintMapPanel(s, true);
  };
  settingListeners.add(onSetting);
  if (typeof window !== "undefined") {
    const onStorage = (e: StorageEvent) => {
      if (!s.box.isConnected) {
        window.removeEventListener("storage", onStorage);
        return;
      }
      if (e.key === FULL_RADAR_KEY || e.key === LOOK_KEY) paintMapPanel(s, true);
    };
    window.addEventListener("storage", onStorage);
  }
  mapStates.set(root, s);
  return s;
}

const mapPanel: PagePanel<BtViews> = {
  id: "map",
  title: "Map",
  tabLabel: (views) => (views.mech.on ? views.mech.planet || `Mission ${views.mech.mission}` : null),
  draw(root, views, size) {
    const made = mapStates.get(root);
    const s = made && made.box.parentElement === root ? made : buildMapPanel(root);
    s.view = views.map;
    s.size = size;
    paintMapPanel(s);
  },
};

/** A text panel's box, made once: a title line and a body. */
function textBox(root: HTMLElement, kind: string): { box: HTMLElement; title: HTMLElement; body: HTMLElement } {
  let box = root.querySelector<HTMLElement>(`.btech.${kind}`);
  if (!box) {
    box = el("div", `btech text ${kind}`);
    box.append(el("div", "title"), el("div", "body"));
    root.replaceChildren(box);
  }
  return { box, title: box.querySelector<HTMLElement>(".title")!, body: box.querySelector<HTMLElement>(".body")! };
}

const mechPanel: PagePanel<BtViews> = {
  id: "mech",
  title: "Mech",
  draw(root, views, size) {
    const { box, title, body } = textBox(root, "mech");
    if (drewAlready(box, views.mech, size)) return;
    title.textContent = views.mech.on ? missionTitle(views.mech) : "No mission: the mech shows while one is played.";
    fillMech(body, views);
  },
};

const missionsPanel: PagePanel<BtViews> = {
  id: "missions",
  title: "Missions",
  draw(root, views, size) {
    const { box, title, body } = textBox(root, "missions");
    if (drewAlready(box, views.missions, size)) return;
    title.textContent = views.missions.on ? missionTitle(views.missions) : "No mission: the objectives show while one is played.";
    fillMissions(body, views);
  },
};

/** The mech's rows into `body` (also the PC column's, page.ts). */
export function fillMech(body: HTMLElement, views: BtViews): void {
  body.className = "body rows";
  body.replaceChildren();
  for (const r of mechRows(views.mech)) body.append(el("span", r.level ?? "", r.label), el("b", r.level ?? "", r.value));
}

/** The objectives into `body` (also the PC column's, page.ts). */
export function fillMissions(body: HTMLElement, views: BtViews): void {
  body.className = "body goals";
  body.replaceChildren();
  for (const o of views.missions.objectives) {
    const line = el("div", `goal${o.done ? " done" : o.now ? " now" : ""}`);
    line.append(el("span", "", objectiveMark(o)), el("span", "", o.text), el("b", "", o.count ?? ""));
    body.append(line);
  }
}

type BtPageViews = BtViews & { gameStyle: GameStyleView | null };

export const pagePanels: PagePanels<BtPageViews> = {
  oneScreenTabs: {},
  // The same views as the Node host's, with the game look its watcher sends (gamestyle.ts).
  async observe() {
    const read = btViews();
    let gameStyle: GameStyleView | null = null;
    let ram: Uint8Array | null = null;
    let looked: Uint8Array | null = null;
    let last = read(new Uint8Array(0));
    return {
      take(_frame, snapshot, events) {
        for (const e of events) gameStyle = gameStyleFromEvent(e) ?? gameStyle;
        if (snapshot) ram = snapshot;
      },
      // Work RAM is read only when the views are asked for, and only once a snapshot.
      views() {
        if (ram && ram !== looked) {
          looked = ram;
          last = read(ram);
        }
        return { ...last, gameStyle };
      },
    };
  },
  style: STYLE + look.css,
  panels: [mapPanel, mechPanel, missionsPanel].map((p) => look.wrap(p)),
  dress: (p) => look.wrap(p),
  displaySettings: [...DISPLAY_SETTINGS, look.display],
};
