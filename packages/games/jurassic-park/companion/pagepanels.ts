// The second screen in Jurassic Park. Dr Grant: the weapons with what is left and how many hits each takes on which
// dinosaur, and a tap to take one. The raptor: its energy. Both: the level's map, with more on it when asked for.
import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { Sheet } from "../../shared/sheet.ts";
import type { Place } from "../level.ts";
import { barButtons, barHeight, drawBar, drawRaptor, drawWeapons, marks, opensAt, weaponAt, weaponLayout, type Pen } from "../pages.ts";
import { observer, PICTURES_KEY, type Action, type View } from "../panels.ts";
import { unpackPictures, type Picture, type Pictures } from "../pictures.ts";

const css = `
.jp { display:flex; flex-direction:column; height:100%; font-size:calc(5.4 * var(--mm)); line-height:1.15; color:#fff; }
.jp .room { flex:1; min-height:0; }
.jp canvas { display:block; }
.jp .wait { padding:1em; }
`;

let art: Pictures | null = null;
let asking = false;
/** The game's pictures: made on this page, or fetched once from the game's. */
function pictures(ready: boolean, tools?: PanelTools): Pictures | null {
  if (art) return art;
  const bytes = recallArtPicture(PICTURES_KEY);
  if (bytes) art = unpackPictures(bytes);
  else if (ready && tools?.store && !asking) {
    asking = true;
    void tools.store
      .get(PICTURES_KEY)
      .then((data) => {
        art = data && unpackPictures(data);
        asking = false;
        if (art) tools.redraw();
      })
      .catch(() => {
        asking = false;
      });
  }
  return art;
}

interface Page {
  canvas: HTMLCanvasElement;
  sheet: Sheet;
  drawn: string;
  tap: (x: number, y: number) => void;
}
const pages = new WeakMap<HTMLElement, Page>();

/** An element that is one picture of plain pixels. Draws only when `key` changes. */
function picturePage(root: HTMLElement, size: PanelSize, key: string, draw: (page: Page, unit: number) => void): void {
  const dpr = globalThis.devicePixelRatio || 1;
  const w = Math.floor(size.width * dpr);
  const h = Math.floor(size.height * dpr);
  if (w < 1 || h < 1) return;
  let page = pages.get(root);
  if (!page || page.sheet.w !== w || page.sheet.h !== h || !root.contains(page.canvas)) {
    const canvas = el("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.style.cssText = `display:block;width:${w / dpr}px;height:${h / dpr}px`;
    const made: Page = { canvas, sheet: new Sheet(w, h), drawn: "", tap: () => {} };
    canvas.addEventListener("click", (e) => {
      const r = canvas.getBoundingClientRect();
      made.tap((e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr);
    });
    root.replaceChildren(canvas);
    pages.set(root, (page = made));
  }
  const all = `${key} ${size.mm}`;
  if (page.drawn === all) return;
  page.drawn = all;
  draw(page, size.mm * dpr);
  page.canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(page.sheet.px.buffer), w, h), 0, 0);
}

function wait(root: HTMLElement, words: string): void {
  pages.delete(root);
  const box = el("div", "jp");
  box.append(el("div", "wait", words));
  root.replaceChildren(box);
}

const weapons: PagePanel<View> = {
  id: "weapons",
  title: "Weapons",
  draw(root, v, size, tools) {
    const { weapons: w, place } = v;
    if (!w || !place) {
      wait(root, place?.raptor ? "The raptor has no weapons." : "Enter a level.");
      return;
    }
    const p = pictures(v.pictures, tools);
    picturePage(root, size, JSON.stringify([w, place.name, !!p]), (page, unit) => {
      const at = weaponLayout(page.sheet.w, page.sheet.h, unit);
      drawWeapons(page.sheet, at, w, place.name, p);
      page.tap = (x, y) => {
        const weapon = weaponAt(at, x, y);
        if (weapon) tools?.act({ weapon } satisfies Action);
      };
    });
  },
};

const raptor: PagePanel<View> = {
  id: "raptor",
  title: "Raptor",
  draw(root, v, size, tools) {
    const { raptor: r, place } = v;
    if (!r || !place) {
      wait(root, "Play as the raptor.");
      return;
    }
    const p = pictures(v.pictures, tools);
    picturePage(root, size, JSON.stringify([r, place.name, !!p]), (page, unit) => {
      drawRaptor(page.sheet, r, place.name, p, unit);
      page.tap = () => {};
    });
  },
};

