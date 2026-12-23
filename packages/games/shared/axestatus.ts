import type { PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { el } from "./dom.ts";
import { drewAlready } from "./panelfit.ts";

export interface AxePlayer {
  number: number;
  lives: number;
  health: number;
  magic: number;
}
export function axePanels(read: (ram: Uint8Array) => AxePlayer[] | null, magic: string): PagePanels<AxePlayer[] | null> {
  return {
    oneScreenTabs: { top: true },
    views: () => read,
    panels: [
      {
        id: "status",
        title: "Status",
        draw(root, players, size) {
          let box = root.querySelector<HTMLElement>(".axe-status");
          if (!box) {
            box = el("div", "axe-status");
            root.replaceChildren(box);
          }
          if (drewAlready(box, players, size)) return;
          if (!players) {
            box.replaceChildren(el("div", "", "Start a stage to see your status."));
            return;
          }
          box.replaceChildren();
          for (const p of players) {
            box.append(el("b", "", "Player " + p.number));
            for (const [label, value] of [
              ["Lives", p.lives],
              [magic, p.magic],
              ["Health", p.health],
            ] as const) {
              const line = el("div", "", label);
              line.append(el("b", "", String(value)));
              box.append(line);
            }
          }
        },
      },
    ],
    style: `.axe-status {overflow:auto;height:100%;font-size:calc(4.5 * var(--mm));line-height:1.5;font-variant-numeric:tabular-nums}
.axe-status div {display:flex;justify-content:space-between;gap:1em}
.axe-status > b {display:block;margin-top:.5em}`,
  };
}
