import { test } from "node:test";
import assert from "node:assert/strict";
import { Z80 } from "../src/z80.ts";
import type { Z80Bus } from "../src/z80.ts";

// A flat 64 KB memory and a record of what went through the ports.
class FlatBus implements Z80Bus {
  mem = new Uint8Array(0x10000);
  portValue = 0xff;
  out: [number, number][] = [];
  read(a: number): number {
    return this.mem[a];
  }
  write(a: number, v: number): void {
    this.mem[a] = v;
  }
  portIn(_port: number): number {
    return this.portValue;
  }
  portOut(port: number, v: number): void {
    this.out.push([port, v]);
  }
}

const C = 0x01;
const N = 0x02;
const PV = 0x04;
const H = 0x10;
const Z = 0x40;
const S = 0x80;
const DOCUMENTED = S | Z | H | PV | N | C;

/** A CPU with `bytes` at address 0 and the stack at $F000, flags all clear, A = 0. */
function setup(bytes: number[], prepare?: (cpu: Z80, bus: FlatBus) => void): { cpu: Z80; bus: FlatBus } {
  const bus = new FlatBus();
  bus.mem.set(bytes, 0);
  const cpu = new Z80(bus);
  cpu.reset();
  cpu.sp = 0xf000;
  cpu.a = 0;
  cpu.f = 0;
  if (prepare) prepare(cpu, bus);
  return { cpu, bus };
}

/** Runs `count` instructions of `bytes` and returns the CPU. */
function run(bytes: number[], count = 1, prepare?: (cpu: Z80, bus: FlatBus) => void): { cpu: Z80; bus: FlatBus } {
  const m = setup(bytes, prepare);
  for (let i = 0; i < count; i++) m.cpu.step();
  return m;
}

const flags = (cpu: Z80) => {
  const f = cpu.f;
  return `${f & S ? "S" : "-"}${f & Z ? "Z" : "-"}${f & H ? "H" : "-"}${f & PV ? "P" : "-"}${f & N ? "N" : "-"}${f & C ? "C" : "-"}`;
};
const signed = (v: number) => (v << 24) >> 24;

test("8-bit and 16-bit loads reach registers and memory", () => {
  // LD B,$12 ; LD C,B ; LD HL,$4000 ; LD (HL),C ; LD A,(HL) ; LD ($4002),A ; LD DE,($4002) ; LD ($4010),HL
  const { cpu, bus } = run([0x06, 0x12, 0x48, 0x21, 0x00, 0x40, 0x71, 0x7e, 0x32, 0x02, 0x40, 0xed, 0x5b, 0x02, 0x40, 0x22, 0x10, 0x40], 8);
  assert.equal(cpu.b, 0x12);
  assert.equal(cpu.c, 0x12);
  assert.equal(cpu.a, 0x12);
  assert.equal(bus.mem[0x4000], 0x12);
  assert.equal(cpu.de, 0x0012);
  assert.equal(bus.mem[0x4010], 0x00);
  assert.equal(bus.mem[0x4011], 0x40);
  assert.equal(cpu.pc, 18);
});

test("LD A,(BC), LD (DE),A, LD SP,HL and LD HL,(nn)", () => {
  const { cpu, bus } = run([0x0a, 0x12, 0x2a, 0x00, 0x50, 0xf9], 4, (c, b) => {
    c.b = 0x30;
    c.c = 0x05;
    c.d = 0x31;
    c.e = 0x00;
    b.mem[0x3005] = 0x77;
    b.mem[0x5000] = 0x34;
    b.mem[0x5001] = 0x12;
  });
  assert.equal(cpu.a, 0x77);
  assert.equal(bus.mem[0x3100], 0x77);
  assert.equal(cpu.hl, 0x1234);
  assert.equal(cpu.sp, 0x1234);
});

test("EX AF,AF', EXX, EX DE,HL and EX (SP),HL swap what they should", () => {
  const { cpu, bus } = run([0x08, 0xd9, 0xeb, 0xe3], 4, (c, b) => {
    c.a = 0x11;
    c.f = 0x22;
    c.a2 = 0x33;
    c.f2 = 0x44;
    c.b = 1;
    c.c = 2;
    c.d = 3;
    c.e = 4;
    c.h = 5;
    c.l = 6;
    c.b2 = 0xa1;
    c.c2 = 0xa2;
    c.d2 = 0xa3;
    c.e2 = 0xa4;
    c.h2 = 0xa5;
    c.l2 = 0xa6;
    b.mem[0xf000] = 0xcd;
    b.mem[0xf001] = 0xab;
  });
  assert.equal(cpu.af, 0x3344);
  assert.equal(cpu.a2, 0x11);
  assert.equal(cpu.bc, 0xa1a2);
  assert.equal(cpu.b2, 1);
  // After EXX: DE = A3A4, HL = A5A6. EX DE,HL swaps them. EX (SP),HL then swaps HL with $ABCD.
  assert.equal(cpu.de, 0xa5a6);
  assert.equal(cpu.hl, 0xabcd);
  assert.equal(bus.mem[0xf000], 0xa4);
  assert.equal(bus.mem[0xf001], 0xa3);
});

