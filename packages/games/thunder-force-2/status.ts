import type { PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";

/**
 * Each view's six weapon slots, in the order the switch buttons cycle them. Slots 0 and 1 are always
 * held, and their flag means the upgrade that replaces them; slots 2-5 are held when their flag is set.
 */
const WEAPONS = [
  ["Twin Shot", "Back Fire", "Laser", "Wide Shot", "Five Wave", "Destroy", "Clash", "Hunter"],
  ["Twin Shot", "Back Fire", "Laser", "Mega Flash", "Wave Shot", "Side Blaster", "Nova", "Hunter"],
];

/** The name of a slot of the top view (0) or side view (1), given that view's six flag bytes. */
export function weaponName(view: number, slot: number, flags: ArrayLike<number>): string {
  const names = WEAPONS[view];
  if (slot < 2) return flags[slot] ? names[slot + 2] : names[slot];
  return names[slot + 2] ?? "";
}

export function status(ram: Uint8Array) {
  const stage = u16(ram, 0x981a);
  const view = u16(ram, 0x9a38);
  if (stage < 1 || stage > 5 || view > 1) return null;
  const flags = ram.subarray(view ? 0x99f6 : 0x99ea, (view ? 0x99f6 : 0x99ea) + 6);
  const held: string[] = [];
  for (let slot = 0; slot < 6; slot++) if (slot < 2 || flags[slot]) held.push(weaponName(view, slot, flags));
  return {
    place: `Stage ${stage}, ${view ? "side view" : "top view"}`,
    lives: u16(ram, 0x981c),
    score: u32(ram, 0x9808) * 10,
    next: u32(ram, 0x981e) * 10,
    claws: u16(ram, view ? 0x9a04 : 0x9a00),
    weapon: weaponName(view, u16(ram, view ? 0x99f4 : 0x99e8), flags),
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
        let box = root.querySelector<HTMLElement>(".tf2-status");
        if (!box) {
          box = el("div", "tf2-status");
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
          row("Claws", String(view.claws)),
          el("div", "", "Weapons"),
          weapons,
        );
      },
    },
  ],
  style: `.tf2-status {overflow:auto;height:100%;font-size:calc(4.5 * var(--mm));line-height:1.6;font-variant-numeric:tabular-nums}
    .tf2-status div {display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 1em}
    .tf2-status b {white-space:nowrap}
    .tf2-status ul {margin:0;padding-left:1em;list-style:none}
    .tf2-status li.on {font-weight:bold}`,
};
