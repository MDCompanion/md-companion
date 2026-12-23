// Builds a small test cartridge of our own (no game data) that measures, for hundreds of 68000
// instruction forms, how many times each can run in one video frame and what it leaves in the
// registers and flags. Running the same cartridge in BizHawk and in our runtime and comparing
// the result tables checks our CPU's timing and behaviour against the reference, form by form.
//
//   node packages/machine/src/cli/cputest.ts build      writes local/runtime/cputest.gen and .json
//   node packages/machine/src/cli/cputest.ts compare    runs it here, compares with local/dumps/cputest.ram
//
// To produce the reference table:
//   node tools/dev/bh.ts start --rom local/runtime/cputest.gen
//   node tools/dev/bh.ts run   (snippet: wait(<frames printed by build>) dump("cputest"))
//   node tools/dev/bh.ts stop
//
// How the cartridge works: each test is an endless loop around one instruction, counting in D7.
// The vertical-blank interrupt, once per frame, stores D7, D0, D1, the interrupted status
// register and D2 in a table at the start of RAM, then jumps to the next test.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis } from "../genesis.ts";

const ROOT = resolve(import.meta.dirname, "../../../..");
const OUT = resolve(ROOT, "local/runtime");

interface Test {
  name: string;
  /** Extra set-up words, run once before the loop. */
  setup?: number[];
  /** The loop body. `addr` is the ROM address of its first word. */
  body: (addr: number) => number[];
}

type Ea = { mode: number; reg: number; ext: number[] };
const SRC_MODES = ["dn", "an", "(an)", "(an)+", "-(an)", "d16(an)", "d8(an,xn)", "abs.w", "abs.l", "d16(pc)", "d8(pc,xn)", "#imm"] as const;
const MEM_ALTERABLE = ["(an)", "(an)+", "-(an)", "d16(an)", "d8(an,xn)", "abs.w", "abs.l"];
const CONTROL = ["(an)", "d16(an)", "d8(an,xn)", "abs.w", "abs.l", "d16(pc)", "d8(pc,xn)"];
const SIZES = [1, 2, 4];
const SZ = (size: number) => (size === 1 ? 0 : size === 2 ? 1 : 2);
const SN = (size: number) => (size === 1 ? "b" : size === 2 ? "w" : "l");

/** Operand encoding. Sources use D1/A1, destinations D2/A2. A1 and A2 are reset every loop. */
function ea(mode: string, role: "src" | "dst", size: number): Ea {
  const r = role === "src" ? 1 : 2;
  switch (mode) {
    case "dn":
      return { mode: 0, reg: r, ext: [] };
    case "an":
      return { mode: 1, reg: r, ext: [] };
    case "(an)":
      return { mode: 2, reg: r, ext: [] };
    case "(an)+":
      return { mode: 3, reg: r, ext: [] };
    case "-(an)":
      return { mode: 4, reg: r, ext: [] };
    case "d16(an)":
      return { mode: 5, reg: r, ext: [0x0010] };
    case "d8(an,xn)":
      return { mode: 6, reg: r, ext: [0x5008] };
    case "abs.w":
      return { mode: 7, reg: 0, ext: [role === "src" ? 0x8100 : 0x8180] };
    case "abs.l":
      return { mode: 7, reg: 1, ext: [0x00ff, role === "src" ? 0x8200 : 0x8280] };
    case "d16(pc)":
      return { mode: 7, reg: 2, ext: [0x0000] };
    case "d8(pc,xn)":
      return { mode: 7, reg: 3, ext: [0x5008] };
    case "#imm":
      return { mode: 7, reg: 4, ext: size === 4 ? [0x0001, 0x8003] : [size === 1 ? 0x0083 : 0x8003] };
  }
  throw new Error(mode);
}
const eaBits = (e: Ea) => (e.mode << 3) | e.reg;

