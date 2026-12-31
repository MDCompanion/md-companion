import type { PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";

type View = { lives: number; health: number; score: number; next?: string; special?: string } | null;
export function panel(status: (ram: Uint8Array) => View): PagePanels<View> {
  return {
    oneScreenTabs: { top: true },
    views: () => status,
    panels: [
      {
        id: "status",
        title: "Status",
        draw(root, view, size) {
          let box = root.querySelector<HTMLElement>(".street-status");
          if (!box) {
            box = el("div", "street-status");
            root.replaceChildren(box);
          }
          if (drewAlready(box, view, size)) return;
          if (!view) {
            box.replaceChildren(el("div", "", "Start a one-player game."));
            return;
          }
          box.replaceChildren(el("b", "", "Player 1"));
          for (const [label, value] of [
            ["Lives", view.lives],
            ["Health", view.health],
            ["Score", view.score],
            ["Next life in", view.next],
            ["Special", view.special],
          ] as const) {
            if (value === undefined) continue;
            const line = el("div", "", label);
            line.append(el("b", "", String(value)));
            box.append(line);
          }
        },
      },
    ],
    style:
      ".street-status{overflow:auto;height:100%;font-size:calc(4.5 * var(--mm));line-height:1.6;font-variant-numeric:tabular-nums}.street-status div{display:flex;justify-content:space-between;gap:1em}",
  };
}
