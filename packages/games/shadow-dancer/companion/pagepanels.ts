import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { observer, type Captive, type MapView, type Place, type SwitchShow } from "../panels.ts";

const css = `
.sd { display:flex; flex-direction:column; height:100%; font-size:calc(5.4 * var(--mm)); line-height:1.15; color:#fff; }
.sd .room { flex:1; min-height:0; }
.sd canvas { display:block; }
.sd .wait { padding:1em; }
.sd .below { flex:none; box-sizing:border-box; padding:calc(1 * var(--mm)) .3em; }
.sd .row { display:flex; align-items:center; justify-content:space-between; gap:.6em; min-height:calc(13 * var(--mm)); }
.sd .left b { color:#ffe25b; }
.sd button { min-height:calc(12 * var(--mm)); padding:0 .8em; font:inherit; font-weight:bold; color:#fff; background:#7a1f1a; border:2px solid #ffb9a8; border-radius:.4em; }
.sd button.on { background:#1c4a2c; border-color:#5dff8a; }
.sd .gives { display:grid; grid-template-columns:1fr 1fr; gap:.15em .6em; padding-top:.2em; }
.sd .gives b { display:inline-block; min-width:1.2em; color:#ffe25b; }
.sd .gives .best { color:#5dff8a; }
`;
/** The map's own letters, in layout units: Size 4 on the handheld's second screen. */
const LETTER = 5.2;

export interface Line {
  /** The mark on the map. */
  mark: string;
  text: string;
  at: Captive;
  /** Something other than points. */
  best: boolean;
}

/** What the map marks and the list under it says, from the start of the stage to its end. */
export function lines(at: Place): Line[] {
  const best = (c: Captive): boolean => !c.gives.endsWith("points");
  return [
    ...at.captives.map((c, i) => ({ mark: String(i + 1), text: c.gives, at: c, best: best(c) })),
    ...at.lives.map((c) => ({ mark: "?", text: c.gives + ", hidden", at: c, best: true })),
  ];
}

function marks(o: ArtOverlayContext, at: Place, shown: readonly Line[], letter: number): void {
  const { ctx, dpr } = o;
  const dot = (x: number, y: number, r: number, fill: string): { x: number; y: number } | null => {
    const p = o.mark(x, y, r * dpr);
    if (!p) return null;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * dpr, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "#000";
    ctx.lineWidth = dpr;
    ctx.stroke();
    return p;
  };
  const a = o.toCanvas(at.screenX, at.screenY);
  const b = o.toCanvas(at.screenX + 320, at.screenY + 224);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.5 * dpr;
  ctx.strokeRect(Math.round(a.x), Math.round(a.y), Math.round(b.x - a.x), Math.round(b.y - a.y));
  dot(at.x, at.y - 24, letter * 0.4, "#ff4a3d");
  ctx.font = `bold ${letter * dpr}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const l of shown) {
    const p = dot(l.at.x, l.at.y - 16, letter * 0.62, l.best ? "#5dff8a" : "#ffe25b");
    if (!p) continue;
    ctx.fillStyle = "#000";
    ctx.fillText(l.mark, p.x, p.y);
  }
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
  draw(root, { at, art, stored, show }, size, tools) {
    let box = root.querySelector<HTMLElement>(".sd");
    if (!box) {
      box = el("div", "sd");
      root.replaceChildren(box);
    }
    if (!at || !art) {
      box.replaceChildren(el("div", "wait", at ? "Drawing the stage…" : "Start a stage."));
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
      // The stage is shown whole, a long one in rows. A pinch or the wheel changes that until the next stage.
      s.map = new ArtMapCanvas(el("canvas"), "fit");
      s.width = size.width;
      const room = el("div", "room");
      room.append(s.map.canvas);
      box.replaceChildren(room, el("div", "below"));
    }
    const list = lines(at);
    const below = box.querySelector<HTMLElement>(".below")!;
    const text = JSON.stringify([show, at.captives.length, show && list.map((l) => l.text)]);
    if (below.dataset.text !== text) {
      below.dataset.text = text;
      below.replaceChildren();
      // A guardian's room has nobody to free.
      if (list.length) {
        const row = el("div", "row");
        const left = el("div", "left", at.captives.length ? "Hostages left: " : "Every hostage is free");
        if (at.captives.length) left.append(el("b", "", String(at.captives.length)));
        const button = el("button", show ? "on" : "", show ? "Hide locations" : "Show locations");
        button.addEventListener("click", () => tools?.act({ show: !show } satisfies SwitchShow));
        row.append(left, button);
        below.append(row);
      }
      if (show && list.length) {
        const gives = el("div", "gives");
        for (const l of list) {
          const line = el("div", l.best ? "best" : "");
          line.append(el("b", "", l.mark), " " + l.text);
          gives.append(line);
        }
        below.append(gives);
      }
    }
    s.map.update({
      areaKey: art,
      picture: s.picture,
      viewW: size.width,
      viewH: Math.max(1, size.height - below.offsetHeight),
      target: { x: at.x, y: at.y },
      holdMs: 4000,
      fold: true,
      overlay: (o) => marks(o, at, show ? list : [], LETTER * size.mm),
    });
  },
};

export const pagePanels: PagePanels<MapView> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style: css,
  panels: [map],
  quick: { panel: "map", key: "n", label: "Map" },
};
