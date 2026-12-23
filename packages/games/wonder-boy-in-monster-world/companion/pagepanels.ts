// The room picture uses companion storage so a panel on another screen can draw it.
// Only game facts and the pictures the current views need travel with each observation.
import type {
  PageContext,
  PageObserver,
  PagePanel,
  PagePanels,
  PanelLogic,
  PanelSetup,
  PanelStore,
  PanelTools,
} from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, artPictureFromEvent, recallArtPicture, rememberArtPicture } from "../../shared/artmap.ts";
import { artMapCanvas } from "../../shared/artmappanel.ts";
import { CHUNK_H, CHUNK_W, chunksInView, roomKey, roomPixels, shionAt } from "../artmap.ts";
import { gameStyleFromEvent } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { WB_PANEL_STYLE, STYLE } from "./panelstyle.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { emptyKept, readKept, wbObserver, knownLayout } from "../status.ts";
import { westernRam } from "../builds.ts";
import type { WbViews } from "../status.ts";
import { el } from "../../shared/dom.ts";
import { guideReader, type Guide } from "./guide.ts";
import { statusPanel, shopPanel, gearPanel, packPanel, goal, roomsList, offText, fitBox } from "./cards.ts";
export { heartsText } from "./cards.ts";

/** The name the kept rooms and shop lists go under in the game's companion storage. */
export const KEPT_NAME = "wbmw.json";

/** The rooms' parts seen and the Unexplored choice, in the game's companion storage. */
export const MAP_NAME = "wbmap.json";

/** The Map's part of the views: the room's picture (by its key in the store) and what to draw on it. */
export interface WbMapView {
  /** The picture of the room on show is built and named by `key`; false before it is, and off play. */
  on: boolean;
  key: string;
  storeReady: boolean;
  width: number;
  height: number;
  /** Shion's place in the room, in pixels. */
  x: number;
  y: number;
  /** Chunks across, and the ones seen (numbered across then down). */
  across: number;
  seen: number[];
  hidden: boolean;
}

export type WbPanelViews = WbViews & { gameStyle?: GameStyleView | null; map?: WbMapView; guide?: Guide };

interface MapKept {
  seen: Record<string, number[]>;
  hidden: boolean;
}

function readMapKept(v: unknown): MapKept {
  const o = (v && typeof v === "object" ? v : {}) as { seen?: unknown; hidden?: unknown };
  const seen: Record<string, number[]> = {};
  if (o.seen && typeof o.seen === "object")
    for (const [k, list] of Object.entries(o.seen as Record<string, unknown>))
      if (Array.isArray(list)) seen[k] = list.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < 4096);
  return { seen, hidden: o.hidden === true };
}

/**
 * The observer with the rooms visited, the shops' offers and the rooms' parts seen kept between
 * sessions, the room pictures the watcher sends (into `store` when there is one, for a panel page),
 * and the game's look.
 */
export function wbLogic(setup: PanelSetup, store: PanelStore | null = null): PanelLogic<WbPanelViews> {
  const kept = setup.kept[KEPT_NAME] ? readKept(setup.kept[KEPT_NAME]) : emptyKept();
  const mapKept = readMapKept(setup.kept[MAP_NAME]);
  let dirty = false;
  let mapDirty = false;
  const guide =
    setup.rom && knownLayout(setup.rom)
      ? guideReader(setup.rom, kept, () => {
          dirty = true;
        })
      : null;
  const view = wbObserver(setup.rom, kept, () => (dirty = true));
  // The game's look, from the watcher in the module (gamestyle.ts), for the theme.
  let gameStyle: GameStyleView | null = null;
  let picture: { key: string; room: string } | null = null;
  let storedKey = "";
  return {
    event(ev) {
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      const pic = artPictureFromEvent(ev);
      if (!pic) return;
      picture = { key: pic.key, room: ev.fields.areaKey ?? "" };
      rememberArtPicture(pic.key, pic.bytes);
      void store
        ?.set(ART_STORE_KEY, pic.bytes)
        .then(() => (storedKey = pic.key))
        .catch(() => {});
    },
    act(action) {
      if ((action as { type?: unknown })?.type !== "unexplored") return;
      mapKept.hidden = !mapKept.hidden;
      setup.keep(MAP_NAME, mapKept);
    },
    observe(live) {
      const ram = westernRam(setup.rom, live);
      const v: WbPanelViews = view(ram);
      if (v.on && guide) v.guide = guide(ram, v);
      if (dirty) {
        dirty = false;
        setup.keep(KEPT_NAME, kept);
      }
      const size = v.on ? roomPixels(ram) : null;
      if (size) {
        const room = roomKey(ram);
        const list = (mapKept.seen[room] ??= []);
        for (const c of chunksInView(ram))
          if (!list.includes(c)) {
            list.push(c);
            mapDirty = true;
          }
        if (mapDirty) {
          mapDirty = false;
          setup.keep(MAP_NAME, mapKept);
        }
        const [x, y] = shionAt(ram);
        const p = picture?.room === room ? picture : null;
        v.map = {
          on: !!p,
          key: p?.key ?? "",
          storeReady: !!p && storedKey === p.key,
          width: size[0],
          height: size[1],
          x,
          y,
          across: Math.ceil(size[0] / CHUNK_W),
          seen: list.slice(),
          hidden: mapKept.hidden,
        };
      }
      return gameStyle ? { ...v, gameStyle } : v;
    },
  };
}

