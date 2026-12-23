import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { fitSquares, drewAlready } from "../../shared/panelfit.ts";
import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { actView, type ActView, WIDTH, HEIGHT } from "../status.ts";
import { look } from "./panelstyle.ts";

/** The act (null outside one) and the game look its watcher sends (gamestyle.ts). */
export type PanelView = { act: ActView; gameStyle: GameStyleView | null };

const style =
  `
.s2-run{height:100%;display:flex;flex-direction:column;align-items:center;gap:calc(var(--mm)*2);overflow:auto;font-size:calc(var(--mm)*4)}
.s2-run h3{margin:0;color:#ffdb56;font-size:calc(var(--mm)*5)}
.s2-run .scores{display:grid;grid-template-columns:auto auto;gap:calc(var(--mm)*2) calc(var(--mm)*4);font-size:calc(var(--mm)*5);font-variant-numeric:tabular-nums}
.s2-run b{color:#ffdb56;text-align:right}
.s2-run .empty{color:#ff8787}
.s2-run .air{font-size:calc(var(--mm)*5);font-variant-numeric:tabular-nums}
.s2-run .air.low{color:#ff956e;border:2px solid currentColor;border-radius:4px;padding:0 calc(var(--mm)*2);font-weight:bold}
.s2-run .plan{width:100%;flex:1;min-height:0;display:grid;place-items:center}
` + look.css;
export function scores(v: NonNullable<ActView>) {
  return [
    ["Rings", String(v.rings)],
    ["Time", v.time],
    ["Score", String(v.score)],
    ["Lives", String(v.lives)],
  ];
}
function panel(map: boolean): PagePanel<PanelView> {
  return {
    id: map ? "map" : "status",
    title: map ? "Map" : "Status",
    draw(root, pv, size) {
      const v = pv.act;
      let box = root.querySelector<HTMLElement>(".s2-run");
      if (!box) {
        box = el("div", "s2-run");
        root.replaceChildren(box);
      }
      if (drewAlready(box, v ? [v.title, v.air, map ? v.map : scores(v)] : null, size)) return;
      box.replaceChildren(el("h3", "", v?.title ?? "Waiting for one player"));
      if (!v) return;
      if (v.air != null) {
        const low = v.air <= 10;
        box.append(el("div", low ? "air low" : "air", (low ? "Low air " : "Air ") + v.air + " s"));
      }
      if (!map) {
        const grid = el("div", "scores");
        for (const [label, n] of scores(v)) grid.append(el("span", "", label), el("b", label === "Rings" && !v.rings ? "empty" : "", n));
        box.append(grid);
        return;
      }
      const host = el("div", "plan"),
        canvas = el("canvas");
      box.append(host, el("div", "key", "White: player    Gold: rings    Pink: console view"));
      const k = fitSquares(canvas, WIDTH, HEIGHT, host.getBoundingClientRect(), size.mm);
      host.append(canvas);
      const c = canvas.getContext("2d")!;
      c.scale(k, k);
      const inks = ["#09183b", "#184370", "#226594", "#2688aa", "#43aec2"];
      for (const [y, row] of v.map.rows.entries()) {
        for (let x = 0; x < WIDTH; x++) {
          c.fillStyle = inks[Number(row[x])];
          c.fillRect(x, y, 1, 1);
        }
      }
      // 320 by 224 pixels at 16 pixels per block. Keep the stroke on whole pixels.
      c.strokeStyle = "#ff9cb5";
      c.lineWidth = 2 / k;
      c.strokeRect(Math.round(v.map.frame.u * k) / k, Math.round(v.map.frame.v * k) / k, 20, 14);
      c.fillStyle = "#ffe13e";
      for (const ring of v.map.rings) c.fillRect(ring.u - 0.5, ring.v - 0.5, 1, 1);
      c.beginPath();
      c.arc(v.map.u, v.map.v, 1.5, 0, Math.PI * 2);
      c.lineWidth = 0.7;
      c.strokeStyle = "#00153a";
      c.stroke();
      c.fillStyle = "white";
      c.fill();
    },
  };
}
const status = look.wrap(panel(false));
export const pagePanels: PagePanels<PanelView> = {
  style,
  open() {
    let gameStyle: GameStyleView | null = null;
    return {
      observe: (ram) => ({ act: actView(ram), gameStyle }),
      event(ev) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      },
    };
  },
  panels: [status, look.wrap(panel(true))],
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  oneScreenTabs: {},
  quick: { label: "Map", panel: "map", key: "n" },
  margin: status,
};
