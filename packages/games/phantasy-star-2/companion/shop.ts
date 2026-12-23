import type { PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { esc, paint, rootOf } from "../../phantasy-star-4/companion/look.ts";
import type { ShopMember, ShopOption, ShopView } from "../shop.ts";

export const SHOP_STYLE = `
.ps2-shop .shop-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: calc(var(--u) * 0.5) calc(var(--u) * 2); padding: calc(var(--u) * 1.2); }
.ps2-shop .shop-price { text-align: right; }
.ps2-shop .shop-list { min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: calc(var(--u) * 0.7); }
.ps2-shop .shop-member { padding: calc(var(--u) * 1); display: flex; flex-direction: column; gap: calc(var(--u) * 0.5); flex: none; }
.ps2-shop .shop-option { display: flex; flex-direction: column; gap: calc(var(--u) * 0.3); padding-block: calc(var(--u) * 0.5); }
.ps2-shop .shop-option + .shop-option { border-top: 1px solid var(--line, #697485); }
.ps2-shop .shop-changes { display: flex; align-items: baseline; flex-wrap: wrap; gap: calc(var(--u) * 0.5) calc(var(--u) * 2); }
.ps2-shop .shop-stat { white-space: nowrap; }
.ps2-shop.narrow .shop-head { grid-template-columns: 1fr; }
.ps2-shop.narrow .shop-price { text-align: left; }
`;

function optionRow(option: ShopOption): string {
  const changes = option.changes.filter((c) => c.difference !== 0);
  return `<div class="shop-option">
    <div><strong>${esc(option.slot)}</strong> <span class="dim">· ${esc(option.replaces.join(" + "))}</span></div>
    <div class="shop-changes">${
      changes
        .map(
          (c) =>
            `<span class="shop-stat">${esc(c.stat)} ${c.now} → ${c.after} <strong class="${c.difference > 0 ? "green" : "red"}">(${c.difference > 0 ? "+" : ""}${c.difference})</strong></span>`,
        )
        .join("") || '<span class="dim">No stat change</span>'
    }</div></div>`;
}

function memberRow(member: ShopMember): string {
  const warning = !member.canUse ? "Cannot equip" : member.inventoryFull ? "Inventory full" : "";
  return `<div class="box shop-member"><strong>${esc(member.name)}</strong>
    ${warning ? `<span class="${member.canUse ? "red" : "dim"}">${warning}</span>` : ""}
    ${member.options.map(optionRow).join("")}</div>`;
}

export function drawShop(root: HTMLElement, view: ShopView | null, size: PanelSize): void {
  const panel = rootOf(root, "ps2-shop", size, SHOP_STYLE);
  if (!view) {
    paint(panel, '<p class="dim">Choose equipment at a shop.</p>');
    return;
  }
  const n = (v: number) => v.toLocaleString("en-US");
  paint(
    panel,
    `<div class="box shop-head"><div><strong class="t5">${esc(view.name)}</strong><div class="dim">${esc(view.kind)}</div></div>
    <div class="shop-price"><strong class="t5">${n(view.price)} MST</strong>
    <div class="${view.affordable ? "dim" : "red"}">${n(view.meseta)} held · ${n(Math.abs(view.meseta - view.price))} ${view.affordable ? "left" : "short"}</div></div></div>
    <div class="shop-list scroll">${view.members.map(memberRow).join("")}</div>`,
  );
}
