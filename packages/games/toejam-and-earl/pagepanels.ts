// ToeJam & Earl: Map, Presents, Status, Earthlings and Food panels, on the second screen and over the
// game. The pages themselves are drawn in pages.ts; here are their rooms, buttons and taps. Browser only.

import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../companion-kit/src/pagepanels.ts";
import { newKeyMap, newPadMap } from "../../player/controls.ts";
import { handsNow } from "../../player/hands.ts";
import { keyLabel, padButtonLabel } from "../../player/keymap.ts";
import { recallArtPicture } from "../shared/artmap.ts";
import { el } from "../shared/dom.ts";
import { attachZoom, type MapZoom, type ZoomPlan } from "../shared/mapzoom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { snapToParty } from "../shared/snaptoparty.ts";
import { look } from "./companion/panelstyle.ts";
import { MAP_COLS, MAP_ROWS, PLAN_H, PLAN_W } from "./level.ts";
import {
  drawFolk,
  drawFood,
  drawKey,
  drawMarks,
  drawPresents,
  drawStatus,
  keyWidth,
  landPixels,
  type Letters,
  lettersFor,
  mapTitle,
  type Told,
} from "./pages.ts";
import { type Action, type Guide, type MapView, observer, SHAPES_KEY, WRAPS_KEY } from "./panels.ts";

const GAME_ID = "toejam-and-earl";

// Each 128 x 64 world cell is drawn 2 units wide by 1 unit tall (38 x 26), matching the game's
// own 304 x 208 map proportions while keeping zoom and drag 1:1 in both axes.
const GRID_W = MAP_COLS * 2;
const GRID_H = MAP_ROWS;

const style = `
.tje{height:100%;box-sizing:border-box;display:flex;flex-direction:column;gap:calc(var(--mm)*1.6);font:calc(var(--mm)*5.2)/1.2 system-ui,sans-serif;color:#ece7ff}
.tje-bar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:calc(var(--mm)*1.5);flex-wrap:wrap}
.tje-title{font-weight:700;font-size:calc(var(--mm)*5.2);white-space:nowrap}
.tje-controls{display:flex;align-items:center;gap:calc(var(--mm)*1.2);flex-wrap:wrap}
.tje button{font:inherit;color:#fff;background:#261d46;border:1px solid #6b58b8;border-radius:calc(var(--mm)*1.2);min-height:calc(var(--mm)*12);min-width:calc(var(--mm)*12);padding:0 calc(var(--mm)*2.4);cursor:pointer}
.tje .snap-party{min-height:calc(var(--mm)*12);padding:0 calc(var(--mm)*1.6)}
.tje canvas{flex:1 1 auto;min-height:calc(var(--mm)*24);height:0;width:100%;display:block;touch-action:none;background:#120f22;border-radius:calc(var(--mm)*1.2)}
.tje button[aria-pressed="true"]{border-color:#ffd76a;color:#ffd76a}
.tje button:focus-visible{outline:2px solid #ffd76a;outline-offset:-3px}
.tje [hidden]{display:none !important}
.tje-room{flex:1 1 auto;min-height:0;overflow:auto}
.tje .tje-room canvas{flex:none;min-height:0;width:100%;height:100%;background:none;touch-action:auto;border-radius:0}
@media (pointer:coarse){.tje .tje-step{display:none}}
.tje-wait{padding:calc(var(--mm)*4);color:#ece7ff}
`;

/** What the player has the game's action button under: on the keys, the controller or the screen, whichever is in use. */
function actionName(button: "A" | "C"): string {
  const hands = handsNow();
  if (hands === "touch") return button;
  const map = hands === "keys" ? newKeyMap() : newPadMap();
  try {
    map.load(localStorage.getItem(hands === "keys" ? "sfp.keys" : "sfp.pad"));
  } catch {
    // No storage: the app's own places.
  }
  return (hands === "keys" ? keyLabel : padButtonLabel)(map.get(button).find((code) => code) ?? "") || button;
}

