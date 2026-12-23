import { test } from "node:test";
import assert from "node:assert/strict";
import { divsCycles, divuCycles, M68k } from "../src/m68k.ts";
import type { Bus } from "../src/m68k.ts";
import { readsBeforeWrite } from "../src/timing.ts";

// A flat 1 MB memory. Addresses wrap, so $FF8000 lands at $F8000.
class FlatBus implements Bus {
  mem = new Uint8Array(0x100000);
  read8(a: number): number {
    return this.mem[a & 0xfffff];
  }
  read16(a: number): number {
    return (this.mem[a & 0xfffff] << 8) | this.mem[(a + 1) & 0xfffff];
  }
  write8(a: number, v: number): void {
    this.mem[a & 0xfffff] = v;
  }
  write16(a: number, v: number): void {
    this.mem[a & 0xfffff] = v >> 8;
    this.mem[(a + 1) & 0xfffff] = v & 0xff;
  }
  read32(a: number): number {
    return ((this.read16(a) << 16) | this.read16(a + 2)) >>> 0;
  }
  write32(a: number, v: number): void {
    this.write16(a, (v >>> 16) & 0xffff);
    this.write16(a + 2, v & 0xffff);
  }
}

const CODE = 0x1000;
const STACK = 0x8000;

/** Puts `words` at $1000, points every vector at $2000 + 4*vector, and resets. */
function setup(words: number[]): { cpu: M68k; bus: FlatBus } {
  const bus = new FlatBus();
  for (let v = 2; v < 64; v++) bus.write32(v * 4, 0x2000 + v * 4);
  bus.write32(0, STACK);
  bus.write32(4, CODE);
  words.forEach((w, i) => {
    bus.write16(CODE + i * 2, w);
  });
  const cpu = new M68k(bus);
  cpu.reset();
  return { cpu, bus };
}

function steps(cpu: M68k, count: number): void {
  for (let i = 0; i < count; i++) cpu.step();
}

/** Runs one instruction with the given data registers and returns the CPU. */
function one(words: number[], d: number[] = [], prepare?: (cpu: M68k, bus: FlatBus) => void): { cpu: M68k; bus: FlatBus } {
  const m = setup(words);
  d.forEach((v, i) => {
    m.cpu.r[i] = v;
  });
  if (prepare) prepare(m.cpu, m.bus);
  m.cpu.step();
  return m;
}

const flags = (cpu: M68k) => `${cpu.x ? "X" : "-"}${cpu.n ? "N" : "-"}${cpu.z ? "Z" : "-"}${cpu.v ? "V" : "-"}${cpu.c ? "C" : "-"}`;
const u32 = (v: number) => v >>> 0;

test("reset loads the stack pointer and program counter from the vector table", () => {
  const { cpu } = setup([0x4e71]);
  assert.equal(cpu.r[15], STACK);
  assert.equal(cpu.pc, CODE);
  assert.equal(cpu.getSR(), 0x2700);
});

test("ADD sets carry, overflow, zero and negative, and leaves upper register bytes alone", () => {
  let m = one([0xd001], [0x1234567f, 0x01]); // add.b d1,d0
  assert.equal(u32(m.cpu.r[0]), 0x12345680);
  assert.equal(flags(m.cpu), "-N-V-");
  m = one([0xd001], [0xff, 0x01]);
  assert.equal(u32(m.cpu.r[0]), 0x00);
  assert.equal(flags(m.cpu), "X-Z-C");
  m = one([0xd041], [0x7fff, 0x7fff]); // add.w
  assert.equal(m.cpu.r[0], 0xfffe);
  assert.equal(flags(m.cpu), "-N-V-");
  m = one([0xd081], [0x80000000, 0x80000000]); // add.l
  assert.equal(m.cpu.r[0], 0);
  assert.equal(flags(m.cpu), "X-ZVC");
});

test("SUB and CMP set borrow and overflow; CMP leaves X and the register alone", () => {
  let m = one([0x9041], [0x0000, 0x0001]); // sub.w d1,d0
  assert.equal(m.cpu.r[0], 0xffff);
  assert.equal(flags(m.cpu), "XN--C");
  m = one([0x9041], [0x8000, 0x0001]);
  assert.equal(m.cpu.r[0], 0x7fff);
  assert.equal(flags(m.cpu), "---V-");
  m = one([0xb041], [0x0005, 0x0005], (cpu) => (cpu.x = 1)); // cmp.w d1,d0
  assert.equal(m.cpu.r[0], 5);
  assert.equal(flags(m.cpu), "X-Z--");
  m = one([0xb081], [0x00000001, 0xffffffff]); // cmp.l d1,d0 : 1 - (-1)
  assert.equal(flags(m.cpu), "----C");
});

test("ADDX and SUBX only clear Z, never set it", () => {
  let m = one([0xd181], [0xffffffff, 0], (cpu) => {
    cpu.x = 1;
    cpu.z = 1;
  }); // addx.l d1,d0
  assert.equal(m.cpu.r[0], 0);
  assert.equal(flags(m.cpu), "X-Z-C");
  m = one([0xd181], [0xffffffff, 0], (cpu) => {
    cpu.x = 1;
    cpu.z = 0;
  });
  assert.equal(flags(m.cpu), "X---C");
  m = one([0x9181], [0, 0], (cpu) => {
    cpu.x = 1;
    cpu.z = 1;
  }); // subx.l d1,d0
  assert.equal(u32(m.cpu.r[0]), 0xffffffff);
  assert.equal(flags(m.cpu), "XN--C");
});

test("immediate arithmetic and logic, including the status register forms", () => {
  let m = one([0x0680, 0x0001, 0x0000], [0xffff0000]); // addi.l #$10000,d0
  assert.equal(m.cpu.r[0], 0);
  assert.equal(flags(m.cpu), "X-Z-C");
  m = one([0x0c40, 0x0010], [0x000f]); // cmpi.w #$10,d0
  assert.equal(flags(m.cpu), "-N--C");
  m = one([0x0200, 0x000f], [0x12345678]); // andi.b #$0f,d0
  assert.equal(m.cpu.r[0], 0x12345608);
  m = one([0x003c, 0x0011]); // ori #$11,ccr
  assert.equal(flags(m.cpu), "X---C");
  m = one([0x027c, 0xf8ff]); // andi #$f8ff,sr
  assert.equal(m.cpu.getSR(), 0x2000);
  m = one([0x46fc, 0x2305]); // move #$2305,sr
  assert.equal(m.cpu.getSR(), 0x2305);
  m = one([0x44fc, 0xff1f]); // move #$1f,ccr
  assert.equal(m.cpu.getSR(), 0x271f);
});

test("ADDQ and SUBQ: data registers set flags, address registers do not and use all 32 bits", () => {
  let m = one([0x5240], [0x1ffff]); // addq.w #1,d0
  assert.equal(m.cpu.r[0], 0x10000);
  assert.equal(flags(m.cpu), "X-Z-C");
  m = one([0x5000], [0x7f]); // addq.b #8,d0
  assert.equal(m.cpu.r[0], 0x87);
  assert.equal(flags(m.cpu), "-N-V-");
  m = one([0x5188], [], (cpu) => {
    cpu.r[8] = 4;
    cpu.z = 1;
  }); // subq.l #8,a0
  assert.equal(m.cpu.r[8], -4);
  assert.equal(flags(m.cpu), "--Z--");
  m = one([0x5348], [], (cpu) => (cpu.r[8] = 0x10000)); // subq.w #1,a0 still affects the whole register
  assert.equal(m.cpu.r[8], 0xffff);
});

