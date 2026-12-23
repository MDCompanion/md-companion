// The companion's panels: on Android, and in the standalone page on the PC. The page host feeds
// pagecompanion.ts (the same working part as the Node host), and the panel surface (the Duo's
// bottom screen, the column beside the game, or a second window on the PC) draws one of these at a
// time with a tab strip. Each is the same panel as on the PC's companion page (panels/*.ts), given
// the same context; only where the data comes from differs: the views instead of the host's live
// updates, map pictures drawn here from the copies kept in the page's storage instead of the host's
// PNGs, names sent to the game page's companion instead of POSTed.

import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { OWN_DRAG_ATTR } from "../../../companion-kit/src/pagepanels.ts";
import { cropSquares, drawField, drawMapCopy } from "../mapimage.ts";
import { MAP_BLOCKS } from "../map.ts";
import { openPageCompanion, panelFor } from "../pagecompanion.ts";
import type { ArtAction, LabelAction, PageViews } from "../pagecompanion.ts";
import { decodeSquares } from "../seen.ts";
import { journalMarkdown } from "../session.ts";
import { esc, panelContext, pictureSource, recapDue, recapHtml, recapKey, status } from "./ui.ts";
import { foesLeft } from "./panels/battleview.ts";
import type { Panel, PanelContext, Why } from "./ui.ts";
import { panel as battle } from "./panels/battle.ts";
import { panel as party } from "./panels/party.ts";
import { panel as items } from "./panels/items.ts";
import { panel as maps } from "./panels/maps.ts";
import { panel as journal } from "./panels/journal.ts";
import { arrived, canvasOf, forget, pixels } from "./pixels.ts";
import { SF2_PANEL_STYLE } from "./panelstyle.ts";

const PANELS: Panel[] = [maps, battle, party, items, journal];
/** At most one new picture of a map this often, while its squares keep growing (walking). */
const PICTURE_EVERY_MS = 1500;

// The base look of the PC's companion page (companion/index.html), kept to the panel's own box.
const STYLE = `
  .sf2-pp { --bg: #0b0d12; --panel: #141821; --raised: #1c212d; --line: #39415a; --text: #eef1f6; --dim: #a9b2c4;
    --accent: #7aa2ff; --warn: #f2cc6b; --bad: #ff8b82; --ok: #56d364; --enemy: #ff9b70; --ally: #7fd0ff;
    display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); color: var(--text); font-size: calc(var(--mm) * 4.4); line-height: 1.2; }
  .sf2-pp * { box-sizing: border-box; }
  .sf2-pp [hidden] { display: none !important; }
  .sf2-pp .dim { color: var(--dim); }
  .sf2-pp .sf2-where { flex: none; display: flex; align-items: baseline; justify-content: space-between; gap: calc(var(--mm) * 3); min-height: calc(var(--mm) * 6); white-space: nowrap; overflow: hidden; }
  .sf2-pp .sf2-where b { color: var(--warn); font-size: calc(var(--mm) * 5.4); font-weight: 650; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .sf2-pp .sf2-where .money { color: var(--warn); }
  .sf2-pp .panel { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .sf2-pp .panel > .body { flex: 1; min-height: 0; overflow: hidden; position: relative; }
  .sf2-pp button { font: inherit; color: var(--text); background: var(--raised); border: 1px solid var(--line); border-radius: calc(var(--mm) * 1); cursor: pointer; }
  .sf2-pp button:active { filter: brightness(1.3); }
  .sf2-pp .failed { color: var(--bad); padding: calc(var(--mm) * 3); }
  .sf2-pp { position: relative; }
  .sf2-pp .sf2-recap { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; background: var(--panel); border: 2px solid var(--line); border-radius: calc(var(--mm) * 1.5); padding: calc(var(--mm) * 3); overflow: hidden; font-size: calc(var(--mm) * 4.6); line-height: 1.4; }
  .sf2-pp .sf2-recap .rbody { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; }
  .sf2-pp .sf2-recap h2 { margin: 0 0 calc(var(--mm) * 2); font-size: calc(var(--mm) * 6); }
  .sf2-pp .sf2-recap ul { margin: 0 0 calc(var(--mm) * 1); padding-left: calc(var(--mm) * 5); }
  .sf2-pp .sf2-recap li { margin: calc(var(--mm) * 0.8) 0; }
  .sf2-pp .sf2-recap .rclose { flex: none; margin-top: calc(var(--mm) * 2); width: 100%; min-height: calc(var(--mm) * 11); font-size: calc(var(--mm) * 5); }
`;