const got = new Map<string, Uint8Array>();
const asking = new Set<string>();
/** The shapes of the land or the wrappings' pictures: made on this page, or fetched once from the game's. */
function fromGame(key: string, tools?: PanelTools): Uint8Array | null {
  const here = got.get(key) ?? recallArtPicture(key);
  if (here) {
    got.set(key, here);
    return here;
  }
  if (tools?.store && !asking.has(key)) {
    asking.add(key);
    void tools.store
      .get(key)
      .then((data) => {
        asking.delete(key);
        if (!data) return;
        got.set(key, data);
        tools.redraw();
      })
      .catch(() => {
        asking.delete(key);
      });
  }
  return null;
}

/** The whole of what is known of the level as large as the room allows, never closer than about half a level. */
function fitPlan(width: number, height: number, v: MapView | null): ZoomPlan {
  let [x0, y0, x1, y1] = [GRID_W, GRID_H, 0, 0];
  const take = (col: number, row: number) => {
    x0 = Math.min(x0, col * 2 - 2);
    x1 = Math.max(x1, col * 2 + 4);
    y0 = Math.min(y0, row - 1);
    y1 = Math.max(y1, row + 2);
  };
  const here = v?.look;
  for (let i = 0; i < (here?.land.length ?? 0); i++) if (here!.land.charCodeAt(i)) take(i % MAP_COLS, Math.floor(i / MAP_COLS));
  for (const i of here?.hidden ?? []) take(i % MAP_COLS, Math.floor(i / MAP_COLS));
  for (const m of here?.marks ?? []) take(Math.floor(m.x / 128) - 1, Math.floor(m.y / 64) - 1);
  if (x0 > x1) [x0, y0, x1, y1] = [0, 0, GRID_W, GRID_H];
  const span = (from: number, to: number, least: number, all: number): [number, number] => {
    const size = Math.min(all, Math.max(least, to - from));
    return [size, Math.max(size / 2, Math.min(all - size / 2, (from + to) / 2))];
  };
  const [w, x] = span(x0, x1, GRID_W / 2, GRID_W);
  const [h, y] = span(y0, y1, GRID_H / 2, GRID_H);
  return { cell: Math.max(2, Math.floor(Math.min(width / w, height / h))), centre: { x, y }, zoomed: false };
}

function targetOf(v: MapView): { x: number; y: number } {
  const level = v.look?.level ?? v.level;
  if (v.p1 && v.p1.level === level) return { x: v.p1.x * 2, y: v.p1.y };
  if (v.p2 && v.p2.level === level) return { x: v.p2.x * 2, y: v.p2.y };
  return { x: GRID_W / 2, y: GRID_H / 2 };
}

function clampCentre(centre: { x: number; y: number }, cell: number, width: number, height: number): { x: number; y: number } {
  const halfW = width / (2 * cell);
  const halfH = height / (2 * cell);
  const x = halfW >= GRID_W / 2 ? GRID_W / 2 : Math.max(halfW, Math.min(GRID_W - halfW, centre.x));
  const y = halfH >= GRID_H / 2 ? GRID_H / 2 : Math.max(halfH, Math.min(GRID_H - halfH, centre.y));
  return { x, y };
}

function button(words: string, tap: () => void, cls = ""): HTMLButtonElement {
  const b = el("button", cls, words);
  b.type = "button";
  b.onclick = tap;
  return b;
}