test("MOVE sets N and Z, clears V and C, keeps X; MOVEA sign-extends and sets nothing", () => {
  let m = one([0x303c, 0x8000], [0x11110000], (cpu) => {
    cpu.x = 1;
    cpu.c = 1;
    cpu.v = 1;
  }); // move.w #$8000,d0
  assert.equal(u32(m.cpu.r[0]), 0x11118000);
  assert.equal(flags(m.cpu), "XN---");
  m = one([0x307c, 0x8000], [], (cpu) => (cpu.z = 1)); // movea.w #$8000,a0
  assert.equal(u32(m.cpu.r[8]), 0xffff8000);
  assert.equal(flags(m.cpu), "--Z--");
  m = one([0x7080]); // moveq #-128,d0
  assert.equal(u32(m.cpu.r[0]), 0xffffff80);
  assert.equal(flags(m.cpu), "-N---");
});

test("addressing modes reach the right memory", () => {
  // move.w d0,(a0)+ ; move.b d0,-(a1) ; move.w 4(a0),d1 ; move.w -4(a0,d2.w),d3 ; move.w $8000.w,d4
  const { cpu, bus } = setup([0x30c0, 0x1300, 0x3228, 0x0004, 0x3630, 0x20fc, 0x3838, 0x8000]);
  cpu.r[0] = 0xbeef;
  cpu.r[8] = 0x4000;
  cpu.r[9] = 0x5000;
  cpu.r[2] = 0xffff0002; // only the low word is used: +2
  bus.write16(0x4006, 0x1357);
  bus.write16(0xf8000, 0x2468); // $FF8000 through the wrap of the test bus
  steps(cpu, 5);
  assert.equal(bus.read16(0x4000), 0xbeef);
  assert.equal(cpu.r[8], 0x4002);
  assert.equal(bus.read8(0x4fff), 0xef);
  assert.equal(cpu.r[9], 0x4fff);
  assert.equal(cpu.r[1], 0x1357);
  assert.equal(cpu.r[3], 0xbeef); // $4002 - 4 + 2 = $4000
  assert.equal(cpu.r[4], 0x2468);
});

test("indexed addressing honours the long-index bit and PC-relative bases", () => {
  // lea 2(pc,d0.l),a0 ; move.w 6(pc),d1 ; nop ; nop ; dc.w $4321
  const { cpu } = setup([0x41fb, 0x0802, 0x323a, 0x0006, 0x4e71, 0x4e71, 0x4321]);
  cpu.r[0] = 0x10000;
  steps(cpu, 2);
  assert.equal(cpu.r[8], CODE + 2 + 2 + 0x10000);
  assert.equal(cpu.r[1], 0x4321);
});

test("a byte pushed on the stack keeps the stack pointer even", () => {
  const { cpu, bus } = setup([0x1f00, 0x121f]); // move.b d0,-(a7) ; move.b (a7)+,d1
  cpu.r[0] = 0xab;
  cpu.step();
  assert.equal(cpu.r[15], STACK - 2);
  assert.equal(bus.read8(STACK - 2), 0xab);
  cpu.step();
  assert.equal(cpu.r[15], STACK);
  assert.equal(cpu.r[1], 0xab);
});

test("shifts and rotates: carry, extend and overflow", () => {
  let m = one([0xe340], [0x4000]); // asl.w #1,d0
  assert.equal(m.cpu.r[0], 0x8000);
  assert.equal(flags(m.cpu), "-N-V-");
  m = one([0xe240], [0x8001]); // asr.w #1,d0
  assert.equal(m.cpu.r[0], 0xc000);
  assert.equal(flags(m.cpu), "XN--C");
  m = one([0xe248], [0x0001]); // lsr.w #1,d0
  assert.equal(m.cpu.r[0], 0);
  assert.equal(flags(m.cpu), "X-Z-C");
  m = one([0xe350], [0x8000]); // roxl.w #1,d0 with X clear
  assert.equal(m.cpu.r[0], 0);
  assert.equal(flags(m.cpu), "X-Z-C");
  m = one([0xe350], [0x0000], (cpu) => (cpu.x = 1)); // roxl.w #1,d0 with X set
  assert.equal(m.cpu.r[0], 1);
  assert.equal(flags(m.cpu), "-----");
  m = one([0xe358], [0x8000], (cpu) => (cpu.x = 1)); // rol.w #1,d0 leaves X
  assert.equal(m.cpu.r[0], 1);
  assert.equal(flags(m.cpu), "X---C");
  m = one([0xe218], [0x01]); // ror.b #1,d0
  assert.equal(m.cpu.r[0], 0x80);
  assert.equal(flags(m.cpu), "-N--C");
  m = one([0xe3a8], [1, 32]); // lsl.l d1,d0 by 32
  assert.equal(m.cpu.r[0], 0);
  assert.equal(flags(m.cpu), "X-Z-C");
  m = one([0xe3a8], [1, 33]); // by 33: the bit is long gone
  assert.equal(flags(m.cpu), "--Z--");
  m = one([0xe3a8], [0x80000000, 0], (cpu) => (cpu.x = 1)); // count 0: C clear, X kept
  assert.equal(flags(m.cpu), "XN---");
  m = one([0xe2a0], [0x80000000, 40]); // asr.l d1,d0 by 40 fills with the sign
  assert.equal(u32(m.cpu.r[0]), 0xffffffff);
  assert.equal(flags(m.cpu), "XN--C");
});

test("memory shifts move one bit of a word", () => {
  const { cpu, bus } = setup([0xe1d0]); // asl.w (a0)
  cpu.r[8] = 0x4000;
  bus.write16(0x4000, 0xc001);
  cpu.step();
  assert.equal(bus.read16(0x4000), 0x8002);
  assert.equal(flags(cpu), "XN--C");
});

test("MULU and MULS produce 32-bit products", () => {
  let m = one([0xc0c1], [0xffff, 0xffff]); // mulu d1,d0
  assert.equal(u32(m.cpu.r[0]), 0xfffe0001);
  assert.equal(flags(m.cpu), "-N---");
  m = one([0xc1c1], [0xffff, 0xffff]); // muls d1,d0
  assert.equal(m.cpu.r[0], 1);
  m = one([0xc1c1], [0xfffe, 0x0003]);
  assert.equal(m.cpu.r[0], -6);
  assert.equal(flags(m.cpu), "-N---");
});

