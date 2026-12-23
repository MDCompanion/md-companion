// A small 68000 disassembler for reading a game's routines: a ROM range to readable text.
// It knows no game. The machine's own m68k.ts executes straight from the opcode's bits and holds
// no table of instructions to reuse, so the decoding here follows the same grouping (the top four
// bits, then the fields) and is checked against words the machine's own tests execute.
//
//   node tools/dev/m68kdis.ts <rom> <start> <end | +bytes> [--rts]
//   node tools/dev/m68kdis.ts <rom> --around <address> [bytes before] [bytes after]
//
// Addresses are hex. `--rts` stops after the first rts, rte or jmp. `--around` starts at the
// nearest instruction after an rts, rte or unconditional jump found before the address (a
// guess: data that looks like an rts will fool it).
//
// From code: `disassemble(read16, start, end)` gives lines; `line(read16, pc)` gives one.

import { readFileSync } from "node:fs";

export type Read16 = (address: number) => number;

export interface Line {
  at: number;
  /** Bytes the instruction takes. */
  size: number;
  text: string;
  /** True for rts, rte, rtr, jmp and bra: what follows is not reached from here. */
  ends: boolean;
}

const SIZE = ["b", "w", "l"];
const CC = ["t", "f", "hi", "ls", "cc", "cs", "ne", "eq", "vc", "vs", "pl", "mi", "ge", "lt", "gt", "le"];

const hex = (v: number, digits = 0): string =>
  "$" + ((digits === 6 ? v & 0xffffff : v) >>> 0).toString(16).toUpperCase().padStart(digits, "0");
const sext8 = (v: number): number => (v << 24) >> 24;
const sext16 = (v: number): number => (v << 16) >> 16;
const signed = (v: number): string => (v < 0 ? "-" + hex(-v) : hex(v));

/** The registers a movem mask names, as "d0-d3/a0/a6". `reversed` is the order used with -(an). */
function registerList(mask: number, reversed: boolean): string {
  const names: string[] = [];
  const on = (i: number): boolean => ((mask >> (reversed ? 15 - i : i)) & 1) === 1;
  for (const [letter, base] of [
    ["d", 0],
    ["a", 8],
  ] as const) {
    for (let i = 0; i < 8; i++) {
      if (!on(base + i)) continue;
      let j = i;
      while (j < 7 && on(base + j + 1)) j++;
      names.push(j > i ? `${letter}${i}-${letter}${j}` : `${letter}${i}`);
      i = j;
    }
  }
  return names.join("/") || "(none)";
}

