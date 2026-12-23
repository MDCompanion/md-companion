// Companion decisions. Addresses in the comments are the US build's (builds.ts has the others). Sources: Sega's instruction manual
// (weapons, items and spirits), tylerphotos/beyondoasis-disasm (Item_UseIdGate,
// Item_UseDispatch, PauseMenu, Weapon_TickUses), and the cartridge recovery routines.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { u16 } from "../shared/bytes.ts";
import { BUILDS, buildOf } from "./builds.ts";
import {
  COMPANION,
  HP,
  HP_MAX,
  MISC,
  MODE,
  OBJECTS,
  ROOM,
  SP,
  SP_MAX,
  SPIRITS,
  SPIRITS_MET,
  WEAPON_CHOSEN,
  WEAPONS,
  nameOf,
} from "./panels.ts";

export type InventoryMenu = "weapons" | "items";
export const WEAPON_CURSOR = 0x0e50;
export const ITEM_CURSOR = 0x0e51;
const MENU_HOLD = 0x185d;
const MENU_SHORTCUT = 0x185e;

export interface Recovery {
  resource: "HP" | "SP";
  before: number;
  after: number;
  max: number;
  gain: number;
  excess: number;
}

export interface InventorySlot {
  slot: number;
  id: number;
  name: string;
  /** The count of distinct occupied slots containing this ID. */
  copies: number;
}

export interface WeaponSlot extends InventorySlot {
  uses: number | null;
  equipped: boolean;
  category: string;
}

export interface ItemSlot extends InventorySlot {
  recovery: Recovery[];
  call: string | null;
  unavailable: string | null;
}

export interface InventoryView {
  /** The button that uses or equips in the game's own menus. */
  confirm: "A" | "B";
  menu: InventoryMenu | null;
  selected: number | null;
  weapons: WeaponSlot[];
  items: ItemSlot[];
  hp: number;
  hpMax: number;
  sp: number;
  spMax: number;
  dyttoHealAvailable: boolean;
}

export function inventorySupported(rom: Uint8Array | null): boolean {
  return buildOf(rom) !== null;
}

/** Manual pauses do not record the open sub-menu in RAM. At the frame boundary
 * the game's own wait loop is at the weapon or item routine, even with Ali's
 * object temporarily cleared. The shortcut byte establishes the other entry.
 */
export function inventoryMenu(ram: Uint8Array, pc: number, build = BUILDS[0]): InventoryMenu | null {
  const mode = u16(ram, MODE) & 0x7c;
  if ((mode !== 8 && mode !== 12) || !ram[MENU_HOLD] || u16(ram, OBJECTS)) return null;
  if (pc >= build.weaponMenu && pc < build.itemMenu) return "weapons";
  if (pc >= build.itemMenu && pc < build.itemMenuEnd) return "items";
  if (ram[MENU_SHORTCUT] === 1) return "weapons";
  if (ram[MENU_SHORTCUT] === 2) return "items";
  return null;
}

/** Notify the page at once when either the original menu or its cursor changes. */
export function inventoryWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  const build = buildOf(machine.rom);
  let seen: string | undefined;
  return {
    afterFrame() {
      if (!build || feed.holding) return;
      const menu = inventoryMenu(machine.ram, machine.cpu.pc, build);
      const row = menu ? machine.ram[menu === "weapons" ? WEAPON_CURSOR : ITEM_CURSOR] : -1;
      const key = `${menu ?? ""}:${row}`;
      if (key === seen) return;
      seen = key;
      feed.push("panel_refresh", { inventory: menu ?? "" });
    },
    reset() {
      seen = undefined;
    },
  };
}

/** The HP/SP routines $53A2–$546E use word shifts, including half plus quarter
 * for the three-quarter items. A full restoration also caps at the maximum.
 */
function recover(resource: Recovery["resource"], current: number, max: number, quarters: number): Recovery {
  const quarter = max >>> 2;
  const half = max >>> 1;
  const offered = quarters === 1 ? quarter : quarters === 2 ? half : quarters === 3 ? half + quarter : max;
  const gain = Math.min(offered, Math.max(0, max - current));
  return { resource, before: current, max, after: current + gain, gain, excess: offered - gain };
}

