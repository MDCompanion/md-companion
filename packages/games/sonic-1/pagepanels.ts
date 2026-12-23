import type { PagePanel, PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { ArtMapCanvas } from "../shared/artmappanel.ts";
import { gameStyleFromEvent, type GameStyleView } from "../shared/gamestyle.ts";
import { views, type View } from "./status.ts";
import { look } from "./companion/panelstyle.ts";

/** The act (null outside one) and the game look its watcher sends (gamestyle.ts). */
export type PanelView = { act: View; gameStyle: GameStyleView | null };

export function statusRows(v: NonNullable<View>) {
  const rows = [
    ["Rings", String(v.rings)],
    ["Time", v.time],
    ["Lives", String(v.lives)],
    ["Score", String(v.score)],
  ];
  if (v.air !== null) rows.unshift(["Air", v.air + " s"]);
  return rows;
}

const waiting = "Start an act to see the level.";
const statusPanel: PagePanel<PanelView> = {
  id: "status",
  title: "Status",
  draw(root, pv, size) {
    const v = pv.act;
    let box = root.querySelector<HTMLElement>(".s1-status");
    if (!box) {
      box = el("div", "s1-status");
      root.replaceChildren(box);
    }
    const rows = v ? statusRows(v) : [];
    if (drewAlready(box, [v?.name, rows], size)) return;
    box.replaceChildren(el("b", "", v?.name ?? waiting));
    for (const [label, value] of rows) {
      const low = (label === "Air" && v?.air !== null && Number(v?.air) <= 10) || (label === "Rings" && !v?.rings);
      const row = el("div", low ? "warning" : "");
      row.append(el("span", "", label), el("strong", "", value));
      box.append(row);
    }
  },
};

// A four-pixel square per 16-pixel block. Keep map pixels separate from the
// live marker so a scroll or a change of rings doesn't repaint the level.
export function paintTerrain(c: CanvasRenderingContext2D, t: NonNullable<View>["terrain"]) {
  c.fillStyle = "#102039";
  c.fillRect(0, 0, t.width * 64, t.height * 64);
  c.fillStyle = "#56d8b3";
  for (let y = 0; y < t.height; y++)
    for (let x = 0; x < t.width; x++) {
      const rows = t.chunks[t.layout[y * 64 + x]];
      if (!rows) continue;
      for (let row = 0; row < 16; row++) {
        if (!rows[row]) continue;
        for (let col = 0; col < 16; col++) if (rows[row] & (1 << col)) c.fillRect(x * 64 + col * 4, y * 64 + row * 4, 4, 4);
      }
    }
}
/** The map starts close round Sonic (1:1); a pinch out still reaches the whole act. */
export const MAP_VIEW = "one" as const;
const charts = new WeakMap<HTMLCanvasElement, { art: ArtMapCanvas; picture: HTMLCanvasElement }>();
const mapPanel: PagePanel<PanelView> = {
  id: "map",
  title: "Map",
  draw(root, pv, size) {
    const v = pv.act;
    if (!v || !v.terrain.width || !v.terrain.height) {
      if (!root.querySelector(".s1-wait")) root.replaceChildren(el("div", "s1-wait", waiting));
      return;
    }
    let canvas = root.querySelector<HTMLCanvasElement>(".s1-map");
    if (!canvas) {
      canvas = el("canvas", "s1-map");
      root.replaceChildren(canvas, el("div", "s1-key"));
      charts.set(canvas, { art: new ArtMapCanvas(canvas, MAP_VIEW), picture: el("canvas") });
    }
    const { art, picture } = charts.get(canvas)!;
    if (!drewAlready(picture, v.terrain, size)) {
      picture.width = 64 * v.terrain.width;
      picture.height = 64 * v.terrain.height;
      paintTerrain(picture.getContext("2d")!, v.terrain);
      canvas.dataset.drawn = "";
    }
    if (drewAlready(canvas, [v.name, v.x, v.y, v.cameraX, v.cameraY, v.air], size)) return;
    const key = root.querySelector<HTMLElement>(".s1-key")!;
    // Only the air left underwater; the map itself needs no key.
    const label = v.air === null ? "" : "Air " + v.air + " s";
    if (key.textContent !== label) key.textContent = label;
    key.hidden = !label;
    art.update({
      areaKey: v.name,
      picture,
      viewW: size.width,
      viewH: Math.max(1, size.height - key.offsetHeight),
      target: { x: v.x / 4, y: v.y / 4 },
      glideMs: 150,
      holdMs: 3000,
      overlay: (o) => {
        const { ctx, dpr } = o;
        const corner = o.toCanvas(v.cameraX / 4, v.cameraY / 4);
        const end = o.toCanvas((v.cameraX + 320) / 4, (v.cameraY + 224) / 4);
        ctx.strokeStyle = "#fff";
        // A one-pixel stroke straddling two pixels fades into the floor at fit scale.
        ctx.lineWidth = 2 * Math.max(1, Math.round(dpr));
        ctx.strokeRect(
          Math.round(corner.x),
          Math.round(corner.y),
          Math.round(end.x) - Math.round(corner.x),
          Math.round(end.y) - Math.round(corner.y),
        );
        ctx.lineWidth = Math.max(1, dpr);
        if (!o.target) return;
        const p = o.toCanvas(o.target.x, o.target.y);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.6 * size.mm * dpr, 0, Math.PI * 2);
        ctx.fillStyle = "#ffd536";
        ctx.fill();
        ctx.strokeStyle = "#131523";
        ctx.stroke();
      },
    });
  },
};
export const pagePanels: PagePanels<PanelView> = {
  oneScreenTabs: {},
  open() {
    let gameStyle: GameStyleView | null = null;
    return {
      observe: (ram) => ({ act: views(ram), gameStyle }),
      event(ev) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      },
    };
  },
  panels: [look.wrap(statusPanel), look.wrap(mapPanel)],
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  quick: { label: "Map", panel: "map", key: "n" },
  style:
    `.s1-status,.s1-wait,.s1-key{font-size:calc(var(--mm)*4);line-height:1.45;color:#cfdef2}
.s1-status{height:100%;overflow:auto;font-size:calc(var(--mm)*5);font-variant-numeric:tabular-nums}
.s1-status b{color:#ffda52}.s1-status div{display:flex;justify-content:space-between;flex-wrap:wrap;padding:calc(var(--mm)*1) 0;border-bottom:1px solid #344762}
.s1-status strong{color:white}.s1-status .warning strong{color:#ff956e}
.s1-map{display:block;touch-action:none}.s1-key{text-align:center;white-space:pre-wrap}` + look.css,
};
