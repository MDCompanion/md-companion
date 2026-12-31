import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, cramPaletteRgb, decodeArtMap, recallArtPicture, renderArtMapRows } from "../../shared/artmap.ts";
import { ArtMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { observer, type MapView, type Place } from "../panels.ts";

const css = `
.bub { display:flex; flex-direction:column; height:100%; font-size:calc(5.4 * var(--mm)); line-height:1.15; color:#fff; }
.bub .room { flex:1; min-height:0; }
.bub canvas { display:block; }
.bub .key { flex:none; display:flex; align-items:center; justify-content:space-around; height:calc(7.5 * var(--mm)); }
.bub .key span { display:flex; align-items:center; gap:.4em; }
.bub i { display:inline-block; box-sizing:border-box; width:.8em; height:.8em; border:.12em solid #000; border-radius:50%; background:#ffe14a; }
.bub .he i { background:#ff4a3d; border-color:#fff; }
.bub .out i { border-radius:0; background:#4dff88; }
.bub .wait { padding:1em; }
`;
/** The picture is kept at half size: a whole chapter is up to 10,000 pixels long. */
const HALF = 2;

/** A chapter's picture at half size, each pixel the middle of four. */
export function halfCanvas(bytes: Uint8Array): HTMLCanvasElement | null {
  const pic = decodeArtMap(bytes);
  const canvas = el("canvas");
  if (!pic) return null;
  canvas.width = pic.width / HALF;
  canvas.height = pic.height / HALF;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const rgb = cramPaletteRgb(pic.cram);
  const whole = new Uint8ClampedArray(pic.width * 8 * 4);
  const band = new ImageData(canvas.width, 8 / HALF);
  for (let row = 0; row < pic.cellsY; row++) {
    renderArtMapRows(pic, rgb, row, row + 1, whole);
    halve(whole, pic.width, band.data);
    ctx.putImageData(band, 0, (row * 8) / HALF);
  }
  return canvas;
}

export function halve(whole: Uint8ClampedArray, width: number, out: Uint8ClampedArray): void {
  const line = width * 4;
  for (let y = 0, to = 0; y < 8; y += HALF) {
    for (let x = 0; x < line; x += 8, to += 4) {
      const at = y * line + x;
      for (let c = 0; c < 3; c++) out[to + c] = (whole[at + c] + whole[at + 4 + c] + whole[at + line + c] + whole[at + line + 4 + c]) >> 2;
      out[to + 3] = 255;
    }
  }
}

function marks(o: ArtOverlayContext, at: Place, mm: number): void {
  const { ctx, dpr } = o;
  const unit = mm * dpr;
  const spot = (x: number, y: number): { x: number; y: number } => o.toCanvas(x / HALF, y / HALF);
  const dot = (x: number, y: number, r: number, fill: string, rim: string): void => {
    const p = spot(x, y);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * unit, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = rim;
    ctx.lineWidth = Math.max(dpr, r * unit * 0.4);
    ctx.stroke();
  };
  for (let i = 0; i < at.yarn.length; i += 2) dot(at.yarn[i], at.yarn[i + 1], 0.7, "#ffe14a", "#000");
  for (let i = 0; i < at.out.length; i += 2) {
    const p = spot(at.out[i], at.out[i + 1]);
    ctx.fillStyle = "#4dff88";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 0.6 * unit;
    ctx.strokeRect(p.x - 2 * unit, p.y - 2 * unit, 4 * unit, 4 * unit);
    ctx.fillRect(p.x - 2 * unit, p.y - 2 * unit, 4 * unit, 4 * unit);
  }
  const a = spot(at.screenX, at.screenY);
  const b = spot(at.screenX + 256, at.screenY + 224);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.5 * dpr;
  ctx.strokeRect(Math.round(a.x), Math.round(a.y), Math.round(b.x - a.x), Math.round(b.y - a.y));
  dot(at.x, at.y, 1.6, "#ff4a3d", "#fff");
}

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  /** Made for one picture and one size of page: the scale it opens at is given once. */
  map: ArtMapCanvas | null;
  size: string;
}
const states = new WeakMap<HTMLElement, Shown>();

const map: PagePanel<MapView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, { at, art, stored }, size, tools) {
    let box = root.querySelector<HTMLElement>(".bub");
    if (!box) {
      box = el("div", "bub");
      root.replaceChildren(box);
    }
    const s: Shown = states.get(root) ?? { key: "", loading: "", picture: null, map: null, size: "" };
    states.set(root, s);
    const take = (bytes: Uint8Array): void => {
      s.picture = halfCanvas(bytes);
      s.key = art;
      s.map = null;
    };
    if (art && s.key !== art) {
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
    if (!at || !art || !s.picture || s.key !== art) {
      box.replaceChildren(el("div", "wait", at && art ? "Drawing the chapter…" : "Waiting for the chapter map."));
      return;
    }
    const room = Math.max(1, size.height - 7.5 * size.mm);
    const fits = `${size.width}x${size.height}`;
    if (!s.map || s.size !== fits || !box.contains(s.map.canvas)) {
      // It opens with the whole height of the chapter, round Bubsy. A pinch or the wheel changes that until the next chapter.
      s.map = new ArtMapCanvas(el("canvas"), Math.max(room / s.picture.height, size.width / s.picture.width));
      s.size = fits;
      const holder = el("div", "room");
      holder.append(s.map.canvas);
      const key = el("div", "key");
      for (const [name, text] of [
        ["he", "Bubsy"],
        ["yarn", ""],
        ["out", "Way out"],
      ]) {
        const entry = el("span", name);
        entry.append(el("i"), el("b", "", text));
        key.append(entry);
      }
      box.replaceChildren(holder, key);
    }
    box.querySelector(".yarn b")!.textContent = "Yarn left: " + at.yarn.length / 2;
    box.querySelector<HTMLElement>(".out")!.style.display = at.out.length ? "" : "none";
    s.map.update({
      areaKey: art,
      picture: s.picture,
      viewW: size.width,
      viewH: room,
      target: { x: at.x / HALF, y: at.y / HALF },
      holdMs: 4000,
      overlay: (o) => marks(o, at, size.mm),
    });
  },
};

export const pagePanels: PagePanels<MapView> = {
  oneScreenTabs: {},
  observe: async ({ store }) => observer(store),
  style: css,
  panels: [map],
  quick: { panel: "map", key: "n", label: "Map" },
  follow: ({ art }) => (art ? "map" : null),
};