/** One instruction at `pc`. An unknown word is given as `dc.w`. */
export function line(read16: Read16, pc: number): Line {
  let at = pc + 2;
  const op = read16(pc) & 0xffff;
  const next = (): number => {
    const w = read16(at) & 0xffff;
    at += 2;
    return w;
  };
  const next32 = (): number => ((next() << 16) | next()) >>> 0;
  let ends = false;
  let bad = false;

  /** An operand. `size`: 0 byte, 1 word, 2 long (for an immediate). */
  const ea = (mode: number, reg: number, size: number): string => {
    switch (mode) {
      case 0:
        return `d${reg}`;
      case 1:
        return `a${reg}`;
      case 2:
        return `(a${reg})`;
      case 3:
        return `(a${reg})+`;
      case 4:
        return `-(a${reg})`;
      case 5:
        return `${signed(sext16(next()))}(a${reg})`;
      case 6: {
        const ext = next();
        return `${signed(sext8(ext & 0xff))}(a${reg},${ext & 0x8000 ? "a" : "d"}${(ext >> 12) & 7}.${ext & 0x800 ? "l" : "w"})`;
      }
    }
    switch (reg) {
      case 0:
        return `(${hex((sext16(next()) >>> 0) & 0xffffff, 4)}).w`;
      case 1:
        return `(${hex(next32(), 6)}).l`;
      case 2: {
        const base = at;
        return `${hex(base + sext16(next()), 6)}(pc)`;
      }
      case 3: {
        const base = at;
        const ext = next();
        return `${hex(base + sext8(ext & 0xff), 6)}(pc,${ext & 0x8000 ? "a" : "d"}${(ext >> 12) & 7}.${ext & 0x800 ? "l" : "w"})`;
      }
      case 4:
        if (size === 0) return `#${hex(next() & 0xff, 2)}`;
        if (size === 1) return `#${hex(next(), 4)}`;
        return `#${hex(next32(), 8)}`;
    }
    bad = true;
    return "?";
  };
  const src = (size: number): string => ea((op >> 3) & 7, op & 7, size);
  const mode = (op >> 3) & 7;
  const reg = op & 7;
  const reg9 = (op >> 9) & 7;
  const size2 = (op >> 6) & 3;

  const text = ((): string => {
    switch (op >> 12) {
      case 0x0: {
        if (op & 0x100) {
          if (mode === 1) {
            const d = signed(sext16(next()));
            const s = op & 0x40 ? "l" : "w";
            return op & 0x80 ? `movep.${s} d${reg9},${d}(a${reg})` : `movep.${s} ${d}(a${reg}),d${reg9}`;
          }
          return `${["btst", "bchg", "bclr", "bset"][size2]} d${reg9},${src(0)}`;
        }
        if (reg9 === 4) {
          const bit = next() & 0xff;
          return `${["btst", "bchg", "bclr", "bset"][size2]} #${bit},${src(0)}`;
        }
        const name = ["ori", "andi", "subi", "addi", "", "eori", "cmpi", ""][reg9];
        if (!name || size2 === 3) break;
        if ((op & 0x3f) === 0x3c && (reg9 === 0 || reg9 === 1 || reg9 === 5)) {
          return size2 === 0 ? `${name} #${hex(next() & 0xff, 2)},ccr` : `${name} #${hex(next(), 4)},sr`;
        }
        const imm = ea(7, 4, size2);
        return `${name}.${SIZE[size2]} ${imm},${src(size2)}`;
      }
      case 0x1:
      case 0x2:
      case 0x3: {
        const size = [0, 0, 2, 1][op >> 12];
        const from = src(size);
        const dmode = (op >> 6) & 7;
        const to = ea(dmode, reg9, size);
        return `${dmode === 1 ? "movea" : "move"}.${SIZE[size]} ${from},${to}`;
      }
      case 0x4: {
        if (op === 0x4afc) return "illegal";
        if (op === 0x4e70) return "reset";
        if (op === 0x4e71) return "nop";
        if (op === 0x4e72) return `stop #${hex(next(), 4)}`;
        if (op === 0x4e73 || op === 0x4e75 || op === 0x4e77) {
          ends = true;
          return op === 0x4e73 ? "rte" : op === 0x4e75 ? "rts" : "rtr";
        }
        if (op === 0x4e76) return "trapv";
        if ((op & 0xfff0) === 0x4e40) return `trap #${op & 15}`;
        if ((op & 0xfff8) === 0x4e50) return `link a${reg},#${signed(sext16(next()))}`;
        if ((op & 0xfff8) === 0x4e58) return `unlk a${reg}`;
        if ((op & 0xfff8) === 0x4e60) return `move.l a${reg},usp`;
        if ((op & 0xfff8) === 0x4e68) return `move.l usp,a${reg}`;
        if ((op & 0xffc0) === 0x4e80) return `jsr ${src(2)}`;
        if ((op & 0xffc0) === 0x4ec0) {
          ends = true;
          return `jmp ${src(2)}`;
        }
        if ((op & 0x1c0) === 0x1c0) return `lea ${src(2)},a${reg9}`;
        if ((op & 0x1c0) === 0x180) return `chk.w ${src(1)},d${reg9}`;
        if ((op & 0xffc0) === 0x40c0) return `move.w sr,${src(1)}`;
        if ((op & 0xffc0) === 0x44c0) return `move.w ${src(1)},ccr`;
        if ((op & 0xffc0) === 0x46c0) return `move.w ${src(1)},sr`;
        if ((op & 0xffc0) === 0x4800) return `nbcd ${src(0)}`;
        if ((op & 0xffc0) === 0x4840) return mode === 0 ? `swap d${reg}` : `pea ${src(2)}`;
        if ((op & 0xff80) === 0x4880) {
          const s = op & 0x40 ? "l" : "w";
          if (mode === 0) return `ext.${s} d${reg}`;
          const mask = next();
          return `movem.${s} ${registerList(mask, mode === 4)},${src(2)}`;
        }
        if ((op & 0xff80) === 0x4c80) {
          const mask = next();
          return `movem.${op & 0x40 ? "l" : "w"} ${src(2)},${registerList(mask, false)}`;
        }
        if ((op & 0xffc0) === 0x4ac0) return `tas ${src(0)}`;
        if ((op & 0xff00) === 0x4a00) return `tst.${SIZE[size2]} ${src(size2)}`;
        if (size2 !== 3 && (op & 0xf900) === 0x4000) {
          return `${["negx", "clr", "neg", "not"][(op >> 9) & 3]}.${SIZE[size2]} ${src(size2)}`;
        }
        break;
      }
      case 0x5: {
        if (size2 === 3) {
          const cc = CC[(op >> 8) & 15];
          if (mode === 1) {
            const base = at;
            return `db${cc === "f" ? "ra" : cc} d${reg},${hex(base + sext16(next()), 6)}`;
          }
          return `s${cc} ${src(0)}`;
        }
        return `${op & 0x100 ? "subq" : "addq"}.${SIZE[size2]} #${reg9 || 8},${src(size2)}`;
      }
      case 0x6: {
        const cond = (op >> 8) & 15;
        const name = cond === 0 ? "bra" : cond === 1 ? "bsr" : "b" + CC[cond];
        const base = at;
        const d8 = sext8(op & 0xff);
        if (cond === 0) ends = true;
        if (d8 === 0) return `${name}.w ${hex(base + sext16(next()), 6)}`;
        return `${name}.s ${hex(base + d8, 6)}`;
      }
      case 0x7:
        if (op & 0x100) break;
        return `moveq #${signed(sext8(op & 0xff))},d${reg9}`;
      case 0x8:
      case 0xc: {
        const and = op >> 12 === 0xc;
        if (size2 === 3) return `${and ? "mul" : "div"}${op & 0x100 ? "s" : "u"}.w ${src(1)},d${reg9}`;
        if ((op & 0x1f0) === 0x100) {
          const name = and ? "abcd" : "sbcd";
          return mode === 0 ? `${name} d${reg},d${reg9}` : `${name} -(a${reg}),-(a${reg9})`;
        }
        if (and && (op & 0x1f8) === 0x140) return `exg d${reg9},d${reg}`;
        if (and && (op & 0x1f8) === 0x148) return `exg a${reg9},a${reg}`;
        if (and && (op & 0x1f8) === 0x188) return `exg d${reg9},a${reg}`;
        const name = and ? "and" : "or";
        return op & 0x100 ? `${name}.${SIZE[size2]} d${reg9},${src(size2)}` : `${name}.${SIZE[size2]} ${src(size2)},d${reg9}`;
      }
      case 0x9:
      case 0xd: {
        const name = op >> 12 === 0xd ? "add" : "sub";
        if (size2 === 3) {
          const size = op & 0x100 ? 2 : 1;
          return `${name}a.${SIZE[size]} ${src(size)},a${reg9}`;
        }
        if ((op & 0x130) === 0x100) {
          return mode === 0 ? `${name}x.${SIZE[size2]} d${reg},d${reg9}` : `${name}x.${SIZE[size2]} -(a${reg}),-(a${reg9})`;
        }
        return op & 0x100 ? `${name}.${SIZE[size2]} d${reg9},${src(size2)}` : `${name}.${SIZE[size2]} ${src(size2)},d${reg9}`;
      }
      case 0xb: {
        if (size2 === 3) {
          const size = op & 0x100 ? 2 : 1;
          return `cmpa.${SIZE[size]} ${src(size)},a${reg9}`;
        }
        if (!(op & 0x100)) return `cmp.${SIZE[size2]} ${src(size2)},d${reg9}`;
        if (mode === 1) return `cmpm.${SIZE[size2]} (a${reg})+,(a${reg9})+`;
        return `eor.${SIZE[size2]} d${reg9},${src(size2)}`;
      }
      case 0xe: {
        const names = ["as", "ls", "rox", "ro"];
        const dir = op & 0x100 ? "l" : "r";
        if (size2 === 3) {
          if (op & 0x800) break;
          return `${names[(op >> 9) & 3]}${dir}.w ${src(1)}`;
        }
        const name = names[(op >> 3) & 3];
        const count = op & 0x20 ? `d${reg9}` : `#${reg9 || 8}`;
        return `${name}${dir}.${SIZE[size2]} ${count},d${reg}`;
      }
    }
    bad = true;
    return "";
  })();

  if (bad) return { at: pc, size: 2, text: `dc.w ${hex(op, 4)}`, ends: false };
  return { at: pc, size: at - pc, text, ends };
}