test("DIVU and DIVS: quotient low, remainder high, overflow leaves the register", () => {
  let m = one([0x80c1], [0x00010005, 2]); // divu d1,d0
  assert.equal(u32(m.cpu.r[0]), 0x00018002);
  assert.equal(flags(m.cpu), "-N---");
  m = one([0x80c1], [0x00020000, 1]);
  assert.equal(m.cpu.r[0], 0x00020000);
  assert.equal(m.cpu.v, 1);
  m = one([0x81c1], [-7, 2]); // divs d1,d0
  assert.equal(u32(m.cpu.r[0]), 0xfffffffd);
  assert.equal(flags(m.cpu), "-N---");
  m = one([0x81c1], [7, 0xfffe]); // 7 / -2 = -3 remainder 1
  assert.equal(u32(m.cpu.r[0]), 0x0001fffd);
});

test("division by zero takes vector 5 and returns to the next instruction", () => {
  const { cpu, bus } = one([0x80c1, 0x4e71], [100, 0]);
  assert.equal(cpu.pc, 0x2000 + 5 * 4);
  assert.equal(bus.read32(cpu.r[15] + 2), CODE + 2);
});

test("decimal arithmetic", () => {
  let m = one([0xc101], [0x28, 0x19], (cpu) => (cpu.z = 1)); // abcd d1,d0
  assert.equal(m.cpu.r[0], 0x47);
  assert.equal(m.cpu.c, 0);
  assert.equal(m.cpu.z, 0);
  m = one([0xc101], [0x99, 0x01], (cpu) => (cpu.z = 1));
  assert.equal(m.cpu.r[0], 0x00);
  assert.equal(flags(m.cpu).replace("V", "-"), "X-Z-C");
  m = one([0x8101], [0x10, 0x01]); // sbcd d1,d0
  assert.equal(m.cpu.r[0], 0x09);
  assert.equal(m.cpu.c, 0);
  m = one([0x8101], [0x00, 0x01]);
  assert.equal(m.cpu.r[0], 0x99);
  assert.equal(m.cpu.c, 1);
  m = one([0x4800], [0x01]); // nbcd d0
  assert.equal(m.cpu.r[0], 0x99);
  assert.equal(m.cpu.c, 1);
});

test("bit operations: 32 bits on a register, 8 on memory", () => {
  let m = one([0x0800, 0x0021], [0x00000002]); // btst #33,d0 tests bit 1
  assert.equal(m.cpu.z, 0);
  m = one([0x08c0, 0x001f], [0]); // bset #31,d0
  assert.equal(u32(m.cpu.r[0]), 0x80000000);
  assert.equal(m.cpu.z, 1);
  m = one([0x0340], [0x0f, 3]); // bchg d1,d0
  assert.equal(m.cpu.r[0], 0x07);
  assert.equal(m.cpu.z, 0);
  m = one([0x0890, 0x000a], [], (cpu, bus) => {
    cpu.r[8] = 0x4000;
    bus.write8(0x4000, 0xff);
  }); // bclr #10,(a0) clears bit 2
  assert.equal(m.bus.read8(0x4000), 0xfb);
});

test("branches, subroutine calls and the DBcc loop", () => {
  // moveq #3,d0 ; loop: addq.w #1,d1 ; dbf d0,loop ; bsr.s sub ; nop ; ... sub: moveq #7,d2 ; rts
  const { cpu } = setup([0x7003, 0x5241, 0x51c8, 0xfffc, 0x6102, 0x4e71, 0x7407, 0x4e75]);
  steps(cpu, 1 + 8);
  assert.equal(cpu.r[1], 4);
  assert.equal(cpu.r[0] & 0xffff, 0xffff);
  steps(cpu, 3); // bsr, moveq, rts
  assert.equal(cpu.r[2], 7);
  assert.equal(cpu.pc, CODE + 10);
  assert.equal(cpu.r[15], STACK);
});

test("conditional branches follow the signed and unsigned conditions", () => {
  const taken = (opcode: number, d0: number, d1: number) => {
    const { cpu } = setup([0xb041, opcode | 0x02, 0x4e71, 0x4e71]); // cmp.w d1,d0 ; bcc.s +2
    cpu.r[0] = d0;
    cpu.r[1] = d1;
    steps(cpu, 2);
    return cpu.pc === CODE + 6;
  };
  assert.equal(taken(0x6200, 2, 1), true); // bhi
  assert.equal(taken(0x6200, 1, 0xffff), false);
  assert.equal(taken(0x6e00, 1, 0xffff), true); // bgt: 1 > -1
  assert.equal(taken(0x6d00, 0x8000, 1), true); // blt: -32768 < 1 (overflow case)
  assert.equal(taken(0x6c00, 5, 5), true); // bge
  assert.equal(taken(0x6300, 5, 5), true); // bls
  assert.equal(taken(0x6500, 1, 2), true); // bcs
  assert.equal(taken(0x6700, 1, 2), false); // beq
});

test("JSR, JMP, LEA, PEA, LINK and UNLK", () => {
  // jsr $1010.w ; ... at $1010: link a6,#-8 ; pea $1234.w ; unlk a6 ; rts
  const words = [0x4eb8, 0x1010];
  while (words.length < 8) words.push(0x4e71);
  words.push(0x4e56, 0xfff8, 0x4878, 0x1234, 0x4e5e, 0x4e75);
  const { cpu, bus } = setup(words);
  cpu.r[14] = 0x11112222;
  cpu.step();
  assert.equal(cpu.pc, 0x1010);
  assert.equal(bus.read32(STACK - 4), CODE + 4);
  cpu.step();
  assert.equal(cpu.r[14], STACK - 8);
  assert.equal(cpu.r[15], STACK - 16);
  cpu.step();
  assert.equal(bus.read32(STACK - 20), 0x1234);
  steps(cpu, 2);
  assert.equal(cpu.r[14], 0x11112222);
  assert.equal(cpu.pc, CODE + 4);
  assert.equal(cpu.r[15], STACK);
});

test("MOVEM saves and restores in the documented order; word loads sign-extend", () => {
  // movem.l d0-d1/a0,-(a7) ; movem.l (a7)+,d2-d3/a1 ; movem.w $4000.w,d4-d5
  const { cpu, bus } = setup([0x48e7, 0xc080, 0x4cdf, 0x020c, 0x4cb8, 0x0030, 0x4000]);
  cpu.r[0] = 0x11111111;
  cpu.r[1] = 0x22222222;
  cpu.r[8] = 0x33333333;
  bus.write16(0x4000, 0x8000);
  bus.write16(0x4002, 0x7fff);
  cpu.step();
  assert.equal(cpu.r[15], STACK - 12);
  assert.equal(bus.read32(STACK - 12), 0x11111111); // lowest address holds D0
  assert.equal(bus.read32(STACK - 4), 0x33333333);
  cpu.step();
  assert.equal(cpu.r[2], 0x11111111);
  assert.equal(cpu.r[3], 0x22222222);
  assert.equal(cpu.r[9], 0x33333333);
  assert.equal(cpu.r[15], STACK);
  cpu.step();
  assert.equal(u32(cpu.r[4]), 0xffff8000);
  assert.equal(cpu.r[5], 0x7fff);
});