/** The companion as the page runs it: as `open`, with the game's storage for the room pictures. */
export async function wbObserve(context: PageContext): Promise<PageObserver<WbPanelViews>> {
  const kept: Record<string, unknown> = {};
  for (const name of [KEPT_NAME, MAP_NAME]) {
    try {
      const bytes = await context.store.get(name);
      if (bytes) kept[name] = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      // unreadable: the game starts without it
    }
  }
  const keep = (name: string, value: unknown) =>
    void context.store.set(name, new TextEncoder().encode(JSON.stringify(value))).catch(() => {});
  const logic = wbLogic({ rom: context.rom.length ? context.rom : null, kept, keep }, context.store);
  let ram: Uint8Array | null = null;
  let last: WbPanelViews | null = null;
  return {
    take(_frame, now, events) {
      for (const ev of events) logic.event!(ev);
      if (now) ram = now;
      last = null;
    },
    views() {
      last ??= logic.observe(ram ?? new Uint8Array(0x10000));
      return last;
    },
    act(action) {
      logic.act!(action);
      last = null;
    },
  };
}

/** The decoded room picture (one at a time), from memory (the game page) or the store (a panel page). */
let decoded: { key: string; canvas: HTMLCanvasElement } | null = null;
let loading = "";

function pictureFor(m: WbMapView, tools?: PanelTools): HTMLCanvasElement | null {
  if (!m.on) return null;
  if (decoded?.key === m.key) return decoded.canvas;
  const bytes = recallArtPicture(m.key);
  if (bytes) {
    const c = artMapCanvas(bytes);
    if (c) decoded = { key: m.key, canvas: c };
    return c;
  }
  const store = tools?.store;
  if (!store || !m.storeReady || loading === m.key) return null;
  const key = m.key;
  loading = key;
  void store
    .get(ART_STORE_KEY)
    .then((b) => {
      loading = "";
      const c = b ? artMapCanvas(b) : null;
      if (c) {
        decoded = { key, canvas: c };
        tools?.redraw();
      }
    })
    .catch(() => (loading = ""));
  return null;
}

