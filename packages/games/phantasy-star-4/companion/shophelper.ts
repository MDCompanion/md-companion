// The shop helper: beside the highlighted item of a shop's buy list, only the members who can equip it
// and what changes for each (the shared box: packages/games/shared/rowhelper.ts).

import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { rowHelper } from "../../shared/rowhelper.ts";
import type { PanelViews } from "../panels.ts";
import type { ShopView } from "../shop.ts";
import { PS4_PANEL_STYLE, PS4_PANEL_TEXT } from "./panelstyle.ts";

export interface HelperNote {
  text: string;
  tone?: "good" | "bad" | "worn";
}

/** One entry per member who can equip the item on offer: what it changes, or that they wear one. Empty while selling. */
export function helperLines(shop: ShopView): { name: string; notes: HelperNote[] }[] {
  if (shop.selling) return [];
  return shop.members
    .filter((m) => m.canUse)
    .map((m) => ({
      name: m.name,
      notes: m.equipped
        ? [{ text: "worn", tone: "worn" as const }]
        : m.changes.length
          ? m.changes.map((c) => ({
              text: `${c.stat} ${c.difference > 0 ? "▲+" : "▼"}${c.difference}`,
              tone: c.difference > 0 ? ("good" as const) : ("bad" as const),
            }))
          : [{ text: "same" }],
    }));
}

export const shopHelperStyle = `
  .psc-beside:not(:has(> .gs-on)) { background: #0b0d18; color: #eceff6; border: 2px solid #8a94b8;
    border-radius: 4px; padding: calc(var(--mm) * 1.2); font-family: system-ui, sans-serif; }
  .ps4-helper { font-size: calc(var(--mm) * 4); line-height: 1.15; white-space: nowrap; }
  .ps4-helper .good { color: var(--shop-good, #74df91); }
  .ps4-helper .bad { color: var(--shop-bad, #ff8181); }
  .ps4-helper .worn { opacity: 0.8; }
  .psc-beside[data-form="wide"] .ps4-helper .note { margin-left: 0.5em; }
  .psc-beside[data-form="tall"] .ps4-helper .note { display: block; }
`;

const helperPanel: PagePanel<PanelViews> = {
  id: "shop-helper",
  title: "Shop helper",
  draw(root, { shop }) {
    if (!shop) return;
    const wide = root.dataset.form === "wide";
    const key = `${wide}|${JSON.stringify(shop)}`;
    if (root.querySelector<HTMLElement>(".ps4-helper")?.dataset.key === key) return;
    const box = document.createElement("div");
    box.className = "ps4-helper";
    box.dataset.key = key;
    // Either may be missing when the game's colour would not read; the built-in one applies then.
    if (shop.colours?.good) box.style.setProperty("--shop-good", shop.colours.good);
    if (shop.colours?.bad) box.style.setProperty("--shop-bad", shop.colours.bad);
    for (const member of helperLines(shop)) {
      const line = document.createElement("div");
      line.textContent = member.name;
      for (const note of member.notes) {
        const part = document.createElement("span");
        part.className = "note" + (note.tone ? " " + note.tone : "");
        part.textContent = wide && note.tone === "worn" ? "wears one already" : note.text;
        line.appendChild(part);
      }
      box.appendChild(line);
    }
    root.replaceChildren(box);
  },
};

/** The box for the game's page; shown only while a buy list is open on an item some member can equip. */
export const shopHelper = rowHelper<PanelViews>({
  label: "Shop helper",
  hint: "Stat changes beside the selected shop item. Auto: only when the panels are not shown elsewhere.",
  letterMm: PS4_PANEL_TEXT.bodyMm,
  place: (views) => (views.shop && views.shopPlace && helperLines(views.shop).length ? views.shopPlace : null),
  panel: PS4_PANEL_STYLE.wrap(helperPanel),
  style: PS4_PANEL_STYLE.css + shopHelperStyle,
});