function itemRecovery(ram: Uint8Array, id: number): Recovery[] {
  const hp = u16(ram, HP);
  const hpMax = u16(ram, HP_MAX);
  const sp = u16(ram, SP);
  const spMax = u16(ram, SP_MAX);
  if (id >= 0x1e && id <= 0x21) return [recover("HP", hp, hpMax, id - 0x1d)];
  if (id >= 0x22 && id <= 0x25) return [recover("SP", sp, spMax, id - 0x21)];
  if (id >= 0x26 && id <= 0x2a) {
    const quarters = Math.min(4, id - 0x25);
    return [recover("HP", hp, hpMax, quarters), recover("SP", sp, spMax, quarters)];
  }
  // CALL fills Ali's SP before morphing the summoned spirit.
  return id >= 0x1a && id <= 0x1d ? [recover("SP", sp, spMax, 4)] : [];
}

function itemGate(ram: Uint8Array, id: number, recovery: Recovery[]): string | null {
  if (ram[ROOM] === 0x10) return "Cannot use items here";
  if (id >= 0x1a && id <= 0x1d) {
    if (!(ram[SPIRITS_MET] & (1 << (id - 0x1a)))) return "Spirit not earned";
    if (ram[0x16f1] & 1) return "Cannot summon here";
    if (u16(ram, COMPANION) === 0x16) return "Wait for the armlet shot to return";
    if (u16(ram, COMPANION)) return "Dismiss the current spirit first";
    if (!u16(ram, SP)) return "Need at least 1 SP to summon";
    return null;
  }
  if (recovery.length && recovery.every((r) => r.before === r.max)) return "Already full";
  return null;
}

function weaponCategory(id: number): string {
  if (id === 1) return "Knife";
  if (id >= 2 && id <= 5) return "Sword";
  if ((id >= 6 && id <= 8) || id === 12) return "Bow";
  if (id >= 9 && id <= 11) return "Bomb";
  return "";
}

function heldSlots(ram: Uint8Array, names: string[], start: number, count: number): InventorySlot[] {
  const slots: InventorySlot[] = [];
  for (let slot = 0; slot < count; slot++) {
    const id = ram[start + slot * 2];
    if (id) slots.push({ slot, id, name: nameOf(names, id), copies: 0 });
  }
  for (const entry of slots) entry.copies = slots.filter((s) => s.id === entry.id).length;
  return slots;
}

export function readInventory(ram: Uint8Array, names: string[], menu: InventoryMenu | null, confirm = BUILDS[0].confirm): InventoryView {
  const selected = menu ? ram[menu === "weapons" ? WEAPON_CURSOR : ITEM_CURSOR] : null;
  const weapons = heldSlots(ram, names, WEAPONS, 8).map((entry) => {
    const uses = ram[WEAPONS + entry.slot * 2 + 1];
    return { ...entry, uses: uses === 255 ? null : uses, equipped: entry.slot === ram[WEAPON_CHOSEN], category: weaponCategory(entry.id) };
  });
  const items = heldSlots(ram, names, MISC, 16).map((entry) => {
    const recovery = itemRecovery(ram, entry.id);
    const call = entry.id >= 0x1a && entry.id <= 0x1d ? SPIRITS[entry.id - 0x1a] : null;
    return { ...entry, recovery, call, unavailable: itemGate(ram, entry.id, recovery) };
  });
  return {
    confirm,
    menu,
    selected,
    weapons,
    items,
    hp: u16(ram, HP),
    hpMax: u16(ram, HP_MAX),
    sp: u16(ram, SP),
    spMax: u16(ram, SP_MAX),
    dyttoHealAvailable: u16(ram, COMPANION) === 0x18 && u16(ram, SP) > 20 && u16(ram, HP) < u16(ram, HP_MAX),
  };
}