/** The instructions from `start` up to (not including) `end`; with `untilEnd`, it stops after the first rts, rte or jump. */
export function disassemble(read16: Read16, start: number, end: number, untilEnd = false): Line[] {
  const out: Line[] = [];
  for (let pc = start & ~1; pc < end; ) {
    const l = line(read16, pc);
    out.push(l);
    pc += l.size;
    if (untilEnd && l.ends) break;
  }
  return out;
}

/** A line as printed: address, the instruction's words, the text. */
export function format(read16: Read16, l: Line): string {
  const words: string[] = [];
  for (let i = 0; i < l.size; i += 2) words.push((read16(l.at + i) & 0xffff).toString(16).toUpperCase().padStart(4, "0"));
  return `${l.at.toString(16).toUpperCase().padStart(6, "0")}  ${words.join(" ").padEnd(24)}  ${l.text}`;
}

/** A reader of big-endian words from a ROM image (words past its end read $FFFF). */
export function romReader(rom: Uint8Array): Read16 {
  return (a) => (a + 1 < rom.length ? (rom[a] << 8) | rom[a + 1] : 0xffff);
}

/**
 * A guess at where the routine holding `address` starts: the word after the nearest rts, rte or
 * jmp before it (looking back at most `back` bytes) from which decoding arrives exactly at
 * `address`.
 */