test("SWAP, EXT, EXG, NEG, NOT, CLR, TST, Scc", () => {
  let m = one([0x4840], [0x12348000]); // swap d0
  assert.equal(u32(m.cpu.r[0]), 0x80001234);
  assert.equal(flags(m.cpu), "-N---");
  m = one([0x4880], [0x123400ff]); // ext.w d0
  assert.equal(u32(m.cpu.r[0]), 0x1234ffff);
  m = one([0x48c0], [0x00008000]); // ext.l d0
  assert.equal(u32(m.cpu.r[0]), 0xffff8000);
  m = one([0xc188], [5], (cpu) => (cpu.r[8] = 9)); // exg d0,a0
  assert.equal(m.cpu.r[0], 9);
  assert.equal(m.cpu.r[8], 5);
  m = one([0x4440], [0x0001]); // neg.w d0
  assert.equal(m.cpu.r[0], 0xffff);
  assert.equal(flags(m.cpu), "XN--C");
  m = one([0x4440], [0x8000]);
  assert.equal(flags(m.cpu), "XN-VC");
  m = one([0x4600], [0x12345600]); // not.b d0
  assert.equal(m.cpu.r[0], 0x123456ff);
  m = one([0x4280], [0x12345678], (cpu) => (cpu.x = 1)); // clr.l d0
  assert.equal(m.cpu.r[0], 0);
  assert.equal(flags(m.cpu), "X-Z--");
  m = one([0x4a40], [0x8000]); // tst.w d0
  assert.equal(flags(m.cpu), "-N---");
  m = one([0x57c0], [0x1200], (cpu) => (cpu.z = 1)); // seq d0
  assert.equal(m.cpu.r[0], 0x12ff);
  m = one([0x56c0], [0x12ff], (cpu) => (cpu.z = 1)); // sne d0
  assert.equal(m.cpu.r[0], 0x1200);
});

test("CMPM and MOVEP", () => {
  let m = one([0xb308], [], (cpu, bus) => {
    cpu.r[8] = 0x4000;
    cpu.r[9] = 0x5000;
    bus.write8(0x4000, 3);
    bus.write8(0x5000, 3);
  }); // cmpm.b (a0)+,(a1)+
  assert.equal(m.cpu.z, 1);
  assert.equal(m.cpu.r[8], 0x4001);
  assert.equal(m.cpu.r[9], 0x5001);
  m = one([0x0188, 0x0001], [0xabcd], (cpu) => (cpu.r[8] = 0x4000)); // movep.w d0,1(a0)
  assert.equal(m.bus.read8(0x4001), 0xab);
  assert.equal(m.bus.read8(0x4003), 0xcd);
  assert.equal(m.bus.read8(0x4002), 0);
});

test("TAS writes back unless the machine says its bus cannot", () => {
  let m = one([0x4ad0], [], (cpu, bus) => {
    cpu.r[8] = 0x4000;
    bus.write8(0x4000, 0x01);
  }); // tas (a0)
  assert.equal(m.bus.read8(0x4000), 0x81);
  m = one([0x4ad0], [], (cpu, bus) => {
    cpu.r[8] = 0x4000;
    bus.write8(0x4000, 0x01);
    cpu.tasWriteback = false;
  });
  assert.equal(m.bus.read8(0x4000), 0x01);
  assert.equal(flags(m.cpu), "-----");
});

test("TRAP stacks the status register and return address; RTE undoes it", () => {
  const { cpu, bus } = setup([0x4e41, 0x4e71]);
  bus.write16(0x2000 + 33 * 4, 0x4e73); // rte at the trap handler
  cpu.setSR(0x2015);
  cpu.step();
  assert.equal(cpu.pc, 0x2000 + 33 * 4);
  assert.equal(cpu.r[15], STACK - 6);
  assert.equal(bus.read16(STACK - 6), 0x2015);
  assert.equal(bus.read32(STACK - 4), CODE + 2);
  cpu.step();
  assert.equal(cpu.pc, CODE + 2);
  assert.equal(cpu.getSR(), 0x2015);
  assert.equal(cpu.r[15], STACK);
});

test("illegal and unimplemented opcodes take vectors 4, 10 and 11 with the faulting address", () => {
  for (const [opcode, vector] of [
    [0x4afc, 4],
    [0xa000, 10],
    [0xf000, 11],
  ]) {
    const { cpu, bus } = one([opcode]);
    assert.equal(cpu.pc, 0x2000 + vector * 4);
    assert.equal(bus.read32(cpu.r[15] + 2), CODE);
  }
});

test("operations on An, PC-relative or immediate operands they cannot use take vector 4 and write nothing", () => {
  for (const words of [
    [0x4248], // clr.w a0
    [0x4ac8], // tas a0
    [0x4a48], // tst.w a0
    [0x067a, 1, 0], // addi.w #1,(0,pc)
    [0x08fa, 0, 0], // bset #0,(0,pc)
    [0x50fa, 0], // st (0,pc)
    [0x527a, 0], // addq.w #1,(0,pc)
    [0x5208], // addq.b #1,a0
    [0x1008], // move.b a0,d0
    [0xc048], // and.w a0,d0
    [0xd008], // add.b a0,d0
    [0xb008], // cmp.b a0,d0
    [0x817a, 0], // or.w d0,(0,pc)
    [0xe3fa, 0], // lsl.w (0,pc)
  ]) {
    const { cpu, bus } = setup(words);
    const before = bus.mem.slice();
    cpu.r[8] = 0x4000;
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 4 * 4, words[0].toString(16));
    for (let a = 0; a < STACK - 6; a++) assert.equal(bus.mem[a], before[a], `${words[0].toString(16)} wrote $${a.toString(16)}`);
  }
});

test("user mode has its own stack pointer and cannot touch the status register", () => {
  // move a0,usp ; andi #$dfff,sr (drop to user) ; move.l d0,-(a7) ; move #$2700,sr (privilege violation)
  const { cpu, bus } = setup([0x4e60, 0x027c, 0xdfff, 0x2f00, 0x46fc, 0x2700]);
  cpu.r[8] = 0x6000;
  cpu.r[0] = 0x55aa55aa;
  steps(cpu, 3);
  assert.equal(cpu.s, 0);
  assert.equal(cpu.r[15], 0x6000 - 4);
  assert.equal(bus.read32(0x6000 - 4), 0x55aa55aa);
  cpu.step();
  assert.equal(cpu.s, 1);
  assert.equal(cpu.pc, 0x2000 + 8 * 4);
  assert.equal(cpu.r[15], STACK - 6); // back on the supervisor stack
  assert.equal(bus.read32(STACK - 4), CODE + 8); // address of the offending instruction
  assert.equal(cpu.otherSp, 0x6000 - 4);
});

test("interrupts are taken only above the mask, auto-vectored, and raise the mask", () => {
  const { cpu, bus } = setup([0x4e71, 0x4e71, 0x4e71]);
  const acks: number[] = [];
  cpu.onIrqAck = (level) => acks.push(level);
  cpu.irqLevel = 6;
  cpu.step(); // mask is 7 after reset: ignored
  assert.equal(cpu.pc, CODE + 2);
  cpu.setSR(0x2300);
  cpu.irqLevel = 3;
  cpu.step(); // level 3 is not above mask 3
  assert.equal(cpu.pc, CODE + 4);
  cpu.irqLevel = 6;
  bus.write16(0x2000 + 30 * 4, 0x4e71);
  cpu.step();
  assert.deepEqual(acks, [6]);
  assert.equal(cpu.imask, 6);
  assert.equal(cpu.pc, 0x2000 + 30 * 4 + 2); // handler's first instruction has run
  assert.equal(bus.read16(STACK - 6), 0x2300);
  assert.equal(bus.read32(STACK - 4), CODE + 4);
});

