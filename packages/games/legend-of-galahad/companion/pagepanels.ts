// The pages: a map of the part of the level the player is in, and in a shop the tables of now and after.
import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { comparePanel, type CompareTable } from "../../shared/comparetable.ts";
import { el } from "../../shared/dom.ts";
import type { Mark, Place } from "../map.ts";
import { COLOURS, FIND } from "./colours.ts";
import { observer, type SwitchShow, type View } from "../panels.ts";

const css = `
.lg { display:flex; flex-direction:column; height:100%; font-size:calc(5.2 * var(--mm)); line-height:1.15; color:#fff; }
.lg .room { flex:1; min-height:0; }
.lg canvas { display:block; }
.lg .wait { padding:1em; }
.lg .below { flex:none; box-sizing:border-box; padding:calc(1 * var(--mm)) .3em; }
.lg .row { display:flex; align-items:center; justify-content:space-between; gap:.6em; min-height:calc(13 * var(--mm)); }
.lg button { min-height:calc(12 * var(--mm)); padding:0 .8em; font:inherit; font-weight:bold; color:#fff; background:#1d3f7a; border:2px solid #a9c8ff; border-radius:.4em; }
.lg button.on { background:#1c4a2c; border-color:#5dff8a; }
.lg .finds { display:grid; grid-template-columns:1fr 1fr; gap:.15em .6em; padding-top:.2em; }
.lg .finds b { display:inline-block; min-width:1.1em; }
`;
/** The letters on the map, in layout units: Size 4 on the handheld's second screen. */
const LETTER = 5.2;
function marks(o: ArtOverlayContext, at: Place, shown: readonly Mark[], letter: number): void {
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
  ctx.font = `bold ${letter * dpr}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const m of shown) {
    const p = dot(m.x, m.y, letter * 0.62, COLOURS[m.letter] ?? FIND);
    if (!p) continue;
    ctx.fillStyle = "#000";
    ctx.fillText(m.letter, p.x, p.y);
  }
  const a = o.toCanvas(at.screenX, at.screenY);
  const b = o.toCanvas(at.screenX + 320, at.screenY + 192);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.5 * dpr;
  ctx.strokeRect(Math.round(a.x), Math.round(a.y), Math.round(b.x - a.x), Math.round(b.y - a.y));
  dot(at.x, at.y, letter * 0.45, "#fff");
  dot(at.x, at.y, letter * 0.3, "#ff3b2d");
}

export const keyLine = (at: Place, show: boolean): string =>
  at.hasKey ? "You have the key" : show && at.keyPast ? "Key: past the door" : "No key yet";

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  /** Made for one picture at one width: the scale it opens at is given once. */
  map: ArtMapCanvas | null;
  width: number;
}
const states = new WeakMap<HTMLElement, Shown>();

const map: PagePanel<View> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, { at, art, stored, show }, size, tools) {
    let box = root.querySelector<HTMLElement>(".lg");
    if (!box) {
      box = el("div", "lg");
      root.replaceChildren(box);
    }
    if (!at || !art) {
      box.replaceChildren(el("div", "wait", at ? "Drawing the level…" : "Start a level to see its map."));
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
      box.replaceChildren(el("div", "wait", "Drawing the level…"));
      return;
    }
    if (!s.map || s.width !== size.width || !box.contains(s.map.canvas)) {
      // The part is shown whole, a long one in rows. A pinch or the wheel changes that until the next part.
      s.map = new ArtMapCanvas(el("canvas"), "fit");
      s.width = size.width;
      const place = el("div", "room");
      place.append(s.map.canvas);
      box.replaceChildren(place, el("div", "below"));
    }
    const below = box.querySelector<HTMLElement>(".below")!;
    const text = JSON.stringify([show, at.hasKey, show && [at.keyPast, at.lines]]);
    if (below.dataset.text !== text) {
      below.dataset.text = text;
      const row = el("div", "row");
      const button = el("button", show ? "on" : "", show ? "Hide keys, doors, chests" : "Show keys, doors, chests");
      button.addEventListener("click", () => tools?.act({ show: !show } satisfies SwitchShow));
      row.append(el("div", "", keyLine(at, show)), button);
      below.replaceChildren(row);
      if (show && at.lines.length) {
        const finds = el("div", "finds");
        for (const l of at.lines) {
          const line = el("div");
          const letter = el("b", "", l.letter);
          letter.style.color = COLOURS[l.letter] ?? FIND;
          line.append(letter, " " + l.text);
          finds.append(line);
        }
        below.append(finds);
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
      overlay: (o) => marks(o, at, [...(at.shop ? [at.shop] : []), ...(show ? at.marks : [])], LETTER * size.mm),
    });
  },
};

/** One of the shop's tables as a page of its own, there only in the shop. */
const goods = (id: "swords" | "armour" | "bomb", title: string): PagePanel<View> => {
  const table = comparePanel<CompareTable>({ id, title, tab: () => title, noDim: true, up: 1 });
  return {
    id,
    title,
    draw(root, { shop }, size, tools) {
      if (shop) table.draw(root, { compare: shop[id] }, size, tools);
      else root.replaceChildren(el("div", "lg-shut", "Visit a shop."));
    },
  };
};

export const pagePanels: PagePanels<View> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style: css + ".lg-shut { padding:1em; color:#fff; font-size:calc(5.2 * var(--mm)); }",
  panels: [map, goods("swords", "Swords"), goods("armour", "Armour"), goods("bomb", "Rune bomb")],
  follow: ({ shop, at }) => (shop ? shop.on : at ? "map" : null),
  quick: { panel: "map", key: "n", label: "Map" },
};
