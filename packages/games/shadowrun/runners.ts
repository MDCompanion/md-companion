// Hired shadowrunners in party slots 1 and 2 ($FF0200 and $FF0300): name, health, readied weapon
// or spell, ammunition and hire term, read from work RAM and the ROM. Pure.

import { CLIPS, MENTAL, PARTY_RECORDS, PHYSICAL, RECORD, RECORD_BYTES, ROUNDS, readRunnerName, recordInUse } from "./panels.ts";
import { SPELL_FIRST, itemName, parts } from "./shops.ts";

/** Inventory slot index of the equipped item ($7F unarmed, bit 7 set when a spell is readied). */
export const WEAPON_SLOT = 0x56;
/** 1-based item ID (into $D4540) or spell ID (into $D4EA0 when WEAPON_SLOT bit 7 is set); 0 unarmed. */
export const WEAPON_ID = 0x57;
export { FULL_NAME, FULL_NAME_BYTES, readRunnerName } from "./panels.ts";
/** Hire term byte on runner records ($028F, $038F): $00 single run, negative ($FF) for life. */
export const HIRE_TERM = 0x8f;
/** Cyberware flags word: bit 3 Spurs, bit 2 Hand Razors (used when WEAPON_ID is 0). */
export const CYBERWARE = 0x90;
/** Inventory slot uses (8 bytes, indexed by WEAPON_SLOT for grenades). */
export const ITEM_USES = 0x6e;
/** Active hired runner IDs in work RAM ($FF none, 1..10 runner template index + 1). */
export const RUNNER_ID_1 = 0xfc0c;
export const RUNNER_ID_2 = 0xfc0d;

/** Unarmed weapon strings read by the character screen weapon draw ($11260). */
export const UNARMED_TEXT = 0xd1a7e;
export const SPURS_TEXT = 0xd21a6;
export const HAND_RAZORS_TEXT = 0xd21af;
/** 1-based item IDs for guns ($01..$0C) and grenades ($0D..$0F), matching ROM $3730. */
export const GUN_FIRST = 0x01;
export const GUN_LAST = 0x0c;
export const GRENADE_FIRST = 0x0d;
export const GRENADE_LAST = 0x0f;

export type HireKind = "run" | "life";
export type WeaponKind = "gun" | "grenade" | "spell" | "unarmed" | "item";

export interface HiredRunner {
  /** Party slot: 1 ($FF0200) or 2 ($FF0300). */
  slot: 1 | 2;
  /** Runner ID from $FFFC0C/$FFFC0D (1..10), or 0 when absent. */
  id: number;
  name: string;
  /** Physical and mental health, 0 to 10 (10 is 100%). */
  physical: number;
  mental: number;
  weapon: string;
  weaponKind: WeaponKind;
  /** Rounds in the gun, or grenades left in the equipped slot; null for spells, items and unarmed. */
  rounds: number | null;
  /** Spare clips for guns; null for non-guns. */
  clips: number | null;
  /** Single-run ($00) or permanent for-life (bit 7 set) hire from record +$8F. */
  hire: HireKind;
}

function labelText(rom: Uint8Array, at: number): string {
  return (parts(rom, at, 48) ?? []).filter(Boolean).join(" ");
}

/** Resolve a character record's readied weapon or spell from the ROM tables ($11260, $3730). */
export function readWeapon(
  rom: Uint8Array,
  ram: Uint8Array,
  base: number,
): { name: string; kind: WeaponKind; rounds: number | null; clips: number | null } {
  const slot = ram[base + WEAPON_SLOT];
  const id = ram[base + WEAPON_ID];
  if (id === 0) {
    const cyber = (ram[base + CYBERWARE] << 8) | ram[base + CYBERWARE + 1];
    const name =
      cyber & 0x08
        ? labelText(rom, SPURS_TEXT) || "Spurs"
        : cyber & 0x04
          ? labelText(rom, HAND_RAZORS_TEXT) || "Hand Razors"
          : labelText(rom, UNARMED_TEXT) || "Empty Hand";
    return { name, kind: "unarmed", rounds: null, clips: null };
  }
  if (slot & 0x80) {
    const name = itemName(rom, SPELL_FIRST + id - 1) || `Spell #${id}`;
    return { name, kind: "spell", rounds: null, clips: null };
  }
  if (slot === 0x7f) {
    return { name: labelText(rom, UNARMED_TEXT) || "Empty Hand", kind: "unarmed", rounds: null, clips: null };
  }
  const name = itemName(rom, id - 1) || `Weapon #${id}`;
  if (id >= GUN_FIRST && id <= GUN_LAST) {
    return { name, kind: "gun", rounds: ram[base + ROUNDS], clips: ram[base + CLIPS] };
  }
  if (id >= GRENADE_FIRST && id <= GRENADE_LAST) {
    const uses = slot < 8 ? ram[base + ITEM_USES + slot] : 0;
    return { name, kind: "grenade", rounds: uses, clips: null };
  }
  return { name, kind: "item", rounds: null, clips: null };
}

/** Read all active hired runners (slots 1 and 2, $FF0200 and $FF0300) from one work-RAM snapshot. */
export function readRunners(rom: Uint8Array, ram: Uint8Array): HiredRunner[] {
  if (ram.length < 0x10000) return [];
  const out: HiredRunner[] = [];
  for (let n = 1; n < PARTY_RECORDS; n++) {
    if (!recordInUse(ram, n)) continue;
    const base = RECORD + n * RECORD_BYTES;
    const name = readRunnerName(ram, base);
    if (!name) continue;
    const rawId = ram[n === 1 ? RUNNER_ID_1 : RUNNER_ID_2];
    const id = rawId === 0xff ? 0 : rawId;
    const weapon = readWeapon(rom, ram, base);
    const hire: HireKind = (ram[base + HIRE_TERM] & 0x80) !== 0 ? "life" : "run";
    out.push({
      slot: n as 1 | 2,
      id,
      name,
      physical: ram[base + PHYSICAL],
      mental: ram[base + MENTAL],
      weapon: weapon.name,
      weaponKind: weapon.kind,
      rounds: weapon.rounds,
      clips: weapon.clips,
      hire,
    });
  }
  return out;
}

export interface RunnersView {
  on: boolean;
  runners: HiredRunner[];
}

export const NO_RUNNERS: RunnersView = { on: false, runners: [] };

/** The Runners panel view from one work-RAM snapshot and the ROM. */
export function runnersView(rom: Uint8Array, ram: Uint8Array): RunnersView {
  if (ram.length < 0x10000) return NO_RUNNERS;
  return { on: true, runners: readRunners(rom, ram) };
}
