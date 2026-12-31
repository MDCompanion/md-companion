import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { observer, type MapView, type Place, type SwitchLit } from "../panels.ts";

const css = `
.cr2 { display:flex; flex-direction:column; height:100%; font-size:calc(5.4 * var(--mm)); line-height:1.15; color:#fff; }
.cr2 .room { flex:1; min-height:0; }
.cr2 .cave { flex:none; height:calc(15 * var(--mm)); box-sizing:border-box; padding:calc(1 * var(--mm)) .3em; }
.cr2 button { height:calc(13 * var(--mm)); padding:0 1em; font:inherit; font-weight:bold; color:#fff; background:#6b3a12; border:2px solid #ffcf8a; border-radius:.4em; }
.cr2 canvas { display:block; }
.cr2 .wait { padding:1em; }
`;
/** Pixels of the stage across the page to begin with: about twice what the wide picture shows. */
const ACROSS = 1024;

/** The dot of the player, in layout units. */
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

function lamp(lit: boolean, act: ((action: unknown) => void) | undefined): HTMLElement {
  const button = el("button", "", lit ? "Hide the map of this cave" : "Show the map of this cave");
  button.addEventListener("click", () => act?.({ lit: !lit } satisfies SwitchLit));
  return button;
}

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  /** Made for one picture at one width: the scale it opens at is given once. */
  map: ArtMapCanvas | null;
  width: number;
}
const states = new WeakMap<HTMLElement, Shown>();

const map: PagePanel<MapView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, { at, art, stored, lit }, size, tools) {
    let box = root.querySelector<HTMLElement>(".cr2");
    if (!box) {
      box = el("div", "cr2");
      root.replaceChildren(box);
    }
    if (!at || !art) {
      box.replaceChildren(el("div", "wait", at ? "Drawing the stage…" : "Enter a stage."));
      return;
    }
    if (at.dark && !lit) {
      if (box.querySelector(".hidden")) return;
      const wait = el("div", "wait hidden");
      wait.append(el("p", "", "Dark cave. Only the area around Chuck Junior is visible."), lamp(false, tools?.act));
      box.replaceChildren(wait);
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
      // A long, low stage shows whole in rows; any other opens round the player. A pinch or the wheel changes that until the next stage.
      s.map = new ArtMapCanvas(el("canvas"), size.width / ACROSS);
      s.width = size.width;
      const room = el("div", "room");
      room.append(s.map.canvas);
      box.replaceChildren(room);
      if (at.dark) {
        const cave = el("div", "cave");
        cave.append(lamp(true, tools?.act));
        box.append(cave);
      }
    }
    const below = box.querySelector<HTMLElement>(".cave")?.offsetHeight ?? 0;
    s.map.update({
      areaKey: art,
      picture: s.picture,
      viewW: size.width,
      viewH: Math.max(1, size.height - below),
      target: { x: at.x, y: at.y },
      holdMs: 4000,
      fold: true,
      overlay: (o) => marks(o, at, DOT * size.mm),
    });
  },
};

export const pagePanels: PagePanels<MapView> = {
  oneScreenTabs: {},
  observe: async ({ store }) => observer(store),
  style: css,
  panels: [map],
  quick: { panel: "map", key: "n", label: "Map" },
};