test("ADD, ADC, SUB, SBC and CP give the right result and flags for every operand pair", () => {
  // Checked against a plain statement of what each flag means.
  const bus = new FlatBus();
  const cpu = new Z80(bus);
  const ops: [number, boolean, boolean, boolean][] = [
    [0x80, false, false, false], // ADD A,B
    [0x88, false, true, false], // ADC A,B
    [0x90, true, false, false], // SUB B
    [0x98, true, true, false], // SBC A,B
    [0xb8, true, false, true], // CP B
  ];
  for (const [opcode, subtract, useCarry, compare] of ops) {
    bus.mem[0] = opcode;
    for (let carry = 0; carry < 2; carry++) {
      for (let a = 0; a < 256; a++) {
        for (let b = 0; b < 256; b += 1) {
          cpu.pc = 0;
          cpu.a = a;
          cpu.b = b;
          cpu.f = carry;
          cpu.step();
          const cin = useCarry ? carry : 0;
          const wide = subtract ? a - b - cin : a + b + cin;
          const result = wide & 0xff;
          const signedWide = subtract ? signed(a) - signed(b) - cin : signed(a) + signed(b) + cin;
          let expect = 0;
          if (result & 0x80) expect |= S;
          if (result === 0) expect |= Z;
          if (subtract ? (a & 15) - (b & 15) - cin < 0 : (a & 15) + (b & 15) + cin > 15) expect |= H;
          if (signedWide < -128 || signedWide > 127) expect |= PV;
          if (subtract) expect |= N;
          if (wide < 0 || wide > 255) expect |= C;
          if (cpu.a !== (compare ? a : result) || (cpu.f & DOCUMENTED) !== expect) {
            assert.fail(`opcode ${opcode.toString(16)} a=${a} b=${b} carry=${carry}: A=${cpu.a} F=${flags(cpu)}`);
          }
        }
      }
    }
  }
});

test("AND, OR and XOR set parity and clear carry", () => {
  let m = run([0xe6, 0x0f], 1, (c) => {
    c.a = 0x3c;
    c.f = C;
  });
  assert.equal(m.cpu.a, 0x0c);
  assert.equal(flags(m.cpu), "--HP--");
  m = run([0xf6, 0x80], 1, (c) => (c.a = 0x01));
  assert.equal(m.cpu.a, 0x81);
  assert.equal(flags(m.cpu), "S--P--");
  m = run([0xaf], 1, (c) => (c.a = 0x5a)); // XOR A
  assert.equal(m.cpu.a, 0);
  assert.equal(flags(m.cpu), "-Z-P--");
  m = run([0xee, 0x01], 1, (c) => (c.a = 0x00));
  assert.equal(flags(m.cpu), "------"); // one bit set: odd parity
});

test("INC and DEC keep the carry and flag the two overflow cases", () => {
  let m = run([0x3c], 1, (c) => {
    c.a = 0x7f;
    c.f = C;
  });
  assert.equal(m.cpu.a, 0x80);
  assert.equal(flags(m.cpu), "S-HP-C");
  m = run([0x3d], 1, (c) => (c.a = 0x80));
  assert.equal(m.cpu.a, 0x7f);
  assert.equal(flags(m.cpu), "--HPN-");
  m = run([0x05], 1, (c) => (c.b = 1));
  assert.equal(flags(m.cpu), "-Z--N-");
  m = run([0x34], 1, (c, b) => {
    c.h = 0x20;
    b.mem[0x2000] = 0xff;
  });
  assert.equal(m.bus.mem[0x2000], 0);
  assert.equal(flags(m.cpu), "-ZH---");
  // 16-bit INC and DEC change no flags.
  m = run([0x03, 0x1b], 2, (c) => {
    c.b = 0xff;
    c.c = 0xff;
    c.f = 0xd7;
  });
  assert.equal(m.cpu.bc, 0);
  assert.equal(m.cpu.de, 0xffff);
  assert.equal(m.cpu.f, 0xd7);
});

test("DAA turns binary sums and differences of decimal digits back into decimal", () => {
  const bus = new FlatBus();
  const cpu = new Z80(bus);
  const bcd = (n: number) => ((Math.floor(n / 10) % 10) << 4) | (n % 10);
  for (let x = 0; x < 100; x++) {
    for (let y = 0; y < 100; y++) {
      for (let carry = 0; carry < 2; carry++) {
        bus.mem.set([0x88, 0x27], 0); // ADC A,B ; DAA
        cpu.pc = 0;
        cpu.a = bcd(x);
        cpu.b = bcd(y);
        cpu.f = carry;
        cpu.step();
        cpu.step();
        const total = x + y + carry;
        assert.equal(cpu.a, bcd(total % 100), `${x}+${y}+${carry}`);
        assert.equal(cpu.f & C, total > 99 ? 1 : 0, `${x}+${y}+${carry} carry`);
        assert.equal((cpu.f & Z) !== 0, total % 100 === 0);

        bus.mem.set([0x98, 0x27], 0); // SBC A,B ; DAA
        cpu.pc = 0;
        cpu.a = bcd(x);
        cpu.b = bcd(y);
        cpu.f = carry;
        cpu.step();
        cpu.step();
        const diff = x - y - carry;
        assert.equal(cpu.a, bcd((diff + 100) % 100), `${x}-${y}-${carry}`);
        assert.equal(cpu.f & C, diff < 0 ? 1 : 0, `${x}-${y}-${carry} borrow`);
        assert.ok(cpu.f & N);
      }
    }
  }
});

