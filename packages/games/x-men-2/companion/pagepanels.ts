// Status also fills the bar beside the picture. Map follows the console window. Both take the
// game's own look when the Game theme is chosen (panelstyle.ts).
// Laid out for the second screen: body text 5 layout units (`--mm`), headings 5.5; one column of
// rows, which fits the narrow bar beside the picture too.

import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { el } from "../../shared/dom.ts";
import { HEALTH_BARS, METER_FULL } from "../status.ts";
import { ArtMapCanvas } from "../../shared/artmappanel.ts";
import { observer, type PanelView, type SeenMap } from "../map.ts";
import type { XMenView } from "../status.ts";
import { look } from "./panelstyle.ts";

const STYLE = `
  .xm-map-caption { display: flex; gap: calc(var(--mm) * 2); line-height: calc(var(--mm) * 7); font-size: calc(var(--mm) * 4.5); white-space: nowrap; }
  .xm-map-caption b { flex: 1; overflow: hidden; text-overflow: ellipsis; }
  .xm-map-caption span { color: #ffce39; }
  .xm-map-stats { display: flex; gap: calc(var(--mm) * 2); height: calc(var(--mm) * 11); font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 7); }
  .xm-map-stats > div { flex: 1; min-width: 0; white-space: nowrap; }
  .xm { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); height: 100%; overflow: hidden; line-height: calc(var(--mm) * 6.4); font-size: calc(var(--mm) * 5); }
  .xm h3 { margin: 0; font-size: calc(var(--mm) * 5.5); line-height: calc(var(--mm) * 7); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .xm .who { color: #f0c040; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  :is(.xm, .xm-map-stats) .bar { display: flex; gap: calc(var(--mm) * 0.6); height: calc(var(--mm) * 4); }
  :is(.xm, .xm-map-stats) .bar i { flex: 1; border-radius: calc(var(--mm) * 0.5); background: #3a2a2a; }
  :is(.xm, .xm-map-stats) .bar i.on { background: #e04848; }
  :is(.xm, .xm-map-stats) .bar.meter i.on { background: #4aa8f0; }
  .xm .rows { display: grid; grid-template-columns: auto 1fr; column-gap: calc(var(--mm) * 3); align-content: start; font-variant-numeric: tabular-nums; }
  .xm .rows span { color: #9aa3b5; white-space: nowrap; }
  .xm .rows b { font-weight: 600; color: #e6e9ef; white-space: nowrap; }
  .xm .rows b.bad { color: #e08a8a; }
  .xm .note { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #9aa3b5; }
`;

/** The rows the panel shows: label, value, and "bad" when it is the last of something. */
export function statusRows(v: XMenView): [string, string, string?][] {
  const rows: [string, string, string?][] = [
    ["Health", `${v.health} of ${HEALTH_BARS}`, v.health <= 1 ? "bad" : undefined],
    ["Lives", `${v.lives}`, v.lives <= 1 ? "bad" : undefined],
  ];
  if (v.meter >= 0) rows.push(["Power", v.meter >= METER_FULL ? "full" : `${Math.round((v.meter * 100) / METER_FULL)}%`]);
  return rows;
}

function bar(cls: string, lit: number, of: number): HTMLElement {
  const b = el("div", `bar ${cls}`);
  for (let n = 0; n < of; n++) b.append(el("i", n < lit ? "on" : ""));
  return b;
}

const statusPanel: PagePanel<PanelView> = {
  id: "status",
  title: "Status",
  draw(root, { status: view }, size) {
    let box = root.querySelector<HTMLElement>(".xm");
    if (!box) {
      box = el("div", "xm");
      root.replaceChildren(box);
    }
    if (drewAlready(box, view, size)) return;
    if (!view.on) {
      box.replaceChildren(el("h3", "", "Not in a stage"), el("div", "note", "The status shows while a stage is played."));
      return;
    }
    const rows = el("div", "rows");
    for (const [label, value, cls] of statusRows(view)) rows.append(el("span", "", label), el("b", cls ?? "", value));
    const parts = [el("h3", "", view.stage), el("div", "who", view.character), bar("health", view.health, HEALTH_BARS)];
    // The power meter as the game's own second bar fills: in eighths of its $20.
    if (view.meter >= 0) parts.push(bar("meter", Math.round((view.meter * 8) / METER_FULL), 8));
    box.replaceChildren(...parts, rows);
  },
};

