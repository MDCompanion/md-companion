import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { el } from "../../shared/dom.ts";
import type { status } from "../status.ts";
import { look } from "./panelstyle.ts";

import { mapPanel, observe } from "./map.ts";
export interface Views {
  street?: { key: string; stored: boolean; x: number };
  current: ReturnType<typeof status>;
  gameStyle: GameStyleView | null;
}

const css = `
.bart {display:flex;flex-direction:column;gap:calc(2 * var(--mm));font-size:calc(4.6 * var(--mm));line-height:1.25;color:#cad5e8;container-type:inline-size;}
.bart h3 {font-size:calc(6 * var(--mm));margin:0;}
.bart .stats {display:grid;align-content:space-between;grid-template-columns:repeat(2,minmax(0,1fr));gap:calc(1.2 * var(--mm)) calc(4 * var(--mm));}
.bart .stat {display:flex;justify-content:space-between;align-items:baseline;gap:.35em;border-top:1px solid #3a4964;padding-top:.4em;flex-wrap:wrap;}
.bart strong {color:#fff;font-variant-numeric:tabular-nums;}
@container (min-width: 24em) { .bart .item {grid-column:1/-1;} .bart .stats {min-height:10em;} }
@container (width < 24em) { .bart .stats {grid-template-columns:minmax(0,1fr);gap:calc(.65 * var(--mm));} .bart .stat {padding-top:.18em;} }
`;

export function rows(v: NonNullable<Views["current"]>): [string, string][] {
  const list: [string, string][] = [
    ["Goals left", String(v.remaining)],
    ["Time", String(v.time)],
    ["Lives", String(v.lives)],
    ["Hits", String(v.hits)],
    ["Score", String(v.score)],
    v.family ? [v.family, `${v.progress}/${v.family.length}`] : ["Rods held", `${v.progress}/4`],
  ];
  if (v.meter) list.push(["Meter", v.meter]);
  list.push(["Item", v.item + (v.count === null ? "" : " " + v.count)]);
  return list;
}

const panel: PagePanel<Views> = {
  id: "status",
  title: "Status",
  draw(root, { current: v }, size) {
    let box = root.querySelector<HTMLElement>(".bart");
    if (!box) {
      box = el("section", "bart");
      root.replaceChildren(box);
    }
    if (drewAlready(box, v, size)) return;
    box.replaceChildren(el("h3", "", v ? "Level " + v.level : "Status"));
    if (!v) {
      box.append(el("div", "", "Start a level to see this."));
      return;
    }
    const grid = el("div", "stats");
    for (const [label, value] of rows(v)) {
      const cell = el("div", label === "Item" ? "stat item" : "stat");
      cell.append(el("span", "", label), el("strong", "", value));
      grid.append(cell);
    }
    box.append(el("div", "", v.goal), grid);
  },
};

export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: { top: true },
  style: css + look.css + ".bart-map{display:block;touch-action:none}",
  observe: async (c) => observe(c.store),
  quick: { panel: "map", key: "n", label: "Map" },
  panels: [look.wrap(panel), mapPanel],
  margin: panel,
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
};