test("STOP waits for an interrupt", () => {
  const { cpu, bus } = setup([0x4e72, 0x2000, 0x4e71]); // stop #$2000
  cpu.step();
  assert.equal(cpu.stopped, true);
  cpu.run(cpu.cycles + 1000);
  assert.equal(cpu.pc, CODE + 4);
  assert.equal(cpu.stopped, true);
  bus.write16(0x2000 + 28 * 4, 0x4e71);
  cpu.irqLevel = 4;
  cpu.step();
  assert.equal(cpu.stopped, false);
  assert.equal(cpu.pc, 0x2000 + 28 * 4 + 2);
});

test("an exception through an odd vector takes vector 3, and halts when vector 3 is also odd", () => {
  {
    const { cpu, bus } = setup([0x4afc]);
    bus.write32(4 * 4, 0xffffffff);
    cpu.step();
    assert.equal(cpu.halted, false);
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(bus.read16(cpu.r[15] + 0), 0x001e);
    assert.equal(bus.read32(cpu.r[15] + 2), 0xffffffff);
    assert.equal(bus.read16(cpu.r[15] + 6), 0x4afc);
    assert.equal(bus.read16(cpu.r[15] + 8), 0x2700);
    assert.equal(bus.read32(cpu.r[15] + 10), 4 * 4);
  }
  {
    const { cpu, bus } = setup([0x4afc]);
    bus.write32(4 * 4, 0xffffffff);
    bus.write32(3 * 4, 0xffffffff);
    cpu.step();
    assert.equal(cpu.halted, true);
    assert.match(cpu.haltReason, /double bus fault.*vector 3/i);
  }
});

test("cycle counts match the 68000 manual", () => {
  const cyc = (words: number[], d: number[] = [], prepare?: (cpu: M68k, bus: FlatBus) => void) => {
    const m = setup(words);
    d.forEach((v, i) => {
      m.cpu.r[i] = v;
    });
    m.cpu.r[8] = 0x4000;
    m.cpu.r[9] = 0x5000;
    if (prepare) prepare(m.cpu, m.bus);
    m.cpu.step();
    return m.cpu.cycles;
  };
  assert.equal(cyc([0x4e71]), 4); // nop
  assert.equal(cyc([0x7001]), 4); // moveq
  assert.equal(cyc([0x203c, 0, 0]), 12); // move.l #imm,d0
  assert.equal(cyc([0x3290]), 12); // move.w (a0),(a1)
  assert.equal(cyc([0x2290]), 20); // move.l (a0),(a1)
  assert.equal(cyc([0x3320]), 14); // move.w -(a0),-(a1)
  assert.equal(cyc([0x31c0, 0x8000]), 12); // move.w d0,$8000.w
  assert.equal(cyc([0x33f9, 0, 0x4000, 0, 0x5000]), 28); // move.w $4000.l,$5000.l
  assert.equal(cyc([0xd041]), 4); // add.w d1,d0
  assert.equal(cyc([0xd081]), 8); // add.l d1,d0
  assert.equal(cyc([0xd090]), 14); // add.l (a0),d0
  assert.equal(cyc([0xd150]), 12); // add.w d0,(a0)
  assert.equal(cyc([0xd190]), 20); // add.l d0,(a0)
  assert.equal(cyc([0xd0c0]), 8); // adda.w d0,a0
  assert.equal(cyc([0xd1d0]), 14); // adda.l (a0),a0
  assert.equal(cyc([0x0640, 1]), 8); // addi.w #1,d0
  assert.equal(cyc([0x0680, 0, 1]), 16); // addi.l #1,d0
  assert.equal(cyc([0x0650, 1]), 16); // addi.w #1,(a0)
  assert.equal(cyc([0x0c50, 1]), 12); // cmpi.w #1,(a0)
  assert.equal(cyc([0x5240]), 4); // addq.w #1,d0
  assert.equal(cyc([0x5280]), 8); // addq.l #1,d0
  assert.equal(cyc([0x5250]), 12); // addq.w #1,(a0)
  assert.equal(cyc([0x43e8, 4]), 8); // lea 4(a0),a1
  assert.equal(cyc([0x43f0, 0]), 12); // lea 0(a0,d0.w),a1
  assert.equal(cyc([0x4eb8, 0x1010]), 18); // jsr abs.w
  assert.equal(cyc([0x4ed0]), 8); // jmp (a0)
  assert.equal(cyc([0x4e75]), 16); // rts
  assert.equal(cyc([0x6002]), 10); // bra.s
  assert.equal(cyc([0x6102]), 18); // bsr.s
  assert.equal(
    cyc([0x6702], [], (cpu) => (cpu.z = 1)),
    10,
  ); // beq.s taken
  assert.equal(cyc([0x6702]), 8); // beq.s not taken
  assert.equal(cyc([0x6700, 2]), 12); // beq.w not taken
  assert.equal(cyc([0x51c8, 0xfffe], [5]), 10); // dbf looping
  assert.equal(cyc([0x51c8, 0xfffe], [0]), 14); // dbf expiring
  assert.equal(cyc([0xe188]), 8 + 16); // lsl.l #8,d0
  assert.equal(cyc([0xe348]), 6 + 2); // lsl.w #1,d0
  assert.equal(cyc([0x48e7, 0xc080]), 8 + 24); // movem.l 3 regs,-(a7)
  assert.equal(cyc([0x4cdf, 0x0103]), 12 + 24); // movem.l (a7)+,3 regs
  assert.equal(cyc([0xc0c1], [0, 0x00ff]), 38 + 16); // mulu with eight one bits
  assert.equal(cyc([0x4a50]), 8); // tst.w (a0)
  assert.equal(cyc([0x4250]), 12); // clr.w (a0)
  assert.equal(cyc([0x0810, 0]), 12); // btst #0,(a0)
  assert.equal(cyc([0x08d0, 0]), 16); // bset #0,(a0)
  assert.equal(cyc([0x4e41]), 34); // trap
  // Values that follow the reference emulator where the manual differs or is silent.
  assert.equal(cyc([0x0280, 0, 1]), 16); // andi.l #1,d0
  assert.equal(cyc([0x5248]), 8); // addq.w #1,a0
  assert.equal(cyc([0x08c0, 5]), 10); // bset #5,d0 (bit in the low word)
  assert.equal(cyc([0x08c0, 20]), 12); // bset #20,d0 (bit in the high word)
  assert.equal(cyc([0x0880, 5]), 12); // bclr #5,d0
  assert.equal(cyc([0x0140], [0, 3]), 6); // bchg d0,d0 with bit 0
  assert.equal(cyc([0x46fc, 0x2700]), 16); // move #imm,sr
});