function mapState(map: SeenMap, width: number, height: number) {
  const canvas = el("canvas");
  canvas.style.display = "block";
  canvas.style.background = "#090c16";
  const stats = el("div", "xm-map-stats");
  const title = el("b", "", map.stage);
  const who = el("span");
  const caption = el("div", "xm-map-caption");
  caption.replaceChildren(title, who);
  const mode = map.width > width || map.height > height ? "one" : "fit";
  return {
    stage: map.stage,
    caption,
    stats,
    who,
    canvas,
    controller: new ArtMapCanvas(canvas, mode),
    picture: el("canvas"),
    rows: [] as string[],
  };
}
const maps = new WeakMap<HTMLElement, ReturnType<typeof mapState>>();

function terrain(state: ReturnType<typeof mapState>, map: SeenMap) {
  const { picture } = state;
  if (picture.width !== map.width || picture.height !== map.height) {
    picture.width = map.width;
    picture.height = map.height;
    state.rows = [];
  }
  const ctx = picture.getContext("2d")!;
  for (let y = 0; y < map.height; y++) {
    const row = map.rows[y];
    if (state.rows[y] === row) continue;
    const line = ctx.createImageData(map.width, 1);
    for (let x = 0; x < row.length; x++) {
      const c = row.charCodeAt(x);
      if (c === 32) continue;
      // A faint floor to the brightness separates seen black from the unknown.
      line.data.set([24 + ((c >> 8) & 15) * 15, 24 + ((c >> 4) & 15) * 15, 32 + (c & 15) * 14, 255], 4 * x);
    }
    ctx.putImageData(line, 0, y);
  }
  state.rows = map.rows;
}

const mapPanel: PagePanel<PanelView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, { map, status }, size) {
    if (!map || !status.on || map.stage !== status.stage) {
      maps.delete(root);
      root.replaceChildren(el("div", "xm-empty", "The map fills in as you play a stage."));
      return;
    }
    const height = Math.max(1, size.height - Math.ceil(size.mm * 18));
    const previous = maps.get(root);
    const state = previous?.stage === map.stage ? previous : mapState(map, size.width, height);
    state.who.textContent = "● " + status.character;
    maps.set(root, state);
    if (!root.contains(state.canvas)) root.replaceChildren(state.caption, state.stats, state.canvas);
    if (!drewAlready(state.stats, [status.character, status.health, status.meter], size)) {
      const health = el("div");
      health.append(el("span", "", `Health ${status.health}/${HEALTH_BARS}`), bar("health", status.health, HEALTH_BARS));
      state.stats.replaceChildren(health);
      if (status.meter >= 0) {
        const power = el("div");
        const value = status.meter >= METER_FULL ? "full" : `${Math.round((status.meter * 100) / METER_FULL)}%`;
        power.append(el("span", "", `Power ${value}`), bar("meter", Math.round((status.meter * 8) / METER_FULL), 8));
        state.stats.append(power);
      }
    }
    terrain(state, map);
    state.controller.update({
      areaKey: map.stage,
      picture: state.picture,
      viewW: size.width,
      viewH: height,
      target: { x: map.x, y: map.y },
      holdMs: 4000,
      overlay({ ctx, toCanvas, dpr }) {
        const a = toCanvas(map.left, map.top),
          b = toCanvas(map.left + 40, map.top + 28);
        ctx.lineWidth = 1.5 * dpr;
        ctx.strokeStyle = "#fff";
        ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
        const p = toCanvas(map.x, map.y);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = "#ffce39";
        ctx.fill();
        ctx.strokeStyle = "#16111d";
        ctx.stroke();
      },
    });
  },
};

export const pagePanels: PagePanels<PanelView> = {
  oneScreenTabs: {},
  observe: async () => observer(),
  style: look.css + STYLE,
  panels: [statusPanel, mapPanel].map((p) => look.wrap(p)),
  margin: look.wrap(statusPanel),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
};
