// The party and the area map as panels: the page host feeds PS4PanelObserver (artmap.ts and
// panels.ts), and the panel surface (a second screen, the column beside the game on Android, or a
// second window on the PC) draws one of these at a time. Sizes in layout units (`--mm`): most text
// 4, touch targets at least 10.
//
// Phantasy Star IV defaults to the full-area game-art map (shared/artmappanel.ts). The map menu lets
// the player switch between "Game art" and "Simple" (the block map), and toggle "Unexplored: Shown /
// Hidden" on the art map (Hidden for a new IV game).
//
// Phantasy Star II and III reuse STYLE, partyPanel and mapPanelOf. Without a map style no style
// buttons are shown; without `art` the simple map is drawn.

import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { OWN_DRAG_ATTR } from "../../../companion-kit/src/pagepanels.ts";
import { drawArrow } from "../../shared/arrow.ts";
import { cramPaletteRgb, decodeArtMap, recallArtPicture, renderArtMapRows } from "../../shared/artmap.ts";
import { ArtMapCanvas } from "../../shared/artmappanel.ts";
import type { ArtOverlayContext } from "../../shared/artmappanel.ts";
import { PS4PanelObserver } from "../artmap.ts";
import { displayGuidance } from "../guidance.ts";
import { panelViews } from "../panels.ts";
import { mapName } from "../mapnames.ts";
import type { AreaView, ArtPanelView, ChestDetail, MapStyle, PanelViews, Scene, UnexploredMode } from "../panels.ts";
import { areaTitle, CHEST_OPENED, CHEST_SHUT, ZOOM_MAX_CELL, areaPlan, drawArea, drawBattle, drawPartyCard } from "./draw.ts";
import type { MapFit, MapZoom } from "./draw.ts";
import { attachZoom, stepZoom as sharedStepZoom } from "../../shared/mapzoom.ts";
import { PS4_PANEL_STYLE } from "./panelstyle.ts";
import { shopPanel } from "./shop.ts";
import { shopHelper } from "./shophelper.ts";
import { snapToParty, type SnapToParty } from "../../shared/snaptoparty.ts";
import type { DoorLabel } from "../screen.ts";
import { ps4BagPanel } from "./bagpanel.ts";
import { ps4BattlePanel } from "./battlepanel.ts";
import { ps4MapPanel } from "./mappanel.ts";
import { ps4PartyPanel } from "./partypanel.ts";
import { hasQuests, ps4QuestsPanel } from "./questspanel.ts";

/**
 * A wide card's three columns (name and level, HP bar, TP bar) as shares of its width. The two bars
 * are as wide as each other, so figures up to "TP 999 / 999" fit with five members on a phone-sized
 * second screen; names are four letters, so their column is the narrowest.
 */
export const CARD_COLUMNS = [1, 1.4, 1.4] as const;

// The tall PC column has smaller layout units, so it needs a bigger vertical allowance for a
// comfortable button, with a slimmer row on the landscape second screen.
const HEAD_MM = 9;
const COLUMN_HEAD_MM = 11;

