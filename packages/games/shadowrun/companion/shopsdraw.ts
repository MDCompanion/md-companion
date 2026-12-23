// Drawing Shadowrun's shops (shops.ts gives the view) and the danger line (panels.ts). Browser
// only, except shopPick, shopLine and dangerText, which are pure. Shared by the panels
// (pagepanels.ts) and the column beside the game on the PC (page.ts); sizes in `var(--mm)`.

import type { DangerView } from "../panels.ts";
import type { ShopItem, ShopsView } from "../shops.ts";

export const SHOPS_STYLE = `
  .sr-shops { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); height: 100%; min-height: 0; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5); }
  .sr-shops .sr-sum { flex: none; color: #c4cad6; font-size: calc(var(--mm) * 3.5); line-height: calc(var(--mm) * 4.4); }
  .sr-shops .sr-nav { flex: none; }
  .sr-stock { flex: 1; min-height: 0; overflow-y: auto; margin: 0; padding: 0; }
  .sr-stock h3 { margin: calc(var(--mm) * 1) 0 0 0; font-size: calc(var(--mm) * 3.6); font-weight: 650; color: #f2d16b; }
  .sr-stock ul { margin: 0; padding: 0; list-style: none; }
  .sr-stock li { display: flex; gap: calc(var(--mm) * 2); border-top: 1px solid #262c3a; font-size: calc(var(--mm) * 3.6); line-height: calc(var(--mm) * 4.8); }
  .sr-stock li span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sr-stock li small { color: #9aa3b5; }
  .sr-stock li b { flex: none; font-weight: 600; color: #dfe4ec; }
  .sr-shops.small .sr-stock li { font-size: calc(var(--mm) * 3.4); line-height: calc(var(--mm) * 4.3); }
  .sr-danger { display: flex; flex-wrap: wrap; align-items: center; gap: calc(var(--mm) * 1) calc(var(--mm) * 2.5); padding: calc(var(--mm) * 0.8) calc(var(--mm) * 1.5); margin-bottom: calc(var(--mm) * 1); border: 2px solid #c0392b; border-radius: calc(var(--mm) * 1); background: #2a1214; font-size: calc(var(--mm) * 3.4); line-height: calc(var(--mm) * 4.2); color: #f3d6d6; }
  .sr-danger .who { display: flex; align-items: center; gap: calc(var(--mm) * 1); }
  .sr-danger .bars { display: flex; flex-direction: column; gap: 2px; width: calc(var(--mm) * 12); }
  .sr-danger .bar { height: calc(var(--mm) * 1.3); background: #0b0d12; border-radius: 2px; overflow: hidden; }
  .sr-danger .bar i { display: block; height: 100%; }
  .sr-danger .bar.p i { background: #e05a4f; } .sr-danger .bar.m i { background: #5aa7e0; }
  .sr-danger .bar.low { outline: 1px solid #ffd34d; }
  .sr-danger .count { margin-left: auto; color: #f2d16b; }
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** Which shop to show: the one chosen, else the first in the district on show, else the first. Pure. */
export function shopPick(v: ShopsView, chosen: number): number {
  if (v.shops.some((s) => s.n === chosen)) return chosen;
  return (v.shops.find((s) => s.district === v.here) ?? v.shops[0])?.n ?? -1;
}

/** One item as a line: its name with any note, and the price. Pure. */
export function shopLine(i: ShopItem): { name: string; price: string } {
  return { name: i.note ? `${i.name}, ${i.note}` : i.name, price: i.price > 0 ? `¥${i.price.toLocaleString("en-GB")}` : "" };
}

/** What the danger line says beside the bars, in words. Pure. */
export function dangerText(v: DangerView): string {
  const who = v.members.map((m) => `${m.name} ${m.physical * 10}% / ${m.mental * 10}%`).join(", ");
  return `${who}; ${v.others} other${v.others === 1 ? "" : "s"} in the area`;
}

/**
 * The shops, one at a time with < and > (in the order the game numbers them): the shop's name,
 * district and kind, then each counter's stock with its price. On a small panel (the Duo's
 * bottom screen) the lines are a little smaller and the list scrolls.
 */
export function drawShops(
  root: HTMLElement,
  v: ShopsView,
  chosen: number,
  choose: (n: number) => void,
  districtOf: (n: number) => string,
  small = false,
): void {
  const host = el("div", `sr-shops${small ? " small" : ""}`);
  if (!v.on || !v.shops.length) {
    host.append(el("div", "sr-sum", "Start a game to see this."));
    root.replaceChildren(host);
    return;
  }
  const at = Math.max(
    0,
    v.shops.findIndex((s) => s.n === shopPick(v, chosen)),
  );
  const shop = v.shops[at];
  const off = Math.round(v.off * 100);
  host.append(
    el(
      "div",
      "sr-sum",
      off
        ? `Prices as the shop asks; your Negotiation (${v.negotiation}) takes about ${off}% off.`
        : "Prices as the shop asks (Negotiation above 2 takes some off).",
    ),
  );
  const nav = el("div", "sr-nav");
  const step = (by: number, text: string, label: string) => {
    const b = el("button", "", text);
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.addEventListener("click", () => choose(v.shops[(at + by + v.shops.length) % v.shops.length].n));
    return b;
  };
  const name = el("div", "sr-navname");
  const here = shop.district === v.here ? ", here" : "";
  name.append(
    el("b", "", shop.name),
    el("small", "", `${shop.what}, ${districtOf(shop.district)}${here}. ${at + 1} of ${v.shops.length}.`),
  );
  nav.append(step(-1, "<", "Previous shop"), name, step(1, ">", "Next shop"));
  const stock = el("div", "sr-stock");
  for (const sec of shop.sections) {
    stock.append(el("h3", "", sec.title));
    const list = el("ul");
    for (const i of sec.items) {
      const line = shopLine(i);
      const li = el("li");
      li.append(el("span", "", line.name), el("b", "", line.price));
      li.title = `${line.name} ${line.price}`.trim();
      list.append(li);
    }
    stock.append(list);
  }
  host.append(nav, stock);
  root.replaceChildren(host);
}

/** The danger line: each member's physical (red) and mental (blue) bars, and the others in the area. Empty when off. */
export function drawDanger(root: HTMLElement, v: DangerView): void {
  root.hidden = !v.on;
  if (!v.on) {
    root.replaceChildren();
    return;
  }
  const line = el("div", "sr-danger");
  line.setAttribute("role", "status");
  for (const m of v.members) {
    const who = el("div", "who");
    const bars = el("div", "bars");
    for (const [cls, value] of [
      ["p", m.physical],
      ["m", m.mental],
    ] as const) {
      const bar = el("div", `bar ${cls}${value * 3 < 10 ? " low" : ""}`);
      const fill = el("i");
      fill.style.width = `${Math.max(0, Math.min(10, value)) * 10}%`;
      bar.append(fill);
      bars.append(bar);
    }
    who.append(el("span", "", m.name), bars);
    line.append(who);
  }
  line.append(el("span", "count", `${v.others} other${v.others === 1 ? "" : "s"} here`));
  line.title = dangerText(v);
  root.replaceChildren(line);
}
