import type { PagePanel, PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { ART_STORE_KEY, recallArtPicture, rememberArtPicture } from "../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../shared/artmappanel.ts";
import { observe, type View } from "./status.ts";
import { look } from "./companion/panelstyle.ts";

export function lines(s: View["status"]) {
  if (!s) return ["Enter a round to see Buster’s counters."];
  return ["Round index  " + s.round, "Hearts  " + s.hearts + " / " + s.max, "Lives  " + s.lives];
}
const statusPanel: PagePanel<View> = {
  id: "status",
  title: "Status",
  draw(root, v, size) {
    const rows = lines(v.status);
    let box = root.querySelector<HTMLElement>(".tiny");
    if (!box) {
      box = el("div", "tiny");
      root.replaceChildren(box);
    }
    if (drewAlready(box, rows, size)) return;
    const ordered = v.status ? [rows[1], rows[2], rows[0]] : rows;
    box.replaceChildren(...ordered.map((row, i) => el(i ? "div" : "b", i === 0 && v.status && v.status.hearts <= 1 ? "low" : "", row)));
  },
};

/** Show about two console screens of ground while keeping the entire small round visible. */
export function closeScale(width: number, height: number, mapWidth: number, mapHeight: number) {
  return Math.max(Math.min(width / mapWidth, height / mapHeight), Math.min(width / 480, height / 336));
}

const maps = new WeakMap<HTMLCanvasElement, ArtMapCanvas>();
let cached: { key: string; picture: HTMLCanvasElement } | undefined;
const mapPanel: PagePanel<View> = {
  id: "map",
  title: "Map",
  draw(root, { key, status: s, stored, scene }, size, tools) {
    if (!s || !key) {
      root.replaceChildren(el("div", "tiny", s ? "Reading terrain…" : "The terrain appears during play."));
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
        root.replaceChildren(el("div", "tiny", "Reading terrain…"));
        return;
      }
      const picture = artMapCanvas(bytes);
      if (!picture) return;
      cached = { key, picture };
    }
    let box = root.querySelector<HTMLElement>(".tiny-map-layout");
    if (!box || box.dataset.scene !== String(scene)) {
      box = el("div", "tiny-map-layout");
      box.dataset.scene = String(scene);
      box.dataset.mode = "buster";
      const stats = el("div", "tiny-map-stats");
      const controls = el("div", "tiny-map-controls");
      const buster = el("button", "", "Buster");
      const round = el("button", "", "Full round");
      buster.title = "Follow Buster";
      round.title = "Show the whole round";
      for (const button of [buster, round]) button.type = "button";
      controls.append(buster, round);
      const canvas = el("canvas", "tiny-map");
      canvas.setAttribute("aria-label", "Round map with Buster marked");
      box.append(stats, controls, canvas);
      root.replaceChildren(box);
      maps.set(canvas, new ArtMapCanvas(canvas, "fit"));
    }
    const stats = box.querySelector<HTMLElement>(".tiny-map-stats")!;
    const controls = box.querySelector<HTMLElement>(".tiny-map-controls")!;
    const [buster, round] = controls.querySelectorAll("button");
    const canvas = box.querySelector("canvas")!;
    const counters = lines(s).slice(1);
    if (!drewAlready(stats, counters, size)) {
      stats.replaceChildren(...counters.map((row, i) => el("span", i === 0 && s.hearts <= 1 ? "low" : "", row)));
    }
    const picture = cached.picture;
    const viewport = maps.get(canvas)!;
    const show = (whole: boolean, reset = false) => {
      box.dataset.mode = whole ? "round" : "buster";
      buster.setAttribute("aria-pressed", String(!whole));
      round.setAttribute("aria-pressed", String(whole));
      const height = Math.max(1, size.height - stats.offsetHeight - controls.offsetHeight);
      viewport.update({
        areaKey: key,
        picture,
        baseScale: whole ? "fit" : closeScale(size.width, height, picture.width, picture.height),
        keepView: whole,
        viewW: size.width,
        viewH: height,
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
      if (reset) viewport.zoomTo("default");
    };
    buster.onclick = () => show(false, true);
    round.onclick = () => show(true, true);
    if (!drewAlready(canvas, [key, s.x, s.y, s.hearts, s.lives], size)) show(box.dataset.mode === "round");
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
    `.tiny {overflow:auto;height:100%;font:inherit;font-size:calc(4.5 * var(--mm));line-height:1.55;font-variant-numeric:tabular-nums}
.tiny b {color:#ffd561;font-size:1.15em}.tiny .low{color:#ff9770}.tiny-map{display:block;touch-action:none}
.tiny-map-layout{font:inherit;font-size:calc(4 * var(--mm));font-variant-numeric:tabular-nums;overflow:hidden}
.tiny-map-stats,.tiny-map-controls{display:flex;justify-content:space-between;gap:calc(1 * var(--mm));align-items:center;line-height:1.25;padding-bottom:calc(1 * var(--mm))}
.tiny-map-stats .low{color:#ff9770}
.tiny-map-controls button{flex:1;min-height:max(40px,calc(12 * var(--mm)));font:inherit;color:inherit;background:transparent;border:1px solid currentColor}
.tiny-map-controls button[aria-pressed="true"]{background:#344c62;font-weight:bold}` + look.css,
};