test("16-bit ADD, ADC and SBC", () => {
  // ADD HL,BC: only carry and half-carry change.
  let m = run([0x09], 1, (c) => {
    c.h = 0x8f;
    c.l = 0xff;
    c.b = 0x80;
    c.c = 0x01;
    c.f = Z | S;
  });
  assert.equal(m.cpu.hl, 0x1000);
  assert.equal(flags(m.cpu), "SZH--C");
  // ADC HL,DE with overflow into the sign.
  m = run([0xed, 0x5a], 1, (c) => {
    c.h = 0x7f;
    c.l = 0xff;
    c.d = 0;
    c.e = 0;
    c.f = C;
  });
  assert.equal(m.cpu.hl, 0x8000);
  assert.equal(flags(m.cpu), "S-HP--");
  // SBC HL,BC down to zero, and below it.
  m = run([0xed, 0x42], 1, (c) => {
    c.h = 0x12;
    c.l = 0x34;
    c.b = 0x12;
    c.c = 0x33;
    c.f = C;
  });
  assert.equal(m.cpu.hl, 0);
  assert.equal(flags(m.cpu), "-Z--N-");
  m = run([0xed, 0x42], 1, (c) => {
    c.h = 0;
    c.l = 0;
    c.b = 0;
    c.c = 1;
  });
  assert.equal(m.cpu.hl, 0xffff);
  assert.equal(flags(m.cpu), "S-H-NC");
});

test("NEG, CPL, SCF and CCF", () => {
  let m = run([0xed, 0x44], 1, (c) => (c.a = 1));
  assert.equal(m.cpu.a, 0xff);
  assert.equal(flags(m.cpu), "S-H-NC");
  m = run([0xed, 0x44], 1, (c) => (c.a = 0x80));
  assert.equal(m.cpu.a, 0x80);
  assert.equal(flags(m.cpu), "S--PNC");
  m = run([0x2f], 1, (c) => (c.a = 0x0f));
  assert.equal(m.cpu.a, 0xf0);
  assert.equal(flags(m.cpu), "--H-N-");
  m = run([0x37, 0x3f], 1);
  assert.equal(flags(m.cpu), "-----C");
  m.cpu.step();
  assert.equal(flags(m.cpu), "--H---"); // CCF: the old carry moves to half-carry
});

test("the accumulator rotates leave S, Z and P alone", () => {
  let m = run([0x07], 1, (c) => {
    c.a = 0x81;
    c.f = S | Z | PV;
  });
  assert.equal(m.cpu.a, 0x03);
  assert.equal(flags(m.cpu), "SZ-P-C");
  m = run([0x0f], 1, (c) => (c.a = 0x01));
  assert.equal(m.cpu.a, 0x80);
  assert.equal(flags(m.cpu), "-----C");
  m = run([0x17], 1, (c) => {
    c.a = 0x80;
    c.f = C;
  });
  assert.equal(m.cpu.a, 0x01);
  assert.equal(flags(m.cpu), "-----C");
  m = run([0x1f], 1, (c) => {
    c.a = 0x01;
    c.f = 0;
  });
  assert.equal(m.cpu.a, 0x00);
  assert.equal(flags(m.cpu), "-----C");
});

test("CB page: every shift kind, on a register and on (HL)", () => {
  const cases: [number, number, number, number, string][] = [
    // opcode (on B), value, carry in, result, flags
    [0x00, 0x81, 0, 0x03, "---P-C"], // RLC
    [0x08, 0x01, 0, 0x80, "S----C"], // RRC
    [0x10, 0x80, 1, 0x01, "-----C"], // RL
    [0x18, 0x01, 1, 0x80, "S----C"], // RR
    [0x20, 0xc0, 0, 0x80, "S----C"], // SLA
    [0x28, 0x81, 0, 0xc0, "S--P-C"], // SRA keeps the sign
    [0x30, 0x80, 0, 0x01, "-----C"], // SLL (undocumented) shifts a 1 in
    [0x38, 0x01, 0, 0x00, "-Z-P-C"], // SRL
  ];
  for (const [opcode, value, carry, result, expect] of cases) {
    let m = run([0xcb, opcode], 1, (c) => {
      c.b = value;
      c.f = carry;
    });
    assert.equal(m.cpu.b, result, `opcode CB ${opcode.toString(16)}`);
    assert.equal(flags(m.cpu), expect, `opcode CB ${opcode.toString(16)}`);
    assert.equal(m.cpu.cycles, 8);
    m = run([0xcb, opcode | 6], 1, (c, b) => {
      c.h = 0x30;
      b.mem[0x3000] = value;
      c.f = carry;
    });
    assert.equal(m.bus.mem[0x3000], result);
    assert.equal(m.cpu.cycles, 15);
  }
});

