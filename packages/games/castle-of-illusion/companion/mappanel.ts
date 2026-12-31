// The Map page both Illusion games use: the stage's ground in the game's own art, the player on it and a frame
// round what the console shows. Each game says where those are (its map.ts).
import type { PageObserver, PagePanel, PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import {
  ART_SCENE_EVENT,
  ART_STORE_KEY,
  artPictureFromEvent,
  decodeArtMap,
  recallArtPicture,
  rememberArtPicture,
} from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";

export interface Place {
  /** Names the stage's picture, the same as its watcher does. */
  key: string;
  /** The middle of the player, and the console's picture's corner, in pixels of the picture. */
  x: number;
  y: number;
  screenX: number;
  screenY: number;
}

export interface MapView<S> {
  status: S;
  /** Null where the game has no map to show. */
  at: Place | null;
  /** The key of the stage's picture, or "" while there is none. */
  art: string;
  stored: boolean;
}

export function mapObserver<S>(
  store: PanelStore,
  status: (ram: Uint8Array) => S,
  place: (ram: Uint8Array) => Place | null,
  empty: S,
): PageObserver<MapView<S>> {
  let now = empty;
  let at: Place | null = null;
  let scene = "";
  let built = "";
  let art = "";
  let stored = "";
  return {
    take(_frame: number, ram: Uint8Array | null, events: HookEvent[]) {
      if (ram) {
        now = status(ram);
        at = place(ram);
      }
      for (const e of events) {
        if (e.kind === ART_SCENE_EVENT) scene = e.fields.on === "1" ? e.fields.key : "";
        const picture = artPictureFromEvent(e);
        if (!picture) continue;
        built = e.fields.areaKey;
        art = picture.key;
        rememberArtPicture(art, picture.bytes);
        void store
          .set(ART_STORE_KEY, picture.bytes)
          .then(() => {
            if (art === picture.key) stored = picture.key;
          })
          .catch(() => {});
      }
    },
    views() {
      const shown = at && scene === built && built === at.key ? art : "";
      return { status: now, at, art: shown, stored: shown !== "" && stored === shown };
    },
  };
}

export const mapCss = `
.illusion-map { display:flex; flex-direction:column; height:100%; font-size:calc(5.4 * var(--mm)); line-height:1.3; color:#fff; }
.illusion-map .room { flex:1; min-height:0; }
.illusion-map canvas { display:block; }
.illusion-map .wait { padding:1em; }
`;
/** Pixels of the stage across the page to begin with. */
const ACROSS = 1024;
/** The player's dot, in layout units. */
const DOT = 2.1;

function marks(o: ArtOverlayContext, at: Place, r: number): void {
  const { ctx, dpr } = o;
  const a = o.toCanvas(at.screenX, at.screenY);
  const b = o.toCanvas(at.screenX + 320, at.screenY + 224);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.5 * dpr;
  ctx.strokeRect(Math.round(a.x), Math.round(a.y), Math.round(b.x - a.x), Math.round(b.y - a.y));
  const p = o.mark(at.x, at.y, r * dpr);
  if (!p) return;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * dpr, 0, 2 * Math.PI);
  ctx.fillStyle = "#ff4a3d";
  ctx.fill();
  ctx.strokeStyle = "#000";
  ctx.lineWidth = dpr;
  ctx.stroke();
}

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
  width: number;
}
const states = new WeakMap<HTMLElement, Shown>();

export const mapPanel: PagePanel<MapView<unknown>> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, { at, art, stored }, size, tools) {
    let box = root.querySelector<HTMLElement>(".illusion-map");
    if (!box) {
      box = el("div", "illusion-map");
      root.replaceChildren(box);
    }
    if (!at || !art) {
      box.replaceChildren(el("div", "wait", at ? "Drawing the stage…" : "Maps appear in scrolling stages."));
      return;
    }
    const s: Shown = states.get(root) ?? { key: "", loading: "", picture: null, map: null, width: 0 };
    states.set(root, s);
    const take = (bytes: Uint8Array): void => {
      s.picture = artMapCanvas(bytes);
      s.key = art;
      s.map = null;
    };
    if (s.key !== art) {
      const bytes = recallArtPicture(art);
      if (bytes) take(bytes);
      else if (tools?.store && stored && s.loading !== art) {
        s.loading = art;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.loading !== art || !data || decodeArtMap(data)?.key !== art) return;
            take(data);
            tools.redraw();
          })
          .catch(() => {
            s.loading = "";
          });
      }
    }
    if (!s.picture || s.key !== art) {
      box.replaceChildren(el("div", "wait", "Drawing the stage…"));
      return;
    }
    if (!s.map || s.width !== size.width || !box.contains(s.map.canvas)) {
      s.map = new ArtMapCanvas(el("canvas"), size.width / ACROSS);
      s.width = size.width;
      const room = el("div", "room");
      room.append(s.map.canvas);
      box.replaceChildren(room);
    }
    s.map.update({
      areaKey: art,
      picture: s.picture,
      viewW: size.width,
      viewH: Math.max(1, size.height),
      target: { x: at.x, y: at.y },
      holdMs: 4000,
      fold: true,
      overlay: (o) => marks(o, at, DOT * size.mm),
    });
  },
};