export function routineStart(read16: Read16, address: number, back = 0x400): number {
  for (let a = (address & ~1) - 2; a >= Math.max(0, address - back); a -= 2) {
    const w = read16(a);
    if (w !== 0x4e75 && w !== 0x4e73 && (w & 0xffc0) !== 0x4ec0) continue;
    let pc = a + line(read16, a).size;
    const first = pc;
    while (pc < address) pc += line(read16, pc).size;
    if (pc === address) return first;
  }
  return address & ~1;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith("--")));
  const rest = args.filter((a) => !a.startsWith("--"));
  if (rest.length < 2) {
    console.error("usage: m68kdis.ts <rom> <start> <end | +bytes> [--rts]\n       m68kdis.ts <rom> --around <address> [before] [after]");
    process.exit(2);
  }
  const read = romReader(new Uint8Array(readFileSync(rest[0])));
  const num = (s: string): number => parseInt(s.replace(/^[$+]|^0x/, ""), 16);
  let start = num(rest[1]);
  let end: number;
  if (flags.has("--around")) {
    const target = start;
    start = routineStart(read, target, rest[2] ? num(rest[2]) : 0x400);
    end = target + (rest[3] ? num(rest[3]) : 0x80);
  } else end = rest[2] === undefined ? start + 0x40 : rest[2].startsWith("+") ? start + num(rest[2]) : num(rest[2]);
  for (const l of disassemble(read, start, end, flags.has("--rts"))) console.log(format(read, l));
}