test("BIT, SET and RES", () => {
  let m = run([0xcb, 0x7f], 1, (c) => {
    c.a = 0x80;
    c.f = C;
  }); // BIT 7,A
  assert.equal(flags(m.cpu), "S-H--C");
  m = run([0xcb, 0x47], 1, (c) => (c.a = 0xfe)); // BIT 0,A
  assert.equal(flags(m.cpu), "-ZHP--");
  m = run([0xcb, 0x46], 1, (c, b) => {
    c.h = 0x30;
    b.mem[0x3000] = 1;
  }); // BIT 0,(HL)
  assert.equal(m.cpu.f & Z, 0);
  assert.equal(m.cpu.cycles, 12);
  m = run([0xcb, 0xd8, 0xcb, 0x86], 2, (c, b) => {
    c.h = 0x30;
    b.mem[0x3000] = 0xff;
  }); // SET 3,B ; RES 0,(HL)
  assert.equal(m.cpu.b, 0x08);
  assert.equal(m.bus.mem[0x3000], 0xfe);
});

test("RLD and RRD move decimal digits between A and memory", () => {
  let m = run([0xed, 0x6f], 1, (c, b) => {
    c.a = 0x7a;
    c.h = 0x50;
    b.mem[0x5000] = 0x31;
  });
  assert.equal(m.cpu.a, 0x73);
  assert.equal(m.bus.mem[0x5000], 0x1a);
  assert.equal(m.cpu.cycles, 18);
  m = run([0xed, 0x67], 1, (c, b) => {
    c.a = 0x84;
    c.h = 0x50;
    b.mem[0x5000] = 0x20;
  });
  assert.equal(m.cpu.a, 0x80);
  assert.equal(m.bus.mem[0x5000], 0x42);
  assert.equal(flags(m.cpu), "S-----");
});

test("JP, JR, CALL, RET and RST, taken and not taken, with their times", () => {
  // JP $0010
  let m = run([0xc3, 0x10, 0x00]);
  assert.equal(m.cpu.pc, 0x10);
  assert.equal(m.cpu.cycles, 10);
  // JR NZ,+2 with Z clear, then with Z set
  m = run([0x20, 0x02]);
  assert.equal(m.cpu.pc, 4);
  assert.equal(m.cpu.cycles, 12);
  m = run([0x20, 0x02], 1, (c) => (c.f = Z));
  assert.equal(m.cpu.pc, 2);
  assert.equal(m.cpu.cycles, 7);
  // JR backwards
  m = run([0x00, 0x00, 0x18, 0xfc], 3);
  assert.equal(m.cpu.pc, 0);
  // CALL $0020 ; at $20: RET
  m = run([0xcd, 0x20, 0x00], 1);
  assert.equal(m.cpu.pc, 0x20);
  assert.equal(m.cpu.sp, 0xeffe);
  assert.equal(m.bus.mem[0xeffe], 0x03);
  assert.equal(m.bus.mem[0xefff], 0x00);
  assert.equal(m.cpu.cycles, 17);
  m.bus.mem[0x20] = 0xc9;
  m.cpu.step();
  assert.equal(m.cpu.pc, 3);
  assert.equal(m.cpu.sp, 0xf000);
  assert.equal(m.cpu.cycles, 27);
  // CALL C not taken: 10. RET Z not taken: 5. RET NC taken: 11.
  m = run([0xdc, 0x20, 0x00, 0xc8], 2);
  assert.equal(m.cpu.pc, 4);
  assert.equal(m.cpu.cycles, 15);
  m = run([0xd0], 1, (c, b) => {
    c.sp = 0xeffe;
    b.mem[0xeffe] = 0x34;
    b.mem[0xefff] = 0x12;
  });
  assert.equal(m.cpu.pc, 0x1234);
  assert.equal(m.cpu.cycles, 11);
  // RST $28
  m = run([0xef]);
  assert.equal(m.cpu.pc, 0x28);
  assert.equal(m.cpu.cycles, 11);
  // JP (HL)
  m = run([0xe9], 1, (c) => {
    c.h = 0x12;
    c.l = 0x00;
  });
  assert.equal(m.cpu.pc, 0x1200);
  assert.equal(m.cpu.cycles, 4);
});

test("every condition code tests its own flag", () => {
  // JP cc,$1000 for NZ Z NC C PO PE P M
  const flag = [Z, Z, C, C, PV, PV, S, S];
  for (let cc = 0; cc < 8; cc++) {
    const wantSet = (cc & 1) === 1;
    for (const set of [false, true]) {
      const m = run([0xc2 | (cc << 3), 0x00, 0x10], 1, (c) => (c.f = set ? flag[cc] : 0));
      assert.equal(m.cpu.pc, set === wantSet ? 0x1000 : 3, `condition ${cc}, flag ${set}`);
    }
  }
});

test("DJNZ loops B times: 13 T-states per jump, 8 on the way out", () => {
  // LD B,5 ; loop: INC A ; DJNZ loop
  const m = run([0x06, 0x05, 0x3c, 0x10, 0xfd], 1 + 5 * 2);
  assert.equal(m.cpu.a, 5);
  assert.equal(m.cpu.b, 0);
  assert.equal(m.cpu.pc, 5);
  assert.equal(m.cpu.cycles, 7 + 5 * 4 + 4 * 13 + 8);
});

test("PUSH and POP, including AF", () => {
  const m = run([0xc5, 0xf1, 0xf5, 0xe1], 4, (c) => {
    c.b = 0x12;
    c.c = 0xd7;
  });
  assert.equal(m.cpu.af, 0x12d7);
  assert.equal(m.cpu.hl, 0x12d7);
  assert.equal(m.cpu.sp, 0xf000);
  assert.equal(m.cpu.cycles, 11 + 10 + 11 + 10);
});