function buildTests(): Test[] {
  const tests: Test[] = [];
  const add = (name: string, words: number[], setup?: number[]) => tests.push({ name, setup, body: () => words });

  add("nop", [0x4e71]);

  // MOVE and MOVEA: every source with every destination.
  for (const size of SIZES) {
    const top = size === 1 ? 0x1000 : size === 2 ? 0x3000 : 0x2000;
    for (const s of SRC_MODES) {
      if (size === 1 && s === "an") continue;
      const se = ea(s, "src", size);
      for (const d of ["dn", "an", ...MEM_ALTERABLE]) {
        if (size === 1 && d === "an") continue;
        const de = ea(d, "dst", size);
        add(`move.${SN(size)} ${s},${d}`, [top | (de.reg << 9) | (de.mode << 6) | eaBits(se), ...se.ext, ...de.ext]);
      }
    }
  }

  // ADD, SUB, AND, OR, CMP with a data register destination; ADDA, SUBA, CMPA.
  const arith: [string, number][] = [
    ["add", 0xd000],
    ["sub", 0x9000],
    ["and", 0xc000],
    ["or", 0x8000],
    ["cmp", 0xb000],
  ];
  for (const [name, base] of arith) {
    for (const size of SIZES) {
      for (const s of SRC_MODES) {
        if (s === "an" && (size === 1 || name === "and" || name === "or")) continue;
        const se = ea(s, "src", size);
        add(`${name}.${SN(size)} ${s},d0`, [base | (SZ(size) << 6) | eaBits(se), ...se.ext]);
      }
    }
    if (name === "and" || name === "or") continue;
    for (const size of [2, 4]) {
      for (const s of SRC_MODES) {
        const se = ea(s, "src", size);
        add(`${name}a.${SN(size)} ${s},a0`, [base | ((size === 2 ? 3 : 7) << 6) | eaBits(se), ...se.ext]);
      }
    }
  }
  // ADD, SUB, AND, OR, EOR with a memory destination (EOR also to a register).
  for (const [name, base] of [
    ["add", 0xd000],
    ["sub", 0x9000],
    ["and", 0xc000],
    ["or", 0x8000],
    ["eor", 0xb000],
  ] as [string, number][]) {
    for (const size of SIZES) {
      for (const d of name === "eor" ? ["dn", ...MEM_ALTERABLE] : MEM_ALTERABLE) {
        const de = ea(d, "dst", size);
        add(`${name}.${SN(size)} d0,${d}`, [base | ((4 + SZ(size)) << 6) | eaBits(de), ...de.ext]);
      }
    }
  }
  // Immediate forms.
  for (const [name, base] of [
    ["ori", 0x0000],
    ["andi", 0x0200],
    ["subi", 0x0400],
    ["addi", 0x0600],
    ["eori", 0x0a00],
    ["cmpi", 0x0c00],
  ] as [string, number][]) {
    for (const size of SIZES) {
      const imm = size === 4 ? [0x0001, 0x8003] : [size === 1 ? 0x0083 : 0x8003];
      for (const d of ["dn", ...MEM_ALTERABLE]) {
        const de = ea(d, "dst", size);
        add(`${name}.${SN(size)} #,${d}`, [base | (SZ(size) << 6) | eaBits(de), ...imm, ...de.ext]);
      }
    }
  }
  // ADDQ, SUBQ.
  for (const [name, bit] of [
    ["addq", 0],
    ["subq", 0x100],
  ] as [string, number][]) {
    for (const size of SIZES) {
      for (const d of ["dn", "an", ...MEM_ALTERABLE]) {
        if (d === "an" && size === 1) continue;
        const de = ea(d, "dst", size);
        add(`${name}.${SN(size)} #3,${d}`, [0x5000 | (3 << 9) | bit | (SZ(size) << 6) | eaBits(de), ...de.ext]);
      }
    }
  }
  // One-operand forms.
  for (const [name, base] of [
    ["negx", 0x4000],
    ["clr", 0x4200],
    ["neg", 0x4400],
    ["not", 0x4600],
    ["tst", 0x4a00],
  ] as [string, number][]) {
    for (const size of SIZES) {
      for (const d of ["dn", ...MEM_ALTERABLE]) {
        const de = ea(d, "dst", size);
        add(`${name}.${SN(size)} ${d}`, [base | (SZ(size) << 6) | eaBits(de), ...de.ext]);
      }
    }
  }
  for (const d of ["dn", ...MEM_ALTERABLE]) {
    const de = ea(d, "dst", 1);
    add(`tas ${d}`, [0x4ac0 | eaBits(de), ...de.ext]);
    add(`nbcd ${d}`, [0x4800 | eaBits(de), ...de.ext]);
    add(`st ${d}`, [0x50c0 | eaBits(de), ...de.ext]);
    add(`sf ${d}`, [0x51c0 | eaBits(de), ...de.ext]);
    add(`move sr,${d}`, [0x40c0 | eaBits(ea(d, "dst", 2)), ...ea(d, "dst", 2).ext]);
  }
  // Bit operations, register and immediate bit numbers.
  for (const [name, code] of [
    ["btst", 0],
    ["bchg", 1],
    ["bclr", 2],
    ["bset", 3],
  ] as [string, number][]) {
    for (const d of ["dn", ...MEM_ALTERABLE, ...(name === "btst" ? ["d16(pc)", "d8(pc,xn)"] : [])]) {
      const de = ea(d, "dst", 1);
      add(`${name} d3,${d}`, [0x0100 | (3 << 9) | (code << 6) | eaBits(de), ...de.ext]);
      add(`${name} #,${d}`, [0x0800 | (code << 6) | eaBits(de), 0x0005, ...de.ext]);
      if (d === "dn") add(`${name} #20,${d}`, [0x0800 | (code << 6) | eaBits(de), 0x0014, ...de.ext]);
    }
  }
  // Shifts and rotates.
  const kinds = ["as", "ls", "rox", "ro"];
  for (let type = 0; type < 4; type++) {
    for (const dir of [0, 1]) {
      const nm = `${kinds[type]}${dir ? "l" : "r"}`;
      for (const size of SIZES) {
        for (const count of [1, 3, 8]) {
          add(`${nm}.${SN(size)} #${count},d0`, [0xe000 | ((count & 7) << 9) | (dir << 8) | (SZ(size) << 6) | (type << 3)]);
        }
        add(`${nm}.${SN(size)} d3,d0 (5)`, [0xe020 | (3 << 9) | (dir << 8) | (SZ(size) << 6) | (type << 3)]);
        add(`${nm}.${SN(size)} d6,d0 (0)`, [0xe020 | (6 << 9) | (dir << 8) | (SZ(size) << 6) | (type << 3)]);
        add(`${nm}.${SN(size)} d4,d0 (35)`, [0xe020 | (4 << 9) | (dir << 8) | (SZ(size) << 6) | (type << 3)], [0x7823]);
      }
      for (const d of MEM_ALTERABLE) {
        const de = ea(d, "dst", 2);
        add(`${nm}.w ${d}`, [0xe0c0 | (type << 9) | (dir << 8) | eaBits(de), ...de.ext]);
      }
    }
  }
  // Multiply and divide. Divides reload the dividend every loop because the result replaces it.
  for (const s of SRC_MODES) {
    if (s === "an") continue;
    const se = ea(s, "src", 2);
    add(`mulu ${s},d0`, [0xc0c0 | eaBits(se), ...se.ext]);
    add(`muls ${s},d0`, [0xc1c0 | eaBits(se), ...se.ext]);
  }
  for (const v of [0x0000, 0x0001, 0x5555, 0xaaaa, 0xffff, 0x8000]) {
    add(`mulu #$${v.toString(16)},d0`, [0xc0fc, v]);
    add(`muls #$${v.toString(16)},d0`, [0xc1fc, v]);
  }
  for (const [hi, lo, divisor] of [
    [0x00ff, 0xffff, 0x3039],
    [0x0000, 0x0064, 0x0007],
    [0x7fff, 0xffff, 0x3039],
    [0xffff, 0xff9c, 0x0007],
    [0x0001, 0x0000, 0xfff9],
    [0x0000, 0x0000, 0x0005],
    [0x1234, 0x5678, 0x7fff],
  ]) {
    const load = [0x203c, hi, lo];
    add(`divu #$${divisor.toString(16)} into $${hi.toString(16)}${lo.toString(16).padStart(4, "0")}`, [...load, 0x80fc, divisor]);
    add(`divs #$${divisor.toString(16)} into $${hi.toString(16)}${lo.toString(16).padStart(4, "0")}`, [...load, 0x81fc, divisor]);
  }
  for (const s of ["dn", "(an)", "d16(an)", "abs.l"]) {
    const se = ea(s, "src", 2);
    add(
      `divu ${s},d0`,
      [0x203c, 0x00ff, 0xffff, 0x80c0 | eaBits(se), ...se.ext],
      [0x33fc, 0x3039, 0x00ff, 0x8200, 0x3cbc, 0x3039, 0x3d7c, 0x3039, 0x0010],
    );
  }
  // Address calculation and stack forms.
  for (const c of CONTROL) {
    const ce = ea(c, "src", 4);
    add(`lea ${c},a0`, [0x41c0 | eaBits(ce), ...ce.ext]);
    add(`pea ${c}`, [0x4840 | eaBits(ce), ...ce.ext, 0x588f]);
  }
  // MOVEM with one and three registers.
  for (const size of [2, 4]) {
    const sb = size === 2 ? 0 : 0x40;
    for (const [n, list, rlist] of [
      [1, 0x0001, 0x8000],
      [3, 0x0007, 0xe000],
    ]) {
      for (const d of ["(an)", "-(an)", "d16(an)", "d8(an,xn)", "abs.w", "abs.l"]) {
        const de = ea(d, "dst", size);
        add(`movem.${SN(size)} ${n} regs,${d}`, [0x4880 | sb | eaBits(de), d === "-(an)" ? rlist : list, ...de.ext]);
      }
      for (const s of ["(an)", "(an)+", "d16(an)", "d8(an,xn)", "abs.w", "abs.l", "d16(pc)", "d8(pc,xn)"]) {
        const se = ea(s, "src", size);
        add(`movem.${SN(size)} ${s},${n} regs`, [0x4c80 | sb | eaBits(se), list, ...se.ext]);
      }
    }
  }
  add("moveq", [0x70a5]);
  add("ext.w d0", [0x4880]);
  add("ext.l d0", [0x48c0]);
  add("swap d0", [0x4840]);
  add("exg d0,d1", [0xc141]);
  add("exg a0,a3", [0xc14b]);
  add("exg d0,a0", [0xc188]);
  add("link/unlk a3", [0x4e53, 0xfff8, 0x4e5b]);
  add("move a0,usp ; move usp,a3", [0x4e60, 0x4e6b]);
  add("move #,ccr", [0x44fc, 0x0015]);
  add("move d1,ccr", [0x44c1]);
  add("move (a1),ccr", [0x44d1]);
  add("move #,sr", [0x46fc, 0x2015]);
  add("andi #,ccr", [0x023c, 0x000a]);
  add("ori #,ccr", [0x003c, 0x0011]);
  add("eori #,ccr", [0x0a3c, 0x0005]);
  add("andi #,sr", [0x027c, 0xf8ff]);
  add("ori #,sr", [0x007c, 0x0001]);
  add("abcd d1,d0", [0xc101]);
  add("sbcd d1,d0", [0x8101]);
  add("abcd -(a1),-(a2)", [0xc509]);
  add("sbcd -(a1),-(a2)", [0x8509]);
  for (const size of SIZES) {
    add(`addx.${SN(size)} d1,d0`, [0xd100 | (SZ(size) << 6) | 1]);
    add(`subx.${SN(size)} d1,d0`, [0x9100 | (SZ(size) << 6) | 1]);
    add(`addx.${SN(size)} -(a1),-(a2)`, [0xd508 | (SZ(size) << 6) | 1]);
    add(`subx.${SN(size)} -(a1),-(a2)`, [0x9508 | (SZ(size) << 6) | 1]);
    add(`cmpm.${SN(size)} (a1)+,(a2)+`, [0xb508 | (SZ(size) << 6) | 1]);
  }
  add("movep.w d0,d16(a1)", [0x0189, 0x0010]);
  add("movep.l d0,d16(a1)", [0x01c9, 0x0010]);
  add("movep.w d16(a1),d0", [0x0109, 0x0010]);
  add("movep.l d16(a1),d0", [0x0149, 0x0010]);
  add("chk d1,d0 (in range)", [0x303c, 0x0005, 0x4181]);
  add("trapv (no overflow)", [0x4a46, 0x4e76]);
  // Flow control.
  add("bra.s", [0x6002, 0x4e71]);
  add("bra.w", [0x6000, 0x0004, 0x4e71]);
  add("beq.s taken", [0x4a46, 0x6702, 0x4e71]);
  add("bne.s not taken", [0x4a46, 0x6602, 0x4e71]);
  add("beq.w taken", [0x4a46, 0x6700, 0x0004, 0x4e71]);
  add("bne.w not taken", [0x4a46, 0x6600, 0x0004, 0x4e71]);
  for (let cc = 2; cc < 16; cc++) add(`bcc.s condition ${cc} after cmp`, [0xb240, 0x6000 | (cc << 8) | 0x02, 0x4e71]);
  for (let cc = 0; cc < 16; cc++) add(`scc condition ${cc} d2 after cmp`, [0xb240, 0x50c2 | (cc << 8)]);
  add("bsr.s + rts", [0x6104, 0x6004, 0x4e71, 0x4e75]);
  add("bsr.w + rts", [0x6100, 0x0006, 0x6004, 0x4e71, 0x4e75]);
  add("dbf loop of 4", [0x7003, 0x51c8, 0xfffe]);
  add("dbt (condition true)", [0x50c8, 0x0002]);
  add("dbne exits early", [0x7003, 0xb240, 0x56c8, 0xfffc]);
  add("rte", [0x487a, 0x0006, 0x40e7, 0x4e73]);
  add("rtr", [0x487a, 0x0008, 0x3f3c, 0x001f, 0x4e77]);
  add("trap #0 + rte", [0x4e40]);
  // JSR and JMP through each addressing mode. Layout: [lea target(pc),a0] jsr ; bra.s over ; rts
  const jumps: [string, (target: number, at: number) => number[]][] = [
    ["(an)", () => [0x4e90]],
    ["d16(an)", () => [0x4ea8, 0x0000]],
    ["d8(an,xn)", () => [0x4eb0, 0x60f0]],
    ["abs.l", (t) => [0x4eb9, t >>> 16, t & 0xffff]],
    ["d16(pc)", (t, at) => [0x4eba, (t - (at + 2)) & 0xffff]],
  ];
  for (const [mode, enc] of jumps) {
    for (const isJmp of [false, true]) {
      tests.push({
        name: `${isJmp ? "jmp" : "jsr"} ${mode}`,
        // d6 = 16 for the indexed form (index register D6, displacement -16)
        setup: [0x7c10],
        body: (addr) => {
          const leaLen = 2;
          const callAt = addr + leaLen * 2;
          const callLen = enc(0, callAt).length;
          // words: lea(2) call(callLen) bra.s(1) target(1)
          const target = callAt + callLen * 2 + 2;
          const lea = [0x41fa, (target - (addr + 2)) & 0xffff];
          const call = enc(target, callAt);
          if (isJmp) call[0] |= 0x0040;
          // jsr: target is rts, returning to the bra.s that skips it. jmp: target is a nop.
          return [...lea, ...call, 0x6002, isJmp ? 0x4e71 : 0x4e75];
        },
      });
    }
  }
  // Sweeps that show how the reference core times its memory-refresh pauses.
  for (let n = 0; n < 64; n++) add(`sweep lsl.l d4,d0 (${n})`, [0xe9a8], [0x7800 | n]);
  for (let n = 1; n <= 8; n++) add(`sweep movem.l ${n} regs,(an)`, [0x48d2, (1 << n) - 1]);
  for (let n = 0; n <= 16; n++) add(`sweep mulu #${n} ones,d0`, [0xc0fc, (1 << n) - 1]);
  for (let n = 0; n <= 6; n++) add(`sweep ${n} nops`, new Array(n).fill(0x4e71));
  for (let n = 0; n <= 6; n++) add(`sweep ${n} x move.l (a1),(a2)`, new Array(n).fill(0x2491));
  return tests;
}

