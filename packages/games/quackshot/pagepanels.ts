import type { PagePanel, PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { ART_STORE_KEY, recallArtPicture, rememberArtPicture } from "../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../shared/artmappanel.ts";
import { observe, type View } from "./status.ts";
import { look } from "./companion/panelstyle.ts";

export function lines(s: View["status"]) {
  if (!s.on) return [s.place ? "Flight to " + s.place : "Choose a destination to see the figures."];
  return [
    s.place,
    "Power  " + s.power + " / 8",
    "Lives  " + s.lives,
    "Temper  " + s.temper + " / 5",
    "Plunger  " + s.plunger,
    "Popcorn  " + s.popcorn + " · " + Math.floor(s.popcorn / 5) + " shots",
    "Gum  " + s.gum,
    "Score  " + s.score,
  ];
}
const statusPanel: PagePanel<View> = {
  id: "status",
  title: "Status",
  draw(root, v, size) {
    const rows = lines(v.status);
    let box = root.querySelector<HTMLElement>(".qs");
    if (!box) {
      box = el("div", "qs");
      root.replaceChildren(box);
    }
    if (drewAlready(box, rows, size)) return;
    box.replaceChildren(...rows.map((row, i) => el(i ? "div" : "b", i === 1 && v.status.on && v.status.power <= 1 ? "low" : "", row)));
  },
};

export function mapStats(s: Extract<View["status"], { on: true }>) {
  return [
    "Power " + s.power + "/8" + (s.power <= 1 ? " · Low" : ""),
    "Plunger " + s.plunger,
    "Popcorn " + Math.floor(s.popcorn / 5) + " shots",
    "Gum " + s.gum,
  ];
}

function flightOrTitle(root: HTMLElement, s: Extract<View["status"], { on: false }>, size: Parameters<PagePanel<View>["draw"]>[2]) {
  let box = root.querySelector<HTMLElement>(".qs-flight");
  if (!box) {
    box = el("div", "qs qs-flight");
    root.replaceChildren(box);
  }
  if (drewAlready(box, s.place, size)) return;
  box.style.minHeight = size.height + "px";
  box.replaceChildren(
    ...(s.place ? [el("div", "", "Flight to"), el("b", "", s.place)] : [el("div", "", "The terrain appears during play.")]),
  );
}

const maps = new WeakMap<HTMLCanvasElement, ArtMapCanvas>();
let cached: { key: string; picture: HTMLCanvasElement } | undefined;
const mapPanel: PagePanel<View> = {
  id: "map",
  title: "Map",
  draw(root, { key, status: s, stored }, size, tools) {
    if (!s.on) {
      flightOrTitle(root, s, size);
      return;
    }
    let layout = root.querySelector<HTMLElement>(".qs-map-layout");
    if (!layout) {
      layout = el("div", "qs-map-layout");
      layout.append(el("div", "qs-stats"), el("div", "qs-terrain"));
      root.replaceChildren(layout);
    }
    const stats = layout.querySelector<HTMLElement>(".qs-stats")!;
    const terrain = layout.querySelector<HTMLElement>(".qs-terrain")!;
    const rows = mapStats(s);
    if (!drewAlready(stats, rows, size)) {
      stats.replaceChildren(...rows.map((row, i) => el("span", i === 0 && s.power <= 1 ? "low" : "", row)));
    }
    if (!key) {
      terrain.textContent = "Reading terrain…";
      return;
    }
    if (cached?.key !== key) {
      const bytes = recallArtPicture(key);
      if (!bytes) {
        if (stored && tools?.store && root.dataset.loading !== key) {
          root.dataset.loading = key;
          void tools.store
            .get(ART_STORE_KEY)
            .then((data) => {
              if (data && root.dataset.loading === key) {
                rememberArtPicture(key, data);
                tools.redraw();
              }
            })
            .catch(() => {})
            .finally(() => {
              if (root.dataset.loading === key) root.dataset.loading = "";
            });
        }
        terrain.textContent = "Reading terrain…";
        return;
      }
      const picture = artMapCanvas(bytes);
      if (!picture) {
        terrain.textContent = "Reading terrain…";
        return;
      }
      cached = { key, picture };
    }
    let canvas = terrain.querySelector<HTMLCanvasElement>("canvas.qs-map");
    if (!canvas) {
      canvas = el("canvas", "qs-map");
      terrain.replaceChildren(canvas);
      maps.set(canvas, new ArtMapCanvas(canvas, "fit"));
    }
    const mapSize = { ...size, height: Math.max(1, size.height - stats.offsetHeight) };
    if (drewAlready(canvas, [key, s.x, s.y], mapSize)) return;
    maps.get(canvas)!.update({
      areaKey: key,
      picture: cached.picture,
      // Long streets shrink to a thin line at whole-room scale. Follow roughly two screens of ground.
      baseScale: Math.max(
        Math.min(size.width / cached.picture.width, mapSize.height / cached.picture.height),
        Math.min(size.width / 640, mapSize.height / 336),
      ),
      viewW: size.width,
      viewH: mapSize.height,
      target: { x: s.x, y: s.y },
      overlay: (o) => {
        const { x, y } = o.toCanvas(s.x, s.y);
        const c = o.ctx;
        c.beginPath();
        c.arc(x, y, 1.6 * size.mm * o.dpr, 0, Math.PI * 2);
        c.fillStyle = "#ffdc56";
        c.fill();
        c.strokeStyle = "#17121a";
        c.lineWidth = 2 * o.dpr;
        c.stroke();
      },
    });
  },
};
export const pagePanels: PagePanels<View> = {
  oneScreenTabs: { top: true },
  observe: async (c) => observe(c.store),
  // In the game's own letters and colours by default (companion/panelstyle.ts); Standard is the choice.
  panels: [look.wrap(statusPanel), look.wrap(mapPanel)],
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  quick: { label: "Map", panel: "map", key: "n" },
  style:
    `.qs {overflow:auto;height:100%;font:inherit;font-size:calc(4.5 * var(--mm));line-height:1.55;font-variant-numeric:tabular-nums}
.qs b {color:#ffd561;font-size:1.15em}.qs .low{color:#ff9770}.qs-map{display:block;touch-action:none}
.qs-map-layout{font:inherit;font-size:calc(4.0 * var(--mm));font-variant-numeric:tabular-nums;overflow:hidden}
.qs-stats{display:flex;flex-wrap:wrap;justify-content:space-between;gap:calc(.5 * var(--mm)) calc(2 * var(--mm));line-height:1.3;padding-bottom:calc(1 * var(--mm))}
.qs-stats span{white-space:nowrap}.qs-stats .low{color:#ff9770;font-weight:bold}
.qs-flight{height:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;box-sizing:content-box}
.qs-flight b{font-size:1.35em}` + look.css,
};