function build(root: HTMLElement) {
  const box = el("div", "tje tje-map");
  const title = el("span", "tje-title");
  const canvas = el("canvas");
  canvas.dataset.ownDrag = "1";
  const controls = el("div", "tje-controls");
  box.append(title, canvas, controls);
  root.replaceChildren(box);

  let v: MapView | null = null;
  let size: PanelSize = { width: 0, height: 0, mm: 1 };
  let tools: PanelTools | undefined;
  let zoom: MapZoom | null = null;
  let lastLevel: number | null = null;
  /** The part of the canvas the map has, in its own pixels: the key stands beside it. */
  let room = 0;
  let land: { of: string; shaped: boolean; canvas: HTMLCanvasElement } | null = null;

  const act = (a: Action) => tools?.act(a);
  const snap = snapToParty(GAME_ID, () => {
    if (snap.on() && zoom) zoom = { cell: zoom.cell, centre: null };
    render();
  });

  function makePlan(z: MapZoom | null): ZoomPlan {
    const fit = fitPlan(room || canvas.width, canvas.height, v);
    if (!z || z.cell <= fit.cell) return fit;
    const raw = z.centre ?? (v ? targetOf(v) : fit.centre);
    return { cell: z.cell, centre: clampCentre(raw, z.cell, room || canvas.width, canvas.height), zoomed: true };
  }

  function landCanvas(): HTMLCanvasElement | null {
    const here = v?.look;
    if (!here) return null;
    const s = fromGame(SHAPES_KEY, tools);
    if (land && land.of === here.land && land.shaped === !!s) return land.canvas;
    const c = el("canvas");
    c.width = PLAN_W;
    c.height = PLAN_H;
    c.getContext("2d")?.putImageData(new ImageData(landPixels(here, s), PLAN_W, PLAN_H), 0, 0);
    land = { of: here.land, shaped: !!s, canvas: c };
    return c;
  }

  function render(): void {
    if (!v || v.level === null || !v.look) return;
    const p = lettersFor(box, canvas, size);
    if (!p) return;
    const key = keyWidth(p);
    room = p.w - key;
    const plan = makePlan(zoom);
    p.fill(0, 0, p.w, p.h, "#000000");
    const at = {
      left: Math.round(room / 2 - plan.centre.x * plan.cell),
      top: Math.round(p.h / 2 - plan.centre.y * plan.cell),
      cell: plan.cell,
    };
    const picture = landCanvas();
    if (picture) {
      p.ctx.imageSmoothingEnabled = false;
      p.ctx.drawImage(picture, at.left, at.top, GRID_W * plan.cell, GRID_H * plan.cell);
    }
    drawMarks(p, v, at, room);
    if (key) {
      p.fill(room, 0, key, p.h, "#000000");
      drawKey(p, v, { x: room + Math.round(p.body * 0.4), w: key - Math.round(p.body * 0.4) });
    }
  }

  const step = attachZoom(canvas, {
    plan: () => (v && v.level !== null ? makePlan : null),
    get: () => zoom,
    set: (next) => {
      zoom = next;
    },
    render,
    ratio: () => globalThis.devicePixelRatio || 1,
    snap: () => snap.on(),
  });

  const turn = (by: number) => {
    const here = v?.look;
    if (!here) return;
    const next = here.levels[here.levels.indexOf(here.level) + by];
    if (next !== undefined) act({ look: next === v!.level ? null : next });
  };
  const lower = button("Down", () => turn(-1));
  const upper = button("Up", () => turn(1));
  lower.setAttribute("aria-label", "The level below");
  upper.setAttribute("aria-label", "The level above");
  const secrets = button("Secrets", () => act({ guide: { secrets: !v?.guide.secrets } }));
  controls.append(
    button("-", () => step(false), "tje-step"),
    button("+", () => step(true), "tje-step"),
    button("Fit", () => {
      zoom = null;
      render();
    }),
    snap.el,
    lower,
    upper,
    secrets,
  );

  return {
    box,
    update(next: MapView, nextSize: PanelSize, nextTools?: PanelTools) {
      v = next;
      size = nextSize;
      tools = nextTools;
      const here = next.look;
      if ((here?.level ?? null) !== lastLevel) {
        lastLevel = here?.level ?? null;
        zoom = null;
      }
      title.textContent = mapTitle(next);
      const at = here ? here.levels.indexOf(here.level) : -1;
      lower.disabled = at <= 0;
      upper.disabled = !here || at >= here.levels.length - 1;
      lower.hidden = upper.hidden = !here || here.levels.length < 2;
      secrets.setAttribute("aria-pressed", String(next.guide.secrets));
      render();
    },
  };
}

const instances = new WeakMap<HTMLElement, ReturnType<typeof build>>();

const mapPanel: PagePanel<MapView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, v, size, tools) {
    if (v.level === null) {
      const wait = root.querySelector<HTMLElement>(".tje-map-wait") ?? el("div", "tje tje-wait tje-map-wait", "Start a game.");
      if (!wait.isConnected) root.replaceChildren(wait);
      return;
    }
    const existing = root.querySelector<HTMLElement>(".tje-map");
    let inst = existing ? instances.get(existing) : undefined;
    if (!inst) {
      inst = build(root);
      instances.set(inst.box, inst);
    } else if (drewAlready(inst.box, [v.level, v.look, v.p1, v.p2, v.guide.secrets, !!fromGame(SHAPES_KEY, tools)], size)) {
      return;
    }
    inst.update(v, size, tools);
  },
};