/** The party card and the map; Phantasy Star II and III draw theirs with the same classes. */
export const STYLE = `
  .ps4-party { display: flex; flex-direction: column; gap: calc(var(--mm) * 1); height: 100%; }
  /* Five members (Phantasy Star IV): a closer gap, so five full cards fit the second screen with room to spare. */
  .ps4-party.five { gap: calc(var(--mm) * 0.5); }
  .ps4-party .card { flex: 1 1 0; max-height: calc(var(--mm) * 13); display: grid; grid-template-columns: ${CARD_COLUMNS.map((fr) => `minmax(0, ${fr}fr)`).join(" ")}; column-gap: calc(var(--mm) * 2); align-items: center; }
  /* A card is never squeezed below its contents (no min-height: 0), so cards that do not fit are cut off at the bottom of the panel rather than drawn over each other. */
  .ps4-party .who { display: flex; flex-direction: column; min-width: 0; }
  .ps4-party .who b { font-weight: 650; line-height: calc(var(--mm) * 5.2); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .ps4-party .who small { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 4.2); color: #9aa3b5; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .ps4-party .bar { position: relative; display: block; height: calc(var(--mm) * 6); background: #2a2f3b; border-radius: calc(var(--mm) * 1); overflow: hidden; }
  .ps4-party .bar i { position: absolute; left: 0; top: 0; bottom: 0; background: #3f8a52; }
  .ps4-party .bar.tp i { background: #3d6aa8; }
  .ps4-party .bar em { position: relative; display: block; font-style: normal; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 6); padding: 0 calc(var(--mm) * 1.2); white-space: nowrap; font-variant-numeric: tabular-nums; color: #f2f4f8; text-shadow: 0 0 2px #000, 0 0 2px #000; }
  .ps4-party .card.poisoned b, .ps4-party .card.poisoned .cond, .ps4-party .card.other .cond { color: #e0b15a; }
  .ps4-party .card.down b, .ps4-party .card.down .cond { color: #e07a7a; }
  .ps4-party .card.down .bar.hp i { background: #a04848; }
  /* Outside battle, wide: each member one block, as in the game's status window. Name and level at the left with "Next:" under them, the hit and technique point bars beside them one over the other, close to the name (the names' column is as wide as its widest line: --ps4-who, set by the panel). Every card as tall as its contents whatever the party's size; spare room stays at the bottom. */
  .ps4-party:not(.battle):not(.narrow) .card { flex: none; max-height: none; grid-template-columns: var(--ps4-who, max-content) minmax(0, 1fr); row-gap: calc(var(--mm) * 0.8); }
  .ps4-party:not(.battle):not(.narrow) .card .who { grid-column: 1; grid-row: 1; align-self: end; }
  .ps4-party:not(.battle):not(.narrow) .card .next { grid-column: 1; grid-row: 2; align-self: start; }
  .ps4-party:not(.battle):not(.narrow) .card .bar { grid-column: 2; }
  .ps4-party:not(.battle):not(.narrow) .card .bar.hp { grid-row: 1; }
  .ps4-party:not(.battle):not(.narrow) .card .bar.tp { grid-row: 2; }
  /* Under 60 units wide: name and level on one line, the two bars under it, so five members fit in a column beside the game. */
  .ps4-party.narrow .card { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); column-gap: calc(var(--mm) * 1.2); row-gap: calc(var(--mm) * 0.8); max-height: none; }
  .ps4-party.narrow .bar em { padding: 0 calc(var(--mm) * 0.8); }
  .ps4-party.narrow .who { grid-column: 1 / -1; flex-direction: row; align-items: baseline; gap: calc(var(--mm) * 2); }
  .ps4-party.narrow .who b { flex: none; max-width: 70%; }
  .ps4-party.narrow .who small { flex: 1 1 auto; min-width: 0; }
  /* "Next: 5,200" under the bars: bar and line together are as tall as the name and level, so the card is no taller. */
  .ps4-party .card.next-row .who { grid-row: 1 / span 2; }
  .ps4-party .next { grid-column: 2 / -1; font-size: calc(var(--mm) * 3.4); line-height: calc(var(--mm) * 3.4); color: #9aa3b5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
  /* With "Next:", it takes the right half of the name line, over the TP bar. */
  .ps4-party.narrow .card.next-row .who { grid-column: 1; grid-row: 1; }
  .ps4-party.narrow .next { grid-column: 2; grid-row: 1; justify-self: end; align-self: center; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); }
  /* A condition (poisoned, down, ...) matters more than Next: it keeps the whole line. */
  .ps4-party.narrow .card.next-row:is(.poisoned, .down, .other) .who { grid-column: 1 / -1; }
  .ps4-party.narrow .card:is(.poisoned, .down, .other) .next { display: none; }
  /* In battle: one short row per member and per enemy, so five members and every enemy fit at once. */
  .ps4-party.battle { gap: calc(var(--mm) * 0.8); }
  /* The names' column as wide as the longest name in this battle (--ps4-who, set by the panel; the game's enemy names run to ten letters), so a name never breaks; the two bars share what is left. */
  .ps4-party.battle .card { flex: none; max-height: none; grid-template-columns: var(--ps4-who, minmax(0, 1fr)) minmax(0, 1fr) minmax(0, 1fr); }
  /* A condition wraps under the name rather than being cut off: only that member's row grows. */
  .ps4-party.battle .who { flex-direction: row; flex-wrap: wrap; align-items: baseline; column-gap: calc(var(--mm) * 1.2); }
  .ps4-party.battle .who b { flex: none; max-width: 100%; }
  .ps4-party.battle .who small { flex: none; max-width: 100%; white-space: normal; }
  .ps4-party.battle .bar s { text-decoration: none; }
  .ps4-party.battle.tight .bar s { display: none; }
  .ps4-party.battle .foe { margin-top: calc(var(--mm) * 0.4); }
  /* An enemy's bar sits under the members' hit point bars. */
  .ps4-party.battle .foe .who { grid-column: 1; }
  .ps4-party.battle .foe .bar { grid-column: 2; }
  /* In a column too narrow for the longest enemy name beside the bars, that enemy's name has a line of its own over its bar. */
  .ps4-party.battle .foe.stack { row-gap: calc(var(--mm) * 0.4); }
  .ps4-party.battle .foe.stack .who { grid-column: 1 / -1; }
  .ps4-party.battle .foe.stack .bar { grid-column: 2 / -1; }
  .ps4-party.battle .foe .bar i { background: #b0603c; }
  .ps4-party.battle .foe.down b { color: #59606f; }
  .ps4-head { position: relative; display: flex; align-items: center; gap: var(--mm); height: calc(var(--mm) * ${HEAD_MM}); }
  .ps4-head.column { height: calc(var(--mm) * ${COLUMN_HEAD_MM}); }
  .ps4-where { flex: 1; min-width: 0; line-height: 1.25; color: #dfe4ec; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
  .ps4-where.whole { position: absolute; z-index: 2; inset: 0 0 auto; white-space: normal; overflow-wrap: anywhere; background: #10131a; padding: var(--mm) 0; }
  .ps4-head button { border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; cursor: pointer; padding: var(--mm); }
  .ps4-head :is(button, .snap-party, .ps4-where) { font-size: calc(var(--mm) * 3.5); }
  .ps4-head :is(button, .snap-party) { min-height: calc(var(--mm) * 12); min-width: calc(var(--mm) * 12); }
  /* Centre the full 12-unit target on the nine-unit row. Its top fits in the 1.6-unit panel padding. */
  .ps4-head .ps4-options { flex: none; position: relative; z-index: 1; padding: 0; }
  .ps4-menu { position: absolute; top: calc(100% + var(--mm) * 1.5); right: 0; z-index: 1; max-width: 100%; box-sizing: border-box; background: #10131a; padding: var(--mm); }
  .ps4-menu:not([hidden]) { display: grid; gap: var(--mm); }
  .ps4-menu .snap-party { justify-content: center; }
  .ps4-menu input { width: 1em; height: 1em; }
  .ps4-menu .zoom:has(button:not([hidden])) { display: flex; gap: var(--mm); }
  .ps4-menu .zoom button { flex: 1 0 auto; }
  .ps4-head button:disabled { color: #59606f; border-color: #262c3a; cursor: default; }
  .ps4-head button[hidden] { display: none !important; }
  .ps4-map { display: block; margin: 0 auto; background: #0b0d12; image-rendering: pixelated; touch-action: none; }
  .ps4-art-map { display: block; margin: 0 auto; background: #0b0d12; image-rendering: pixelated; touch-action: none; }
  .ps4-art-note { font-size: calc(var(--mm) * 4); color: #9aa3b5; padding: calc(var(--mm) * 2) 0; }
`;