const BASE_RAM = 0xffff8800;
const PREAMBLE = [
  0x46fc,
  0x2000, // move #$2000,sr
  0x203c,
  0x1234,
  0x5678, // move.l #,d0
  0x223c,
  0x0000,
  0x3039, // move.l #,d1
  0x243c,
  0x8000,
  0xffff, // move.l #,d2
  0x7605, // moveq #5,d3
  0x283c,
  0x7fff,
  0x0003, // move.l #,d4
  0x7a10, // moveq #16,d5
  0x7c00, // moveq #0,d6
  0x7e00, // moveq #0,d7
  0x204e, // movea.l a6,a0
  0x264e, // movea.l a6,a3
];

function buildRom(tests: Test[]): Uint8Array {
  const rom = new Uint8Array(0x20000);
  const w16 = (a: number, v: number) => {
    rom[a] = (v >> 8) & 0xff;
    rom[a + 1] = v & 0xff;
  };
  const w32 = (a: number, v: number) => {
    w16(a, v >>> 16);
    w16(a + 2, v & 0xffff);
  };
  const text = (a: number, s: string) => {
    for (let i = 0; i < s.length; i++) rom[a + i] = s.charCodeAt(i);
  };
  let pc = 0x200;
  const emit = (words: number[]) => {
    for (const w of words) {
      w16(pc, w & 0xffff);
      pc += 2;
    }
  };
  // Start-up: video chip into mode 5 with the vertical interrupt on, a data pattern in RAM,
  // the reserved registers, then idle until the first interrupt.
  const START = pc;
  emit([0x46fc, 0x2700]);
  emit([0x41f9, 0x00c0, 0x0004, 0x30bc, 0x8004, 0x30bc, 0x8164]);
  emit([0x41f9, 0x00ff, 0x8000, 0x323c, 0x0fff, 0x7000]);
  emit([0x0640, 0x1357, 0x30c0, 0x51c9, 0xfff8]);
  emit([0x2c7c, BASE_RAM >>> 16, BASE_RAM & 0xffff]); // movea.l #,a6
  emit([0x2a7c, 0xffff, 0x0000]); // movea.l #$FFFF0000,a5 : results
  const tablePatch = pc + 2;
  emit([0x287c, 0, 0]); // movea.l #table,a4
  emit([0x7e00, 0x46fc, 0x2000, 0x60fe]);
  const VINT = pc;
  emit([0x2ac7, 0x2ac0, 0x2ac1, 0x3ad7, 0x3ac2, 0x2e7c, 0xffff, 0xff00, 0x205c, 0x4ed0]);
  const TRAP = pc;
  emit([0x4e73]);
  const DONE = pc;
  emit([0x46fc, 0x2700, 0x60fe]);
  const BAD = pc;
  emit([0x46fc, 0x2700, 0x33fc, 0xdead, 0x00ff, 0xfffc, 0x60fe]);

  const entries: number[] = [];
  for (const t of tests) {
    entries.push(pc);
    emit(PREAMBLE);
    if (t.setup) emit(t.setup);
    const loop = pc;
    emit([0x224e, 0x244e]);
    emit(t.body(pc));
    emit([0x5287]);
    const disp = loop - (pc + 2);
    if (disp < -128) throw new Error(`loop too long in ${t.name}`);
    emit([0x6000 | (disp & 0xff)]);
  }
  entries.push(DONE);
  const TABLE = pc;
  for (const e of entries) {
    w32(pc, e);
    pc += 4;
  }
  w32(tablePatch, TABLE);
  if (pc > rom.length) throw new Error("test cartridge too large");

  w32(0, 0xffffff00);
  w32(4, START);
  for (let v = 2; v < 64; v++) w32(v * 4, BAD);
  w32(30 * 4, VINT);
  w32(32 * 4, TRAP);
  text(0x100, "SEGA GENESIS    ");
  text(0x110, "(C)TEST 2026.NOV");
  text(0x120, "CPU TIMING TEST".padEnd(48));
  text(0x150, "CPU TIMING TEST".padEnd(48));
  text(0x180, "GM 00000000-00");
  text(0x190, "J".padEnd(16));
  w32(0x1a0, 0);
  w32(0x1a4, rom.length - 1);
  w32(0x1a8, 0xff0000);
  w32(0x1ac, 0xffffff);
  text(0x1f0, "JUE".padEnd(16));
  return rom;
}

