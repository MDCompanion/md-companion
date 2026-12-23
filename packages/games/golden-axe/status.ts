import type { PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { u16 } from "../shared/bytes.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";

export function status(ram: Uint8Array) {
  const stage = u16(ram, 0xfe2c) + 1;
  const active = ram[0xc105] & 3;
  if (!active || stage > 8 || u16(ram, 0xc202) < 20) return null;
  const players = [];
  for (const [number, bit, base] of [
    [1, 2, 0xfe7c],
    [2, 1, 0xfe8c],
  ]) {
    if (active & bit) players.push({ number, lives: ram[base], health: ram[base + 2], pots: ram[base + 4] });
  }
  return { stage, players };
}

export const pagePanels: PagePanels<ReturnType<typeof status>> = {
  oneScreenTabs: { top: true },
  views: () => status,
  panels: [
    {
      id: "status",
      title: "Status",
      draw(root, view, size) {
        let box = root.querySelector<HTMLElement>(".axe-status");
        if (!box) {
          box = el("div", "axe-status");
          root.replaceChildren(box);
        }
        if (drewAlready(box, view, size)) return;
        if (!view) {
          box.replaceChildren(el("div", "", "Start a stage to see your status."));
          return;
        }
        box.replaceChildren(el("b", "", "Stage " + view.stage));
        for (const p of view.players) {
          box.append(el("div", "", "Player " + p.number));
          for (const [label, value] of [
            ["Lives", p.lives],
            ["Magic pots", p.pots],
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
.axe-status div:not(:has(b)) {margin-top:.5em;font-weight:bold}`,
};
