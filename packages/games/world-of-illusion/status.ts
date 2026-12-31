import type { PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { u16 } from "../shared/bytes.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { mapCss, mapObserver, mapPanel, type MapView } from "../castle-of-illusion/companion/mappanel.ts";
import { place } from "./map.ts";

export function status(ram: Uint8Array) {
  const stage = u16(ram, 0xffda);
  const mode = u16(ram, 0xffd0);
  if ((mode !== 3 && mode !== 0x800c) || ram[0xffd8] & 2 || stage < 1 || stage > 5) return null;
  return { stage, lives: u16(ram, 0xfd52), cards: ram[0xa038] };
}

type Status = ReturnType<typeof status>;

export const pagePanels: PagePanels<MapView<Status>> = {
  // The counter in the top right corner ends 24 rows down.
  oneScreenTabs: { clear: { top: 24 }, top: true },
  observe: async ({ store }) => mapObserver<Status>(store, status, place, null),
  panels: [
    {
      id: "status",
      title: "Status",
      draw(root, { status: view }, size) {
        let box = root.querySelector<HTMLElement>(".world-status");
        if (!box) {
          box = el("div", "world-status");
          root.replaceChildren(box);
        }
        if (drewAlready(box, view, size)) return;
        if (!view) {
          box.replaceChildren(el("div", "", "Enter a one-player stage."));
          return;
        }
        const row = (label: string, value: string) => {
          const line = el("div", "", label);
          line.append(el("b", "", value));
          return line;
        };
        box.replaceChildren(el("b", "", "Stage " + view.stage), row("Lives", String(view.lives)), row("Health cards", view.cards + " / 8"));
      },
    },
    mapPanel,
  ],
  quick: { panel: "map", key: "n", label: "Map" },
  style:
    mapCss +
    `.world-status {overflow:auto;height:100%;font-size:calc(4.5 * var(--mm));line-height:1.6;font-variant-numeric:tabular-nums}
 .world-status div {display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 1em}
 .world-status b {white-space:nowrap}`,
};
