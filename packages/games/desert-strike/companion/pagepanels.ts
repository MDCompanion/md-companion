// The Strike games' panels: what the game's own pause screen shows, live and without pausing.
// Level: the map (the level in the game's own art as one still picture that drags and pinches, the
// helicopter's arrow live on it, or the flat map) with a key that slides in over the map's right
// side, whose kinds of mark are shown and hidden by a tap, and one list at a time as the game's own
// map has it. Status and missions, on one screen with nothing to scroll: fuel, armour, lives, load,
// the three weapons' rounds, the score and the campaign, then each mission with the game's own word
// for its state, and on a tap its briefing and targets. The page host feeds panels.ts's
// strikeViews, the same observer as the Node host's (host.ts); the marks are drawn by draw.ts.
// Jungle Strike uses these panels with its own facts (../../jungle-strike/companion/pagepanels.ts).
//
// Laid out for the Duo's bottom screen: one panel
// at a time, sizes in layout units (`--mm`): body text 5, secondary 4, headings 5.5, buttons 10
// (rows to tap at least 8), pages of whole lines. Each panel makes its elements once and draws
// again only when its own view changed: the host repeats the views once a second.

import type { PagePanel, PagePanels, PanelSetup, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { base64ToBytes, bytesToBase64 } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../../shared/artmappanel.ts";
import { drewAlready, fitSquares } from "../../shared/panelfit.ts";
import { DEFAULT_HIDDEN, SETTINGS_NAME, keptHidden, keptSimple, strikeViews } from "../panels.ts";
import type { ArtInfo, LegendLine, StatusFacts, StatusView, StrikeViews } from "../panels.ts";
import type { StrikeFacts } from "../level.ts";
import { DESERT_STATUS } from "../panels.ts";
import { DESERT_LEVEL } from "../module.ts";
import {
  arrowLength,
  briefText,
  drawLevel,
  drawMark,
  drawMarks,
  hiddenMissions,
  keyKinds,
  missionDone,
  legendRows,
  levelReady,
  markLook,
  missionState,
  plainWords,
  statusRows,
} from "./draw.ts";
import { drawArrow } from "../../shared/arrow.ts";
import type { MapLook } from "./draw.ts";
import type { LevelView } from "../panels.ts";
import { el } from "../../shared/dom.ts";
import { gameStyleFromEvent } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import type { PanelStyle } from "../../shared/panelstyle.ts";
import { DESERT_PANEL_STYLE } from "./panelstyle.ts";
import { PAUSE_NAME, PAUSE_PANELS, PAUSE_STYLE } from "./pausepanels.ts";
import { MISSION_SHOT_EVENT, PAUSE_PAGES, pauseShotsFromEvent, stepMission, wantPauseShots } from "../pauseshots.ts";
import { LOW_FIGURES } from "../pause.ts";
import type { LowFigure } from "../pause.ts";

/** The level's picture as the observer keeps it for the panels: `{ key, b64 }`, the packed picture (shared/artmap.ts) in base64. */
export const ART_NAME = "artmap.json";
/** After a drag, pinch or wheel the map holds its view this long, then follows the helicopter again (or at once on the centre button). */
export const HOLD_MS = 5000;

const STYLE = `
  .strike { display: flex; gap: calc(var(--mm) * 3); width: 100%; height: 100%; }
  .strike canvas { flex: none; display: block; background: #0b0d12; image-rendering: pixelated; }
  .strike .title { font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .strike .rows { display: grid; grid-template-columns: auto 1fr; column-gap: calc(var(--mm) * 3); font-variant-numeric: tabular-nums; }
  .strike .rows b { font-weight: 650; color: #c5cad6; text-align: right; }
  .strike .note { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #9aa3b5; }
  .strike button { box-sizing: border-box; min-height: calc(var(--mm) * 10); min-width: calc(var(--mm) * 10); border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; padding: 0 calc(var(--mm) * 2); cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .strike button:disabled { opacity: 0.35; cursor: default; }
  .strike button.on { border-color: #6ea8ff; background: #17263f; }
  .strike [hidden] { display: none !important; }
  .strike .key { display: flex; flex-direction: column; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); min-height: 0; min-width: 0; overflow: hidden; }
  .strike .key .krow { display: flex; align-items: center; column-gap: calc(var(--mm) * 1.2); flex: none; }
  .strike .key canvas { background: none; flex: none; width: calc(var(--mm) * 3.6); height: calc(var(--mm) * 3.6); }
  .strike .key span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .strike .key b { flex: none; font-weight: 650; color: #c5cad6; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .strike .key .goal { color: #ffd9d4; font-weight: 650; }
  .strike .more { color: #9aa3b5; }

  /* The figures over the map and the key in a column from the top beside them (the figures end at its left edge); the map under both, the bar under all. */
  .strike.map { display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto minmax(0, 1fr) auto; gap: 0; position: relative; }
  .strike.map.shut .strip, .strike.map.under .strip { grid-column: 1 / 3; }
  .strike.map.under .sheet { grid-row: 2 / 3; }
  .strike.map.under .sheet { grid-auto-columns: minmax(0, max-content); }
  .strike.map.under .sheet button { padding: 0 calc(var(--mm) * 0.5); min-width: 0; }
  .strike.map.under .sheet span { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .strike.map .strip { grid-area: 1 / 1; font-size: calc(var(--mm) * 5.2); line-height: calc(var(--mm) * 6.4); color: #9aa3b5; font-variant-numeric: tabular-nums; }
  .strike.map .strip .line { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: calc(var(--mm) * 4); }
  .strike.map .strip b { color: #dfe4ec; font-weight: 650; }
  .strike.map .strip span { white-space: nowrap; }
  .strike.map .box { grid-area: 2 / 1 / 3 / 3; min-height: 0; position: relative; overflow: hidden; display: flex; align-items: center; justify-content: center; }
  .strike.map .bar { grid-area: 3 / 1 / 4 / 3; display: flex; gap: calc(var(--mm) * 1.5); height: calc(var(--mm) * 12); }
  .strike.map .bar .cat { flex: 1; min-width: 0; text-align: center; font-size: calc(var(--mm) * 4); padding: 0 calc(var(--mm) * 1); }
  .strike.map .bar .centre { padding: 0; font-size: calc(var(--mm) * 6); }
  .strike.map { overflow: hidden; }
  .strike.map .sheet { position: relative; grid-area: 1 / 2 / 3 / 3; margin-bottom: calc(var(--mm) * 0.5); box-sizing: border-box; padding: calc(var(--mm) * 0.5); background: #141821; border-left: 2px solid #333a4a; display: grid; grid-auto-flow: column; grid-auto-columns: max-content; align-content: start; transform: translateX(105%); visibility: hidden; transition: transform 0.18s ease-out, visibility 0s 0.18s; }
  .strike.map .sheet.open { transform: none; visibility: visible; transition: transform 0.18s ease-out; }
  @media (prefers-reduced-motion: reduce) { .strike.map .sheet, .strike.map .sheet.open { transition: none; } }
  .strike.map .sheet button { display: flex; align-items: center; column-gap: calc(var(--mm) * 1.5); text-align: left; font-size: calc(var(--mm) * 4); padding: 0 calc(var(--mm) * 1.5); min-height: 0; }
  .strike.map .sheet button.off { color: #6d7586; background: #12151c; }
  .strike.map .sheet button.turn { justify-content: center; }
  .strike.map .sheet button.off canvas { opacity: 0.3; }
  .strike.map .sheet canvas { background: none; width: calc(var(--mm) * 3.6); height: calc(var(--mm) * 3.6); }
  .strike.map .sheet span { flex: none; white-space: nowrap; }
  .strike.map .bar .set { flex: 1; min-width: 0; font-size: calc(var(--mm) * 4); padding: 0 calc(var(--mm) * 1); white-space: normal; line-height: calc(var(--mm) * 4.6); }

  .strike.list { flex-direction: column; gap: calc(var(--mm) * 1); }
  /* Each column only as wide as its longest row, the room to spare between columns. */
  .strike.list .items { flex: 1; min-height: 0; display: flex; justify-content: space-between; gap: calc(var(--mm) * 1); overflow: hidden; }
  .strike.list .items button { flex: none; display: flex; align-items: center; column-gap: calc(var(--mm) * 1); text-align: left; height: calc(var(--mm) * 10); }
  .strike.list .items button canvas { background: none; width: calc(var(--mm) * 4.5); height: calc(var(--mm) * 4.5); }
  .strike.list .items button span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 650; }
  .strike.list .items button b { flex: none; font-weight: 400; color: #9aa3b5; }
  .strike.list .items button b.done { color: #7CFC5A; }
  .strike.list .items button b.live { color: #ff9f8f; }
  .strike.list .foot { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 1.5); height: calc(var(--mm) * 12); }
  .strike.list .foot button, .strike.list .head button { height: 100%; }
  .strike.list .foot .note { flex: 1; min-width: 0; max-height: calc(var(--mm) * 10.4); overflow: hidden; }
  .strike.list .head { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 2); height: calc(var(--mm) * 12); }
  .strike.list .head .title { flex: 1; min-width: 0; font-size: calc(var(--mm) * 5.5); }
  .strike.list .head b { flex: none; font-weight: 400; color: #9aa3b5; }
  .strike.list .head b.done { color: #7CFC5A; }
  .strike.list .meta { flex: none; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #9aa3b5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .strike.list .brief { flex: none; overflow: hidden; line-height: calc(var(--mm) * 6.5); }
  .strike.list .figs { flex: none; display: flex; flex-wrap: wrap; column-gap: calc(var(--mm) * 3); line-height: calc(var(--mm) * 6.4); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; color: #9aa3b5; }
  .strike.list .figs span { flex: 1 0 28%; }
  .strike.list .figs b { color: #dfe4ec; font-weight: 650; }
  .strike.list .figs b.low1, .strike.map .strip b.low1 { color: #ffd24a; }
  .strike.list .figs b.low2, .strike.map .strip b.low2 { color: #ff8f7f; }
  .strike.list .items .col { flex: 0 1 auto; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); row-gap: calc(var(--mm) * 1); align-content: start; }
  .strike.list .items .col button { height: auto; min-height: 0; min-width: 0; font-size: calc(var(--mm) * 4); padding: 0 calc(var(--mm) * 1); }
  .strike.list .items .txt { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: space-between; column-gap: calc(var(--mm) * 1); }
  .strike.list .items .txt span { flex: 0 1 auto; white-space: nowrap; }
  .strike.list .items.two .txt { flex-direction: column; align-items: flex-start; justify-content: center; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 3.4); }
  .strike.list .items.two .txt span { flex: none; max-width: 100%; }
`;

const button = (className: string, text: string, press: () => void): HTMLButtonElement => {
  const b = el("button", className, text);
  b.type = "button";
  b.addEventListener("click", press);
  return b;
};

/** A swatch drawn as the map draws the mark of line `index`, `across` layout units wide. */
function swatch(legend: LegendLine[], index: number, mm: number, across = 4.5): HTMLCanvasElement {
  const dpr = globalThis.devicePixelRatio || 1;
  const px = Math.max(8, Math.round(across * mm * dpr));
  const c = el("canvas");
  c.width = c.height = px;
  const look = markLook(legend, index);
  // The swatch keeps the marks' sizes against each other, the largest filling it.
  drawMark(c.getContext("2d")!, look, px / 2, px / 2, Math.max(4, Math.round(((px - 2) * look.size) / 2.6)));
  return c;
}

/**
 * A key: one line each with a swatch drawn as the map draws the mark, the name, and how many are
 * left. `which` picks the missions, the rest, or all (missions first).
 */
export function fillKey(key: HTMLElement, v: LevelView, mm: number, which: "all" | "missions" | "rest" = "all", hide = false): void {
  key.replaceChildren();
  const legend = v.legend ?? [];
  for (const row of legendRows(v, hide)) {
    if (which !== "all" && (which === "missions") !== row.line.mission > 0) continue;
    const line = el("div", "krow");
    line.append(swatch(legend, row.index, mm, 3.6), el("span", row.line.mission > 0 ? "goal" : "", row.text), el("b", "", row.count));
    key.append(line);
  }
  const more = hide && which !== "rest" ? hiddenMissions(v) : 0;
  if (more) key.append(el("div", "krow more", `${more} more not yet revealed`));
}

/**
 * What the player has on show in these panels: one line of the key alone on the map (-1: the kinds
 * chosen with the key), the key open, a mission's detail open (-1: the list) and the pages turned.
 * Kept for the page, not between sessions; the panels of one page share it, so that "Show on map"
 * on the Missions panel sets the Level panel's list.
 */
export const ui = { campaign: -1, only: -1, sheet: true, detail: -1, briefPage: 0, changes: 0, wholeMap: false };

const lastDrawn = new WeakMap<HTMLElement, { views: StrikeViews; tools?: PanelTools; size: PanelSize }>();

/** Draws the panel again after a tap changed `ui` (the views are the last ones). */
function again(box: HTMLElement, draw: PagePanel<StrikeViews>["draw"]): void {
  ui.changes++;
  const last = lastDrawn.get(box);
  if (last && box.parentElement) draw(box.parentElement, last.views, last.size, last.tools);
}

/** A new campaign (or no flight on): the list on show and the open detail were the last campaign's. */
function sameCampaign(map: LevelView): void {
  if (!map.on) Object.assign(ui, { campaign: -1, only: -1, sheet: true, detail: -1, briefPage: 0 });
  else if (map.campaign !== ui.campaign) Object.assign(ui, { campaign: map.campaign, only: -1, detail: -1, briefPage: 0 });
}

const pictures = new Map<string, HTMLCanvasElement>();
let loading = "";
/** What the last picture cost to unpack, for a check in the page. */
export const lastPicture = { key: "", bytes: 0, ms: 0 };

/**
 * The picture the view names, once read from the game's storage. Until then the last one made for
 * the same campaign (a building has just fallen), or null (the flat map is shown); the panel is
 * drawn again when the new one is in.
 */
function artPicture(art: ArtInfo, tools: PanelTools | undefined): HTMLCanvasElement | null {
  const have = pictures.get(art.key);
  if (have) return have;
  const campaign = art.key.slice(0, art.key.indexOf(":") + 1);
  let older: HTMLCanvasElement | null = null;
  for (const [key, canvas] of pictures) if (key.startsWith(campaign)) older = canvas;
  const store = tools?.store;
  if (!store || loading === art.key) return older;
  loading = art.key;
  const retry = () =>
    setTimeout(() => {
      if (loading === art.key) loading = "";
      tools.redraw();
    }, 400);
  void store
    .get(ART_NAME)
    .then((kept) => {
      const t0 = performance.now();
      const record = kept ? (JSON.parse(new TextDecoder().decode(kept)) as { key?: string; b64?: string }) : null;
      const bytes = record && record.key === art.key && typeof record.b64 === "string" ? base64ToBytes(record.b64) : null;
      const canvas = bytes ? artMapCanvas(bytes) : null;
      // Not kept yet (the write is still on its way), or an older level's: look again shortly.
      if (!canvas) return void retry();
      if (pictures.size >= 2) pictures.delete(pictures.keys().next().value!);
      pictures.set(art.key, canvas);
      Object.assign(lastPicture, { key: art.key, bytes: bytes!.length, ms: Math.round((performance.now() - t0) * 10) / 10 });
      loading = "";
      ui.changes++;
      tools.redraw();
    })
    .catch(() => void retry());
  return older;
}

interface MapParts {
  art: ArtMapCanvas;
  artCanvas: HTMLCanvasElement;
  flat: HTMLCanvasElement;
}
const mapParts = new WeakMap<HTMLElement, MapParts>();

/** The class of a figure the game's pause screen would draw in its caution or warning colour now ("" otherwise). */
function lowClass(s: StatusView, figure: LowFigure | undefined): string {
  const level = figure ? s.low?.[figure] : undefined;
  return level ? `low${level}` : "";
}

/** The figures above the map, what the game's pause frame always shows: the helicopter's supplies on one line, each weapon's rounds by its name on the next (both wrap where the panel is narrow). */
function strip(host: HTMLElement, s: StatusView): void {
  host.replaceChildren();
  if (!s.on) return void host.append(el("div", "line", "Press Start to begin a campaign"));
  const line = (...items: [string, number | undefined, LowFigure?][]) => {
    const row = el("div", "line");
    for (const [label, value, figure] of items) {
      const span = el("span", "", `${label} `);
      span.append(el("b", lowClass(s, figure), String(value)));
      row.append(span);
    }
    host.append(row);
  };
  line(["Fuel", s.fuel, "fuel"], ["Armour", s.armour, "armour"], ["Load", s.load], ["Lives", s.lives]);
  if (s.guns !== undefined) line(["Guns", s.guns, "guns"], ["Hydras", s.hydras, "hydras"], ["Hellfires", s.hellfires, "hellfires"]);
}

/** The lines the map's chooser steps through: all the chosen marks (-1) first, then the missions on show, then the other lines. */
export function chooser(views: StrikeViews): number[] {
  return [-1, ...legendRows(views.map, !views.allMissions).map((r) => r.index)];
}

const levelPanel: PagePanel<StrikeViews> = {
  id: "level",
  title: "Level",
  tabLabel: (views) => (views.status.on ? (views.status.campaignName ? `Map: ${views.status.campaignName}` : "Map") : null),
  draw(root, views, size, tools) {
    let box = root.querySelector<HTMLElement>(".strike.map");
    if (!box) {
      box = el("div", "strike map");
      const b = box;
      const artCanvas = el("canvas", "art");
      const flat = el("canvas", "flat");
      const holder = el("div", "box");
      holder.append(artCanvas, flat);
      const step = (by: number) => {
        const last = lastDrawn.get(b);
        if (!last) return;
        const order = chooser(last.views);
        ui.only = order[(Math.max(0, order.indexOf(ui.only)) + by + order.length) % order.length];
        // The whole map, as "Show on map" does, so every mark of the list is in view.
        ui.wholeMap = true;
        again(b, levelPanel.draw);
      };
      const bar = el("div", "bar");
      bar.append(
        button("prev", "◀", () => step(-1)),
        button("cat", "", () => {
          ui.only = -1;
          again(b, levelPanel.draw);
        }),
        button("next", "▶", () => step(1)),
        button("keyb", "Key", () => {
          ui.sheet = !ui.sheet;
          again(b, levelPanel.draw);
        }),
        button("centre", "◎", () => mapParts.get(b)?.art.centre()),
      );
      // With the key open the bar holds the map's look instead.
      bar.prepend(
        button("set look", "", () => {
          const last = lastDrawn.get(b);
          last?.tools?.act({ simple: !last.views.simple });
        }),
      );
      bar.querySelector<HTMLElement>(".centre")!.title = "Centre on the helicopter";
      bar.querySelector<HTMLElement>(".look")!.setAttribute("aria-label", "Map style");
      box.append(el("div", "strip"), holder, bar, el("div", "sheet"));
      root.replaceChildren(box);
      mapParts.set(box, { art: new ArtMapCanvas(artCanvas, "one"), artCanvas, flat });
    }
    const { status, map } = views;
    sameCampaign(map);
    lastDrawn.set(box, { views, tools, size });
    const picture = map.art && !views.simple ? artPicture(map.art, tools) : null;
    if (drewAlready(box, [views, ui.only, ui.sheet, ui.changes, picture ? map.art!.key : ""], size)) return;
    const parts = mapParts.get(box)!;
    const figures = box.querySelector<HTMLElement>(".strip")!;
    const legend = map.legend ?? [];
    // The key: a narrow column from the panel's top that slides in over the map's right side, the
    // figures ending at its left edge (the grid in STYLE); the map stays in use beside it. Filled while shut too (when
    // there is a key), so it slides in already drawn.
    const sheet = box.querySelector<HTMLElement>(".sheet")!;
    const open = ui.sheet && legend.length > 0;
    // In a narrow panel the key goes under the figures, which would have no room beside it.
    const under = size.width < NARROW * size.mm;
    box.classList.toggle("shut", !open);
    box.classList.toggle("under", under);
    const fill = (top: number) => {
      if (legend.length) fillSheet(sheet, views, { width: size.width, height: size.height - top - 12.5 * size.mm }, size.mm, tools);
    };
    if (!under) fill(0);
    strip(figures, status);
    const top = figures.offsetHeight;
    if (under) fill(top);
    if (ui.only >= legend.length) ui.only = -1;
    const look: MapLook = { hidden: views.hidden, only: ui.only };
    const hide = !views.allMissions;
    const ready = levelReady(map);
    // The figures (as measured) and the bar (12 units, about 7 mm on the Duo's glass); no gaps, so
    // the map takes the rest.
    const room = { width: size.width, height: Math.max(40, size.height - top - 12 * size.mm) };
    parts.artCanvas.hidden = !ready || !picture;
    parts.flat.hidden = !ready || !!picture;
    if (ready && picture && map.art) {
      const perPixel = map.art.scale;
      const at = map.at ? { x: ((map.at.x / 10) * 64) / perPixel, y: ((map.at.y / 10) * 64) / perPixel } : null;
      parts.art.update({
        areaKey: `${map.campaign}`,
        picture,
        viewW: room.width,
        viewH: room.height,
        target: at,
        holdMs: HOLD_MS,
        overlay: (o) => {
          // A square of the level (64 world pixels) in canvas pixels. A mark is sized for 1.3
          // layout units a square (a triangle about 2.5 across) until the map is zoomed in past
          // that, then grows with it more slowly.
          const square = (64 / perPixel) * o.scale * o.dpr;
          const unit = Math.max(square * 0.6, 1.3 * size.mm * o.dpr);
          const place = (x: number, y: number): [number, number] => {
            const p = o.toCanvas(((x / 10) * 64) / perPixel, ((y / 10) * 64) / perPixel);
            return [Math.round(p.x), Math.round(p.y)];
          };
          drawMarks(o.ctx, map, place, (m) => Math.max(5, Math.round(m.size * unit)), hide, look);
          if (at && map.at) {
            const p = o.toCanvas(at.x, at.y);
            // Four squares long, as on the flat map, but between 5 and 8 units however far the map
            // is zoomed.
            drawArrow(
              o.ctx,
              p.x,
              p.y,
              map.at.angle,
              Math.round(Math.min(Math.max(arrowLength(square), 5 * size.mm * o.dpr), 8 * size.mm * o.dpr)),
            );
          }
        },
      });
      if (ui.wholeMap) parts.art.showAll();
    }
    if (ready) ui.wholeMap = false;
    if (ready && !(picture && map.art)) {
      const cell = fitSquares(parts.flat, map.width, map.height, room, size.mm, 12);
      // Drawn in whole-pixel squares, then shown as large as the room allows (the level's shape kept).
      const fit = Math.min(room.width / map.width, room.height / map.height, 12 * size.mm);
      parts.flat.style.width = `${map.width * fit}px`;
      parts.flat.style.height = `${map.height * fit}px`;
      drawLevel(parts.flat.getContext("2d")!, map, cell, hide, look);
    }
    const cat = box.querySelector<HTMLButtonElement>(".cat")!;
    const row = legendRows(map).find((r) => r.index === ui.only);
    // Empty while every chosen kind is on show: the arrows step to one line of the key alone, a tap here goes back.
    cat.textContent = row ? `${row.text}${row.line.total ? ` ${row.line.left}/${row.line.total}` : ""}` : "";
    cat.classList.toggle("on", !!row);
    cat.style.visibility = row ? "" : "hidden";
    sheet.classList.toggle("open", open);
    for (const name of ["prev", "next", "cat", "keyb"]) box.querySelector<HTMLButtonElement>(`.${name}`)!.disabled = legend.length === 0;
    for (const name of ["prev", "next", "cat"]) box.querySelector<HTMLButtonElement>(`.${name}`)!.hidden = open;
    box.querySelector<HTMLButtonElement>(".keyb")!.classList.toggle("on", ui.sheet);
    box.querySelector<HTMLButtonElement>(".centre")!.hidden = !picture;
    const lookButton = box.querySelector<HTMLButtonElement>(".look")!;
    lookButton.textContent = views.simple ? "Simple" : "Game art";
    lookButton.hidden = !open || !tools;
  },
};

/** A key row is this tall where every kind fits (5.8 mm on the Duo's glass: the page's unit is 0.58 mm there), and no less than `SHEET_LEAST` (4.7 mm). */
const SHEET_ROW = 10;
const SHEET_LEAST = 8;

/**
 * The key, over the map's right side and only as wide as its rows: a row for each kind of mark,
 * drawn as the map draws it, every kind on the one page (a second column where they do not fit);
 * a tap shows or hides that kind (a hidden one is dimmed). The buildings stay hidden and have no
 * row: the game's art draws them already.
 */
function fillSheet(
  sheet: HTMLElement,
  views: StrikeViews,
  room: { width: number; height: number },
  mm: number,
  tools: PanelTools | undefined,
): void {
  sheet.replaceChildren();
  const legend = views.map.legend ?? [];
  const kinds = keyKinds(views.map).filter((k) => k.key !== "structure");
  const gap = 0.3 * mm;
  const { rows, row } = fitRows(kinds.length, room.height - mm, SHEET_ROW * mm, SHEET_LEAST * mm, gap);
  sheet.style.maxWidth = `${room.width}px`;
  sheet.style.gap = `${gap}px`;
  sheet.style.gridTemplateRows = `repeat(${rows}, minmax(0, ${row}px))`;
  sheet.dataset.rows = String(rows);
  for (const kind of kinds) {
    const off = views.hidden.includes(kind.key);
    const b = button(off ? "off" : "", "", () => tools?.act({ hide: kind.key, on: !off }));
    b.dataset.kind = kind.key;
    b.setAttribute("aria-pressed", String(!off));
    b.append(swatch(legend, kind.index, mm, 3.6), el("span", "", kind.name));
    sheet.append(b);
  }
}

/** A mission's targets in a line: how many are left, and their armour where the records hold it. */
export function targetsLine(line: LegendLine): string {
  if (line.total === 0) return "";
  const left = `${line.left} of ${line.total} left`;
  const armour = (line.targets ?? []).filter((a) => a > 0);
  if (!armour.length) return left;
  const low = Math.min(...armour);
  const high = Math.max(...armour);
  return `${left}, armour ${armour.length <= 4 ? armour.join(", ") : low === high ? String(low) : `${low} to ${high}`}`;
}

/** The figures in the order the summary lays them out, three to a row: what the helicopter carries, its weapons, then the game. */
const FIGURES = ["Fuel", "Armour", "Load", "Guns", "Hydras", "Hellfires", "Lives", "Score", "Campaign"];
/** A row of the summary is this tall where the lists fit (about 7 mm on the Duo's glass), and no less than `ROW_LEAST` (4.7 mm). */
const ROW_MM = 12;
const ROW_LEAST = 8;
/** A panel under this many units wide (a side column on a PC) shows each row's name over its state, and the map its key under the figures. */
const NARROW = 100;

/**
 * Whole rows for lists set side by side in a room `room` pixels tall: as many rows as the longest
 * list has, each `most` pixels tall or less to fit, but no less than `least`; a list longer than
 * that goes on in another column. The rows a column holds, and their height in pixels.
 */
export function fitRows(longest: number, room: number, most: number, least: number, gap: number): { rows: number; row: number } {
  const fit = Math.max(1, Math.floor((room + gap) / (least + gap)));
  const rows = Math.max(1, Math.min(longest, fit));
  return { rows, row: Math.floor(Math.min(most, (room + gap) / rows - gap)) };
}

const statusPanel: PagePanel<StrikeViews> = {
  id: "status",
  title: "Status and missions",
  draw(root, views, size, tools) {
    let box = root.querySelector<HTMLElement>(".strike.list");
    if (!box) {
      box = el("div", "strike list");
      root.replaceChildren(box);
    }
    const b = box;
    lastDrawn.set(box, { views, tools, size });
    const legend = views.map.legend ?? [];
    sameCampaign(views.map);
    if (drewAlready(box, [views.status, legend, views.allMissions, ui.detail, ui.briefPage], size)) return;
    const redraw = () => again(b, statusPanel.draw);
    const mm = size.mm;
    const line = ui.detail >= 0 ? legend[ui.detail] : undefined;
    box.replaceChildren();
    if (line) {
      const head = el("div", "head");
      head.append(
        button("back", "Back", () => {
          ui.detail = -1;
          redraw();
        }),
        el("div", "title", line.mission > 0 ? `${line.mission}. ${line.name}` : line.name),
        el("b", missionDone(line) ? "done" : "", missionState(line)),
      );
      const about = [
        line.title ? plainWords(line.title) : "",
        line.armour !== undefined ? `armour ${line.armour}` : "",
        ...(line.notes ?? []).map((n) => plainWords(n).toLowerCase()),
      ]
        .filter(Boolean)
        .join(", ");
      const meta = el("div", "meta", about);
      const targets = el("div", "meta", targetsLine(line));
      const brief = el("div", "brief", briefText(line.brief ?? ""));
      const foot = el("div", "foot");
      // The head and the foot (12 units each, about 7 mm on the Duo's glass), the four gaps, and
      // the two small lines where there are any.
      const used = 24 * mm + 4 * mm + (about ? 5.2 * mm : 0) + (targets.textContent ? 5.2 * mm : 0);
      const lineHeight = 6.5 * mm;
      const lines = Math.max(1, Math.floor((size.height - used) / lineHeight));
      brief.style.height = `${lines * lineHeight}px`;
      meta.hidden = !about;
      targets.hidden = !targets.textContent;
      box.append(head, meta, targets, brief, foot);
      const pages = Math.max(1, Math.ceil(Math.round(brief.scrollHeight / lineHeight) / lines));
      ui.briefPage = Math.max(0, Math.min(ui.briefPage, pages - 1));
      brief.scrollTop = ui.briefPage * lines * lineHeight;
      box.dataset.lines = String(lines);
      box.dataset.pages = String(pages);
      const up = button("up", "▲", () => {
        ui.briefPage--;
        redraw();
      });
      const down = button("down", "▼", () => {
        ui.briefPage++;
        redraw();
      });
      up.disabled = ui.briefPage === 0;
      down.disabled = ui.briefPage >= pages - 1;
      up.hidden = down.hidden = pages < 2;
      const shown = ui.detail;
      const show = button("show", "Show on map", () => {
        ui.only = shown;
        ui.sheet = false;
        // Some missions have targets far apart (the airfields): the whole map shows them all.
        ui.wholeMap = true;
        ui.changes++;
        tools?.show("level");
      });
      show.hidden = !tools || line.total === 0;
      foot.append(show, el("div", "note", pages > 1 ? `Page ${ui.briefPage + 1} of ${pages}` : ""), up, down);
      return;
    }
    const all = views.status.on ? legendRows(views.map, !views.allMissions) : [];
    const row = (r: (typeof all)[number]): HTMLButtonElement => {
      const item = button("", "", () => {
        ui.detail = r.index;
        ui.briefPage = 0;
        redraw();
      });
      const state = r.line.mission > 0 ? missionState(r.line) : r.count;
      const txt = el("div", "txt");
      txt.append(el("span", "", r.text), el("b", r.line.mission > 0 ? (missionDone(r.line) ? "done" : "live") : "", state));
      item.append(swatch(legend, r.index, mm), txt);
      return item;
    };
    ui.detail = -1;
    const s = views.status;
    const figs = el("div", "figs");
    const figures = s.on ? statusRows(s) : [];
    for (const name of FIGURES) {
      const found = figures.find(([label]) => label === name);
      if (!found) continue;
      const cell = el("span", "", `${name} `);
      cell.append(
        el(
          "b",
          lowClass(
            s,
            LOW_FIGURES.find((f) => f === name.toLowerCase()),
          ),
          found[1],
        ),
      );
      figs.append(cell);
    }
    const lists = [all.filter((r) => r.line.mission > 0), all.filter((r) => r.line.mission === 0 && r.line.brief)].filter((l) => l.length);
    const items = el("div", "items");
    box.append(figs, items);
    if (!lists.length) {
      items.append(el("div", "note", !s.on ? "Press Start to begin a campaign" : "Nothing to list until a flight begins"));
      return;
    }
    // Under the figures (three to a line where they fit, as measured) and a gap (1 unit).
    const grid = fitRows(Math.max(...lists.map((l) => l.length)), size.height - figs.offsetHeight - mm, ROW_MM * mm, ROW_LEAST * mm, mm);
    // Name over state in a narrow panel, where one line would cut the names.
    items.className = `items${size.width < NARROW * mm ? " two" : ""}`;
    box.dataset.rows = String(grid.rows);
    for (const [n, list] of lists.entries())
      for (let at = 0; at < list.length; at += grid.rows) {
        const column = el("div", `col${n ? " rest" : ""}`);
        column.style.gridTemplateRows = `repeat(${grid.rows}, minmax(0, ${grid.row}px))`;
        for (const r of list.slice(at, at + grid.rows)) column.append(row(r));
        items.append(column);
      }
    box.dataset.columns = String(items.children.length);
  },
};

/** The panels for a Strike game with these status words and level facts. */
export function strikePagePanels(
  status: StatusFacts,
  level: StrikeFacts,
  look?: PanelStyle,
  extra: { panels: PagePanel<StrikeViews>[]; style: string } = { panels: [], style: "" },
): PagePanels<StrikeViews> {
  // The missions and the key show only for a game whose object records are known (both Strike games).
  const panels = [levelPanel, statusPanel];
  return {
    open: (setup) => strikeLogic(setup, status, level),
    style: (look ? STYLE + look.css : STYLE) + extra.style,
    // Extra panels (the game's own pause pages) are pictures; wrapped too, so the frame and tab row stay the game's.
    panels: look ? [...panels, ...extra.panels].map((p) => look.wrap(p)) : [...panels, ...extra.panels],
    ...(look ? { displaySettings: [look.display], dress: (p) => look.wrap(p) } : {}),
  };
}

/**
 * The observer with the player's choices, kept as SETTINGS_NAME and changed by a panel's button:
 * the kinds of mark hidden with the key ({ hide, on }; always the buildings) and the map's look
 * ({ simple }; the game's art unless changed). Only the missions the game has revealed are listed. The level's picture, each time it is made, is kept as ART_NAME for the panels.
 */
export function strikeLogic(
  setup: PanelSetup,
  status: StatusFacts,
  level: StrikeFacts,
): { observe(ram: Uint8Array, frame?: number): StrikeViews; act(action: unknown): void; event(ev: HookEvent): void } {
  const kept = setup.kept[SETTINGS_NAME];
  // The key has no row for the buildings, so they stay hidden whatever the kept choice says.
  let hidden = [...new Set([...(kept ? keptHidden(kept) : []), ...DEFAULT_HIDDEN])];
  let simple = keptSimple(kept);
  const observe = strikeViews(setup.rom, status, level, {
    hidden: () => hidden,
    simple: () => simple,
    art: (key, bytes) => setup.keep(ART_NAME, { key, b64: bytesToBase64(bytes) }),
  });
  let gameStyle: GameStyleView | null = null;
  let pauseShots = 0;
  let missionShot = "";
  let lastFrame = -1;
  return {
    // Only once read, so the views stay the Node host's until then.
    observe(ram, frame) {
      const back = frame !== undefined && lastFrame >= 0 && frame < lastFrame;
      if (frame !== undefined) lastFrame = frame;
      const v = observe(ram, frame);
      if (back || !v.status.on) {
        gameStyle = null;
        pauseShots = 0;
        missionShot = "";
      }
      return gameStyle || pauseShots || missionShot
        ? { ...v, ...(gameStyle ? { gameStyle } : {}), ...(pauseShots ? { pauseShots } : {}), ...(missionShot ? { missionShot } : {}) }
        : v;
    },
    event(ev) {
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      if (ev.kind === MISSION_SHOT_EVENT) missionShot = bytesToBase64(ev.data);
      const shots = pauseShotsFromEvent(ev);
      if (shots) {
        pauseShots++;
        const pages: Record<string, string> = {};
        for (const [id, bytes] of Object.entries(shots)) pages[id] = bytesToBase64(bytes);
        setup.keep(PAUSE_NAME, { serial: pauseShots, pages });
      }
    },
    act(action) {
      const a = action as { hide?: unknown; on?: unknown; simple?: unknown; pauseShots?: unknown; missionStep?: unknown } | null;
      // A touch on the Mission picture: the hidden console presses Left or Right (never the game).
      if (a?.missionStep === 1 || a?.missionStep === -1) return void stepMission(a.missionStep);
      // A pause panel is on show: keep the hidden console's pictures coming (not a setting).
      if (a?.pauseShots) return void wantPauseShots(PAUSE_PAGES.find((p) => p.id === a.pauseShots)?.id);
      if (typeof a?.hide === "string" && a.hide.length <= 48 && typeof a.on === "boolean") {
        const key = a.hide;
        hidden = a.on ? [...hidden.filter((h) => h !== key), key] : hidden.filter((h) => h !== key);
      } else if (typeof a?.simple === "boolean") simple = a.simple;
      else return;
      setup.keep(SETTINGS_NAME, { hidden, simple });
    },
  };
}

export const pagePanels: PagePanels<StrikeViews> = {
  ...strikePagePanels(DESERT_STATUS, DESERT_LEVEL, DESERT_PANEL_STYLE, { panels: PAUSE_PANELS, style: PAUSE_STYLE }),
  // The flight has no status display; the pause pages are inside the console's picture.
  oneScreenTabs: {},
};
