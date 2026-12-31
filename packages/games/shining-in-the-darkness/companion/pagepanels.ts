// Shining in the Darkness's panels, also used by the PC column beside the game: Map (the floor as
// far as the player has found it, and what the choices in ../options.ts add; it opens round the
// party, a pinch, the wheel and a drag move it) and
// Party (each active member's name, level, HP/MP bars and condition, plus party gold), Fight (which comes
// forward by itself while one stands), Spells, Goals and Orders, drawn by pages.ts; and Compare
// (../compare.ts), which comes forward by itself at a counter, on the Equip page and at a gain.

import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { comparePanel } from "../../shared/comparetable.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { CrawlCanvas, headingKept, keepHeading } from "../../shared/crawlmap.ts";
import type { Heading } from "../../shared/crawlmap.ts";
import { openCompanion } from "../companion.ts";
import { mapSettings } from "../options.ts";
import { FACING_NAMES, formatFloorTitle } from "../panels.ts";
import type { SitdCompare } from "../compare.ts";
import type { SitdViews } from "../panels.ts";
import type { Guide } from "../panels.ts";
import { QUIET } from "../panels.ts";
import type { Pen } from "../../sword-of-vermilion/companion/pages.ts";
import { penFor } from "../../sword-of-vermilion/companion/pages.ts";
import { drawAutomap, drawParty, turnMap } from "./draw.ts";
import { BACK_COLOUR, Caps, MARK_COLOUR, drawAround, drawFight, drawGoals, drawOrders, drawSide, drawSpells, larger } from "./pages.ts";
import { compareHelper } from "./helper.ts";
import { el } from "../../shared/dom.ts";
import { SITD_PANEL_STYLE } from "./panelstyle.ts";

