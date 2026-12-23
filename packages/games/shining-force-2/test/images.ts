// Invented work-RAM images for the tests: built field by field from memory-map.ts, never from a dump.

import { MAP, RECORD, RECORD_SIZE } from "../memory-map.ts";

export function blankRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[MAP.battle.addr] = 0xff;
  ram.fill(0xff, MAP.turnOrder.addr, MAP.turnOrder.addr + 128);
  // Every entity parked off the map.
  for (let e = 0; e < 49; e++) {
    const a = MAP.entities.addr + e * 32;
    ram[a] = 0x70;
    ram[a + 2] = 0x70;
  }
  return ram;
}
export const put16 = (ram: Uint8Array, a: number, v: number) => {
  ram[a] = v >> 8;
  ram[a + 1] = v & 0xff;
};
export const setFlag = (ram: Uint8Array, n: number) => {
  ram[MAP.flags.addr + (n >> 3)] |= 0x80 >> (n & 7);
};

/** Writes an invented character record. */
export function putRecord(
  ram: Uint8Array,
  base: number,
  n: number,
  v: {
    name?: string;
    cls?: number;
    level?: number;
    hp?: number;
    hpMax?: number;
    x?: number;
    y?: number;
    items?: number[];
    spells?: number[];
    attack?: number;
    type?: number;
    defeats?: number;
  },
): void {
  const a = base + n * RECORD_SIZE;
  const name = v.name ?? "";
  for (let i = 0; i < name.length; i++) ram[a + i] = name.charCodeAt(i);
  ram[a + RECORD.class] = v.cls ?? 0;
  ram[a + RECORD.level] = v.level ?? 1;
  put16(ram, a + RECORD.hpMax, v.hpMax ?? 10);
  put16(ram, a + RECORD.hp, v.hp ?? v.hpMax ?? 10);
  ram[a + RECORD.attackBase] = v.attack ?? 5;
  ram[a + RECORD.attack] = (v.attack ?? 5) + 3;
  const items = v.items ?? [];
  for (let i = 0; i < 4; i++) put16(ram, a + RECORD.items + i * 2, items[i] ?? 0x7f);
  const spells = v.spells ?? [];
  for (let i = 0; i < 4; i++) ram[a + RECORD.spells + i] = spells[i] ?? 0x3f;
  ram[a + RECORD.x] = v.x ?? 0xff;
  ram[a + RECORD.y] = v.y ?? 0;
  put16(ram, a + RECORD.defeats, v.defeats ?? 0);
  if (v.type !== undefined) ram[a + RECORD.enemyType] = v.type;
}