test("LDIR copies a block and takes 21 T-states per byte but 16 for the last", () => {
  const m = setup([0xed, 0xb0], (c, b) => {
    c.h = 0x40;
    c.l = 0x00;
    c.d = 0x50;
    c.e = 0x00;
    c.b = 0;
    c.c = 5;
    for (let i = 0; i < 5; i++) b.mem[0x4000 + i] = 0x10 + i;
    c.f = S | Z | C;
  });
  let steps = 0;
  while (m.cpu.pc !== 2) {
    assert.ok(steps < 5, `LDIR did not reach PC 2 after five steps (PC ${m.cpu.pc})`);
    m.cpu.step();
    steps++;
  }
  assert.equal(steps, 5);
  assert.deepEqual([...m.bus.mem.slice(0x5000, 0x5005)], [0x10, 0x11, 0x12, 0x13, 0x14]);
  assert.equal(m.cpu.hl, 0x4005);
  assert.equal(m.cpu.de, 0x5005);
  assert.equal(m.cpu.bc, 0);
  assert.equal(m.cpu.cycles, 4 * 21 + 16);
  assert.equal(flags(m.cpu), "SZ---C"); // P/V clear at the end, S Z C untouched
});

test("LDI, LDD and LDDR", () => {
  let m = run([0xed, 0xa0], 1, (c, b) => {
    c.h = 0x40;
    c.d = 0x50;
    c.c = 2;
    b.mem[0x4000] = 0x99;
  });
  assert.equal(m.bus.mem[0x5000], 0x99);
  assert.equal(m.cpu.bc, 1);
  assert.equal(flags(m.cpu), "---P--"); // P/V: more to go
  assert.equal(m.cpu.cycles, 16);
  m = run([0xed, 0xa8], 1, (c, b) => {
    c.h = 0x40;
    c.l = 0x05;
    c.d = 0x50;
    c.e = 0x05;
    c.c = 1;
    b.mem[0x4005] = 0x77;
  });
  assert.equal(m.cpu.hl, 0x4004);
  assert.equal(m.cpu.de, 0x5004);
  assert.equal(flags(m.cpu), "------");
  m = run([0xed, 0xb8], 3, (c, b) => {
    c.h = 0x40;
    c.l = 0x02;
    c.d = 0x40;
    c.e = 0x03;
    c.c = 3;
    b.mem.set([1, 2, 3], 0x4000);
  });
  assert.deepEqual([...m.bus.mem.slice(0x4000, 0x4004)], [1, 1, 2, 3]); // an overlapping move upwards
});

test("CPIR stops at a match or when the count runs out", () => {
  let m = run([0xed, 0xb1], 3, (c, b) => {
    c.a = 7;
    c.h = 0x40;
    c.c = 4;
    b.mem.set([5, 6, 7, 8], 0x4000);
  });
  assert.equal(m.cpu.pc, 2); // finished after three compares
  assert.equal(m.cpu.hl, 0x4003);
  assert.equal(m.cpu.bc, 1);
  assert.equal(flags(m.cpu), "-Z-PN-"); // found, and the count is not yet zero
  assert.equal(m.cpu.cycles, 21 + 21 + 16);
  m = run([0xed, 0xb1], 4, (c, b) => {
    c.a = 9;
    c.h = 0x40;
    c.c = 4;
    b.mem.set([5, 6, 7, 8], 0x4000);
  });
  assert.equal(m.cpu.bc, 0);
  assert.equal(m.cpu.f & Z, 0);
  assert.equal(m.cpu.f & PV, 0);
  assert.ok(m.cpu.f & N);
});

test("ports: IN, OUT, OUT (C),r, IN r,(C) and OTIR", () => {
  let m = run([0xd3, 0x44, 0xdb, 0x55], 2, (c, b) => {
    c.a = 0x12;
    b.portValue = 0x80;
  });
  assert.deepEqual(m.bus.out, [[0x1244, 0x12]]);
  assert.equal(m.cpu.a, 0x80);
  assert.equal(m.cpu.cycles, 22);
  m = run([0xed, 0x40, 0xed, 0x59], 2, (c, b) => {
    c.b = 0x10;
    c.c = 0x20;
    c.e = 0x99;
    b.portValue = 0x00;
  });
  assert.equal(m.cpu.b, 0);
  assert.equal(flags(m.cpu), "-Z-P--");
  assert.deepEqual(m.bus.out, [[0x0020, 0x99]]);
  m = run([0xed, 0xb3], 3, (c, b) => {
    c.b = 3;
    c.c = 0x7f;
    c.h = 0x40;
    b.mem.set([1, 2, 3], 0x4000);
  });
  assert.deepEqual(
    m.bus.out.map((o) => o[1]),
    [1, 2, 3],
  );
  assert.equal(m.cpu.b, 0);
  assert.ok(m.cpu.f & Z);
  assert.equal(m.cpu.cycles, 21 + 21 + 16);
});

