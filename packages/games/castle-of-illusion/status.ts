import type { PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { u16 } from "../shared/bytes.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { mapCss, mapObserver, mapPanel, type MapView } from "./companion/mappanel.ts";
import { place } from "./map.ts";

// The stage-clear routine advances past a gem. The Library returns from
// room 21 to 14, and the Castle's first gem comes before the clock rooms.
// Show the normal route's milestones, never count frames or remembered visits.
export function status(ram: Uint8Array) {
  const room = u16(ram, 0xff42);
  const stage = u16(ram, 0xff44);
  if (u16(ram, 0xf300) !== 14 || room > 27 || stage > 5 || ram[0xf40a]) return null;
  const gems = stage < 3 ? stage : stage === 3 ? (room === 13 || room === 21 ? 3 : 4) : stage === 4 ? (room === 23 ? 5 : 6) : 7;
  return {
    stage: stage + 1,
    lives: u16(ram, 0xf324),
    power: u16(ram, 0xf322),
    gems: ram[0xff0d] === 2 ? null : gems,
  };
}

type Status = ReturnType<typeof status>;

export const pagePanels: PagePanels<MapView<Status>> = {
  oneScreenTabs: { top: true },
  observe: async ({ store }) => mapObserver<Status>(store, status, place, null),
  panels: [
    {
      id: "status",
      title: "Status",
      draw(root, { status: view }, size) {
        let box = root.querySelector<HTMLElement>(".castle-status");
        if (!box) {
          box = el("div", "castle-status");
          root.replaceChildren(box);
        }
        if (drewAlready(box, view, size)) return;
        if (!view) {
          box.replaceChildren(el("div", "", "Enter a stage."));
          return;
        }
        box.replaceChildren(el("b", "", view.stage === 6 ? "Final battle" : "Stage " + view.stage));
        function row(label: string, value: string) {
          const line = el("div", "", label);
          line.append(el("b", "", value));
          box!.append(line);
        }
        row("Lives (tries)", String(view.lives));
        row("Power Stars", view.power + " / 5");
        if (view.gems !== null) row("Gems on route", view.gems + " / 7");
      },
    },
    mapPanel,
  ],
  quick: { panel: "map", key: "n", label: "Map" },
  style:
    mapCss +
    `.castle-status {overflow:auto;height:100%;font-size:calc(4.5 * var(--mm));line-height:1.6;font-variant-numeric:tabular-nums}
    .castle-status div {display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 1em}
    .castle-status b {white-space:nowrap}`,
};
