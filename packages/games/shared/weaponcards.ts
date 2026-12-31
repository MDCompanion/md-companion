// A shooter's Weapons page: the weapons side by side, the one in use marked, and what a lost ship takes.

import { el } from "./dom.ts";
import { drewAlready } from "./panelfit.ts";
import type { PanelSize } from "../../companion-kit/src/pagepanels.ts";

export interface WeaponCard {
  /** Null for a weapon not found yet: an empty place without its name. */
  name: string | null;
  using: boolean;
  /** Where it fires, or "" where that is not known. */
  does: string;
  /** What one hit takes off, from the game's own table; null when it cannot be read. */
  harm: string | null;
}

export interface Arms {
  cards: WeaponCard[];
  lost: string;
}

/** One hit's harm for a weapon's kinds of shot, the strongest first. */
export function harmText(values: number[]): string | null {
  const all = [...new Set(values)].sort((a, b) => b - a);
  if (!all.length || all.some((v) => v < 1 || v > 999)) return null;
  return all.join(" or ");
}

export function drawWeapons(root: HTMLElement, arms: Arms | null, size: PanelSize): void {
  let box = root.querySelector<HTMLElement>(".wpn");
  if (!box) {
    box = el("div", "wpn");
    root.replaceChildren(box);
  }
  if (drewAlready(box, arms, size)) return;
  if (!arms) {
    box.replaceChildren(el("div", "", "Enter a stage."));
    return;
  }
  const grid = el("div", "wpn-cards");
  for (const card of arms.cards) {
    const cell = el("div", card.using ? "on" : card.name === null ? "none" : "");
    if (card.name !== null) {
      cell.append(el("b", "", card.name));
      if (card.using) cell.append(el("em", "", "In use"));
      if (card.does) cell.append(el("span", "", card.does));
      if (card.harm !== null) cell.append(el("span", "", `Harm ${card.harm}`));
    } else cell.append(el("span", "", "Not found"));
    grid.append(cell);
  }
  box.replaceChildren(grid, el("div", "", arms.lost));
}

export const WEAPON_STYLE = `.wpn {display:flex;flex-direction:column;gap:calc(2 * var(--mm));height:100%;overflow:auto;font-size:calc(5 * var(--mm));line-height:1.3;color:#fff}
  .wpn-cards {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:calc(1.5 * var(--mm))}
  .wpn-cards > div {display:flex;flex-direction:column;gap:.15em;padding:.3em .4em;border:2px solid #777;border-radius:.3em;overflow-wrap:anywhere}
  .wpn-cards > div.on {border:4px solid #ffd54a;background:#3a3000}
  .wpn-cards > div.none {border-style:dashed;justify-content:center;text-align:center}
  .wpn-cards em {font-style:normal;font-weight:bold;color:#ffd54a}`;
