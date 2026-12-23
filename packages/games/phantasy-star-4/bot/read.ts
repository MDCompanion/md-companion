// Work-RAM fields the bot reads. Addresses are the ones the tools already use (tools/fields.ts)
// plus the battle words checked from the battle-menu position: the cursor at $41A0 moves when
// Down is pressed, and $4106 counts the prompts.

import { s16 as sword, u16 as word } from "../../shared/bytes.ts";

export const MODE = 0xef00;
export const ROUTINE = 0xec20;
export const MAP = 0xec28;
export const WIN = 0xec9a;
export const LEADER_X = 0xc030;
export const LEADER_Y = 0xc034;
export const LEADER_FACE = 0xc006;
export const STEP = 0xc02a;
/** Battle prompt counter. 0 and up while commands are being chosen; jumps when the round starts. */
export const BATTLE_PHASE = 0x4106;
/** 3 while the first command menu is waiting; 0 after it has been confirmed. */
export const BATTLE_MENU = 0x416e;
/** Outer battle menu. Down moves it. 0 opens the command row. */
export const BATTLE_CURSOR = 0x41a0;
/** Command row, present once the outer menu has been confirmed. Right moves it. 0 attacks, 1 is the technique list. */
export const BATTLE_ROW = 0x41a2;
/**
 * The party: member numbers in order, one byte each, ended by $FF, at most five.
 * Measured on six positions: one member at the start, then [1,0], then [1,0,2] from
 * step 6 on. The battle actors take their turns in this order.
 */
export const PARTY = 0xf40a;
/**
 * Member numbers 0-10: Chaz, Alys, Hahn, Rune, Gryz, Rika, Demi, Wren, Raja, Kyra, Seth (public
 * disassembly squidfeatures/ps4disasm, ps4.constants.asm CharID_*; the level table at US ROM $4074
 * has a row for each).
 */
export const MEMBERS = 11;
/**
 * Member records: number n starts at $F500 + n * $80. Current hit points at +$0E, the maximum at
 * +$10, technique points at +$12 and their maximum at +$14. The records exist for members who
 * have not joined, so a fixed list of addresses reads people outside the party.
 */
export const RECORD = 0xf500;
export const RECORD_BYTES = 0x80;
/** The level, as a word. */
export const LEVEL_AT = 0x08;
export const HP_AT = 0x0e;
export const HP_MAX_AT = 0x10;
export const TP_AT = 0x12;
/** Learned technique ids, one byte each in the order learned, 0 after the last (public disassembly squidfeatures/ps4disasm). */
export const TECHS_AT = 0x52;
/** Battle: the command row, technique list and ally target cursors of the actor at phase p are these plus 2 * p. */
export const BATTLE_ROWS = 0x41a2;
export const BATTLE_LISTS = 0x41ae;
export const BATTLE_TARGETS = 0x41b4;
/**
 * Battle: which menu is waiting. 2 the outer menu, 5 the command row, 8 the technique list,
 * 12 an enemy target, 13 an ally target, 0 while a round plays out.
 */
export const BATTLE_WAITING = 0x4108;

/** Camp menu cursor. The high byte is the menu row; the low byte is the list under it. */
export const CAMP_CURSOR = 0xec9e;
/** Who a camp technique is aimed at. */
export const CAMP_TARGET = 0xeca0;

export const modeOf = (ram: Uint8Array) => word(ram, MODE);
export const routineOf = (ram: Uint8Array) => word(ram, ROUTINE);
export const mapOf = (ram: Uint8Array) => word(ram, MAP);
export const winOf = (ram: Uint8Array) => ram[WIN];
export const leaderX = (ram: Uint8Array) => sword(ram, LEADER_X);
export const leaderY = (ram: Uint8Array) => sword(ram, LEADER_Y);
export const facing = (ram: Uint8Array) => word(ram, LEADER_FACE);
export const stepping = (ram: Uint8Array) => word(ram, STEP) !== 0;
export const phaseOf = (ram: Uint8Array) => word(ram, BATTLE_PHASE);
export const menuOf = (ram: Uint8Array) => word(ram, BATTLE_MENU);
export const cursorOf = (ram: Uint8Array) => word(ram, BATTLE_CURSOR);
export const rowOf = (ram: Uint8Array) => word(ram, BATTLE_ROW);
/** The member numbers in the party, in order. */
export function partyOf(ram: Uint8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i < 5; i++) {
    const id = ram[PARTY + i];
    if (id === 0xff || id >= MEMBERS) break;
    out.push(id);
  }
  return out;
}
const field = (ram: Uint8Array, id: number, at: number) => word(ram, RECORD + id * RECORD_BYTES + at);
/** Current hit points of each party member, in party order. */
export const hpOf = (ram: Uint8Array) => partyOf(ram).map((id) => field(ram, id, HP_AT));
export const levelOf = (ram: Uint8Array) => partyOf(ram).map((id) => field(ram, id, LEVEL_AT));
export const hpMaxOf = (ram: Uint8Array) => partyOf(ram).map((id) => field(ram, id, HP_MAX_AT));
export const tpOf = (ram: Uint8Array) => partyOf(ram).map((id) => field(ram, id, TP_AT));
export const waitingOf = (ram: Uint8Array) => word(ram, BATTLE_WAITING);
export const actorRow = (ram: Uint8Array, phase: number) => word(ram, BATTLE_ROWS + 2 * phase);
export const actorList = (ram: Uint8Array, phase: number) => word(ram, BATTLE_LISTS + 2 * phase);
export const actorTarget = (ram: Uint8Array, phase: number) => word(ram, BATTLE_TARGETS + 2 * phase);
export const campCursor = (ram: Uint8Array) => word(ram, CAMP_CURSOR);
export const campTarget = (ram: Uint8Array) => word(ram, CAMP_TARGET);

/** Free control on a map: mode 12, routine 0, no window. */
export function inControl(ram: Uint8Array): boolean {
  return modeOf(ram) === 12 && routineOf(ram) === 0 && winOf(ram) === 0;
}

/** A battle is starting or being fought. */
export function inBattle(ram: Uint8Array): boolean {
  const mode = modeOf(ram);
  return mode === 16 || mode === 20 || (mode === 12 && routineOf(ram) === 20);
}
