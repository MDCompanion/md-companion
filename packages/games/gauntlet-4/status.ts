// Gauntlet IV's players for the Status panel: what the game's own status column shows for each
// player in play (health, score, keys, potions) and the maze's number. Pure. Read from one work-RAM
// snapshot:
// - the four longs at $FF0B50 point to the records of the players in play (panels.ts); there are
//   four records, $2C4 bytes apart from $FF0040, one per hero, and record n's hero word (+$B4) is n:
//   Warrior, Valkyrie, Wizard, Elf, the order of the game's status column;
// - in a record: health the long at +$B6, score the long at +$C6, keys the word at +$CC, potions
//   the word at +$CE (the key and potion pick-ups share one limit of 12: ROM $752E, $7A5C);
// - the maze's number is the word at $FFE758 (the status column's LEVEL).

import { u16 as word } from "../shared/bytes.ts";
import { PLAYERS } from "./panels.ts";
import { MODE } from "./wideview.ts";

export const HEROES = ["Warrior", "Valkyrie", "Wizard", "Elf"] as const;
export const LEVEL = 0xe758;

export interface PlayerStatus {
  /** 0 to 3, the order of the game's status column. */
  hero: number;
  health: number;
  score: number;
  keys: number;
  potions: number;
}

export interface G4Status {
  level: number;
  players: PlayerStatus[];
}

const long = (ram: Uint8Array, at: number) => word(ram, at) * 65536 + word(ram, at + 2);

/** The players in play, in the order of the pointer list (player 1 first). */
export function playerStatus(ram: Uint8Array): PlayerStatus[] {
  const out: PlayerStatus[] = [];
  for (let i = 0; i < 4; i++) {
    const at = PLAYERS + i * 4;
    const pointer = (ram[at + 1] << 16) | (ram[at + 2] << 8) | ram[at + 3];
    if (pointer < 0xff0000 || pointer > 0xfffd00) continue;
    const b = pointer & 0xffff;
    out.push({
      hero: word(ram, b + 0xb4) & 3,
      health: long(ram, b + 0xb6),
      score: long(ram, b + 0xc6),
      keys: word(ram, b + 0xcc),
      potions: word(ram, b + 0xce),
    });
  }
  return out;
}

/** The Status panel's view; null outside a maze. */
export function statusView(ram: Uint8Array): G4Status | null {
  if (ram[MODE] === 0) return null;
  const players = playerStatus(ram);
  return players.length ? { level: word(ram, LEVEL), players } : null;
}
