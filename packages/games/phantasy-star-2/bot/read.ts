// The few words the pilot reads. Addresses from the public disassembly (jon13doe/SEGA_ps2_disasm).
// Reads only.

import { u16, u32 } from "../../shared/bytes.ts";

export const MODE_MAP = 0x0c;
export const MODE_BUILDING = 0x10;
export const MODE_BATTLE = 0x14;

export const modeOf = (ram: Uint8Array) => ram[0xf600] & 0x1c;
export const mapOf = (ram: Uint8Array) => u16(ram, 0xc640);
export const leaderX = (ram: Uint8Array) => u16(ram, 0xe40a);
export const leaderY = (ram: Uint8Array) => u16(ram, 0xe40e);
/** Not 0 while a window (text, a menu) is open. */
export const winOf = (ram: Uint8Array) => u16(ram, 0xde10);
/** Not 0 while a script moves the party. */
export const scriptedOf = (ram: Uint8Array) => u16(ram, 0xf750);
export const inBattle = (ram: Uint8Array) => modeOf(ram) === MODE_BATTLE;
/** Members in the party (the word at $C600 holds one less). */
export const partyOf = (ram: Uint8Array) => u16(ram, 0xc600) + 1;
export const levelOf = (ram: Uint8Array, slot = 0) => u16(ram, 0xc000 + slot * 0x40 + 0x0a);
export const hpOf = (ram: Uint8Array, slot = 0) => u16(ram, 0xc000 + slot * 0x40 + 0x02);
export const hpMaxOf = (ram: Uint8Array, slot = 0) => u16(ram, 0xc000 + slot * 0x40 + 0x04);

/** The pointer to the current map's exit list, replaced when a new map has loaded. */
export const exitsOf = (ram: Uint8Array) => u32(ram, 0xf736);
/** Frames left of the leader's step (0 when standing; a cell is 16 pixels, centre at +8). */
export const stepOf = (ram: Uint8Array) => u16(ram, 0xe428);

/** Walking on a map with no window and no script, standing still. */
export function inControl(ram: Uint8Array): boolean {
  return modeOf(ram) === MODE_MAP && winOf(ram) === 0 && scriptedOf(ram) === 0 && stepOf(ram) === 0;
}