/** The party panel: any views with `party` rows (Phantasy Star II and III use it too); with `enemies` (in battle), the compact battle view. */
export const partyPanel: PagePanel<Pick<PanelViews, "party" | "enemies">> = {
  id: "party",
  title: "Party",
  draw(root, views, size) {
    let list = root.querySelector<HTMLElement>(".ps4-party");
    if (!list) {
      list = document.createElement("div");
      list.className = "ps4-party";
      root.replaceChildren(list);
    }
    const battle = views.enemies !== undefined;
    list.classList.toggle("battle", battle);
    // In battle the rows stay one line each; under 60 units wide the bars lose their "HP" and "TP".
    list.classList.toggle("tight", battle && size.width < size.mm * 60);
    // Under 60 units wide (the column beside the game), the bars go under the name.
    list.classList.toggle("narrow", !battle && size.width < size.mm * 60);
    list.classList.toggle("five", views.party.length >= 5);
    if (battle) drawBattle(list, views.party, views.enemies ?? []);
    else drawPartyCard(list, views.party);
    // The names' column as wide as its widest line, so every row's bars start at one place, close to
    // the names: outside battle a name, a level and condition, or "Next:"; in battle the names alone
    // (a condition wraps under its name). Cleared first, so it narrows again once a long line goes.
    list.style.removeProperty("--ps4-who");
    const lines = [...list.querySelectorAll<HTMLElement>(battle ? ".card .who b" : ".card .who > *, .card .next")];
    const width = (e: HTMLElement) => Math.ceil(e.scrollWidth) + 1;
    let widest = Math.max(1, ...lines.map(width));
    // In battle, a column wider than two fifths of the panel would leave the bars too narrow for their
    // figures: the members' names set it then, and a longer enemy name goes on a line over its bar.
    if (battle && widest > list.clientWidth * 0.4) widest = Math.max(1, ...lines.filter((e) => !e.closest(".foe")).map(width));
    for (const b of lines) b.closest(".foe")?.classList.toggle("stack", width(b) > widest);
    list.style.setProperty("--ps4-who", `${widest}px`);
    // Bars too narrow for "HP 46 / 53" lose their "HP" and "TP" too.
    if (battle && !list.classList.contains("tight"))
      list.classList.toggle(
        "tight",
        [...list.querySelectorAll<HTMLElement>(".bar em")].some((e) => e.scrollWidth > e.clientWidth + 1),
      );
  },
};

/** The map laid over the game by the player's Map button (PlayerHandle.setQuickView; PagePanels.quick). */
export const QUICK_MAP = { label: "Map", panel: "map", key: "KeyN" };

/**
 * The map's room and limits for a panel of `size`. Pure. The same for the panel page, the column
 * beside the game and the map over the game: a floor is drawn whole at one scale from the start,
 * and one too big for cells of 2 pixels (in the narrow column) scrolls with the party at that scale.
 */
export function mapFit(size: PanelSize): MapFit {
  return {
    width: size.width,
    height: Math.max(0, size.height - size.mm * (size.height > size.width ? COLUMN_HEAD_MM : HEAD_MM)),
    minCell: 2,
    maxCell: 48,
    arrowMin: size.mm * 2.5,
  };
}

/** The next zoom from a button (shared/mapzoom.ts). Pure. */
export function stepZoom(area: AreaView, fit: MapFit, zoom: MapZoom | null, inwards: boolean): MapZoom | null {
  return sharedStepZoom((z) => areaPlan(area, fit, z), zoom, inwards);
}

/** Cached decoded offscreen art canvases keyed by `art.key` (at most 2 kept so memory stays bounded). */
const decodedPictures = new Map<string, HTMLCanvasElement>();

/** Pixels drawn in one step of a decode: a band of this many (4 MB as RGBA), then the page gets its turn. */
export const DECODE_SLICE_PIXELS = 1 << 20;
/** Pictures being decoded band by band, and who to tell when each is whole. */
const decoding = new Map<string, (() => void)[]>();
/** The last decode, for the tools: its steps, the longest one and the buffer it used. */
export const lastDecode = { key: "", slices: 0, worstMs: 0, totalMs: 0, bufferBytes: 0, sliceMs: [] as number[] };

/** Runs `fn` after the page has had its turn. A message, not a timer: timers are held back in a hidden tab. */
function afterYield(fn: () => void): void {
  if (typeof MessageChannel !== "function") {
    setTimeout(fn, 0);
    return;
  }
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    channel.port1.close();
    fn();
  };
  channel.port2.postMessage(0);
}

/**
 * The picture as a canvas: at once when it fits one band (a town, a dungeon floor), else "pending"
 * and `whenDone` is called when the last band is in (the open field: 16 bands of 4096 x 256).
 * The panel may be on the game's own thread (the layer over the game, the column beside it), and
 * the whole field in one go is long enough to be felt and needs a 64 MB buffer.
 */
function decodeToCanvas(bytes: Uint8Array, expectedKey: string, whenDone: () => void): HTMLCanvasElement | "pending" | null {
  const waiting = decoding.get(expectedKey);
  if (waiting) {
    waiting.push(whenDone);
    return "pending";
  }
  const t0 = performance.now();
  const pic = decodeArtMap(bytes);
  if (!pic || pic.key !== expectedKey) return null;
  const off = document.createElement("canvas");
  off.width = pic.width;
  off.height = pic.height;
  const ctx = off.getContext("2d")!;
  const rgb = cramPaletteRgb(pic.cram);
  const bandRows = Math.max(1, Math.min(pic.cellsY, Math.floor(DECODE_SLICE_PIXELS / (pic.width * 8))));
  const band = new ImageData(pic.width, bandRows * 8);
  const stats = { key: expectedKey, slices: 0, worstMs: 0, totalMs: 0, bufferBytes: band.data.length, sliceMs: [] as number[] };
  let row = 0;
  const step = (from: number): boolean => {
    const end = Math.min(pic.cellsY, row + bandRows);
    renderArtMapRows(pic, rgb, row, end, band.data);
    ctx.putImageData(band, 0, row * 8, 0, 0, pic.width, (end - row) * 8);
    row = end;
    const ms = performance.now() - from;
    stats.slices++;
    stats.sliceMs.push(Math.round(ms * 10) / 10);
    stats.totalMs += ms;
    if (ms > stats.worstMs) stats.worstMs = ms;
    if (row < pic.cellsY) return false;
    if (decodedPictures.size >= 2 && !decodedPictures.has(expectedKey)) {
      const oldest = decodedPictures.keys().next().value;
      if (oldest !== undefined) decodedPictures.delete(oldest);
    }
    decodedPictures.set(expectedKey, off);
    Object.assign(lastDecode, stats);
    return true;
  };
  if (step(t0)) return off;
  decoding.set(expectedKey, [whenDone]);
  const next = () => {
    if (!step(performance.now())) {
      afterYield(next);
      return;
    }
    const tell = decoding.get(expectedKey) ?? [];
    decoding.delete(expectedKey);
    for (const fn of tell) fn();
  };
  afterYield(next);
  return "pending";
}