// Every letter is the body size, 4 units; the toggle is a 12-unit touch target.
export const STYLE = `
  .sitd { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #dfe4ec; }
  .sitd > * { flex: none; }
  .sitd.map.wide { flex-direction: row; align-items: flex-start; gap: calc(var(--mm) * 2.2); overflow: hidden; }
  .sitd.map .info { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); min-width: 0; flex: 1 1 auto; }
  .sitd.map.wide button { padding: 0 calc(var(--mm) * 1.5); }
  .sitd .bar2 { display: flex; flex-wrap: wrap; align-items: center; gap: calc(var(--mm) * 1.5); }
  .sitd.page { overflow: hidden; gap: calc(var(--mm) * 1.2); }
  .sitd.page > canvas { flex: 1 1 0; min-height: 0; width: 100%; }
  .sitd canvas.key { width: 100%; height: calc(var(--mm) * 46); }
  .sitd.map.wide .info { height: 100%; }
  .sitd.map.wide canvas.key { flex: 1 1 0; min-height: 0; height: auto; }
  .sitd.map button { padding: 0 calc(var(--mm) * 1); }
  .sitd canvas { display: block; flex: none; image-rendering: pixelated; }
  .sitd button { align-self: flex-start; min-height: calc(var(--mm) * 12); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; padding: 0 calc(var(--mm) * 2); cursor: pointer; }
  .sitd button.on { border-color: #6af; background: #182a44; color: #fff; }
  .sitd [hidden] { display: none !important; }
  .sitd .member { display: flex; flex-direction: column; gap: calc(var(--mm) * 1); padding: calc(var(--mm) * 1.2) 0; border-top: 1px solid #262c3a; }
  .sitd .member:first-child { border-top: none; padding-top: 0; }
  .sitd .head { display: flex; justify-content: space-between; align-items: baseline; gap: calc(var(--mm) * 2); }
  .sitd .head b { font-weight: 650; }
  .sitd .meta { font-variant-numeric: tabular-nums; }
  .sitd .meta.warn { color: #e0b15a; }
  .sitd .meta.down { color: #e07070; }
  .sitd .bars { display: flex; flex-direction: column; gap: calc(var(--mm) * 1); }
  .sitd .barrow { display: grid; grid-template-columns: calc(var(--mm) * 8) 1fr; gap: calc(var(--mm) * 1.5); align-items: center; }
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

/** A button for something a tap opens or puts away, kept in the companion's record; opening it closes `away`. It is there only while `needs` is open. */
function guideButton(key: keyof Guide, show: string, hide: string, away?: keyof Guide, needs?: keyof Guide) {
  const button = el("button");
  button.type = "button";
  return Object.assign(button, {
    set(g: Guide, tools?: PanelTools) {
      button.textContent = g[key] ? hide : show;
      button.setAttribute("aria-pressed", String(g[key]));
      button.hidden = !tools || (needs !== undefined && !g[needs]);
      button.onclick = () => tools?.act({ guide: { ...(away && !g[key] ? { [away]: false } : {}), [key]: !g[key] } });
    },
  });
}
type GuideButton = ReturnType<typeof guideButton>;
/** Draws a Size larger where all of it fits, else at the look's letters, leaving out what matters least first, then at smaller ones. */
function fit(pen: Pen, steps: number, paint: (p: Pen, less: number) => boolean): void {
  if (paint(larger(pen), 0)) return;
  for (let less = 0; less < steps; less++) if (paint(pen, less)) return;
  for (let p: Pen | null = pen.smaller(); p; p = p.smaller()) if (paint(p, steps - 1)) return;
}

const GAME = "shining-in-the-darkness";
/** What the Map panel keeps while it is drawn again: its canvas with the closer look, and which way is up. */
const keptMaps = new WeakMap<HTMLElement, { canvas: CrawlCanvas; heading: Heading; back: GuideButton }>();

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
      const kept = { canvas: new CrawlCanvas(), heading: headingKept(GAME), back: guideButton("back", "Way back", "Hide way") };
      keptMaps.set(box, kept);
      const up = el("button", "up");
      up.type = "button";
      up.addEventListener("click", () => {
        kept.heading = kept.heading === "facing" ? "north" : "facing";
        keepHeading(GAME, kept.heading);
        latest.get(b)?.tools?.redraw();
      });
      const info = el("div", "info");
      info.append(el("div", "sub"), el("canvas", "key"), kept.back, up, toggle);
      box.append(kept.canvas.canvas, info);
      root.replaceChildren(box);
    }
    latest.set(box, { views, tools });
    const kept = keptMaps.get(box)!;
    const guide = views.guide ?? QUIET;
    const { marks = [], way, back, mapView } = views;
    const m = views.automap;
    kept.back.set(guide, m.on ? tools : undefined);
    if (drewAlready(box, [m, marks, way, back, mapView, kept.heading, guide.back, !!tools], size)) return;

    const wide = m.on && size.width >= size.height * 1.15;
    box.classList.toggle("wide", wide);
    const sub = box.querySelector<HTMLElement>(".sub")!;
    const up = box.querySelector<HTMLButtonElement>("button.up")!;
    const key = box.querySelector<HTMLCanvasElement>("canvas.key")!;
    const toggle = box.querySelector<HTMLButtonElement>("button.fog")!;

    kept.canvas.canvas.hidden = key.hidden = !m.on;
    up.hidden = !m.on || !tools;
    up.textContent = kept.heading === "facing" ? "Facing up" : "North up";
    sub.textContent = m.on && m.party ? `X ${m.party.x}, Y ${m.party.y}, ${m.party.facing}` : "Enter the Labyrinth to show the floor map.";
    toggle.hidden = !tools;
    toggle.textContent = `Unexplored: ${views.unexplored === "hidden" ? "Hidden" : "Shown"}`;
    toggle.classList.toggle("on", views.unexplored === "hidden");

    if (!m.on) return;
    const room = wide
      ? { width: Math.max(96, Math.min(size.width - 44 * size.mm, size.height * 1.2)), height: Math.max(96, size.height) }
      : { width: size.width, height: Math.max(96, Math.min(size.width, size.height - 40 * size.mm)) };
    const family = getComputedStyle(box).fontFamily;
    const turn = kept.heading === "facing" && m.party ? FACING_NAMES.indexOf(m.party.facing) : 0;
    const { map, shown } = turnMap(m, { marks, path: way?.path ?? [], back: back?.path ?? [], family }, turn);
    // The view goes back to the party at its next step; another floor, or another way to open, starts afresh.
    kept.canvas.show(
      { key: `${m.floor}:${mapView}`, w: m.width, h: m.height, party: map.party, turn, whole: mapView === "whole" },
      room,
      (ctx, cell) => drawAutomap(ctx, map, cell, shown),
      null,
      true,
      "#0b0d12",
    );
    const pen = penFor(box, key, size);
    if (!pen) return;
    const ways = [
      ...(way ? [{ words: way.words, colour: MARK_COLOUR.way }] : []),
      ...(back ? [{ words: back.words, colour: BACK_COLOUR }] : []),
    ];
    const side = { cells: m.cells, marks, ways, party: m.party };
    if (!drawSide(larger(pen), side, true)) drawSide(pen, side, false);
  },
};

/** A page drawn on a canvas, with one row of buttons under it. */
function drawnPage(page: {
  id: string;
  title: string;
  buttons(): GuideButton[];
  /** What it shows, or null for the words before a game runs. */
  of(views: SitdViews): unknown;
  paint(pen: Pen, views: SitdViews, guide: Guide): void;
}): PagePanel<SitdViews> {
  const { id, title, buttons, of, paint } = page;
  return {
    id,
    title,
    draw(root, views, size, tools) {
      let box = root.querySelector<HTMLElement>(`.sitd.page.${id}`);
      if (!box) {
        box = el("div", `sitd page ${id}`);
        const made = buttons();
        box.append(el("canvas"));
        if (made.length) {
          const row = el("div", "bar2");
          row.append(...made);
          box.append(row);
        }
        root.replaceChildren(box);
      }
      const guide = views.guide ?? QUIET;
      const row = box.querySelector(".bar2");
      for (const b of row ? Array.from(row.children) : []) (b as GuideButton).set(guide, tools);
      const shown = of(views);
      if (drewAlready(box, [shown, guide], size)) return;
      const pen = penFor(box, box.querySelector("canvas")!, size);
      if (!pen) return;
      if (shown) paint(pen, views, guide);
      else Caps.of(pen).para("Start an adventure.");
    },
  };
}
const fightPanel = drawnPage({
  id: "fight",
  title: "Fight",
  buttons: () => [],
  of: (v) => v.fight ?? v.around,
  paint: (pen, v) => fit(pen, 4, (p, less) => (v.fight ? drawFight(p, v.fight, less) : drawAround(p, v.around!, less))),
});
const spellsPanel = drawnPage({
  id: "spells",
  title: "Spells",
  buttons: () => [guideButton("pyra", "Show Pyra", "Show Milo"), guideButton("others", "Other spells", "Attack spells")],
  of: (v) => v.casters,
  paint: (pen, v, guide) => fit(pen, 1, (p) => drawSpells(p, v.casters![guide.pyra ? 1 : 0]!, guide.others)),
});
const goalsPanel = drawnPage({
  id: "goals",
  title: "Goals",
  buttons: () => [
    guideButton("goal", "Show goal", "Hide goal"),
    guideButton("how", "Show how", "Hide how", "missed", "goal"),
    guideButton("missed", "Show missed", "Hide missed", "how"),
  ],
  of: (v) => v.story,
  paint: (pen, v, guide) => fit(pen, 3, (p, less) => drawGoals(p, v.story!, guide, less)),
});
const ordersPanel = drawnPage({
  id: "orders",
  title: "Orders",
  buttons: () => [guideButton("ores", "Show ores", "Show pieces")],
  of: (v) => v.orders,
  paint: (pen, v, guide) => fit(pen, 1, (p) => drawOrders(p, v.orders!, guide)),
});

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

const TABS: Record<SitdCompare["kind"], string> = {
  buy: "Shop",
  deal: "Shop",
  order: "Shop",
  idle: "Shop",
  sell: "Sell",
  equip: "Equip",
  found: "Found",
  level: "Level",
};
const look = SITD_PANEL_STYLE;
const fight = look.wrap(fightPanel);
const compare = look.wrap<SitdViews>(comparePanel<SitdCompare>({ tab: (view) => TABS[view.kind], band: "window" }));

export const pagePanels: PagePanels<SitdViews> = {
  oneScreenTabs: {},
  // At a counter, on the Equip page, at a piece found or a level gained: the comparison comes forward.
  // In a fight: its page, and afterwards the panel the player had picked comes back.
  temporary: (views) => (views.compare ? compare : views.fight ? fight : null),
  // On one screen: a small box beside the highlighted piece.
  beside: compareHelper,
  open: openCompanion,
  style: STYLE + look.css,
  panels: [...[mapPanel, partyPanel].map((p) => look.wrap(p)), fight, ...[spellsPanel, goalsPanel, ordersPanel].map((p) => look.wrap(p))],
  displaySettings: [look.display, ...mapSettings],
  dress: (p) => look.wrap(p),
  quick: { label: "Map", panel: "map", key: "n" },
};