/** What one surface's panel holds between draws: the panel's body, and what it was last drawn from. */
interface Drawn {
  panel: string;
  wrap: HTMLElement;
  where: HTMLElement;
  body: HTMLElement;
  views: PageViews | null;
  tools: PanelTools | undefined;
  size: PanelSize | null;
}
const drawn = new WeakMap<HTMLElement, Drawn>();

// ---- Last time: the PC page's recap (after an hour or more away) over whatever panel is shown,
// until its one button is pressed. Closed is remembered as the PC page remembers it (the same
// key in the page's own storage), so one recap is not shown twice.
const RECAP_SEEN = "sf2c.recapSeen";
let recapClosed: string | null = null;
function recapSeen(): string | null {
  if (recapClosed !== null) return recapClosed;
  try {
    return localStorage.getItem(RECAP_SEEN);
  } catch {
    return null;
  }
}
function closeRecap(key: string): void {
  recapClosed = key;
  try {
    localStorage.setItem(RECAP_SEEN, key);
  } catch {
    // a private window: closed for this visit only
  }
}

/** The recap card over the panel: made once per recap (its button must not be replaced under a finger), removed when closed. */
function drawRecapOver(d: Drawn, views: PageViews, ctx: PanelContext): void {
  const key = recapKey(views.view);
  let card = d.wrap.querySelector<HTMLElement>(":scope > .sf2-recap");
  if (!views.view.recap || !recapDue(views.view, recapSeen())) {
    card?.remove();
    return;
  }
  if (card && card.dataset.key === key) return;
  card?.remove();
  card = document.createElement("div");
  card.className = "sf2-recap";
  card.dataset.key = key;
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Last time");
  const body = document.createElement("div");
  body.className = "rbody";
  body.innerHTML = recapHtml(views.view.recap, ctx, views.lines);
  const close = document.createElement("button");
  close.type = "button";
  close.className = "rclose";
  close.textContent = "Carry on";
  const shown = card;
  close.addEventListener("click", () => {
    closeRecap(key);
    shown.remove();
  });
  card.append(body, close);
  d.wrap.append(card);
}

// ---- map pictures: drawn here from the copy kept beside the log, as host.ts draws its PNGs
let latest: { views: PageViews; tools: PanelTools | undefined } | null = null;
const pictures = new Map<string, { stamp: string; url: string }>();
const making = new Set<string>();
/** The last try per map: when, for which squares and copy (`stamp`), how many tries for those, and whether the copy was missing. */
const tried = new Map<string, { at: number; stamp: string; n: number; missing?: boolean }>();
/** What a picture is drawn from: the squares seen and the copy (a new copy when a roof or door changed). */
const stampOf = (views: PageViews, map: number, squares: number) => `${squares}|${views.pictures[map]?.file ?? ""}`;
const PICTURE_TRIES = 5;
/** A copy not in storage yet (written a moment after it is made) is asked for again this soon. */
const MISSING_EVERY_MS = 150;
let picturesOf = "";

function pictureFor(map: number, squares: number): string {
  const now = latest;
  if (!now) return "";
  // Another playthrough: the last one's pictures go.
  if (now.views.logDir !== picturesOf) {
    picturesOf = now.views.logDir;
    for (const p of pictures.values()) URL.revokeObjectURL(p.url);
    pictures.clear();
    tried.clear();
  }
  const key = `${now.views.logDir}|${map}`;
  const have = pictures.get(key);
  const t = tried.get(key);
  const stamp = stampOf(now.views, map, squares);
  // A copy never written is asked for a few times, then again only once more squares are seen or a new copy comes.
  const due = !t || t.stamp !== stamp || (t.n < PICTURE_TRIES && Date.now() - t.at >= (t.missing ? MISSING_EVERY_MS : PICTURE_EVERY_MS));
  if ((!have || have.stamp !== stamp) && !making.has(key) && due) void makePicture(key, map, now.views, now.tools);
  return have?.url ?? "";
}