/** Chest marker colours over game art (distinguishes open, closed regular, and white chests). */
const CHEST_WHITE_SHUT = "#f2f5fc";
const CHEST_WHITE_OPENED = "#a7b1c2";
const CHEST_WHITE_RIM = "#1a2740";
const CHEST_WHITE_LID = "#4b6587";
const CHEST_RIM = "#fff6dc";
const CHEST_LID = "#14161c";

function drawArtChest(o: ArtOverlayContext, c: ChestDetail, mm: number): void {
  const { ctx, dpr } = o;
  const pt = o.toCanvas(c.x, c.y);
  const side = Math.max(Math.round(8 * o.scale * dpr), Math.round(2.4 * mm * dpr), Math.round(6 * dpr));
  const x = Math.round(pt.x - side / 2);
  const y = Math.round(pt.y - side / 2);
  const rim = Math.max(1, Math.round(dpr));
  const out = Math.max(2, Math.round(2 * dpr));
  ctx.fillStyle = CHEST_LID;
  ctx.fillRect(x - out, y - out, side + out * 2, side + out * 2);
  ctx.fillStyle = c.white ? CHEST_WHITE_RIM : CHEST_RIM;
  ctx.fillRect(x - rim, y - rim, side + rim * 2, side + rim * 2);
  ctx.fillStyle = c.white ? (c.opened ? CHEST_WHITE_OPENED : CHEST_WHITE_SHUT) : c.opened ? CHEST_OPENED : CHEST_SHUT;
  ctx.fillRect(x, y, side, side);
  ctx.fillStyle = c.white ? CHEST_WHITE_LID : CHEST_LID;
  ctx.fillRect(x, y + Math.round(side / 3), side, Math.max(1, Math.round(side / 7)));
}

/** Per map root: simple-map zoom, art-map controller, option buttons, and offscreen fog cache. */
interface MapState {
  snap: SnapToParty;
  /** The game's place names by map number (Phantasy Star IV's), if any. */
  names?: (map: number) => string | null;
  zoom: MapZoom | null;
  area: AreaView | null;
  art: ArtPanelView | null;
  mapStyle: MapStyle | null;
  unexplored: UnexploredMode;
  game: string;
  title?: string;
  size: PanelSize | null;
  tools?: PanelTools;
  head: HTMLElement;
  canvas: HTMLCanvasElement;
  artCanvas: HTMLCanvasElement;
  artView: ArtMapCanvas;
  artNote: HTMLElement;
  loading: boolean;
  goal: string | undefined;
  where: HTMLElement;
  styleBtn: HTMLButtonElement;
  fogBtn: HTMLButtonElement;
  out: HTMLButtonElement;
  in: HTMLButtonElement;
  centre: HTMLButtonElement;
  map: number;
  loadingKey: string;
  /** The key of a picture this map waits for while it is decoded band by band. */
  waitingKey: string;
  retryTimer: ReturnType<typeof setTimeout> | null;
  fogCache: { cells: string; w: number; h: number; canvas: HTMLCanvasElement } | null;
  /** Phantasy Star IV's labelled ways out (screen.ts), drawn on the art map; empty for the other games. */
  labels: readonly DoorLabel[];
  /** The scale the art map starts at, in device pixels a game pixel (MapLook.baseScale); null for one CSS pixel. */
  baseScale: ((art: ArtPanelView, viewW: number, viewH: number) => number) | null;
  labelFont: string;
  /** What a scene with no map yet says (MapLook.noMap). */
  noMap: ((area: AreaView, labels: readonly DoorLabel[]) => string) | null;
  trim: boolean;
  trimmed: Trimmed | null;
  goalPanel: string | undefined;
  /** The labels' letter size in CSS pixels. */
  labelPx: number;
}

/** What a game's map adds to the shared panel: labels on the ways out, and a map that shows more than the console's picture. */
export interface MapLook {
  /** Device pixels a game pixel the art map starts at, for this map (a whole number keeps the pixels square and sharp). */
  baseScale?: (art: ArtPanelView, viewW: number, viewH: number) => number;
  /** What a scene with no map yet says, in place of "No map in this scene". */
  noMap?: (area: AreaView, labels: readonly DoorLabel[]) => string;
  /** Leave out the empty edge round a floor's rooms, so the rooms can be drawn larger. */
  trim?: boolean;
  /** A tap on the goal opens this panel, in place of showing the goal's line whole. */
  goalPanel?: string;
}
const mapStates = new WeakMap<HTMLElement, MapState>();