const stamps = new WeakMap<Picture, HTMLCanvasElement>();
function stampOf(p: Picture, colours: readonly number[]): HTMLCanvasElement {
  let canvas = stamps.get(p);
  if (!canvas) {
    canvas = el("canvas");
    canvas.width = p.w;
    canvas.height = p.h;
    const rgba = new Uint8ClampedArray(p.w * p.h * 4);
    p.px.forEach((c, i) => {
      if (c) rgba.set([colours[c] >> 16, (colours[c] >> 8) & 255, colours[c] & 255, 255], i * 4);
    });
    canvas.getContext("2d")?.putImageData(new ImageData(rgba, p.w, p.h), 0, 0);
    stamps.set(p, canvas);
  }
  return canvas;
}

function overlay(o: ArtOverlayContext, at: Place, v: View, p: Pictures | null, mm: number): void {
  const { ctx } = o;
  const none: Picture = { w: 0, h: 0, px: new Uint8Array(0) };
  const pen: Pen = {
    unit: mm * o.dpr,
    to: (x, y) => o.toCanvas(x, y),
    rect(x, y, w, h, rgb) {
      ctx.fillStyle = `#${rgb.toString(16).padStart(6, "0")}`;
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    },
    supply(kind, x, y, k) {
      const one = p?.supplies[kind];
      if (!one?.w) return;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(stampOf(one, p!.colours), Math.round(x), Math.round(y), Math.round(one.w * k), Math.round(one.h * k));
    },
    size: (kind) => p?.supplies[kind] ?? none,
  };
  marks(pen, at, v);
}

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
  width: number;
}
const maps = new WeakMap<HTMLElement, Shown>();

const map: PagePanel<View> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, v, size, tools) {
    const { place: at, art: key } = v;
    if (!at) {
      wait(root, "Enter a level.");
      return;
    }
    const s: Shown = maps.get(root) ?? { key: "", loading: "", picture: null, map: null, width: 0 };
    maps.set(root, s);
    const take = (bytes: Uint8Array): void => {
      s.picture = artMapCanvas(bytes);
      s.key = key;
      s.map = null;
    };
    if (key && s.key !== key) {
      const bytes = recallArtPicture(key);
      if (bytes) take(bytes);
      else if (tools?.store && v.stored && s.loading !== key) {
        s.loading = key;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.loading !== key || !data || decodeArtMap(data)?.key !== key) return;
            take(data);
            tools.redraw();
          })
          .catch(() => {
            s.loading = "";
          });
      }
    }
    if (!key || !s.picture || s.key !== key) {
      wait(root, "Drawing the map…");
      return;
    }
    let box = root.querySelector<HTMLElement>(".jp");
    if (!s.map || s.width !== size.width || !box?.contains(s.map.canvas)) {
      s.map = new ArtMapCanvas(el("canvas"), opensAt(at, size.width, size.height - barHeight(size.mm)));
      s.width = size.width;
      const room = el("div", "room");
      room.append(s.map.canvas);
      box = el("div", "jp");
      box.append(room, el("div", "below"));
      root.replaceChildren(box);
    }
    const below = box.querySelector<HTMLElement>(".below")!;
    const high = barHeight(size.mm);
    picturePage(below, { ...size, height: high }, JSON.stringify([at.name, at.raptor, v.supplies, v.ways]), (page, unit) => {
      drawBar(page.sheet, at, v, unit);
      const buttons = barButtons(page.sheet.w, unit, at.raptor);
      page.tap = (x, y) => {
        // The whole height of the bar takes the tap.
        const hit = buttons.find(({ box: b }) => x >= b.x && x < b.x + b.w && y >= 0);
        if (hit) tools?.act({ show: hit.show, on: !v[hit.show] } satisfies Action);
      };
    });
    const p = pictures(v.pictures, tools);
    s.map.update({
      areaKey: key,
      picture: s.picture,
      viewW: size.width,
      viewH: Math.max(1, size.height - high),
      target: { x: at.x, y: at.y },
      holdMs: 4000,
      overlay: (o) => overlay(o, at, v, p, size.mm),
    });
  },
};

export const pagePanels: PagePanels<View> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style: css,
  panels: [weapons, map, raptor],
  follow: (v) => (v.raptor ? "raptor" : v.weapons ? "weapons" : null),
  quick: { panel: "map", key: "n", label: "Map" },
};
