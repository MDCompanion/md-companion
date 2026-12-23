// The game's own name tables, read from the cartridge at run time, and the rule that decides
// which names the companion may show. Pure.
//
// These tables are read from the player's own ROM, and only for an index the player's own records
// already hold (a member who has joined, an item that has been held or seen in a shop's list, a
// class a member has had, a spell a member has learned, an enemy type that has been on screen).
// `NameBook` enforces that: a name it was not allowed to give is null. Class, battle, place and
// speaker names are also written out in romdata.ts and portraits.ts.
//
// The tables (US version; found by their structure, not by address, so another version either
// matches or gets no names):
//   - Each table is a run of entries, each a length byte and that many ASCII letters, ending
//     with a $FF byte.
//   - Items (128 entries) and classes (32) lie one after the other, and two consecutive longs
//     point at them (found at $10084).
//   - Spells (44), allies (30) and enemies (103) lie one after the other, and three consecutive
//     longs point at the start of each (found at $82C4).
// Which table is which, and that entry n is index n, was checked against the game's own screens
// by `tools/names.ts`.

import { u32 as long } from "../shared/bytes.ts";

export type NameKind = "item" | "class" | "spell" | "ally" | "enemy";
export const NAME_KINDS: readonly NameKind[] = ["item", "class", "spell", "ally", "enemy"];

export interface NameTable {
  /** ROM address of entry 0. */
  at: number;
  /** ROM address of each entry's length byte. */
  entries: number[];
}

export type NameTables = Record<NameKind, NameTable>;

/** What the two line-break bytes in item names become on one line. */
const NAME_JOINS = { cr: " ", vt: "" };

const printable = (c: number) => c >= 0x20 && c < 0x7f;

/** Walks length-prefixed ASCII entries from `at`; stops at a byte that cannot start one. */
function walk(rom: Uint8Array, at: number, limit = 256): { entries: number[]; end: number } {
  const entries: number[] = [];
  let p = at;
  while (p < rom.length && entries.length < limit) {
    const n = rom[p];
    if (n < 1 || n > 20 || p + n >= rom.length) break;
    // A name has at least one letter (a few hold a byte outside printable ASCII, see readName).
    let letters = 0;
    for (let i = 1; i <= n; i++) if (printable(rom[p + i])) letters++;
    if (letters === 0) break;
    entries.push(p);
    p += n + 1;
  }
  return { entries, end: p };
}

/** Entries from `at` up to (not including) `stop`, or null when the walk does not land exactly on it. */
function between(rom: Uint8Array, at: number, stop: number): number[] | null {
  const w = walk(rom, at);
  const i = w.entries.indexOf(stop);
  if (i >= 0) return w.entries.slice(0, i);
  return w.end === stop ? w.entries : null;
}

/** Finds the name tables in a ROM by their structure, or null when they are not there. */
export function findNameTables(rom: Uint8Array): NameTables | null {
  let pair: { item: number[]; class: number[] } | null = null;
  let triple: { spell: number[]; ally: number[]; enemy: number[] } | null = null;
  for (let a = 0; a + 12 <= rom.length && (!pair || !triple); a += 2) {
    const p = long(rom, a);
    if (p >= rom.length || p < 0x200) continue;
    const q = long(rom, a + 4);
    if (q <= p || q >= rom.length) continue;
    if (!pair) {
      // Items then classes: the first run ends with $FF just before the second starts.
      const first = walk(rom, p);
      if (first.entries.length === 128 && rom[first.end] === 0xff && first.end + 1 === q) {
        const second = walk(rom, q);
        if (second.entries.length === 32 && rom[second.end] === 0xff) pair = { item: first.entries, class: second.entries };
      }
    }
    if (!triple) {
      const r = long(rom, a + 8);
      if (r <= q || r >= rom.length) continue;
      const spell = between(rom, p, q);
      const ally = spell ? between(rom, q, r) : null;
      const rest = ally ? walk(rom, r) : null;
      if (spell && ally && rest && spell.length === 44 && ally.length === 30 && rest.entries.length === 103 && rom[rest.end] === 0xff) {
        triple = { spell, ally, enemy: rest.entries };
      }
    }
  }
  if (!pair || !triple) return null;
  const t = (entries: number[]): NameTable => ({ at: entries[0], entries });
  return { item: t(pair.item), class: t(pair.class), spell: t(triple.spell), ally: t(triple.ally), enemy: t(triple.enemy) };
}

/** The raw bytes of entry `index`, or null when there is no such entry. */
export function nameBytes(rom: Uint8Array, table: NameTable, index: number): number[] | null {
  if (!Number.isInteger(index) || index < 0 || index >= table.entries.length) return null;
  const at = table.entries[index];
  return Array.from(rom.subarray(at + 1, at + 1 + rom[at]));
}

/**
 * Entry `index` of a table as one line of text, or null when there is no such entry. Item names
 * are laid out for the menu's narrow column: $0D breaks the line where a space would be, and $0B
 * where a word is split (checked against the battle messages, which print them on one line).
 * Any other byte outside printable ASCII is left out.
 */
export function readName(rom: Uint8Array, table: NameTable, index: number, joins: { cr: string; vt: string } = NAME_JOINS): string | null {
  const bytes = nameBytes(rom, table, index);
  if (!bytes) return null;
  let s = "";
  for (const c of bytes) s += c === 0x0d ? joins.cr : c === 0x0b ? joins.vt : printable(c) ? String.fromCharCode(c) : "";
  return s;
}

/**
 * Names the companion may show: only for indexes `allow` was given (from the player's own records,
 * by the caller). Anything else, or anything out of range, is null. Never throws.
 */
export class NameBook {
  private readonly rom: Uint8Array | null;
  private readonly tables: NameTables | null;
  private readonly allowed = new Map<NameKind, Set<number>>();

  constructor(rom: Uint8Array | null, tables: NameTables | null = rom ? findNameTables(rom) : null) {
    this.rom = rom;
    this.tables = tables;
    for (const k of NAME_KINDS) this.allowed.set(k, new Set());
  }

  allow(kind: NameKind, index: number): void {
    if (Number.isInteger(index) && index >= 0 && index < 256) this.allowed.get(kind)!.add(index);
  }

  isAllowed(kind: NameKind, index: number): boolean {
    return this.allowed.get(kind)!.has(index);
  }

  name(kind: NameKind, index: number): string | null {
    if (!this.rom || !this.tables || !this.isAllowed(kind, index)) return null;
    return readName(this.rom, this.tables[kind], index);
  }

  /** Every allowed name, by kind and index: what the companion's pages are sent. */
  all(): Record<NameKind, Record<number, string>> {
    const out = {} as Record<NameKind, Record<number, string>>;
    for (const k of NAME_KINDS) {
      out[k] = {};
      for (const i of this.allowed.get(k)!) {
        const n = this.name(k, i);
        if (n !== null) out[k][i] = n;
      }
    }
    return out;
  }

  /** How many names of each kind are allowed (for logs and tests: counts, never names). */
  counts(): Record<NameKind, number> {
    const out = {} as Record<NameKind, number>;
    for (const k of NAME_KINDS) out[k] = this.allowed.get(k)!.size;
    return out;
  }
}
