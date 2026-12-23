// Herzog Zwei's Buy panel: what this battlefield's order menu sells, as large buttons. Tap a unit,
// then one of its orders: the game's own menu is opened and stepped to that unit and order by the
// pad, A buys it and C closes the menu (touch.ts Buyer), at the game's own speed and prices. The
// HQ then builds it; collect it with the Map panel's Lift, or by holding A over the HQ.
//
// An ordinary page panel, so it goes wherever the player's settings put panels. Buttons 10 layout
// units (`--mm`) high, text 4, as the Map panel's. Browser only, but for buyLayout (tested in
// Node).

import type { PagePanel, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import type { HzPageViews } from "../artmap.ts";
import { el } from "../../shared/dom.ts";

export const BUY_STYLE = `
  .hz-buy { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5); color: #dfe4ec; }
  .hz-buy h3 { margin: calc(var(--mm) * 1) 0 0; font-size: calc(var(--mm) * 4.4); font-weight: 600; }
  .hz-buy .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--mm) * 30), 1fr)); gap: calc(var(--mm) * 1.5); }
  .hz-buy button { min-height: calc(var(--mm) * 10); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; text-align: left; padding: calc(var(--mm) * 1) calc(var(--mm) * 2); cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: calc(var(--mm) * 2); }
  .hz-buy button.lit { border-color: #ffd36b; }
  .hz-buy button .cost { color: #ffd36b; white-space: nowrap; }
  .hz-buy .note { color: #9aa3b5; }
`;

/** The panel's contents as plain data: the units, the chosen one's orders with their whole cost, and a line. */
export interface BuyLayout {
  money: string;
  units: { type: number; name: string; price: number; lit: boolean }[];
  orders: { order: number; name: string; cost: number }[];
  /** The last unit and order bought, to buy again with one tap, when this battlefield sells it. */
  again: { type: number; order: number; name: string; cost: number } | null;
  note: string;
}

export function buyLayout(view: HzPageViews, chosen: number): BuyLayout {
  const me = view.sides?.[0];
  const shop = view.on ? view.touch.shop : [];
  const unit = shop.find((u) => u.type === chosen) ?? shop[0];
  const orders = unit ? unit.orders.map((o) => ({ order: o.order, name: o.name, cost: unit.price + o.fee })) : [];
  const note = !view.on
    ? "Shown during a battle."
    : view.touch.note ||
      (view.carried
        ? "Put down the unit you carry first: the menu would re-order it instead."
        : me?.production === "building"
          ? `Your HQ is building ${me.building?.type ?? "a unit"}.`
          : me?.production === "ready"
            ? "A unit is ready at your HQ: collect it first."
            : "Tap a unit, then an order: the game's menu buys it.");
  const lastUnit = me?.last ? shop.find((u) => u.type === me.last!.type) : undefined;
  const lastOrder = lastUnit?.orders.find((o) => o.order === me!.last!.order);
  const again =
    lastUnit && lastOrder
      ? { type: lastUnit.type, order: lastOrder.order, name: `${lastUnit.name}, ${lastOrder.name}`, cost: lastUnit.price + lastOrder.fee }
      : null;
  return {
    money: me ? `${me.money}G` : "",
    again,
    units: shop.map((u) => ({ type: u.type, name: u.name, price: u.price, lit: u === unit })),
    orders,
    note,
  };
}

function button(name: string, cost: number, act: () => void, lit = false): HTMLButtonElement {
  const b = el("button", lit ? "lit" : "");
  b.type = "button";
  b.append(el("span", "", name), el("span", "cost", `${cost}G`));
  b.addEventListener("click", act);
  return b;
}

/** The unit chosen per panel root (the panel's own state; the game's menu is untouched until an order is tapped). */
const chosen = new WeakMap<HTMLElement, number>();

export const buyPanel: PagePanel<HzPageViews> = {
  id: "buy",
  title: "Buy",
  draw(root: HTMLElement, view: HzPageViews, _size: PanelSize, tools?: PanelTools) {
    const layout = buyLayout(view, chosen.get(root) ?? -1);
    // Redrawn only when the contents change, so a press is never lost under a fresh button.
    const key = JSON.stringify(layout);
    if (root.dataset.layout === key && root.firstChild) return;
    root.dataset.layout = key;
    const box = el("div", "hz-buy");
    const again = layout.again;
    if (again)
      box.append(
        el("h3", "", "Again"),
        button(again.name, again.cost, () => tools?.act({ buy: { type: again.type, order: again.order } })),
      );
    if (layout.units.length) {
      box.append(el("h3", "", `Unit (you have ${layout.money})`));
      const units = el("div", "grid");
      for (const u of layout.units)
        units.append(
          button(
            u.name,
            u.price,
            () => {
              chosen.set(root, u.type);
              buyPanel.draw(root, view, _size, tools);
            },
            u.lit,
          ),
        );
      const lit = layout.units.find((u) => u.lit);
      box.append(units, el("h3", "", `Order for the ${lit?.name ?? "unit"}, with its cost`));
      const orders = el("div", "grid");
      for (const o of layout.orders) orders.append(button(o.name, o.cost, () => tools?.act({ buy: { type: lit!.type, order: o.order } })));
      box.append(orders);
    }
    box.append(el("div", "note", layout.note));
    root.replaceChildren(box);
  },
};