test("IX and IY: loads, indexed memory with both signs of displacement, arithmetic", () => {
  // LD IX,$4010 ; LD (IX+2),$5A ; LD B,(IX+2) ; LD IY,$4010 ; LD (IY-1),B ; ADD A,(IY-1) ; INC (IX+2) ; LD H,(IX+2)
  const code = [
    0xdd, 0x21, 0x10, 0x40, 0xdd, 0x36, 0x02, 0x5a, 0xdd, 0x46, 0x02, 0xfd, 0x21, 0x10, 0x40, 0xfd, 0x70, 0xff, 0xfd, 0x86, 0xff, 0xdd,
    0x34, 0x02, 0xdd, 0x66, 0x02,
  ];
  const m = run(code, 8);
  assert.equal(m.cpu.ix, 0x4010);
  assert.equal(m.cpu.iy, 0x4010);
  assert.equal(m.bus.mem[0x4012], 0x5b);
  assert.equal(m.cpu.b, 0x5a);
  assert.equal(m.bus.mem[0x400f], 0x5a);
  assert.equal(m.cpu.a, 0x5a);
  assert.equal(m.cpu.h, 0x5b); // the real H, not IX's high half
  assert.equal(m.cpu.cycles, 14 + 19 + 19 + 14 + 19 + 19 + 23 + 19);
});

test("IX and IY: 16-bit arithmetic, stack, jumps", () => {
  // LD IX,$1000 ; ADD IX,BC ; PUSH IX ; POP IY ; INC IY ; LD SP,IY ; JP (IX)
  const m = run([0xdd, 0x21, 0x00, 0x10, 0xdd, 0x09, 0xdd, 0xe5, 0xfd, 0xe1, 0xfd, 0x23, 0xfd, 0xf9, 0xdd, 0xe9], 7, (c) => {
    c.b = 0x02;
    c.c = 0x34;
    c.h = 0x77;
  });
  assert.equal(m.cpu.ix, 0x1234);
  assert.equal(m.cpu.iy, 0x1235);
  assert.equal(m.cpu.sp, 0x1235);
  assert.equal(m.cpu.pc, 0x1234);
  assert.equal(m.cpu.h, 0x77); // HL untouched throughout
  assert.equal(m.cpu.cycles, 14 + 15 + 15 + 14 + 10 + 10 + 8);
  // LD (nn),IX ; LD IY,(nn) ; EX (SP),IY
  const n = run([0xdd, 0x22, 0x00, 0x60, 0xfd, 0x2a, 0x00, 0x60, 0xfd, 0xe3], 3, (c, b) => {
    c.ix = 0xbeef;
    b.mem[0xf000] = 0x11;
    b.mem[0xf001] = 0x22;
  });
  assert.equal(n.bus.mem[0x6000], 0xef);
  assert.equal(n.cpu.iy, 0x2211);
  assert.equal(n.bus.mem[0xf000], 0xef);
  assert.equal(n.bus.mem[0xf001], 0xbe);
  assert.equal(n.cpu.cycles, 20 + 20 + 23);
});

test("DDCB and FDCB: shifts and bits on (IX+d), also copying the result to a register", () => {
  // RLC (IX+1) ; BIT 7,(IX-1) ; SET 0,(IY+0) ; RES 7,(IX-1) -> B (undocumented copy)
  const m = run([0xdd, 0xcb, 0x01, 0x06, 0xdd, 0xcb, 0xff, 0x7e, 0xfd, 0xcb, 0x00, 0xc6, 0xdd, 0xcb, 0xff, 0xb8], 4, (c, b) => {
    c.ix = 0x4000;
    c.iy = 0x4800;
    b.mem[0x4001] = 0x81;
    b.mem[0x3fff] = 0xf0;
  });
  assert.equal(m.bus.mem[0x4001], 0x03);
  assert.equal(m.bus.mem[0x4800], 0x01);
  assert.equal(m.bus.mem[0x3fff], 0x70);
  assert.equal(m.cpu.b, 0x70);
  assert.equal(m.cpu.cycles, 23 + 20 + 23 + 23);
  const bit = run([0xdd, 0xcb, 0xff, 0x7e], 1, (c, b) => {
    c.ix = 0x4000;
    b.mem[0x3fff] = 0x80;
  });
  assert.equal(bit.cpu.f & (Z | S), S);
});

test("undocumented: the halves of IX and IY as 8-bit registers", () => {
  // LD IXH,$12 ; LD IXL,$34 ; LD A,IXH ; ADD A,IXL ; INC IYL ; LD B,IYL ; LD IYH,B
  const m = run([0xdd, 0x26, 0x12, 0xdd, 0x2e, 0x34, 0xdd, 0x7c, 0xdd, 0x85, 0xfd, 0x2c, 0xfd, 0x45, 0xfd, 0x60], 7, (c) => {
    c.iy = 0x00ff;
    c.h = 0x99;
    c.l = 0x88;
  });
  assert.equal(m.cpu.ix, 0x1234);
  assert.equal(m.cpu.a, 0x46);
  assert.equal(m.cpu.iy, 0x0000);
  assert.equal(m.cpu.b, 0);
  assert.equal(m.cpu.hl, 0x9988);
  assert.equal(m.cpu.cycles, 11 + 11 + 8 + 8 + 8 + 8 + 8);
});

test("a DD or FD prefix in front of an unrelated opcode only costs 4 T-states", () => {
  const m = run([0xdd, 0x04, 0xfd, 0xdd, 0x0c], 2);
  assert.equal(m.cpu.b, 1);
  assert.equal(m.cpu.c, 1);
  assert.equal(m.cpu.cycles, 8 + 12);
  assert.equal(m.cpu.pc, 5);
});