async function makePicture(key: string, map: number, views: PageViews, tools: PanelTools | undefined): Promise<void> {
  const store = tools?.store;
  const source = views.pictures[map];
  const rec = views.view.maps.find((m) => m.map === map);
  if (!store || !source || !rec || !rec.bounds || !views.logDir || typeof document === "undefined") return;
  making.add(key);
  const t = tried.get(key);
  const stamp = stampOf(views, map, rec.squares);
  const now = { at: Date.now(), stamp, n: t && t.stamp === stamp ? t.n + 1 : 1, missing: false };
  tried.set(key, now);
  try {
    const copy = await store.get(`${views.logDir}/maps/${source.file}`);
    if (!copy) {
      now.missing = true; // not written yet: tried again a moment later
      return;
    }
    const grid = new Uint8Array(MAP_BLOCKS * MAP_BLOCKS);
    for (const s of decodeSquares(rec.seen)) if (s >= 0 && s < grid.length) grid[s] = 1;
    const rgba = drawMapCopy(copy, grid, source.backdrop, undefined, source.roof);
    if (!rgba) return;
    const cut = cropSquares(rgba, rec.bounds);
    const canvas = canvasFrom(cut);
    const blob: Blob | null = await new Promise((done) => canvas.toBlob(done, "image/png"));
    if (!blob) return;
    const old = pictures.get(key);
    pictures.set(key, { stamp, url: URL.createObjectURL(blob) });
    if (old) setTimeout(() => URL.revokeObjectURL(old.url), 5000);
    tools?.redraw();
  } catch {
    // No picture this time: the grid of squares stands in.
  } finally {
    making.delete(key);
  }
}

function canvasFrom(cut: ReturnType<typeof cropSquares>): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = cut.width;
  canvas.height = cut.height;
  canvas
    .getContext("2d")!
    .putImageData(new ImageData(new Uint8ClampedArray(cut.rgba.buffer, cut.rgba.byteOffset, cut.rgba.length), cut.width, cut.height), 0, 0);
  return canvas;
}

/** A file beside the log, asked for again while it is still being written. */
async function fromStore(key: string, tries: number): Promise<Uint8Array | null> {
  for (let n = 0; ; n++) {
    const bytes = (await latest?.tools?.store?.get(key)) ?? null;
    if (bytes || n >= tries) return bytes;
    await new Promise((go) => setTimeout(go, MISSING_EVERY_MS));
  }
}

// ---- the game's pictures: kept beside the log by the game page's companion when a panel asks
const wanted = new Set<string>();

function askFor(name: string): void {
  if (!wanted.size) setTimeout(() => void fetchWanted(), 0);
  wanted.add(name);
}

async function fetchWanted(): Promise<void> {
  const names = [...wanted];
  wanted.clear();
  const dir = latest?.views.logDir;
  const missing: string[] = [];
  const take = async (name: string, tries: number): Promise<boolean> => {
    const bytes = dir ? await fromStore(`${dir}/art/${name}.bin`, tries) : null;
    const canvas = bytes && canvasOf(bytes);
    if (canvas) arrived(name, canvas);
    return canvas !== null;
  };
  await Promise.all(names.map(async (name) => ((await take(name, 0)) ? 0 : missing.push(name))));
  if (!missing.length) return;
  const action: ArtAction = { kind: "art", names: missing };
  latest?.tools?.act(action);
  await Promise.all(missing.map(async (name) => ((await take(name, 20)) ? 0 : forget(name))));
}

/** Battlefields drawn from their copies: the newest of each battle, and the copy being read. */
const fieldPictures = new Map<number, { file: string; canvas: HTMLCanvasElement | null }>();

function fieldFor(battle: number, area: { width: number; height: number }): HTMLCanvasElement | null {
  const views = latest?.views;
  const source = views?.fields?.[battle];
  if (!views || !source) return null;
  const file = `${views.logDir}/maps/${source.file}`;
  const have = fieldPictures.get(battle);
  if (have?.file !== file) {
    fieldPictures.set(battle, { file, canvas: have?.canvas ?? null });
    void fromStore(file, 20).then((copy) => {
      const cut = copy && drawField(copy, area, source.backdrop, source.roof);
      if (!cut) return void fieldPictures.delete(battle);
      fieldPictures.set(battle, { file, canvas: canvasFrom(cut) });
      pixels.redraw();
    });
  }
  return have?.canvas ?? null;
}

function context(views: PageViews, tools: PanelTools | undefined): PanelContext {
  return panelContext(views.view, views.live, views.lines as PanelContext["lines"], "handheld", async (what, index, label) => {
    if (!tools) return false;
    const action: LabelAction = { kind: "label", what, index, label };
    tools.act(action);
    return true;
  });
}