const cmd = process.argv[2];
const tests = buildTests();
const rom = buildRom(tests);
const ENTRY = 16;
// Frame k's interrupt stores the result of the loop that ran during frame k-1. The first two
// table rows are the start-up idle loop; test i lands in row i + 2 at the latest.
const FRAMES = tests.length + 6;

if (cmd === "build") {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(resolve(OUT, "cputest.gen"), rom);
  writeFileSync(resolve(OUT, "cputest.json"), JSON.stringify(tests.map((t) => t.name)));
  console.log(`tests: ${tests.length}   frames to run in BizHawk: ${FRAMES}`);
} else if (cmd === "compare") {
  const argOf = (key: string) => {
    const i = process.argv.indexOf(`--${key}`);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const machine = new Genesis(rom);
  for (let f = 0; f < FRAMES; f++) machine.runFrame();
  const ours = machine.ram;
  const ref = new Uint8Array(readFileSync(resolve(ROOT, "local/dumps/cputest.ram")));
  const r32 = (b: Uint8Array, a: number) => ((b[a] << 24) | (b[a + 1] << 16) | (b[a + 2] << 8) | b[a + 3]) >>> 0;
  const r16 = (b: Uint8Array, a: number) => (b[a] << 8) | b[a + 1];
  // Find which table row holds test 0 on each side (rows before it are the idle loop).
  const rowsOf = (b: Uint8Array) => {
    let rows = 0;
    while (rows < 4000 && (r32(b, rows * ENTRY) || r32(b, rows * ENTRY + 4) || r16(b, rows * ENTRY + 12))) rows++;
    return rows;
  };
  const oursRows = rowsOf(ours);
  const refRows = rowsOf(ref);
  console.log(`tests: ${tests.length}   result rows ours: ${oursRows}   reference: ${refRows}`);
  const skipOurs = oursRows - tests.length;
  const skipRef = refRows - tests.length;
  let sameAll = 0;
  let sameCount = 0;
  let sameValues = 0;
  const lines: string[] = [];
  const verbose = process.argv.includes("--all");
  for (let i = 0; i < tests.length; i++) {
    const a = (i + skipOurs) * ENTRY;
    const b = (i + skipRef) * ENTRY;
    const ca = r32(ours, a);
    const cb = r32(ref, b);
    const va = `${r32(ours, a + 4).toString(16)} ${r32(ours, a + 8).toString(16)} ${r16(ours, a + 14).toString(16)}`;
    const vb = `${r32(ref, b + 4).toString(16)} ${r32(ref, b + 8).toString(16)} ${r16(ref, b + 14).toString(16)}`;
    const sa = r16(ours, a + 12) & 0x1f;
    const sb = r16(ref, b + 12) & 0x1f;
    const countOk = ca === cb;
    const valuesOk = va === vb && sa === sb;
    if (countOk) sameCount++;
    if (valuesOk) sameValues++;
    if (countOk && valuesOk) sameAll++;
    if (!countOk || !valuesOk || verbose) {
      // Loop cycles implied by each count (frame of 128,006 cycles less ~1.5% refresh pauses).
      const cyc = (n: number) => (n ? (126100 / n).toFixed(1) : "-");
      lines.push(
        `${countOk ? "  " : "T "}${valuesOk ? "  " : "V "} ${tests[i].name.padEnd(34)} loops ours ${ca} ref ${cb} (~${cyc(ca)} vs ~${cyc(cb)} cycles)` +
          (valuesOk ? "" : `   d0 d1 d2.w ccr ours ${va} ${sa.toString(16)}  ref ${vb} ${sb.toString(16)}`),
      );
    }
  }
  console.log(`same loop count: ${sameCount} of ${tests.length}   same registers and flags: ${sameValues}   both: ${sameAll}`);
  console.log(lines.slice(0, Number(argOf("list") ?? 400)).join("\n"));
} else {
  console.log("usage: cputest.ts build | compare [--all]");
}
