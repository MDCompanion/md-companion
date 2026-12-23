import type { PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { u16 } from "../shared/bytes.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";

const rings = ["Power", "Shield", "Time", "Heal", "Protect"];

export function status(ram: Uint8Array) {
  const max = u16(ram, 0xe298);
  const hp = u16(ram, 0xe296);
  if (!max || hp > max) return null;
  const active = ram[0xe2e3] & 31;
  return {
    level: u16(ram, 0xe294) + 1,
    hp,
    max,
    experience: u16(ram, 0xe29c),
    gold: u16(ram, 0xe2aa),
    ring: rings.find((_, i) => active & (1 << i)) ?? "None",
    power: u16(ram, 0xe29a),
  };
}

export const pagePanels: PagePanels<ReturnType<typeof status>> = {
  oneScreenTabs: { top: true },
  views: () => status,
  style: ".ys-status {overflow:auto;height:100%;font-size:calc(4.5 * var(--mm));line-height:1.5;font-variant-numeric:tabular-nums}",
  panels: [
    {
      id: "status",
      title: "Status",
      draw(root, view, size) {
        let box = root.querySelector<HTMLElement>(".ys-status");
        if (!box) {
          box = el("div", "ys-status");
          root.replaceChildren(box);
        }
        if (drewAlready(box, view, size)) return;
        if (!view) {
          box.replaceChildren(el("div", "", "Start a game to see Adol’s status."));
          return;
        }
        box.replaceChildren(el("b", "", "Adol · Level " + view.level));
        for (const [label, value] of [
          ["HP", view.hp + " / " + view.max],
          ["Experience", view.experience],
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
    },
  ],
};