interface Page {
  id: string;
  title: string;
  wait: string;
  /** What the page is drawn from; null while there is nothing to show. */
  of(v: MapView): unknown;
  draw(p: Letters, v: MapView, told: Told): number;
  /** A button under the page that asks to be told more. */
  ask?: { key: keyof Guide; more: string; less: string };
}

const asked = new WeakMap<HTMLElement, () => void>();

/** A page of words on one canvas: as tall as its room, or taller and then scrolled. */
function wordPage(page: Page): PagePanel<MapView> {
  return {
    id: page.id,
    title: page.title,
    draw(root, v, size, tools) {
      const name = `tje-${page.id}`;
      let box = root.querySelector<HTMLElement>(`.${name}`);
      if (!box) {
        box = el("div", `tje ${name}`);
        root.replaceChildren(box);
      }
      const facts = page.of(v);
      const told: Told = { action: actionName(v.action), pictures: fromGame(WRAPS_KEY, tools) };
      if (drewAlready(box, [facts, v.guide, told.action, !!told.pictures], size)) return;
      if (!facts) {
        box.replaceChildren(el("div", "tje-wait", page.wait));
        return;
      }
      let room = box.querySelector<HTMLElement>(".tje-room");
      if (!room) {
        room = el("div", "tje-room");
        room.append(el("canvas"));
        box.replaceChildren(room);
        if (page.ask) {
          const bar = el("div", "tje-controls");
          bar.append(button("", () => asked.get(box!)?.()));
          box.append(bar);
        }
      }
      const { ask } = page;
      if (ask) {
        const b = box.querySelector("button")!;
        const on = v.guide[ask.key];
        b.textContent = on ? ask.less : ask.more;
        b.setAttribute("aria-pressed", String(on));
        asked.set(box, () => tools?.act({ guide: { [ask.key]: !on } } satisfies Action));
      }
      const canvas = room.querySelector("canvas")!;
      canvas.style.height = "100%";
      const first = lettersFor(box, canvas, size);
      if (!first) return;
      const low = Math.ceil(page.draw(first, v, told));
      if (low <= first.h) return;
      canvas.style.height = `${low / (globalThis.devicePixelRatio || 1)}px`;
      const tall = lettersFor(box, canvas, size);
      if (tall) page.draw(tall, v, told);
    },
  };
}

const presentsPanel = wordPage({
  id: "presents",
  title: "Presents",
  wait: "Start a game.",
  of: (v) => v.presents,
  draw: drawPresents,
  ask: { key: "inside", more: "What is inside?", less: "Hide what is inside" },
});

const statusPanel = wordPage({
  id: "status",
  title: "Status",
  wait: "Start a game.",
  of: (v) => v.status,
  draw: drawStatus,
  ask: { key: "zero", more: "Where is Level 0?", less: "Hide Level 0" },
});

const earthlingsPanel = wordPage({
  id: "earthlings",
  title: "Earthlings",
  wait: "Start a game.",
  of: (v) => v.folk,
  draw: drawFolk,
  ask: { key: "above", more: "Next level up?", less: "Hide next level" },
});

const foodPanel = wordPage({
  id: "food",
  title: "Food",
  wait: "Start a game to see food effects.",
  of: (v) => (v.status && v.food?.rows.length ? [v.food, v.status.players.map((p) => [p.level, p.health, p.maxHealth])] : null),
  draw: drawFood,
});

export const pagePanels: PagePanels<MapView> = {
  // From the top, clear of the moved status bar in the bottom corners. At the screen's edge it also
  // keeps right of the level numbers of a two-player split (up to game pixel 306 of 320).
  oneScreenTabs: { top: true },
  style: style + look.css,
  observe: (c) => observer(c.store, c.now, c.rom),
  panels: [mapPanel, presentsPanel, statusPanel, earthlingsPanel, foodPanel].map((p) => look.wrap(p)),
  // The presents come forward while the game's own list of them is open, and the map when it is closed.
  follow: (v) => v.calls,
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
};
