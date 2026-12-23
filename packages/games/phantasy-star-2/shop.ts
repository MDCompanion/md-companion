// US Genesis cartridge. The inventory and stock tables and equipment rules come from
// jon13doe/SEGA_ps2_disasm (ps2.asm: Win_StoreInventory, SetCharEquipment,
// $ADBE, $AC42 and CheckIfDoublePrice).
import { u16, u32 } from "../shared/bytes.ts";

const STOCK = 0x1160e;
const ITEMS = 0x12d68;
const FOOTWEAR = 0xae1c;
const slots = ["Head", "Right hand", "Left hand", "Body", "Feet"];
const kinds = ["Item", "Headgear", "One-handed", "Two-handed", "Body armour", "Footwear"];
const stats = ["Attack", "Defence", "Agility"] as const;

export interface ShopChange {
  stat: (typeof stats)[number];
  now: number;
  after: number;
  difference: number;
}

export interface ShopOption {
  slot: string;
  replaces: string[];
  changes: ShopChange[];
}

export interface ShopMember {
  name: string;
  canUse: boolean;
  inventoryFull: boolean;
  options: ShopOption[];
}

export interface ShopView {
  id: number;
  name: string;
  kind: string;
  price: number;
  meseta: number;
  affordable: boolean;
  members: ShopMember[];
}

function record(id: number): number {
  return ITEMS + id * 16;
}

function itemName(rom: Uint8Array, id: number): string {
  if (!id) return "Empty";
  const at = record(id);
  let name = "";
  for (const code of rom.subarray(at, at + 10)) {
    if (code === 0xc4) break;
    if (code >= 11 && code <= 36) name += String.fromCharCode(65 + code - 11);
    else if (code >= 37 && code <= 62) name += String.fromCharCode(97 + code - 37);
    else if (code >= 1 && code <= 10) name += String.fromCharCode(48 + code - 1);
    else if (code === 0x46) name += "-";
    else if (code === 0) name += " ";
    else return "";
  }
  return name.trim();
}

function memberName(ram: Uint8Array, base: number): string {
  return Array.from(ram.subarray(base + 0x38, base + 0x40), (c) => (c >= 0x27 && c <= 0x40 ? String.fromCharCode(c + 26) : " "))
    .join("")
    .trim();
}

function kindOf(rom: Uint8Array, id: number): number {
  return rom[record(id) + 12] & 7;
}

/** The five equipment bytes contain one item per slot. A two-handed weapon is entered
 * in both hand bytes; SetCharEquipment adds its bonuses twice. This matches the
 * game's status totals, including the additive agility increase from footwear. */
function bonuses(rom: Uint8Array, worn: number[]): number[] {
  let attack = 0;
  let defence = 0;
  for (const id of worn) {
    if (!id) continue;
    attack += rom[record(id) + 14];
    defence += rom[record(id) + 15];
  }
  const feet = worn[4];
  return [attack, defence, feet >= 0x3f && feet <= 0x46 ? rom[FOOTWEAR + feet - 0x3f] : 0];
}

function comparison(rom: Uint8Array, ram: Uint8Array, base: number, worn: number[], id: number, target: number[]): ShopOption {
  const next = worn.slice();
  const removed = new Set<number>();
  for (const slot of target) {
    if ((slot === 1 || slot === 2) && kindOf(rom, next[slot]) === 3) {
      // Replacing either half of an existing two-handed weapon clears both hands.
      removed.add(1);
      next[1] = 0;
      next[2] = 0;
    } else if (next[slot]) {
      removed.add(slot);
    }
    next[slot] = id;
  }

  const beforeBonus = bonuses(rom, worn);
  const afterBonus = bonuses(rom, next);
  const before = [u16(ram, base + 0x1c), u16(ram, base + 0x1e), u16(ram, base + 0x14)];
  // The menu removes the previous bonuses and adds the new ones before drawing
  // the status figures. Recalculate from the current figures, not initial stats.
  return {
    slot: target.length === 2 ? "Both hands" : slots[target[0]],
    replaces: removed.size ? Array.from(removed, (slot) => itemName(rom, worn[slot])) : ["Empty"],
    changes: stats.map((stat, i) => {
      const after = (before[i] - beforeBonus[i] + afterBonus[i]) & 0xffff;
      return { stat, now: before[i], after, difference: after - before[i] };
    }),
  };
}

/** Active gear-list cursor only. The selection latch at DEC2 changes only when
 * confirming; DE50's high byte tracks the highlighted row before purchase. */
export function shopView(ram: Uint8Array, rom: Uint8Array | null): ShopView | null {
  if (
    ram.length < 0x10000 ||
    (ram[0xf600] & 0x1c) !== 0x10 ||
    ![5, 6].includes(u16(ram, 0xf760)) ||
    u16(ram, 0xde10) !== 0 ||
    u16(ram, 0xde54) !== 0x28 ||
    u16(ram, 0xde56) !== 2 ||
    !rom ||
    rom.length !== 0xc0000 ||
    u32(rom, 0xf962) !== ITEMS ||
    u32(rom, 0x105c8) !== STOCK ||
    u32(rom, 0xad7e) !== FOOTWEAR
  )
    return null;

  const row = ram[0xde50];
  const stock = u16(ram, 0xf766);
  if (stock >= 22 || row >= 6) return null;
  const id = rom[STOCK + 6 * stock + row];
  if (!id || id > 0x7f) return null;
  const kind = kindOf(rom, id);
  const name = itemName(rom, id);
  if (kind < 1 || kind > 5 || !name) return null;

  let price = u16(rom, record(id) + 10);
  if (u16(ram, 0xc658) && ram[0xc020] === 0x29) price *= 2;
  const meseta = u32(ram, 0xc620);
  const eligible = rom[record(id) + 13];
  const memberCount = u16(ram, 0xc600) + 1;
  if (memberCount > 4) return null;
  const members: ShopMember[] = [];
  for (let i = 0; i < memberCount; i++) {
    const member = u16(ram, 0xc608 + i * 2);
    if (member >= 8) return null;
    const base = 0xc000 + member * 0x40;
    const memberLabel = memberName(ram, base);
    if (!memberLabel) return null;
    const canUse = (eligible & (1 << member)) !== 0;
    const worn = Array.from(ram.subarray(base + 0x20, base + 0x25), (v) => v & 0x7f);
    const targets = kind === 2 ? [[1], [2]] : kind === 3 ? [[1, 2]] : [[kind - 1]];
    members.push({
      name: memberLabel,
      canUse,
      inventoryFull: ram[base + 0x27] >= 16,
      options: canUse ? targets.map((target) => comparison(rom, ram, base, worn, id, target)) : [],
    });
  }
  return {
    id,
    name,
    kind: kind === 2 && u16(ram, 0xf760) === 6 ? "Hand armour" : kinds[kind],
    price,
    meseta,
    affordable: price <= meseta,
    members,
  };
}
