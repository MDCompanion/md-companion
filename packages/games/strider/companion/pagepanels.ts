import type { PagePanels, PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, recallArtPicture, decodeArtMap } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { el } from "../../shared/dom.ts";
import { observer, type StriderView } from "../panels.ts";
import { look } from "./panelstyle.ts";

const style = `
.st-info{display:flex;flex-direction:column;align-items:center;gap:calc(var(--mm)*2);height:100%;overflow:auto;font-size:calc(var(--mm)*4.5)}
.st-info h3{color:#ffae56;margin:0;font-size:calc(var(--mm)*5)}
.st-info .values{display:grid;grid-template-columns:auto auto;gap:calc(var(--mm)*2);font-variant-numeric:tabular-nums}
.st-info b{color:#ffbc70;text-align:right}
.st-info .bars{display:flex;width:85%;gap:calc(var(--mm)*0.5)}
.st-info i{background:#333b51;flex:1;height:calc(var(--mm)*4)}
.st-info i.full{background:#54ed97}
.st-info i.last{background:#ff766b}
`;
type Status = NonNullable<StriderView["status"]>;
export function figures(v: Status) {
  return [
    ["Health", v.health + " / " + v.max],
    ["Spare lives", v.spare],
    ["Time", v.time],
    ["Score", v.score],
  ];
}
const status: PagePanel<StriderView> = {
  id: "status",
  title: "Status",
  draw(root, { status: v }, size) {
    let box = root.querySelector<HTMLElement>(".st-info");
    if (!box) {
      box = el("div", "st-info");
      root.replaceChildren(box);
    }
    if (drewAlready(box, v ? [v.stage, v.phase, figures(v)] : null, size)) return;
    box.replaceChildren(el("h3", "", v ? "Stage " + v.stage + "-" + v.phase : "Start a game to see this."));
    if (!v) return;
    const bars = el("div", "bars");
    for (let i = 0; i < v.max; i++) bars.append(el("i", i < v.health ? (v.health === 1 ? "last" : "full") : ""));
    const grid = el("div", "values");
    for (const [label, n] of figures(v)) grid.append(el("span", "", label), el("b", "", n));
    box.append(bars, grid);
  },
};
export function marks(o: ArtOverlayContext, v: Status) {
  const a = o.toCanvas(v.screenX, v.screenY),
    b = o.toCanvas(v.screenX + 320, v.screenY + 224);
  const c = o.ctx;
  c.strokeStyle = "white";
  c.lineWidth = 1.5 * o.dpr;
  c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  const player = o.toCanvas(v.x, v.y);
  c.beginPath();
  c.arc(player.x, player.y, 6 * o.dpr, 0, 2 * Math.PI);
  c.fillStyle = "#ffe25b";
  c.fill();
  c.strokeStyle = "#1d1737";
  c.stroke();
}
function mapState() {
  const canvas = el("canvas");
  // A block, or the line's descent under an inline canvas spills past the panel.
  canvas.style.display = "block";
  return { canvas, controller: new ArtMapCanvas(canvas, "fit"), key: "", loading: "", picture: null as HTMLCanvasElement | null };
}
const maps = new WeakMap<HTMLElement, ReturnType<typeof mapState>>();
const map: PagePanel<StriderView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, view, size, tools) {
    const v = view.status,
      key = view.art;
    if (!v || !key) {
      root.replaceChildren(el("div", "st-empty", v ? "Drawing the stage…" : "Start a game to see this."));
      return;
    }
    const s = maps.get(root) ?? mapState();
    maps.set(root, s);
    if (s.key !== key) {
      const bytes = recallArtPicture(key);
      if (bytes) {
        s.picture = artMapCanvas(bytes);
        s.key = key;
      } else if (tools?.store && view.stored && s.loading !== key) {
        s.loading = key;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.loading === key && data && decodeArtMap(data)?.key === key) {
              s.picture = artMapCanvas(data);
              s.key = key;
              tools.redraw();
            }
          })
          .catch(() => {
            s.loading = "";
          });
      }
    }
    if (!s.picture || s.key !== key) {
      root.replaceChildren(el("div", "st-empty", "Loading the stage…"));
      return;
    }
    if (!root.contains(s.canvas)) root.replaceChildren(s.canvas);
    s.controller.update({
      areaKey: key,
      picture: s.picture,
      viewW: size.width,
      viewH: size.height,
      target: { x: v.x, y: v.y },
      holdMs: 4000,
      overlay: (o) => marks(o, v),
    });
  },
};
export const pagePanels: PagePanels<StriderView> = {
  oneScreenTabs: {},
  style: look.css + style,
  observe: async (c) => observer(c.store),
  panels: [status, map].map((p) => look.wrap(p)),
  margin: look.wrap(status),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
};