/** The line over every panel: the place and the gold; in a battle its name, the round and how many foes are left. */
function statusLine(views: PageViews): string {
  const { where, money } = status(views.view, views.live);
  const b = views.live.battle;
  const left = b ? foesLeft(b) : 0;
  const right = b
    ? `<span>${left ? `${b.round ? `Round ${b.round}, ` : ""}${left} foe${left === 1 ? "" : "s"} left` : "Won"}</span>`
    : money === null
      ? ""
      : `<span class="money">${esc(money.toLocaleString("en"))} gold</span>`;
  return `<b>${esc(where)}</b>${right}`;
}

function drawPanel(p: Panel, root: HTMLElement, views: PageViews, size: PanelSize, tools: PanelTools | undefined): void {
  latest = { views, tools };
  pictureSource.url = pictureFor;
  pixels.mm = size.mm;
  pixels.dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  pixels.ask = askFor;
  pixels.field = fieldFor;
  pixels.redraw = () => tools?.redraw();
  // The panel page has no game: there the page's own type follows the surface's size (the panels'
  // sizes are in rem), and the panels take the handheld's larger targets.
  if (typeof document !== "undefined" && !document.getElementById("psc-companion")) {
    document.documentElement.style.fontSize = `${Math.max(14, Math.round(size.mm * 3.2))}px`;
    document.documentElement.classList.add("l-handheld");
  }
  let d = drawn.get(root);
  if (!d || d.panel !== p.id || !root.contains(d.wrap)) {
    const wrap = document.createElement("div");
    wrap.className = "sf2-pp";
    const where = document.createElement("div");
    where.className = "sf2-where";
    const section = document.createElement("section");
    section.className = "panel slot-a";
    section.id = `p-${p.id}`;
    const body = document.createElement("div");
    body.className = "body";
    section.appendChild(body);
    wrap.append(where, section);
    root.replaceChildren(wrap);
    // The journal's Export: the page makes the file itself (there is no /companion/journal.md here).
    wrap.addEventListener("click", (e) => {
      const link = (e.target as HTMLElement).closest("a.exp");
      const now = drawn.get(root)?.views;
      if (!link || !now) return;
      e.preventDefault();
      const url = URL.createObjectURL(new Blob([journalMarkdown(now.view, now.lines)], { type: "text/markdown" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `journal-${now.view.playthrough || "none"}.md`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    });
    d = { panel: p.id, wrap, where, body, views: null, tools, size: null };
    drawn.set(root, d);
  }
  d.wrap.style.width = `${size.width}px`;
  d.wrap.style.height = `${size.height}px`;
  const status = statusLine(views);
  if (d.where.innerHTML !== status) d.where.innerHTML = status;
  const was = d.views;
  const resized = !d.size || d.size.width !== size.width || d.size.height !== size.height || d.size.mm !== size.mm;
  const why: Why = !was || resized ? "show" : was.view !== views.view ? "view" : was.lines.length !== views.lines.length ? "lines" : "live";
  d.views = views;
  d.tools = tools;
  d.size = size;
  const ctx = context(views, tools);
  try {
    p.render(d.body, ctx, why);
    // The map and the battle grid drag and pinch: a drag on them never changes panel.
    for (const el of d.body.querySelectorAll(".mp-view, .bt-field, .bt-turns")) el.setAttribute(OWN_DRAG_ATTR, "");
  } catch (e) {
    console.error(`panel ${p.id}:`, e);
    d.body.innerHTML = `<div class="failed">This panel could not be drawn from what was received. The rest of the companion is unaffected.</div>`;
  }
  try {
    drawRecapOver(d, views, ctx);
  } catch (e) {
    console.error("Last time:", e);
  }
}

function pagePanel(p: Panel): PagePanel<PageViews> {
  return {
    id: p.id,
    title: p.title,
    draw: (root, views, size, tools) => drawPanel(p, root, views, size, tools),
  };
}

export const pagePanels: PagePanels<PageViews> = {
  oneScreenTabs: {},
  observe: (context) => openPageCompanion(context),
  style: STYLE + SF2_PANEL_STYLE.css,
  displaySettings: [SF2_PANEL_STYLE.display],
  dress: (p) => SF2_PANEL_STYLE.wrap(p),
  // Follow the game: the battle grid in a battle, the map walking,
  // items in a shop, the party in a menu; the surface holds a tab picked by hand for a minute.
  follow: (views) => panelFor(views.scene ?? null),
  panels: PANELS.map((p) => SF2_PANEL_STYLE.wrap(pagePanel(p))),
};