const mapPanel: PagePanel<WbPanelViews> = {
  id: "map",
  title: "Map",
  draw(root, views, size, tools) {
    let box = root.querySelector<HTMLElement>(".wb.map");
    if (!box) {
      box = el("div", "wb map");
      const row = el("div", "maprow");
      const fog = el("button", "fog");
      fog.addEventListener("click", () => tools?.act({ type: "unexplored" }));
      const rooms = el("button", "rooms");
      rooms.addEventListener("click", () => {
        box!.classList.toggle("history");
        tools?.redraw();
      });
      row.append(el("h3"), fog, rooms);
      box.append(row, el("div", "mapbox"), el("div", "legend"), el("div", "destination"));
      root.replaceChildren(box);
    }
    const m = views.map,
      history = box.classList.contains("history");
    if (
      drewAlready(
        box,
        [
          views.on,
          views.otherVersion,
          views.area,
          views.room,
          views.visited,
          views.goal,
          views.guide?.target,
          history,
          history ? null : m,
          decoded?.key,
        ],
        size,
      )
    )
      return;
    fitBox(box, size);
    const h3 = box.querySelector("h3")!;
    const fog = box.querySelector<HTMLButtonElement>(".fog")!;
    const rooms = box.querySelector<HTMLButtonElement>(".rooms")!;
    const mapBox = box.querySelector<HTMLElement>(".mapbox")!;
    const legend = box.querySelector<HTMLElement>(".legend")!;
    const destination = box.querySelector<HTMLElement>(".destination")!;
    fog.hidden = !views.on || history || !m;
    rooms.hidden = !views.on;
    legend.replaceChildren();
    destination.replaceChildren();
    mapBox.classList.toggle("log", history);
    if (!views.on) {
      mapBox.replaceChildren();
      h3.textContent = offText(views);
      return;
    }
    h3.textContent = views.guide?.place ?? "Area " + views.area;
    rooms.textContent = history ? "Map" : "Rooms";
    if (history) {
      mapBox.replaceChildren(roomsList(views, box));
      legend.textContent = "Here   " + views.area + " / " + views.room;
      return;
    }
    fog.textContent = m?.hidden ? "Fog on" : "Fog off";
    legend.append(el("span", "quiet", "Room " + views.room + "   White ring = you"));
    const target = views.guide?.target;
    const mark =
      target &&
      m &&
      target.x < m.width &&
      target.y < m.height &&
      (!m.hidden || m.seen.includes(Math.floor(target.y / CHUNK_H) * m.across + Math.floor(target.x / CHUNK_W)))
        ? target
        : null;
    if (mark) legend.append(el("span", "gold", mark.label));
    if (views.goal) destination.append(goal(views));
    const picture = m ? pictureFor(m, tools) : null;
    if (!m || !picture) {
      mapBox.replaceChildren(el("div", "note", "The room's picture comes once Shion has stood in it a moment."));
      return;
    }
    // The room across the box, as big as both sides allow, at the device's own pixels.
    const dpr = globalThis.devicePixelRatio || 1;
    const room = mapBox.getBoundingClientRect();
    const scale = Math.min((room.width || size.width) / m.width, (room.height || size.height / 2) / m.height);
    const canvas = el("canvas") as HTMLCanvasElement;
    canvas.width = Math.max(1, Math.round(m.width * scale * dpr));
    canvas.height = Math.max(1, Math.round(m.height * scale * dpr));
    canvas.style.width = `${canvas.width / dpr}px`;
    canvas.style.height = `${canvas.height / dpr}px`;
    const g = canvas.getContext("2d");
    if (g) {
      const k = canvas.width / m.width;
      g.imageSmoothingEnabled = false;
      g.drawImage(picture, 0, 0, m.width, m.height, 0, 0, canvas.width, canvas.height);
      if (m.hidden) {
        g.fillStyle = "rgba(0, 0, 0, 0.85)";
        const down = Math.ceil(m.height / CHUNK_H);
        for (let c = 0; c < m.across * down; c++)
          if (!m.seen.includes(c))
            g.fillRect((c % m.across) * CHUNK_W * k, Math.floor(c / m.across) * CHUNK_H * k, CHUNK_W * k, CHUNK_H * k);
      }
      if (mark) {
        const x = Math.round(mark.x * k),
          y = Math.round(mark.y * k);
        const d = Math.max(12 * dpr, 10 * k);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x - d, y - d);
        g.lineTo(x, y - 2 * d);
        g.lineTo(x + d, y - d);
        g.closePath();
        g.strokeStyle = "black";
        g.lineWidth = 3 * dpr;
        g.stroke();
        g.fillStyle = "#ffea36";
        g.fill();
      }
      // Shion: a white ring with a black edge, at least 10 CSS pixels in radius.
      const r = Math.max(10 * dpr, 14 * k);
      g.lineWidth = Math.max(2, 3 * dpr);
      for (const [colour, grow] of [
        ["#000000", 1.5],
        ["#ffffff", 0],
      ] as const) {
        g.strokeStyle = colour;
        g.beginPath();
        g.arc(m.x * k, m.y * k, r + grow * dpr, 0, Math.PI * 2);
        g.stroke();
      }
    }
    mapBox.replaceChildren(canvas);
  },
};

const look = WB_PANEL_STYLE;

export const pagePanels: PagePanels<WbPanelViews> = {
  oneScreenTabs: {},
  // The page runs `observe` (it has the storage the room pictures go through); `open` is the same companion without it.
  observe: wbObserve,
  open: wbLogic,
  style: STYLE + look.css,
  panels: [statusPanel, mapPanel, gearPanel, packPanel, shopPanel].map((p) => look.wrap(p)),
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
  // Let the page decide whether a recent manual selection takes precedence.
  follow: (v) =>
    v.on && (v.shop.offer || v.guide?.counter.length)
      ? "shop"
      : v.guide?.menu
        ? v.guide.menu.tab < 4
          ? "gear"
          : "pack"
        : v.guide?.battle
          ? "status"
          : null,
};