test("interrupt acknowledge increments the low seven bits of R once, preserving bit 7", () => {
  for (const r of [0x7f, 0xff]) {
    const { cpu } = run([0x3e, r, 0xed, 0x4f], 2); // LD A,n then LD R,A
    cpu.iff1 = true;
    cpu.irqLine = true;
    cpu.step();
    assert.equal(cpu.interrupts, 1);
    assert.equal(cpu.getR(), r & 0x80);
  }
});

test("mode 1: the interrupt goes to $38, costs 13 T-states and clears both enable flags", () => {
  // IM 1 ; EI ; NOP ; NOP
  const m = run([0xed, 0x56, 0xfb, 0x00, 0x00], 3);
  m.cpu.irqLine = true;
  const cycles = m.cpu.step();
  assert.equal(cycles, 13);
  assert.equal(m.cpu.pc, 0x38);
  assert.equal(m.cpu.iff1, false);
  assert.equal(m.cpu.iff2, false);
  assert.equal(m.bus.mem[0xeffe], 4); // return address: the second NOP
  assert.equal(m.cpu.interrupts, 1);
});

test("an interrupt waits for the instruction after EI, and is ignored after DI", () => {
  // EI ; NOP ; NOP, with the line already up
  const m = setup([0xfb, 0x00, 0x00]);
  m.cpu.im = 1;
  m.cpu.irqLine = true;
  m.cpu.step(); // EI
  assert.equal(m.cpu.pc, 1);
  m.cpu.step(); // the NOP after EI still runs
  assert.equal(m.cpu.pc, 2);
  m.cpu.step(); // now the interrupt
  assert.equal(m.cpu.pc, 0x38);
  // DI ; NOP: nothing happens while the line stays up.
  const d = setup([0xf3, 0x00, 0x00], (c) => {
    c.iff1 = true;
    c.iff2 = true;
    c.im = 1;
  });
  d.cpu.step();
  d.cpu.irqLine = true;
  d.cpu.step();
  d.cpu.step();
  assert.equal(d.cpu.pc, 3);
});

test("mode 2 reads its handler address from the table at I", () => {
  // IM 2 ; EI ; NOP
  const m = run([0xed, 0x5e, 0xfb, 0x00], 3, (c, b) => {
    c.i = 0x40;
    b.mem[0x40ff] = 0x00;
    b.mem[0x4100] = 0x12;
  });
  m.cpu.irqLine = true;
  assert.equal(m.cpu.step(), 19);
  assert.equal(m.cpu.pc, 0x1200);
  // Mode 0 with nothing driving the bus acts as RST $38.
  const z = run([0xed, 0x46, 0xfb, 0x00], 3);
  z.cpu.irqLine = true;
  z.cpu.step();
  assert.equal(z.cpu.pc, 0x38);
});

test("HALT waits, burning 4 T-states at a time, until an interrupt; RETI returns after it", () => {
  // IM 1 ; EI ; HALT ; INC A.   At $38: INC B ; EI ; RETI
  const m = setup([0xed, 0x56, 0xfb, 0x76, 0x3c]);
  m.bus.mem.set([0x04, 0xfb, 0xed, 0x4d], 0x38);
  for (let i = 0; i < 3; i++) m.cpu.step();
  assert.equal(m.cpu.halted, true);
  const before = m.cpu.cycles;
  for (let i = 0; i < 10; i++) m.cpu.step();
  assert.equal(m.cpu.cycles - before, 40);
  assert.equal(m.cpu.halted, true);
  m.cpu.irqLine = true;
  m.cpu.step();
  assert.equal(m.cpu.halted, false);
  assert.equal(m.cpu.pc, 0x38);
  m.cpu.irqLine = false;
  for (let i = 0; i < 4; i++) m.cpu.step(); // INC B, EI, RETI, INC A
  assert.equal(m.cpu.b, 1);
  assert.equal(m.cpu.a, 1);
  assert.equal(m.cpu.pc, 5);
});

test("the non-maskable interrupt goes to $66 and RETN restores the enable flag", () => {
  const m = setup([0x00, 0x00, 0x00], (c) => {
    c.iff1 = true;
    c.iff2 = true;
  });
  m.bus.mem.set([0xed, 0x45], 0x66);
  m.cpu.step();
  m.cpu.nmi();
  assert.equal(m.cpu.step(), 11);
  assert.equal(m.cpu.pc, 0x66);
  assert.equal(m.cpu.iff1, false);
  assert.equal(m.cpu.iff2, true);
  assert.equal(m.cpu.step(), 14);
  assert.equal(m.cpu.pc, 1);
  assert.equal(m.cpu.iff1, true);
});