test("divide timing helpers", () => {
  assert.equal(divuCycles(0x00020000, 1), 10); // overflow is detected early
  assert.ok(divuCycles(100, 7) >= 76 && divuCycles(100, 7) <= 140);
  assert.ok(divsCycles(-100, 7) >= 120 && divsCycles(-100, 7) <= 158);
  assert.equal(divsCycles(0x7fffffff, 1), 16);
});

test("CLR, Scc and MOVE from SR read the operand before writing it, in the same time", () => {
  // The 68000 reads first (timing.ts §5, readsBeforeWrite).
  for (const [words, cycles] of [
    [[0x4239, 0x0000, 0x4000], 20], // clr.b $4000.l
    [[0x4250], 12], // clr.w (a0)
    [[0x4290], 20], // clr.l (a0)
    [[0x50d0], 12], // st (a0)
    [[0x51f9, 0x0000, 0x4000], 20], // sf $4000.l
    [[0x40d0], 12], // move sr,(a0)
  ] as [number[], number][]) {
    const { cpu, bus } = setup(words);
    const reads: number[] = [];
    const read8 = bus.read8.bind(bus);
    const read16 = bus.read16.bind(bus);
    bus.read8 = (a) => (reads.push(a), read8(a));
    bus.read16 = (a) => (reads.push(a), read16(a));
    bus.write32(0x4000, 0x12345678);
    cpu.r[8] = 0x4000;
    const before = cpu.cycles;
    cpu.step();
    assert.equal(cpu.cycles - before, cycles, `cycles of ${words[0].toString(16)}`);
    assert.ok(
      reads.some((a) => a >= 0x4000 && a < 0x4004),
      `the operand is read by ${words[0].toString(16)}`,
    );
    assert.ok(readsBeforeWrite(words[0]));
    assert.notEqual(bus.read32(0x4000), 0x12345678);
  }
});

test("address error: MOVE.W and MOVE.L to and from odd addresses take vector 3 without touching memory, while MOVE.B succeeds", () => {
  // Byte write and read at an odd address stay legal.
  {
    const { cpu, bus } = setup([0x1080, 0x1210]); // move.b d0,(a0) ; move.b (a0),d1
    cpu.r[0] = 0x5a;
    cpu.r[8] = 0x4001;
    steps(cpu, 2);
    assert.equal(bus.read8(0x4001), 0x5a);
    assert.equal(cpu.r[1], 0x5a);
    assert.equal(cpu.pc, CODE + 4);
  }
  // Word and long writes to an odd address write neither word and take vector 3.
  for (const [op, name] of [
    [0x3080, "move.w d0,(a0)"],
    [0x2080, "move.l d0,(a0)"],
    [0x4250, "clr.w (a0)"],
  ] as [number, string][]) {
    const { cpu, bus } = setup([op]);
    const writes: number[] = [];
    const origW16 = bus.write16.bind(bus);
    bus.write16 = (a, v) => {
      writes.push(a);
      origW16(a, v);
    };
    for (let i = 0; i < 6; i++) bus.mem[0x4000 + i] = 0xa0 + i;
    cpu.r[0] = 0x12345678;
    cpu.r[8] = 0x4001;
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4, `${name} takes vector 3`);
    assert.deepEqual(
      writes.filter((a) => a >= 0x4000 && a < 0x4006),
      [],
      `${name} writes nothing to odd address`,
    );
    for (let i = 0; i < 6; i++) assert.equal(bus.mem[0x4000 + i], 0xa0 + i, `${name} leaves memory untouched`);
  }
  // Word and long reads from an odd address do not touch the bus and take vector 3.
  for (const [op, name] of [
    [0x3010, "move.w (a0),d0"],
    [0x2010, "move.l (a0),d0"],
  ] as [number, string][]) {
    const { cpu, bus } = setup([op]);
    const reads: number[] = [];
    const origR16 = bus.read16.bind(bus);
    bus.read16 = (a) => {
      reads.push(a);
      return origR16(a);
    };
    cpu.r[0] = 0xdeadbeef | 0;
    cpu.r[8] = 0x4001;
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4, `${name} takes vector 3`);
    assert.deepEqual(
      reads.filter((a) => a >= 0x4000 && a < 0x4006),
      [],
      `${name} reads nothing from odd address`,
    );
    assert.equal(u32(cpu.r[0]), 0xdeadbeef, `${name} leaves D0 untouched`);
  }
});

test("address error: group 0 stack frame fields, supervisor switch, trace off and cycle count", () => {
  // User-mode write fault: move.w d0,(a0) with A0 = $4001, T = 1, S = 0, imask = 3, CCR = $15.
  {
    const { cpu, bus } = setup([0x3080]);
    cpu.otherSp = 0x6000;
    cpu.setSR(0x8315); // T=1, S=0, imask=3, X=1, Z=1, C=1
    cpu.r[0] = 0x1234;
    cpu.r[8] = 0x4001;
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(cpu.s, 1);
    assert.equal(cpu.t, 0);
    assert.equal(cpu.imask, 3);
    assert.equal(cpu.r[15], STACK - 14);
    assert.equal(cpu.otherSp, 0x6000);
    assert.equal(cpu.cycles, 50);
    const sp = cpu.r[15];
    assert.equal(bus.read16(sp + 0), 0x0001); // R/W=0 (write), I/N=0 (instruction), FC=1 (user data)
    assert.equal(bus.read32(sp + 2), 0x00004001); // access address
    assert.equal(bus.read16(sp + 6), 0x3080); // instruction register
    assert.equal(bus.read16(sp + 8), 0x8315); // saved status register
    assert.equal(bus.read32(sp + 10), CODE + 2); // saved PC
  }
  // Supervisor-mode read fault on 2-word instruction: move.l $4001.w,d0.
  {
    const { cpu, bus } = setup([0x2038, 0x4001]);
    cpu.setSR(0xa700); // T=1, S=1, imask=7
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(cpu.s, 1);
    assert.equal(cpu.t, 0);
    assert.equal(cpu.r[15], STACK - 14);
    assert.equal(cpu.cycles, 50);
    const sp = cpu.r[15];
    assert.equal(bus.read16(sp + 0), 0x0015); // R/W=1 (read), I/N=0 (instruction), FC=5 (supervisor data)
    assert.equal(bus.read32(sp + 2), 0x00004001);
    assert.equal(bus.read16(sp + 6), 0x2038);
    assert.equal(bus.read16(sp + 8), 0xa700);
    assert.equal(bus.read32(sp + 10), CODE + 4);
  }
});

