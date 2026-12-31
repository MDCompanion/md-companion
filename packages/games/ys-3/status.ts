// Ys III's panels: Status (Adol's figures), the pages of companion/pages.ts, and Compare (compare.ts), which comes forward by itself at
// a shop's list, on the Equipment page, at a piece found and at a level gained.

import type { PagePanel, PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { comparePanel } from "../shared/comparetable.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import type { YsCompare } from "./compare.ts";
import { openCompanion } from "./companion.ts";
import type { YsViews } from "./companion.ts";
import { compareHelper } from "./companion/helper.ts";
import { PAGES, PAGES_CSS } from "./companion/pages.ts";
import { YS3_PANEL_STYLE as look } from "./companion/panelstyle.ts";

export { status } from "./companion.ts";

const statusPanel: PagePanel<YsViews> = {
  id: "status",
  title: "Status",
  draw(root, { status: view, toNext }, size) {
    let box = root.querySelector<HTMLElement>(".ys-status");
    if (!box) {
      box = el("div", "ys-status");
      root.replaceChildren(box);
    }
    if (drewAlready(box, [view, toNext], size)) return;
    if (!view) {
      box.replaceChildren(el("div", "", "Start a game."));
      return;
    }
    box.replaceChildren(el("b", "", "Adol, level " + view.level));
    for (const [label, value] of [
      ["HP", view.hp + " / " + view.max],
      ["Experience", view.experience],
      ...(toNext === null ? [] : [[`To level ${view.level + 1}`, toNext] as const]),
      ["Gold", view.gold],
      ["Ring", view.ring],
      ["Ring power", view.power],
    ] as const) {
      const row = el("div");
      row.style.cssText = "display:flex;justify-content:space-between;gap:1em;margin-top:.45em";
      row.append(el("span", "", label), el("b", "", String(value)));
      box.append(row);
    }
  },
};

const TABS: Record<YsCompare["kind"], string> = { buy: "Shop", equip: "Equip", found: "Found", level: "Level" };
const compare = look.wrap<YsViews>(
  comparePanel<YsCompare>({
    tab: (view) => TABS[view.kind],
    // A gain goes by itself; a tap sends it away sooner.
    tap: (view) => (view.kind === "found" || view.kind === "level" ? { seen: true } : null),
    band: "window",
  }),
);

export const pagePanels: PagePanels<YsViews> = {
  oneScreenTabs: { top: true },
  open: openCompanion,
  temporary: (views) => (views.compare ? compare : null),
  beside: compareHelper,
  style:
    ".ys-status {overflow:auto;height:100%;font-size:calc(4.5 * var(--mm));line-height:1.5;font-variant-numeric:tabular-nums}" +
    PAGES_CSS +
    look.css,
  panels: [statusPanel, ...PAGES].map((panel) => look.wrap(panel)),
  first: "map",
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
};
