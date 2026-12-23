// Shining in the Darkness's panels, also used by the PC column beside the game: Map (the 32x32
// current labyrinth floor, with Unexplored squares Shown by default or Hidden as a toggle) and
// Party (each active member's name, level, HP/MP bars and condition, plus party gold).

import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { drewAlready, fitSquares } from "../../shared/panelfit.ts";
import { openCompanion } from "../companion.ts";
import { formatFloorTitle } from "../panels.ts";
import type { SitdViews } from "../panels.ts";
import { MAP_LEGEND, drawAutomap, drawParty } from "./draw.ts";
import { el } from "../../shared/dom.ts";
import { SITD_PANEL_STYLE } from "./panelstyle.ts";

// Every letter is the body size, 4 units; the toggle is a 12-unit touch target.
export const STYLE = `
  .sitd { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #dfe4ec; }
  .sitd > * { flex: none; }
  .sitd.map.wide { flex-direction: row; align-items: flex-start; gap: calc(var(--mm) * 2.2); overflow: hidden; }
  .sitd.map .info { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); min-width: 0; flex: 1 1 auto; }
  .sitd.map.wide button { padding: 0 calc(var(--mm) * 1.5); }
  .sitd .sub, .sitd .note { color: #9aa3b5; }
  .sitd canvas { display: block; flex: none; background: #0b0d12; image-rendering: pixelated; }
  .sitd button { align-self: flex-start; min-height: calc(var(--mm) * 12); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; padding: 0 calc(var(--mm) * 2); cursor: pointer; }
  .sitd button.on { border-color: #6af; background: #182a44; color: #fff; }
  .sitd [hidden] { display: none !important; }
  .sitd .member { display: flex; flex-direction: column; gap: calc(var(--mm) * 1); padding: calc(var(--mm) * 1.2) 0; border-top: 1px solid #262c3a; }
  .sitd .member:first-child { border-top: none; padding-top: 0; }
  .sitd .head { display: flex; justify-content: space-between; align-items: baseline; gap: calc(var(--mm) * 2); }
  .sitd .head b { font-weight: 650; }
  .sitd .meta { color: #9aa3b5; font-variant-numeric: tabular-nums; }
  .sitd .meta.warn { color: #e0b15a; }
  .sitd .meta.down { color: #e07070; }
  .sitd .bars { display: flex; flex-direction: column; gap: calc(var(--mm) * 1); }
  .sitd .barrow { display: grid; grid-template-columns: calc(var(--mm) * 8) 1fr; gap: calc(var(--mm) * 1.5); align-items: center; }
  .sitd .label { color: #9aa3b5; }
  .sitd .bar { position: relative; display: block; height: calc(var(--mm) * 6); background: #262c3a; border-radius: calc(var(--mm) * 1); overflow: hidden; }
  .sitd .bar i { position: absolute; left: 0; top: 0; bottom: 0; background: #3f8a52; }
  .sitd .barrow.warn .bar i { background: #c88a32; }
  .sitd .barrow.down .bar i { background: #b84444; }
  .sitd .barrow.mp .bar i { background: #3d6aa8; }
  .sitd .bar em { position: relative; display: block; font-style: normal; line-height: calc(var(--mm) * 6); padding: 0 calc(var(--mm) * 1.5); font-variant-numeric: tabular-nums; color: #f2f4f8; text-shadow: 0 0 2px #000; }
  .sitd .goal { padding-bottom: calc(var(--mm) * 1); border-bottom: 1px solid #262c3a; color: #cfe3ff; }
  .sitd .gold { padding-top: calc(var(--mm) * 1); border-top: 1px solid #262c3a; color: #f2d488; font-variant-numeric: tabular-nums; }
`;

const latest = new WeakMap<HTMLElement, { views: SitdViews; tools?: PanelTools }>();

const mapPanel: PagePanel<SitdViews> = {
  id: "map",
  title: "Map",
  tabLabel: (views) => (views.automap.on ? formatFloorTitle(views.automap.floorName, views.automap.floorNumber) : null),
  draw(root, views, size, tools) {
    let box = root.querySelector<HTMLElement>(".sitd.map");
    if (!box) {
      box = el("div", "sitd map");
      const toggle = el("button", "fog");
      toggle.type = "button";
      const b = box;
      toggle.addEventListener("click", () => {
        const last = latest.get(b);
        if (!last?.tools) return;
        const next = last.views.unexplored === "shown" ? "hidden" : "shown";
        last.tools.act({ unexplored: next });
      });
      const info = el("div", "info");
      info.append(el("div", "sub"), toggle, el("div", "note legend", MAP_LEGEND));
      box.append(el("canvas"), info);
      root.replaceChildren(box);
    }
    latest.set(box, { views, tools });
    if (drewAlready(box, [views.automap, views.unexplored, !!tools], size)) return;

    const m = views.automap;
    const wide = m.on && size.width >= size.height * 1.15;
    box.classList.toggle("wide", wide);
    const sub = box.querySelector<HTMLElement>(".sub")!;
    const canvas = box.querySelector("canvas")!;
    const legend = box.querySelector<HTMLElement>(".legend")!;
    const toggle = box.querySelector<HTMLButtonElement>("button.fog")!;

    canvas.hidden = !m.on;
    legend.hidden = !m.on;
    sub.textContent =
      m.on && m.party
        ? `X ${m.party.x}, Y ${m.party.y}, facing ${m.party.facing} · ${m.visitedCount} visited`
        : "Enter the Labyrinth to show the floor map.";
    toggle.hidden = !tools;
    toggle.textContent = `Unexplored: ${views.unexplored === "hidden" ? "Hidden" : "Shown"}`;
    toggle.classList.toggle("on", views.unexplored === "hidden");

    if (!m.on) return;
    const room = wide
      ? { width: Math.max(96, size.width - 50 * size.mm), height: Math.max(96, size.height) }
      : { width: size.width, height: Math.max(96, size.height - 40 * size.mm) };
    const cell = fitSquares(canvas, m.width, m.height, room, size.mm, 4);
    drawAutomap(canvas.getContext("2d")!, m, cell);
  },
};

const partyPanel: PagePanel<SitdViews> = {
  id: "party",
  title: "Party",
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".sitd.party");
    if (!box) {
      box = el("div", "sitd party");
      root.replaceChildren(box);
    }
    if (drewAlready(box, views.party, size)) return;
    drawParty(box, views.party);
  },
};

const look = SITD_PANEL_STYLE;

export const pagePanels: PagePanels<SitdViews> = {
  oneScreenTabs: {},
  open: openCompanion,
  style: STYLE + look.css,
  panels: [mapPanel, partyPanel].map((p) => look.wrap(p)),
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
  quick: { label: "Map", panel: "map", key: "n" },
};