/** A picture without its empty edge, and where it was cut. */
interface Trimmed {
  key: string;
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
}
/** The largest picture that is looked through for its empty edge: a dungeon's floors are far smaller, the open field larger. */
const TRIM_PIXELS = 1 << 21;
const TRIM_MARGIN = 8;
/** The picture `pic` without the rows and columns at its edges that are all one colour (the black round a floor's rooms). */
function trimmed(s: MapState, key: string, pic: HTMLCanvasElement): Trimmed {
  if (s.trimmed?.key === key) return s.trimmed;
  const w = pic.width;
  const h = pic.height;
  let canvas = pic;
  let x0 = 0;
  let y0 = 0;
  const g = w * h <= TRIM_PIXELS ? pic.getContext("2d") : null;
  if (g) {
    const px = new Uint32Array(g.getImageData(0, 0, w, h).data.buffer);
    const empty = px[0]!;
    let x1 = -1;
    let y1 = -1;
    x0 = w;
    y0 = h;
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++)
        if (px[i] !== empty) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          y1 = y;
        }
    x0 = Math.max(0, x0 - TRIM_MARGIN);
    y0 = Math.max(0, y0 - TRIM_MARGIN);
    const cw = Math.min(w, x1 + 1 + TRIM_MARGIN) - x0;
    const ch = Math.min(h, y1 + 1 + TRIM_MARGIN) - y0;
    if (cw > 0 && ch > 0 && (cw < w || ch < h)) {
      canvas = document.createElement("canvas");
      canvas.width = cw;
      canvas.height = ch;
      canvas.getContext("2d")?.drawImage(pic, -x0, -y0);
    } else {
      x0 = 0;
      y0 = 0;
    }
  }
  return (s.trimmed = { key, canvas, x: x0, y: y0 });
}

function fogMask(s: MapState, area: AreaView): HTMLCanvasElement | null {
  if (!area.on || area.width <= 0 || area.height <= 0 || area.cells.length !== area.width * area.height) return null;
  if (s.fogCache && s.fogCache.cells === area.cells && s.fogCache.w === area.width && s.fogCache.h === area.height) {
    return s.fogCache.canvas;
  }
  const c = document.createElement("canvas");
  c.width = area.width;
  c.height = area.height;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(area.width, area.height);
  const d = img.data;
  const cells = area.cells;
  for (let i = 0; i < cells.length; i++) {
    if (cells.charCodeAt(i) === 48) {
      const k = i * 4;
      d[k] = 11;
      d[k + 1] = 13;
      d[k + 2] = 18;
      d[k + 3] = s.game === "phantasy-star-4" ? 255 : 218;
    }
  }
  ctx.putImageData(img, 0, 0);
  s.fogCache = { cells: area.cells, w: area.width, h: area.height, canvas: c };
  return c;
}

function requestArtPicture(s: MapState, art: ArtPanelView): HTMLCanvasElement | null {
  const cached = decodedPictures.get(art.key);
  if (cached) return cached;
  const key = art.key;
  // Being decoded band by band, and this map is already on its list.
  if (s.waitingKey === key && decoding.has(key)) return null;
  const show = () => {
    if (s.art?.key !== key) return;
    render(s);
    s.tools?.redraw();
  };
  const inMemory = recallArtPicture(key);
  if (inMemory) {
    const made = decodeToCanvas(inMemory, key, show);
    if (made !== "pending") return made;
    s.waitingKey = key;
    return null;
  }
  const store = s.tools?.store;
  if (!store || s.loadingKey === key) return null;
  s.loadingKey = key;
  const storeKey = art.storeKey;
  void store
    .get(storeKey)
    .then((bytes) => {
      if (s.loadingKey === key) s.loadingKey = "";
      const made = bytes ? decodeToCanvas(bytes, key, show) : null;
      if (made === "pending") {
        s.waitingKey = key;
        return;
      }
      if (made) {
        show();
        return;
      }
      // IndexedDB write from the game tab may still be committing; retry shortly.
      if (s.art?.key === key && s.retryTimer === null) {
        s.retryTimer = setTimeout(() => {
          s.retryTimer = null;
          if (s.art?.key === key) render(s);
        }, 120);
      }
    })
    .catch(() => {
      if (s.loadingKey === key) s.loadingKey = "";
    });
  return null;
}

/** The longest glide of the party between two updates (they come about 15 a second while walking). */
const GLIDE_MS = 150;

