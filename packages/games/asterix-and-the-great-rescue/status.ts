import type { PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { u16 } from "../shared/bytes.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";

export function status(ram: Uint8Array) {
  // The timer divisor follows the sub-counter. Its position distinguishes
  // the two layouts even when a Tweak changes the countdown speed.
  const delta = u16(ram, 0xabb2) === 60 ? 0 : u16(ram, 0xabb0) === 50 ? -2 : null;
  if (delta === null || !u16(ram, 0xabb8 + delta)) return null;
  const lives = u16(ram, 0xaac6);
  const energy = u16(ram, 0xaac8);
  const time = u16(ram, 0xabae + delta);
  if (lives > 9 || energy > 6 || time > 0x959 || (time & 255) > 0x59 || (time & 15) > 9) return null;
  return { lives, energy, timer: (time >> 8) + ":" + (time & 255).toString(16).padStart(2, "0") };
}

export const pagePanels: PagePanels<ReturnType<typeof status>> = {
  // Item counters stand in the two right-hand corners of the wide view.
  oneScreenTabs: { clear: { top: 36, bottom: 43 } },
  views: () => status,
  panels: [
    {
      id: "status",
      title: "Status",
      draw(root, view, size) {
        let box = root.querySelector<HTMLElement>(".rescue-status");
        if (!box) {
          box = el("div", "rescue-status");
          root.replaceChildren(box);
        }
        if (drewAlready(box, view, size)) return;
        if (!view) {
          box.replaceChildren(el("div", "", "Enter a stage."));
          return;
        }
        const row = (label: string, value: string) => {
          const line = el("div", "", label);
          line.append(el("b", "", value));
          return line;
        };
        box.replaceChildren(row("Lives", String(view.lives)), row("Energy", view.energy + " / 6"), row("Timer", view.timer));
      },
    },
  ],
  style: `.rescue-status {overflow:auto;height:100%;font-size:calc(4.5 * var(--mm));line-height:1.6;font-variant-numeric:tabular-nums}
    .rescue-status div {display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 1em}
    .rescue-status b {white-space:nowrap}`,
};