test("address error: JMP and branch to an odd PC take vector 3", () => {
  // JMP (a0) to an odd address: R/W=1, I/N=0 (instruction), FC=6 (supervisor program).
  {
    const { cpu, bus } = setup([0x4ed0]);
    cpu.r[8] = 0x3001;
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(cpu.cycles, 50);
    assert.equal(cpu.r[15], STACK - 14);
    const sp = cpu.r[15];
    assert.equal(bus.read16(sp + 0), 0x0016);
    assert.equal(bus.read32(sp + 2), 0x00003001);
    assert.equal(bus.read16(sp + 6), 0x4ed0);
    assert.equal(bus.read32(sp + 10), CODE + 2);
  }
  // Taken branch to odd address faults; untaken branch with odd displacement does not.
  {
    const { cpu, bus } = setup([0x6001]); // bra.s +1
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(bus.read16(cpu.r[15] + 0), 0x0016);
    assert.equal(bus.read32(cpu.r[15] + 2), CODE + 3);
  }
  {
    const { cpu } = setup([0x6701, 0x4e71]); // beq.s +1 (Z=0, not taken)
    cpu.step();
    assert.equal(cpu.pc, CODE + 2);
  }
});

test("address error: RTS and RTE to an odd PC take vector 3", () => {
  const { cpu, bus } = setup([0x4e75]);
  cpu.r[15] = STACK - 4;
  bus.write32(STACK - 4, 0x3003);
  cpu.step();
  assert.equal(cpu.pc, 0x2000 + 3 * 4);
  assert.equal(bus.read16(cpu.r[15] + 0), 0x0016);
  assert.equal(bus.read32(cpu.r[15] + 2), 0x00003003);
  const r = setup([0x4e73]);
  r.cpu.otherSp = 0x6000;
  r.cpu.r[15] = STACK - 6;
  r.bus.write16(STACK - 6, 0x0000);
  r.bus.write32(STACK - 4, 0x3005);
  r.cpu.step();
  assert.equal(r.cpu.pc, 0x2000 + 3 * 4);
  assert.equal(r.cpu.s, 1);
  assert.equal(r.bus.read16(r.cpu.r[15] + 0), 0x0012); // R/W=1, I/N=0, FC=2 (user program)
  assert.equal(r.bus.read32(r.cpu.r[15] + 2), 0x00003005);
  assert.equal(r.bus.read16(r.cpu.r[15] + 8), 0x0000);
});

test("address error: exception pointing to an odd PC takes vector 3 with the manual's I/N bit", () => {
  // Group 1 exception (Illegal, vector 4) pointing to odd PC sets I/N=1 (not instruction).
  {
    const { cpu, bus } = setup([0x4afc]);
    bus.write32(4 * 4, 0x3007);
    cpu.step();
    assert.equal(cpu.halted, false);
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(bus.read16(cpu.r[15] + 0), 0x001e); // R/W=1, I/N=1, FC=6 (supervisor program)
    assert.equal(bus.read32(cpu.r[15] + 2), 0x00003007);
    assert.equal(bus.read32(cpu.r[15] + 10), 4 * 4);
  }
  // Group 2 exception (TRAP #0, vector 32) pointing to odd PC keeps I/N=0 (instruction).
  {
    const { cpu, bus } = setup([0x4e40]);
    bus.write32(32 * 4, 0x3009);
    cpu.step();
    assert.equal(cpu.halted, false);
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(bus.read16(cpu.r[15] + 0), 0x0016); // R/W=1, I/N=0, FC=6 (supervisor program)
    assert.equal(bus.read32(cpu.r[15] + 2), 0x00003009);
    assert.equal(bus.read32(cpu.r[15] + 10), 32 * 4);
  }
});

test("address error: double fault halts the CPU", () => {
  // Odd vector 3 during an address error.
  {
    const { cpu, bus } = setup([0x3080]);
    bus.write32(3 * 4, 0x2001);
    cpu.r[8] = 0x4001;
    cpu.step();
    assert.equal(cpu.halted, true);
    assert.ok(cpu.haltReason.length > 0);
  }
  // Odd supervisor stack pointer during an address error writes nothing and halts.
  {
    const { cpu, bus } = setup([0x3080]);
    const writes: number[] = [];
    const origW16 = bus.write16.bind(bus);
    bus.write16 = (a, v) => {
      writes.push(a);
      origW16(a, v);
    };
    cpu.r[8] = 0x4001;
    cpu.r[15] = STACK + 1;
    cpu.step();
    assert.equal(cpu.halted, true);
    assert.ok(cpu.haltReason.length > 0);
    assert.deepEqual(writes, []);
  }
  // Address error while taking a bus error (vector 2) halts.
  {
    const { cpu, bus } = setup([0x4e71]);
    bus.write32(2 * 4, 0x2001);
    cpu.exception(2, 50);
    assert.equal(cpu.halted, true);
    assert.ok(cpu.haltReason.length > 0);
  }
  // Odd initial PC in reset vector 1 halts.
  {
    const { cpu, bus } = setup([0x4e71]);
    bus.write32(4, 0x1001);
    cpu.reset();
    assert.equal(cpu.halted, true);
    assert.ok(cpu.haltReason.length > 0);
  }
});

test("address error: cycles keep completed work before the fault plus 50", () => {
  // MOVE.W (A0),(A1): even source read (4 cycles) + odd destination write fault (50 cycles) = 54.
  {
    const { cpu, bus } = setup([0x3290]);
    cpu.r[8] = 0x4000;
    cpu.r[9] = 0x5001;
    bus.write16(0x4000, 0x1234);
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(cpu.cycles, 54);
  }
  // ILLEGAL through odd vector 4: 34 (illegal) + 50 (address error) = 84.
  {
    const { cpu, bus } = setup([0x4afc]);
    bus.write32(4 * 4, 0x3007);
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(cpu.cycles, 84);
  }
  // TRAP #0 through odd vector 32: 34 + 50 = 84.
  {
    const { cpu, bus } = setup([0x4e40]);
    bus.write32(32 * 4, 0x3009);
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(cpu.cycles, 84);
  }
  // Interrupt through odd vector 28: 44 + 50 = 94.
  {
    const { cpu, bus } = setup([0x4e71]);
    cpu.imask = 0;
    cpu.irqLevel = 4;
    bus.write32(28 * 4, 0x3005);
    cpu.step();
    assert.equal(cpu.halted, false);
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(bus.read16(cpu.r[15] + 0), 0x001e); // R/W=1, I/N=1, FC=6
    assert.equal(bus.read32(cpu.r[15] + 2), 0x00003005);
    assert.equal(bus.read32(cpu.r[15] + 10), 28 * 4);
    assert.equal(cpu.cycles, 94);
  }
});