function render(s: MapState): void {
  if (!s.area || !s.size) return;
  const area = s.area;
  const size = s.size;
  s.head.classList.toggle("column", size.height > size.width);
  const hasArtOption = s.mapStyle !== null;
  // A game with an art map but no choice of style always draws the art.
  const useArt = hasArtOption ? s.mapStyle !== "simple" : s.art !== null;

  // The two option buttons act through the panel's tools. The map laid over the game by the Map
  // button (N) is drawn without tools, so there they would do nothing: they are left out, and the
  // map follows what was chosen on the panel.
  const canChoose = hasArtOption && s.tools !== undefined;
  s.styleBtn.hidden = !canChoose;
  s.fogBtn.hidden = !canChoose || !useArt;
  if (hasArtOption) {
    s.styleBtn.textContent = `Map style: ${useArt ? "Game art" : "Simple"}`;
    s.fogBtn.textContent = `Unexplored: ${s.unexplored === "hidden" ? "Hidden" : "Shown"}`;
  }

  if (useArt) {
    s.canvas.style.display = "none";
    for (const b of [s.out, s.in, s.centre]) b.hidden = true;
    corner(s, s.title ?? areaTitle(area, s.names));
    const art = s.art;
    if (!area.on || !art || !art.on) {
      s.artCanvas.style.display = "none";
      // No art for this map yet: one that is loading gets it once the party can walk; a scene the party does not walk in (the opening) never does.
      s.artNote.hidden = !area.on;
      s.artNote.textContent = area.on ? (s.loading ? "Loading" : s.noMap ? s.noMap(area, s.labels) : "No map in this scene") : "";
      return;
    }
    const whole = requestArtPicture(s, art);
    if (!whole) {
      s.artCanvas.style.display = "none";
      s.artNote.hidden = false;
      s.artNote.textContent = "Loading area art...";
      return;
    }
    s.artNote.hidden = true;
    s.artCanvas.style.display = "";
    const cut = s.trim ? trimmed(s, art.key, whole) : { canvas: whole, x: 0, y: 0 };
    const pic = cut.canvas;
    const viewW = Math.max(1, Math.floor(size.width));
    const viewH = Math.max(1, Math.floor(mapFit(size).height));
    const fog = s.unexplored === "hidden" ? fogMask(s, area) : null;
    s.artView.update({
      areaKey: art.key,
      picture: pic,
      viewW,
      viewH,
      target: art.party ? { x: art.party.x - cut.x, y: art.party.y - cut.y } : null,
      keepView: !s.snap.on(),
      glideMs: GLIDE_MS,
      pixelAspect: art.screen?.pixelAspect,
      ...(s.baseScale
        ? {
            baseScale:
              s.baseScale(
                { ...art, width: pic.width, height: pic.height },
                viewW * (window.devicePixelRatio || 1),
                viewH * (window.devicePixelRatio || 1),
              ) / (window.devicePixelRatio || 1),
          }
        : {}),
      overlay(view) {
        // Everything below is placed in the whole map's pixels, wherever the picture was cut.
        const o: ArtOverlayContext = {
          ...view,
          mapW: whole.width,
          mapH: whole.height,
          target: view.target && { x: view.target.x + cut.x, y: view.target.y + cut.y },
          toCanvas: (x, y) => view.toCanvas(x - cut.x, y - cut.y),
        };
        const { ctx, dpr } = o;
        // The party and the screen around it are drawn where the view glides them (ArtUpdate.glideMs).
        const gx = art.party && o.target ? o.target.x - art.party.x : 0;
        const gy = art.party && o.target ? o.target.y - art.party.y : 0;
        if (fog) {
          const tl = o.toCanvas(0, 0);
          const br = o.toCanvas(o.mapW, o.mapH);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(
            fog,
            0,
            0,
            fog.width,
            fog.height,
            Math.round(tl.x),
            Math.round(tl.y),
            Math.round(br.x - tl.x),
            Math.round(br.y - tl.y),
          );
        }
        if (art.screen) {
          const tl = o.toCanvas(art.screen.x + gx, art.screen.y + gy);
          const br = o.toCanvas(art.screen.x + gx + art.screen.width, art.screen.y + gy + art.screen.height);
          const x0 = Math.round(tl.x);
          const y0 = Math.round(tl.y);
          const x1 = Math.round(br.x);
          const y1 = Math.round(br.y);
          const line = Math.max(1.5, Math.round(1.5 * dpr));
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = line;
          ctx.strokeRect(x0 + line / 2, y0 + line / 2, Math.max(0, x1 - x0 - line), Math.max(0, y1 - y0 - line));
        }
        if (art.places.length) {
          const r = Math.max(Math.round(10 * o.scale * dpr), Math.round(2.2 * size.mm * dpr), Math.round(5 * dpr));
          ctx.strokeStyle = "#f2d16b";
          ctx.lineWidth = Math.max(2, Math.round(r / 4));
          for (const p of art.places) {
            const pt = o.toCanvas(p.x, p.y);
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        for (const c of art.chests) drawArtChest(o, c, size.mm);
        const len = Math.max(Math.round(3.2 * size.mm * dpr), Math.round(16 * o.scale * dpr), Math.round(12 * dpr));
        const here = art.party && o.toCanvas(art.party.x + gx, art.party.y + gy);
        if (s.labels.length) drawLabels(o, s.labels, s.labelFont, s.labelPx, here && { ...here, r: len * 0.7 });
        if (art.party) {
          const rad = (art.party.angle * Math.PI) / 180;
          const pt = here!;
          // Shift the tip forward by 0.45 * length so the arrow's body is centred on the party's feet.
          drawArrow(ctx, pt.x + Math.cos(rad) * len * 0.45, pt.y + Math.sin(rad) * len * 0.45, art.party.angle, len);
        }
      },
    });
    return;
  }

  // Simple map mode (also used by Phantasy Star II and III).
  s.artCanvas.style.display = "none";
  s.artNote.hidden = true;
  if (area.map !== s.map) {
    s.zoom = null;
    s.map = area.map;
  }
  const fit = mapFit(size);
  const plan = areaPlan(area, fit, s.zoom);
  if (!plan.zoomed) s.zoom = null;
  drawArea(s.canvas, area, fit, s.zoom);
  corner(s, s.title ?? areaTitle(area, s.names));
  s.canvas.style.display = area.on ? "" : "none";
  s.out.disabled = !area.on || !plan.zoomed;
  s.in.disabled = !area.on || plan.cell >= ZOOM_MAX_CELL;
  s.centre.disabled = !area.on || !s.zoom?.centre;
  for (const b of [s.out, s.in, s.centre]) b.hidden = !area.on;
}

/** The labels' letters: the goal line's size (Size 4 in the game's look), since they are read at a glance. */
function labelSize(where: HTMLElement, size: PanelSize): number {
  const px = parseFloat(getComputedStyle(where).fontSize);
  return px > 0 ? px : size.mm * 4.4;
}

/** A five-pointed star, its points `r` from (x, y). */
export function starPath(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const d = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  ctx.closePath();
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const overlap = (a: Box, b: Box): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

/**
 * The ways out with their short names, in boxes like the game's windows; the one to take for the goal
 * in gold with a star, drawn first so it is never the one left out, and at the edge with an arrow when
 * it lies further that way. A label sits under its spot, or over it or beside it where that would cover
 * the party (`keep`) or another label; with no free place it is left out, but for the goal's.
 */
function drawLabels(
  o: ArtOverlayContext,
  labels: readonly DoorLabel[],
  font: string,
  px: number,
  keep: { x: number; y: number; r: number } | null,
): void {
  const { ctx, dpr } = o;
  const size = Math.round(px * dpr);
  if (size <= 0) return;
  ctx.save();
  ctx.font = `${size}px ${font || "system-ui"}`;
  ctx.textBaseline = "middle";
  const pad = Math.round(size * 0.2);
  const line = Math.max(2, Math.round(size / 10));
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const drawn: Box[] = keep ? [{ x0: keep.x - keep.r, y0: keep.y - keep.r, x1: keep.x + keep.r, y1: keep.y + keep.r }] : [];
  const sorted = [...labels].sort((a, b) => Number(!!b.goal) - Number(!!a.goal));
  for (const l of sorted) {
    const pt = o.toCanvas(l.x, l.y);
    // A place out of sight is left out, but for the way to the goal, which keeps to the edge nearest it.
    const outside = pt.x < 0 || pt.y < 0 || pt.x > W || pt.y > H;
    if (outside && !l.goal) continue;
    const star = l.goal ? Math.round(size * 0.9) : 0;
    const arrow = outside ? size : 0;
    const text = Math.ceil(ctx.measureText(l.label).width);
    const w = text + (star ? star + (text ? pad : 0) : 0) + (arrow ? arrow + pad : 0) + pad * 2;
    const h = Math.round(size * 0.95) + pad * 2;
    const at = (x: number, y: number): Box => {
      const x0 = Math.round(Math.max(line, Math.min(W - w - line, x)));
      const y0 = Math.round(Math.max(line, Math.min(H - h - line, y)));
      return { x0, y0, x1: x0 + w, y1: y0 + h };
    };
    // Under the spot first, so the doorway itself stays in sight.
    const gap = pad * 2;
    const places = [
      at(pt.x - w / 2, pt.y + gap),
      at(pt.x + gap * 2, pt.y - h / 2),
      at(pt.x - w - gap * 2, pt.y - h / 2),
      at(pt.x - w / 2, pt.y - h - gap * 3),
      ...(keep ? [at(keep.x + keep.r + line, pt.y - h / 2), at(keep.x - keep.r - w - line, pt.y - h / 2)] : []),
    ];
    const box = places.find((p) => !drawn.some((d) => overlap(p, d))) ?? (l.goal ? places[0]! : null);
    if (!box) continue;
    drawn.push(box);
    const { x0, y0 } = box;
    ctx.fillStyle = "rgba(0, 34, 102, 0.88)";
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeStyle = l.goal ? LABEL_GOLD : "#aaaaaa";
    ctx.lineWidth = line;
    ctx.strokeRect(x0 + line / 2, y0 + line / 2, w - line, h - line);
    let x = x0 + pad;
    ctx.fillStyle = l.goal ? LABEL_GOLD : "#eeeeee";
    if (star) {
      starPath(ctx, x + star / 2, y0 + h / 2, star / 2);
      ctx.fill();
      x += star + (text ? pad : 0);
    }
    ctx.fillText(l.label, x, y0 + h / 2 + Math.round(size * 0.05));
    if (arrow) {
      // Points from the label to the place out of sight.
      ctx.save();
      ctx.translate(x0 + w - pad - arrow / 2, y0 + h / 2);
      ctx.rotate(Math.atan2(pt.y - (y0 + h / 2), pt.x - (x0 + w / 2)));
      ctx.beginPath();
      // Notched and long: a plain triangle turned by 60 degrees would seem to point another way.
      ctx.moveTo(arrow * 0.55, 0);
      ctx.lineTo(-arrow * 0.42, -arrow * 0.4);
      ctx.lineTo(-arrow * 0.16, 0);
      ctx.lineTo(-arrow * 0.42, arrow * 0.4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}
/** The game's own gold, from its window colours. */
const LABEL_GOLD = "#eecc22";

/** The top left corner: the goal on a panel; the place over the game, which has no tab row (no tools). */
function corner(s: MapState, place: string): void {
  const iv = s.game === "phantasy-star-4";
  const text = s.tools ? (s.goal ?? (iv ? place : "")) : place;
  s.where.classList.toggle("place", iv && (!s.tools || !s.goal));
  if (s.where.textContent !== text) s.where.textContent = text;
  s.where.title = text;
}

function button(text: string, label?: string): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  if (label) b.setAttribute("aria-label", label);
  return b;
}

function buildMap(root: HTMLElement, game: string, names?: (map: number) => string | null): MapState {
  const head = document.createElement("div");
  head.className = "ps4-head";
  const where = document.createElement("div");
  where.className = "ps4-where";
  const artCanvas = document.createElement("canvas");
  artCanvas.className = "ps4-art-map";
  const artNote = document.createElement("div");
  artNote.className = "ps4-art-note";
  artNote.hidden = true;
  const s: MapState = {
    snap: snapToParty(game),
    names,
    zoom: null,
    area: null,
    art: null,
    mapStyle: null,
    unexplored: "shown",
    game,
    size: null,
    head,
    canvas: document.createElement("canvas"),
    artCanvas,
    artView: new ArtMapCanvas(artCanvas, "one"),
    artNote,
    loading: false,
    goal: undefined,
    where,
    styleBtn: button("Game art"),
    fogBtn: button("Unexplored: Shown"),
    out: button("-", "Zoom out"),
    in: button("+", "Zoom in"),
    centre: button("Centre", "Follow the party"),
    map: -1,
    loadingKey: "",
    waitingKey: "",
    retryTimer: null,
    fogCache: null,
    labels: [],
    baseScale: null,
    noMap: null,
    trim: false,
    trimmed: null,
    goalPanel: undefined,
    labelFont: "",
    labelPx: 0,
  };
  s.canvas.className = "ps4-map";
  const options = button("...", "Map options");
  options.className = "ps4-options";
  options.title = "Map options";
  const menu = document.createElement("div");
  menu.className = "ps4-menu";
  const zoom = document.createElement("div");
  zoom.className = "zoom";
  zoom.append(s.out, s.in, s.centre);
  menu.append(s.styleBtn, s.fogBtn, s.snap.el, zoom);
  if (game === "phantasy-star-4") {
    const hint = document.createElement("span");
    hint.className = "dim t3";
    hint.textContent = "Help in Display > Second screen";
    menu.append(hint);
  }
  head.append(where, options, menu);
  root.replaceChildren(head, s.artNote, s.artCanvas, s.canvas);
  function showMenu(open: boolean): void {
    menu.hidden = !open;
    options.setAttribute("aria-expanded", String(open));
    if (open) where.classList.remove("whole");
  }
  showMenu(false);
  options.addEventListener("click", () => showMenu(menu.hidden === true));
  head.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !menu.hidden) {
      showMenu(false);
      options.focus();
      event.stopPropagation();
    }
  });
  where.addEventListener("click", () => {
    showMenu(false);
    if (s.goalPanel && s.tools) return s.tools.show(s.goalPanel);
    where.classList.toggle("whole");
  });
  for (const canvas of [s.canvas, artCanvas, artNote]) canvas.addEventListener("pointerdown", () => showMenu(false));

  s.styleBtn.addEventListener("click", () => {
    const next: MapStyle = s.mapStyle === "simple" ? "art" : "simple";
    s.mapStyle = next;
    s.tools?.act({ mapStyle: next });
    render(s);
  });
  s.fogBtn.addEventListener("click", () => {
    const next: UnexploredMode = s.unexplored === "hidden" ? "shown" : "hidden";
    s.unexplored = next;
    s.tools?.act({ unexplored: next });
    render(s);
  });

  // Buttons act on release (click). A drag, a pinch and the wheel: shared/mapzoom.ts.
  s.canvas.setAttribute(OWN_DRAG_ATTR, "");
  const zoomBy = attachZoom(s.canvas, {
    plan: () => {
      const { area, size } = s;
      return area && size ? (z) => areaPlan(area, mapFit(size), z) : null;
    },
    get: () => s.zoom,
    set: (zoom) => (s.zoom = zoom),
    render: () => render(s),
    snap: () => s.snap.on(),
  });
  s.out.addEventListener("click", () => zoomBy(false));
  s.in.addEventListener("click", () => zoomBy(true));
  s.centre.addEventListener("click", () => {
    if (s.zoom) s.zoom = { ...s.zoom, centre: null };
    render(s);
  });
  mapStates.set(root, s);
  return s;
}

/** The map panel: any views with an `area` (Phantasy Star II and III use it too); `areaTitle`, when given, is the line above it. */
export const mapPanel = mapPanelOf("phantasy-star-4", mapName);

/** The map panel for `game`, which keeps that game's "Track" choice; `names` names its maps by number. */
export function mapPanelOf(
  game: string,
  names?: (map: number) => string | null,
  look: MapLook = {},
): PagePanel<
  Pick<PanelViews, "area" | "goal" | "loading"> & {
    areaTitle?: string;
    art?: ArtPanelView;
    mapStyle?: MapStyle;
    unexplored?: UnexploredMode;
    more?: PanelViews["more"];
  }
> {
  return {
    id: "map",
    title: "Map",
    // The place goes on the tab, which frees the panel's top left for the goal.
    tabLabel: (views) => (views.area.on ? (views.areaTitle ?? areaTitle(views.area, names)) : null),
    draw(root, views, size, tools) {
      const made = mapStates.get(root);
      const s = made && made.canvas.parentElement === root ? made : buildMap(root, game, names);
      s.area = views.area;
      s.art = views.art ?? null;
      s.mapStyle = views.mapStyle ?? null;
      s.unexplored = views.unexplored ?? "shown";
      s.title = views.areaTitle;
      s.goal = views.goal;
      s.loading = views.loading === true;
      s.size = size;
      s.tools = tools;
      s.labels = views.more?.doors ?? [];
      s.baseScale = look.baseScale ?? null;
      s.noMap = look.noMap ?? null;
      s.trim = look.trim === true;
      s.goalPanel = views.goal && views.more && (views.more.quests.length || views.more.journal?.length) ? look.goalPanel : undefined;
      if (s.labels.length) {
        // The labels in the panel's own letters: the game's font in its look, at the small print's size.
        const cs = getComputedStyle(s.where);
        s.labelFont = cs.fontFamily;
        s.labelPx = labelSize(s.where, size);
      }
      render(s);
    },
  };
}

/** Follow the game: the map while walking, the party in a battle. Phantasy Star II and III use it too. */
export const followScene = (views: { scene?: Scene }): string | null =>
  views.scene === "battle" ? "party" : views.scene === "walking" ? "map" : null;

const shop = PS4_PANEL_STYLE.wrap(shopPanel);
const map = PS4_PANEL_STYLE.wrap(ps4MapPanel);
const battle = PS4_PANEL_STYLE.wrap(ps4BattlePanel);
export const pagePanels: PagePanels<PanelViews> = {
  context: {
    slot: map.id,
    current: (views) => (views.shop ? shop : views.scene === "battle" ? battle : map),
  },
  views: () => panelViews(),
  observe: (context) => PS4PanelObserver.open(context.rom, context.store, { mapStyle: "art", unexplored: "hidden" }),
  style: STYLE + PS4_PANEL_STYLE.css,
  follow: (views) => (views.scene === "battle" ? "battle" : followScene(views)),
  panels: [
    map,
    { ...battle, menuOnly: "reference", tabLabel: () => "Combos", referenceWhen: (v) => !!v.more?.combos.length },
    PS4_PANEL_STYLE.wrap(ps4PartyPanel),
    { ...PS4_PANEL_STYLE.wrap(ps4BagPanel), menuOnly: "detail" },
    { ...PS4_PANEL_STYLE.wrap(ps4QuestsPanel), menuOnly: "reference", referenceWhen: hasQuests },
  ],
  // No status display outside the console's picture: its windows open inside it.
  oneScreenTabs: {},
  displaySettings: [PS4_PANEL_STYLE.display, ...displayGuidance],
  dress: (p) => PS4_PANEL_STYLE.wrap(p),
  // The map over the game at one tap or key (the player's Map button or N; a controller button once given one in Controls).
  quick: QUICK_MAP,
  // In a shop on one screen: a small box beside the highlighted item.
  beside: shopHelper,
};
