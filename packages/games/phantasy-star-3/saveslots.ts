// Phantasy Star III's own save slots, as the fog of war needs them. Pure; it only reads
// the machine (work RAM, the cartridge's save memory and its traffic counters).
//
// Measured with buttons and read from the game's save and load routines (structure only):
// - Save memory is 8 KB of odd bytes, four areas of $800 bytes. The game's save and load take a
//   slot 0 or 1 (the routine masks the number with 1): slot s is the area at s x $800, and each save
//   copies it whole to the area at (s + 2) x $800 as a backup.
// - In an area: byte 1 is $FF while a save is under way and 0 when it is done; bytes 2 to 15 are a
//   fixed 14-byte header; bytes $10 to $13 a checksum; the data is 17 pieces of work RAM (`PIECES`),
//   1,803 bytes in all, between $14 and $7FF.
// - A save writes the data, the header, the checksum and the backup in a burst of consecutive frames
//   (three in both runs measured); the flag is cleared at the end. A load reads the header and the
//   checksum of the whole area, then the data, about 3,850 reads with no writes, in one or two
//   frames; it then rewrites 44 bytes of the object records (`FIXED_ON_LOAD`). A title screen check
//   alone reads about 2,050.
// - Work RAM never equals the slot exactly once the burst is over: a few bytes move on the same
//   frame (9 at the end of a save, 2 beyond the rewritten bytes at the end of a load). So a slot is
//   taken as "the one in work RAM" when no more than `NEAR` of its data bytes differ.
//
// The game keeps the slot chosen in a menu record, not at a fixed address; it is not read here.
// The watching of the traffic is shared with Phantasy Star II (../shared/saveslots.ts).

import type { Genesis } from "../../machine/src/genesis.ts";
import * as shared from "../shared/saveslots.ts";
import type { SlotLayout } from "../shared/saveslots.ts";

/** The game's table of what a save holds (ROM $14A4A): work RAM address, offset in the area, length. */
export const PIECES: readonly (readonly [number, number, number])[] = [
  [0xd01e, 0x1c, 2],
  [0xd02a, 0x1e, 2],
  [0xd026, 0x20, 2],
  [0xd11f, 0x22, 1],
  [0xc000, 0x300, 0x300],
  [0xd380, 0x600, 0x40],
  [0xde80, 0x640, 0xa0],
  [0xdf20, 0x6e0, 0xa0],
  [0xd280, 0x780, 0x80],
  [0xd04a, 0x23, 6],
  [0xd200, 0x280, 0x80],
  [0xd050, 0x29, 0x14],
  [0xbf00, 0x180, 0x100],
  [0xc0ad, 0x3d, 1],
  [0xc0a7, 0x14, 8],
  [0xd11c, 0x3e, 1],
  [0xbca0, 0x120, 0x60],
];
export const DATA_BYTES = PIECES.reduce((n, p) => n + p[2], 0);
/** The game's two slots; areas 2 and 3 are their backups. */
export const SLOTS = 2;
export const AREA_BYTES = 0x800;
/** The header the game writes at bytes 2 to 15 of an area. */
const HEADER = [0x50, 0x48, 0x41, 0x4e, 0x54, 0x41, 0x53, 0x59, 0x20, 0x53, 0x54, 0x41, 0x52, 0x33];
/** Reads in a burst without writes from which it may be a load (a header and checksum check alone is about 2,050). */
export const LOAD_READS = 3600;
/** Most data bytes of a slot that may differ from work RAM for it still to be the slot in work RAM. */
export const NEAR = 64;

/** Work RAM bytes the game's load rewrites after reading the slot (object records 0 to 5). */
const FIXED_ON_LOAD = new Set<number>();
for (let k = 4; k < 8; k++) FIXED_ON_LOAD.add(0xc000 + k);
for (let r = 1; r <= 5; r++) for (let k = 4; k < 12; k++) FIXED_ON_LOAD.add(0xc000 + r * 0x80 + k);

/** True when area `slot` of save memory holds a finished save (flag 0, the header in place). */
export function slotValid(battery: Uint8Array, slot: number): boolean {
  const at = slot * AREA_BYTES;
  if (at + AREA_BYTES > battery.length || battery[at + 1] !== 0) return false;
  for (let i = 0; i < HEADER.length; i++) if (battery[at + 2 + i] !== HEADER[i]) return false;
  return true;
}

export const LAYOUT: SlotLayout = {
  slots: SLOTS,
  areaBytes: AREA_BYTES,
  pieces: PIECES,
  valid: slotValid,
  near: NEAR,
  ignored: FIXED_ON_LOAD,
  saveWrites: DATA_BYTES,
  loadReads: LOAD_READS,
};

/** How many of slot `slot`'s data bytes differ from work RAM (the bytes a load rewrites are not counted). */
export function slotDistance(battery: Uint8Array, ram: Uint8Array, slot: number): number {
  return shared.slotDistance(LAYOUT, battery, ram, slot);
}

/** The finished slot nearest to work RAM, if no more than NEAR bytes differ; else -1. `only`: the slots that may be taken (all when absent). */
export function slotNearRam(battery: Uint8Array, ram: Uint8Array, only?: readonly number[]): number {
  return shared.slotNearRam(LAYOUT, battery, ram, only);
}

/** A slot's data as save memory holds it, in the table's order (the key of the fog's snapshot). */
export function slotData(battery: Uint8Array, slot: number): Uint8Array {
  return shared.slotData(LAYOUT, battery, slot);
}

/**
 * Watches save-memory traffic frame by frame and says when the game's own save or load of a slot
 * has finished (FogGame.slotEvent; the rules are in ../shared/saveslots.ts). Save: the burst wrote
 * at least a slot's data and now a finished slot is within NEAR of work RAM; when the burst changed
 * the bytes of one slot only, it must be that one (a save over an unchanged copy changes nothing,
 * and then either slot gives the same key). Load: the burst read at least LOAD_READS and wrote
 * nothing, and a finished slot is within NEAR of work RAM.
 */
export class SaveSlots extends shared.SaveSlotWatcher {
  constructor(machine: Genesis) {
    super(machine, LAYOUT);
  }
}