test("address error: faulting (An)+, -(An) and MOVEM leave address registers unchanged", () => {
  // MOVE.W (A0)+,D0 with odd A0
  {
    const { cpu } = setup([0x3018]);
    cpu.r[0] = 0x11111111;
    cpu.r[8] = 0x4001;
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(cpu.r[8], 0x4001);
    assert.equal(cpu.r[0], 0x11111111);
  }
  // MOVE.W -(A0),D0 with odd A0
  {
    const { cpu } = setup([0x3020]);
    cpu.r[0] = 0x22222222;
    cpu.r[8] = 0x4003;
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(cpu.r[8], 0x4003);
    assert.equal(cpu.r[0], 0x22222222);
  }
  // MOVE.W D0,-(A1) with odd A1 writes nothing and leaves A1 unchanged
  {
    const { cpu, bus } = setup([0x3300]);
    const writes: number[] = [];
    const origW16 = bus.write16.bind(bus);
    bus.write16 = (a, v) => {
      writes.push(a);
      origW16(a, v);
    };
    cpu.r[9] = 0x5003;
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(cpu.r[9], 0x5003);
    assert.ok(writes.every((a) => a >= STACK - 14 && a < STACK));
  }
  // MOVEM.W (A0)+,D0-D1 with odd A0 loads no register and leaves A0 unchanged
  {
    const { cpu } = setup([0x4c98, 0x0003]);
    cpu.r[0] = 0x11111111;
    cpu.r[1] = 0x22222222;
    cpu.r[8] = 0x4001;
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(cpu.r[8], 0x4001);
    assert.equal(cpu.r[0], 0x11111111);
    assert.equal(cpu.r[1], 0x22222222);
  }
  // MOVEM.W D0-D1,-(A1) with odd A1 writes nothing and leaves A1 unchanged
  {
    const { cpu, bus } = setup([0x48a1, 0xc000]);
    const writes: number[] = [];
    const origW16 = bus.write16.bind(bus);
    bus.write16 = (a, v) => {
      writes.push(a);
      origW16(a, v);
    };
    cpu.r[9] = 0x5005;
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(cpu.r[9], 0x5005);
    assert.ok(writes.every((a) => a >= STACK - 14 && a < STACK));
  }
});

test("address error: JSR, BSR, DBcc and RTR to an odd target", () => {
  // JSR (A0) to odd address pushes no return address before faulting
  {
    const { cpu, bus } = setup([0x4e90]);
    cpu.r[8] = 0x1235;
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(cpu.r[15], STACK - 14);
    assert.equal(bus.read16(cpu.r[15] + 0), 0x0016);
    assert.equal(bus.read32(cpu.r[15] + 2), 0x00001235);
  }
  // BSR.S +5 to odd address pushes no return address before faulting
  {
    const { cpu, bus } = setup([0x6105]);
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(cpu.r[15], STACK - 14);
    assert.equal(bus.read16(cpu.r[15] + 0), 0x0016);
    assert.equal(bus.read32(cpu.r[15] + 2), CODE + 7);
  }
  // DBF D0,+5: taken branch (D0 = 1) faults; not-taken (D0 = 0) falls through
  {
    const { cpu, bus } = setup([0x51c8, 0x0005]);
    cpu.r[0] = 1;
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(bus.read32(cpu.r[15] + 2), CODE + 7);
  }
  {
    const { cpu } = setup([0x51c8, 0x0005]);
    cpu.r[0] = 0;
    cpu.step();
    assert.equal(cpu.pc, CODE + 4);
    assert.equal(cpu.r[15], STACK);
  }
  // RTR popping an odd return PC faults to vector 3
  {
    const { cpu, bus } = setup([0x4e77]);
    cpu.r[15] = STACK - 6;
    bus.write16(STACK - 6, 0x001f);
    bus.write32(STACK - 4, 0x1357);
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(bus.read16(cpu.r[15] + 0), 0x0016);
    assert.equal(bus.read32(cpu.r[15] + 2), 0x00001357);
  }
});

test("address error: odd PC-relative read reports program space function code", () => {
  // MOVE.W 5(PC),D0 in supervisor mode -> FC=6 (Supervisor Program)
  {
    const { cpu, bus } = setup([0x303a, 0x0005]);
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(bus.read16(cpu.r[15] + 0), 0x0016);
    assert.equal(bus.read32(cpu.r[15] + 2), CODE + 7);
  }
  // MOVE.W 5(PC),D0 in user mode -> FC=2 (User Program)
  {
    const { cpu, bus } = setup([0x303a, 0x0005]);
    cpu.otherSp = 0x7000;
    cpu.setSR(0x0000);
    cpu.step();
    assert.equal(cpu.pc, 0x2000 + 3 * 4);
    assert.equal(bus.read16(cpu.r[15] + 0), 0x0012);
    assert.equal(bus.read32(cpu.r[15] + 2), CODE + 7);
  }
});

test("address error: odd SSP during TRAP or interrupt halts and writes nothing", () => {
  // Odd SSP during TRAP #0
  {
    const { cpu, bus } = setup([0x4e40]);
    const writes: number[] = [];
    const origW16 = bus.write16.bind(bus);
    bus.write16 = (a, v) => {
      writes.push(a);
      origW16(a, v);
    };
    cpu.r[15] = STACK + 1;
    cpu.step();
    assert.equal(cpu.halted, true);
    assert.ok(cpu.haltReason.length > 0);
    assert.deepEqual(writes, []);
  }
  // Odd SSP during an interrupt
  {
    const { cpu, bus } = setup([0x4e71]);
    const writes: number[] = [];
    const origW16 = bus.write16.bind(bus);
    bus.write16 = (a, v) => {
      writes.push(a);
      origW16(a, v);
    };
    cpu.imask = 0;
    cpu.irqLevel = 4;
    cpu.r[15] = STACK + 1;
    cpu.step();
    assert.equal(cpu.halted, true);
    assert.ok(cpu.haltReason.length > 0);
    assert.deepEqual(writes, []);
  }
});

test("address error: odd USP in user mode stacks onto even SSP without halting", () => {
  const { cpu, bus } = setup([0x3010]); // MOVE.W (A0),D0
  cpu.otherSp = 0x7001; // odd USP
  cpu.setSR(0x0000); // enter user mode: r[15] = 0x7001, otherSp = STACK
  cpu.r[8] = 0x4001;
  cpu.step();
  assert.equal(cpu.halted, false);
  assert.equal(cpu.s, 1);
  assert.equal(cpu.pc, 0x2000 + 3 * 4);
  assert.equal(cpu.r[15], STACK - 14);
  assert.equal(cpu.otherSp, 0x7001);
  assert.equal(bus.read16(STACK - 14), 0x0011); // R/W=1, I/N=0, FC=1 (user data)
  assert.equal(bus.read32(STACK - 12), 0x00004001);
});

test("address error: a fault inside the vector 3 handler is nested, not a double fault", () => {
  const { cpu, bus } = setup([0x3010]); // MOVE.W (A0),D0
  // Put a faulting MOVE.W D0,(A1) at the vector 3 handler address.
  const handler = 0x2000 + 3 * 4;
  bus.write16(handler, 0x3280);
  cpu.r[8] = 0x4001;
  cpu.r[9] = 0x5003;
  // First step faults on (A0) -> enters vector 3 handler cleanly.
  cpu.step();
  assert.equal(cpu.halted, false);
  assert.equal(cpu.pc, handler);
  assert.equal(cpu.r[15], STACK - 14);
  // Second step executes MOVE.W D0,(A1) inside handler -> takes vector 3 again, no halt.
  cpu.step();
  assert.equal(cpu.halted, false);
  assert.equal(cpu.pc, handler);
  assert.equal(cpu.r[15], STACK - 28);
  assert.equal(bus.read16(STACK - 28), 0x0005); // R/W=0 (write), I/N=0, FC=5 (supervisor data)
  assert.equal(bus.read32(STACK - 26), 0x00005003);
  assert.equal(bus.read32(STACK - 12), 0x00004001); // first frame intact
});