test("the refresh register counts opcode fetches and LD A,R reads it with IFF2 in P/V", () => {
  // NOP ; NOP ; LD A,R (two fetches itself)
  let m = run([0x00, 0x00, 0xed, 0x5f], 3, (c) => (c.iff2 = true));
  assert.equal(m.cpu.a, 4);
  assert.ok(m.cpu.f & PV);
  // LD R,A keeps bit 7 while the low seven bits count on.
  m = run([0xed, 0x4f, 0x00, 0xed, 0x5f], 3, (c) => (c.a = 0xfe));
  assert.equal(m.cpu.a, 0x81);
  assert.equal(m.cpu.f & PV, 0);
  // LD I,A and LD A,I
  m = run([0xed, 0x47, 0xaf, 0xed, 0x57], 3, (c) => (c.a = 0x80));
  assert.equal(m.cpu.i, 0x80);
  assert.equal(m.cpu.a, 0x80);
  assert.equal(flags(m.cpu), "S-----");
});

test("T-state counts of the main page and the ED page", () => {
  const table: [number[], number][] = [
    [[0x00], 4], // NOP
    [[0x01, 0, 0], 10], // LD BC,nn
    [[0x02], 7], // LD (BC),A
    [[0x03], 6], // INC BC
    [[0x04], 4], // INC B
    [[0x06, 0], 7], // LD B,n
    [[0x08], 4], // EX AF,AF'
    [[0x09], 11], // ADD HL,BC
    [[0x0a], 7], // LD A,(BC)
    [[0x18, 0], 12], // JR
    [[0x22, 0, 0x40], 16], // LD (nn),HL
    [[0x2a, 0, 0x40], 16], // LD HL,(nn)
    [[0x32, 0, 0x40], 13], // LD (nn),A
    [[0x3a, 0, 0x40], 13], // LD A,(nn)
    [[0x34], 11], // INC (HL)
    [[0x36, 0], 10], // LD (HL),n
    [[0x27], 4], // DAA
    [[0x41], 4], // LD B,C
    [[0x46], 7], // LD B,(HL)
    [[0x70], 7], // LD (HL),B
    [[0x76], 4], // HALT
    [[0x80], 4], // ADD A,B
    [[0x86], 7], // ADD A,(HL)
    [[0xc0], 11], // RET NZ (taken: flags are clear)
    [[0xc8], 5], // RET Z (not taken)
    [[0xc1], 10], // POP BC
    [[0xc2, 0, 0], 10], // JP NZ
    [[0xca, 0, 0], 10], // JP Z (not taken, same time)
    [[0xc4, 0, 0], 17], // CALL NZ
    [[0xcc, 0, 0], 10], // CALL Z (not taken)
    [[0xc5], 11], // PUSH BC
    [[0xc6, 0], 7], // ADD A,n
    [[0xc7], 11], // RST 0
    [[0xc9], 10], // RET
    [[0xd9], 4], // EXX
    [[0xe3], 19], // EX (SP),HL
    [[0xeb], 4], // EX DE,HL
    [[0xf3], 4], // DI
    [[0xf9], 6], // LD SP,HL
    [[0xed, 0x43, 0, 0x40], 20], // LD (nn),BC
    [[0xed, 0x4b, 0, 0x40], 20], // LD BC,(nn)
    [[0xed, 0x44], 8], // NEG
    [[0xed, 0x4a], 15], // ADC HL,BC
    [[0xed, 0x56], 8], // IM 1
    [[0xed, 0x47], 9], // LD I,A
    [[0xed, 0xa1], 16], // CPI
    [[0xed, 0x00], 8], // not an instruction: does nothing
    [[0xed, 0x77], 8], // likewise
  ];
  for (const [bytes, expect] of table) {
    const m = run(bytes);
    assert.equal(m.cpu.cycles, expect, `opcode ${bytes.map((b) => b.toString(16)).join(" ")}`);
  }
});

test("a snapshot restores every register, also into a new CPU", () => {
  const code = [0x21, 0x34, 0x12, 0xd9, 0x01, 0x78, 0x56, 0x08, 0x3e, 0x99, 0xdd, 0x21, 0xcd, 0xab, 0xed, 0x5e, 0xfb, 0x3c, 0x3c, 0x3c];
  const m = run(code, 8);
  const state = m.cpu.snapshot();
  const json = JSON.parse(JSON.stringify(state));
  for (let i = 0; i < 3; i++) m.cpu.step();
  const later = JSON.stringify(m.cpu.snapshot());

  const other = new Z80(m.bus);
  other.restore(json);
  assert.equal(JSON.stringify(other.snapshot()), JSON.stringify(state));
  for (let i = 0; i < 3; i++) other.step();
  assert.equal(JSON.stringify(other.snapshot()), later);
  assert.equal(other.ix, 0xabcd);
  assert.equal(other.im, 2);
  assert.equal(other.iff1, true);
});

test("AF and SP are all ones at power-on and after reset", () => {
  const cpu = new Z80(new FlatBus());
  assert.equal(cpu.af, 0xffff);
  assert.equal(cpu.sp, 0xffff);
  cpu.a = cpu.f = cpu.sp = 0;
  cpu.reset();
  assert.equal(cpu.af, 0xffff);
  assert.equal(cpu.sp, 0xffff);
});

test("reset clears the program counter, interrupt enables and mode", () => {
  const m = run([0xed, 0x5e, 0xfb, 0x76], 3);
  assert.equal(m.cpu.halted, true);
  m.cpu.reset();
  assert.equal(m.cpu.pc, 0);
  assert.equal(m.cpu.im, 0);
  assert.equal(m.cpu.iff1, false);
  assert.equal(m.cpu.halted, false);
  assert.equal(m.cpu.i, 0);
});
