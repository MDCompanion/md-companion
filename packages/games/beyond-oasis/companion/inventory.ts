import type { PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import type { InventoryView, ItemSlot, Recovery, WeaponSlot } from "../inventory.ts";

export const INVENTORY_STYLE = `
.oasis .decision { border: 1px solid var(--gs-gold, #a58b51); border-radius: 4px; padding: calc(var(--mm) * 1.2); display: flex; flex-direction: column; gap: calc(var(--mm) * 0.6); }
.oasis .decision h3 { display: flex; gap: calc(var(--mm) * 1); flex-wrap: wrap; align-items: baseline; }
.oasis .capacity { display: flex; flex-wrap: wrap; justify-content: space-between; gap: calc(var(--mm) * 1); }
.oasis .slots { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%, 11ch), 1fr)); gap: calc(var(--mm) * 0.4); }
.oasis.items.mid .slots { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.oasis.items.wide .slots { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.oasis .slot { display: flex; gap: calc(var(--mm) * 0.7); align-items: baseline; border: 1px solid transparent; padding: calc(var(--mm) * 0.5); overflow-wrap: anywhere; }
.oasis .slot.selected { border-color: var(--gs-gold, #d6ba6e); background: rgba(168,140,60,.12); }
.oasis .slot.empty { opacity: .55; }
.oasis .slot .slot-body { min-width: 0; }
.oasis .forecast { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 0.7) calc(var(--mm) * 2); align-items: baseline; }
.oasis .forecast b { white-space: nowrap; }
.oasis .forecast .waste { color: #efbd70; }
.oasis .warning { color: #ffad9a; }
.oasis .current-label { color: var(--gs-gold, #f2d488); }
.oasis .summary { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 1) calc(var(--mm) * 3); }
`;

function quantity(n: number, max: number): string {
  return `${n}/${max}`;
}

function usage(w: WeaponSlot): string {
  return w.uses === null ? "Unlimited" : `${w.uses} uses`;
}

function forecast(row: Recovery): HTMLElement {
  const line = el("div", "forecast");
  line.append(el("b", "", `${row.resource} ${row.before} → ${row.after}`), el("span", "", `+${row.gain}`));
  if (row.excess) line.append(el("span", "waste", `${row.excess} excess`));
  return line;
}

function itemDetail(item: ItemSlot | undefined, healAvailable: boolean, confirm: string): HTMLElement {
  const card = el("section", "decision");
  if (!item) {
    card.append(el("h3", "", "Empty slot"), el("div", "note", "Move the game's cursor to an item."));
    return card;
  }
  card.append(el("h3", "", item.name));
  if (item.call) card.append(el("div", "", `Summons ${item.call} and fills SP`));
  for (const r of item.recovery) card.append(forecast(r));
  if (item.unavailable) card.append(el("div", "warning", item.unavailable));
  card.append(el("div", "note", `${item.copies} held · ${confirm} uses, Start drops`));
  if (healAvailable && item.recovery.some((r) => r.resource === "HP" && r.gain > 0)) {
    card.append(el("div", "note", "After closing: Dytto heal, A x2 · 20 SP"));
  }
  return card;
}

function weaponDetail(weapon: WeaponSlot | undefined, equipped: WeaponSlot | undefined, confirm: string): HTMLElement {
  const card = el("section", "decision");
  if (!weapon) {
    card.append(el("h3", "", "Empty slot"), el("div", "note", "Move the game's cursor to a weapon."));
    return card;
  }
  card.append(el("h3", "", weapon.name), el("div", "", [weapon.category, usage(weapon)].filter(Boolean).join(" · ")));
  if (weapon.equipped) card.append(el("div", "current-label", "Equipped"));
  else if (equipped) card.append(el("div", "note", `In hand: ${equipped.name} · ${usage(equipped)}`));
  card.append(el("div", "note", `${weapon.copies} held · ${confirm} equips, Start drops`));
  if (weapon.uses !== null) card.append(el("div", "note", "Breaks at 0 uses. Knife returns."));
  return card;
}

function slotGrid<T extends ItemSlot | WeaponSlot>(entries: T[], max: number, selected: number | null): HTMLElement {
  const grid = el("div", "slots");
  for (let i = 0; i < max; i++) {
    const entry = entries.find((s) => s.slot === i);
    const row = el("div", `slot${i === selected ? " selected" : ""}${entry ? "" : " empty"}`);
    row.setAttribute("aria-label", `Slot ${i + 1}`);
    const active = entry && "uses" in entry && entry.equipped;
    const body = el("span", active ? "slot-body current-label" : "slot-body", entry?.name ?? "Empty");
    if (entry && "uses" in entry) {
      body.append(el("div", entry.equipped ? "current-label" : "note", usage(entry)));
    }
    row.append(body);
    grid.append(row);
  }
  return grid;
}

export function drawInventory(box: HTMLElement, inventory: InventoryView, size: PanelSize): void {
  if (drewAlready(box, inventory, size)) return;
  box.classList.toggle("mid", size.width >= 480);
  box.classList.toggle("wide", size.width >= 900);
  const last = box.dataset.inventoryMenu;
  const top = last === (inventory.menu ?? "") ? box.scrollTop : 0;
  box.dataset.inventoryMenu = inventory.menu ?? "";
  const summary = el("div", "capacity");
  summary.append(
    el("span", "", `Items ${quantity(inventory.items.length, 16)}`),
    el("span", "", `Weapons ${quantity(inventory.weapons.length, 8)}`),
  );
  box.replaceChildren(summary);
  if (inventory.menu === "weapons") {
    box.append(
      weaponDetail(
        inventory.weapons.find((w) => w.slot === inventory.selected),
        inventory.weapons.find((w) => w.equipped),
        inventory.confirm,
      ),
    );
    box.append(slotGrid(inventory.weapons, 8, inventory.selected));
  } else if (inventory.menu === "items") {
    box.append(
      itemDetail(
        inventory.items.find((item) => item.slot === inventory.selected),
        inventory.dyttoHealAvailable,
        inventory.confirm,
      ),
    );
    box.append(slotGrid(inventory.items, 16, inventory.selected));
  } else {
    const hp = inventory.hpMax - inventory.hp;
    const sp = inventory.spMax - inventory.sp;
    const summary = el("div", "summary");
    summary.append(el("span", "", `HP missing ${hp}`), el("span", "", `SP missing ${sp}`));
    box.append(
      summary,
      el("h3", "", "Items"),
      slotGrid(inventory.items, 16, null),
      el("h3", "", "Weapons"),
      slotGrid(inventory.weapons, 8, null),
    );
  }
  box.scrollTop = top;
}
