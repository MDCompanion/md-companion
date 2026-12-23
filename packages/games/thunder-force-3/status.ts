import type { PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";

const PLANETS = ["Hydra", "Gorgon", "Seiren", "Haides", "Ellis"];

/**
 * The five weapon slots in the order the C button cycles them. Slots 0 and 1 are always held; their
 * bits in the weapon byte mean the upgrade (Sever, Lancer). Slots 2-4 are held when their bit is set.
 */
export function weaponName(slot: number, bits: number): string {
  if (slot === 0) return bits & 1 ? "Sever" : "Twin Shot";
  if (slot === 1) return bits & 2 ? "Lancer" : "Back Fire";
  return ["Wave", "Fire", "Hunter"][slot - 2] ?? "";
}

export function status(ram: Uint8Array) {
  const next = u32(ram, 0xf2b6);
  if (!next) return null;
  const stage = u16(ram, 0xf2a0);
  const bits = ram[0xf2bd];
  const held: string[] = [];
  for (let slot = 0; slot < 5; slot++) if (slot < 2 || bits & (1 << slot)) held.push(weaponName(slot, bits));
  return {
    place: PLANETS[stage] ?? "Stage " + (stage + 1),
    lives: u16(ram, 0xf2b4),
    score: u32(ram, 0xf2a4) * 10,
    next: next * 10,
    weapon: weaponName(u16(ram, 0xf2ba), bits),
    held,
  };
}

export const pagePanels: PagePanels<ReturnType<typeof status>> = {
  oneScreenTabs: { top: true },
  views: () => status,
  panels: [
    {
      id: "status",
      title: "Status",
      draw(root, view, size) {
        let box = root.querySelector<HTMLElement>(".tf3-status");
        if (!box) {
          box = el("div", "tf3-status");
          root.replaceChildren(box);
        }
        if (drewAlready(box, view, size)) return;
        if (!view) {
          box.replaceChildren(el("div", "", "Enter a stage to see your status."));
          return;
        }
        function row(label: string, value: string) {
          const line = el("div", "", label);
          line.append(el("b", "", value));
          return line;
        }
        const weapons = el("ul");
        for (const name of view.held)
          weapons.append(el("li", name === view.weapon ? "on" : "", name === view.weapon ? name + " (in use)" : name));
        box.replaceChildren(
          el("b", "", view.place),
          row("Lives", String(view.lives)),
          row("Score", view.score.toLocaleString("en-US")),
          row("Next life at", view.next.toLocaleString("en-US")),
          el("div", "", "Weapons"),
          weapons,
        );
      },
    },
  ],
  style: `.tf3-status {overflow:auto;height:100%;font-size:calc(4.5 * var(--mm));line-height:1.6;font-variant-numeric:tabular-nums}
    .tf3-status div {display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 1em}
    .tf3-status b {white-space:nowrap}
    .tf3-status ul {margin:0;padding-left:1em;list-style:none}
    .tf3-status li.on {font-weight:bold}`,
};
