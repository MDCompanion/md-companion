// Phantasy Star II's own save slots, as the fog of war needs them. Pure; it only reads the
// machine (work RAM, the cartridge's save memory and its traffic counters). The watching of the
// traffic is shared with Phantasy Star III (../shared/saveslots.ts); this file says where II's
// slots are.
//
// Measured with buttons and read from the game's save and load routines (structure only):
// - Save memory is 8 KB of odd bytes. The game has four slots, 0 to 3: slot s is the area of $400
//   bytes at s x $400, and every save writes it again at (s + 4) x $400 as a backup.
// - A slot holds work RAM $C000-$C1FF at offset 0, $C700-$C7FF at $200 and $C600-$C6FF at $300
//   (`PIECES`), 1,024 bytes. Within the last piece: byte $39C (work RAM $C69C) is set ($FFFF) when
//   the slot is in use and 0 in an empty slot; $39E-$39F is a checksum, the sum of bytes 0 to $39D
//   as a word (the save stores it in work RAM at $C69E first, then copies the piece).
// - A save writes the slot and its backup in one frame (2,048 writes); a load reads the slot whole
//   in one frame (1,024 reads and the in-use byte); afterwards work RAM equals the slot exactly. The
//   title screen reads the in-use bytes, the 96 bytes after the checksum of each slot (384), and
//   for each slot in use the slot and its backup for the checksum (1,857 reads, no writes): a burst
//   that is not a load, told apart by work RAM not equal to the slot.
// - An empty slot's data is mostly zero, and early in a game so is work RAM (about 20 to 31 bytes
//   differ): so only slots in use are taken, and only an exact match.
// - The slot chosen in the save and load menus is the word at $FFDEBC (checked for each slot 0 to 3
//   on a save and on a load); it is taken first when it qualifies.
// - Two saves in the same building with only walking between them held the same bytes, so the
//   snapshot's key is the slot's data and its number (`slotKeyBytes`).

import type { Genesis } from "../../machine/src/genesis.ts";
import * as shared from "../shared/saveslots.ts";
import type { SlotLayout } from "../shared/saveslots.ts";

/** What a slot holds of work RAM: address, offset in the slot's area, length. */
export const PIECES: readonly (readonly [number, number, number])[] = [
  [0xc000, 0x000, 0x200],
  [0xc700, 0x200, 0x100],
  [0xc600, 0x300, 0x100],
];
/** Bytes of a slot's data. */
export const DATA_BYTES = 0x400;
/** The game's four slots; areas 4 to 7 are their backups. */
export const SLOTS = 4;
export const AREA_BYTES = 0x400;
/** The slot's in-use byte, and its checksum word over the bytes before it. */
export const IN_USE = 0x39c;
export const CHECKSUM = 0x39e;
/** The word in work RAM naming the slot chosen in the save and load menus. */
export const SLOT_CHOSEN = 0xdebc;
/** Reads in a burst without writes from which it may be a load (a load reads 1,025). */
export const LOAD_READS = 0x400;
/** Work RAM must equal the slot exactly (an empty slot is within about 20 bytes of a new game). */
export const NEAR = 0;

/** The sum of a slot's bytes 0 to $39D as a word, as the game computes it. */
export function slotChecksum(battery: Uint8Array, slot: number): number {
  const at = slot * AREA_BYTES;
  let sum = 0;
  for (let i = 0; i < CHECKSUM; i++) sum = (sum + battery[at + i]) & 0xffff;
  return sum;
}

/** True when area `slot` of save memory holds a save: in use, and its checksum right. */
export function slotValid(battery: Uint8Array, slot: number): boolean {
  const at = slot * AREA_BYTES;
  if (slot < 0 || slot >= SLOTS || at + AREA_BYTES > battery.length || battery[at + IN_USE] === 0) return false;
  return ((battery[at + CHECKSUM] << 8) | battery[at + CHECKSUM + 1]) === slotChecksum(battery, slot);
}

/** II's slots for the shared watcher. */
export const LAYOUT: SlotLayout = {
  slots: SLOTS,
  areaBytes: AREA_BYTES,
  pieces: PIECES,
  valid: slotValid,
  near: NEAR,
  saveWrites: DATA_BYTES,
  loadReads: LOAD_READS,
  named: (ram) => (ram[SLOT_CHOSEN] << 8) | ram[SLOT_CHOSEN + 1],
};

/** How many of slot `slot`'s data bytes differ from work RAM. */
export function slotDistance(battery: Uint8Array, ram: Uint8Array, slot: number): number {
  return shared.slotDistance(LAYOUT, battery, ram, slot);
}

/** The slot in use equal to work RAM (the one named at $FFDEBC first); else -1. */
export function slotNearRam(battery: Uint8Array, ram: Uint8Array, only?: readonly number[]): number {
  return shared.slotNearRam(LAYOUT, battery, ram, only);
}

/** A slot's data as save memory holds it, in the pieces' order (the key of the fog's snapshot). */
export function slotData(battery: Uint8Array, slot: number): Uint8Array {
  return shared.slotData(LAYOUT, battery, slot);
}

/**
 * The key of the fog's snapshot for a slot: its data and, after it, the slot's number. The leader's
 * position ($FFE40A) is not in a slot, and two saves in the same building with only walking between
 * them held the same bytes: the data alone would give both slots one snapshot.
 */
export function slotKeyBytes(battery: Uint8Array, slot: number): Uint8Array {
  const out = new Uint8Array(DATA_BYTES + 1);
  out.set(slotData(battery, slot));
  out[DATA_BYTES] = slot;
  return out;
}

/** Watches save-memory traffic and says when the game's own save or load of a slot has finished (FogGame.slotEvent). */
export class SaveSlots extends shared.SaveSlotWatcher {
  private readonly m: Genesis;

  constructor(machine: Genesis) {
    super(machine, LAYOUT);
    this.m = machine;
  }

  override slotBytes(slot: number): Uint8Array {
    return slotKeyBytes(this.m.battery!, slot);
  }
}
