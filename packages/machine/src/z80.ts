// Zilog Z80 simulator. Pure: no Node or browser APIs. All hardware is behind `Z80Bus`.
//
// Scope: every documented instruction (main page and the CB, ED, DD, FD, DDCB and FDCB pages),
// the alternate register set, IX and IY, block moves, compares and port transfers, interrupt
// modes 0, 1 and 2, the non-maskable interrupt, HALT, the one-instruction delay after EI, the
// refresh register, and a T-state count for every instruction. Of the undocumented behaviour:
// the halves of IX and IY as 8-bit registers, SLL, the DDCB/FDCB forms that also copy their
// result to a register, IN (C) / OUT (C),0, the duplicate ED opcodes, and flag bits 3 and 5 for
// most instructions.
//
// Deliberately not modelled: the internal WZ register (so flag bits 3 and 5 after BIT n,(HL)
// and after the port block instructions are approximate), bus timing inside an instruction
// (an instruction is one indivisible step of N T-states), and interrupt mode 0 with anything
// but a restart opcode on the data bus.

export interface Z80Bus {
  /** Addresses and ports are 16 bits. Values are unsigned bytes. */
  read(addr: number): number;
  write(addr: number, value: number): void;
  portIn(port: number): number;
  portOut(port: number, value: number): void;
}

export interface Z80State {
  /** A F B C D E H L, then the alternate set in the same order. */
  regs: number[];
  ix: number;
  iy: number;
  sp: number;
  pc: number;
  i: number;
  r: number;
  iff1: boolean;
  iff2: boolean;
  im: number;
  halted: boolean;
  eiDelay: boolean;
  irqLine: boolean;
  nmiPending: boolean;
  cycles: number;
  instructions: number;
}

const FC = 0x01;
const FN = 0x02;
const FP = 0x04;
const FX = 0x08;
const FH = 0x10;
const FY = 0x20;
const FZ = 0x40;
const FS = 0x80;
const FXY = FX | FY;

/** Sign, zero and bits 3 and 5 of a byte; and the same with parity. */
const SZ = new Uint8Array(256);
const SZP = new Uint8Array(256);
for (let v = 0; v < 256; v++) {
  let bits = 0;
  for (let b = v; b; b >>= 1) bits += b & 1;
  SZ[v] = (v & (FS | FXY)) | (v === 0 ? FZ : 0);
  SZP[v] = SZ[v] | (bits & 1 ? 0 : FP);
}

export class Z80 {
  // AF and SP start with all bits set. Other unspecified registers start at zero here.
  a = 0xff;
  f = 0xff;
  b = 0;
  c = 0;
  d = 0;
  e = 0;
  h = 0;
  l = 0;
  /** The alternate set: A' F' B' C' D' E' H' L'. */
  a2 = 0;
  f2 = 0;
  b2 = 0;
  c2 = 0;
  d2 = 0;
  e2 = 0;
  h2 = 0;
  l2 = 0;
  ix = 0;
  iy = 0;
  sp = 0xffff;
  pc = 0;
  i = 0;
  /** Refresh register: the low 7 bits count instruction fetches; bit 7 is as last loaded. */
  r = 0;
  iff1 = false;
  iff2 = false;
  im = 0;
  halted = false;
  /** Set by EI: a pending interrupt waits for one more instruction. */
  eiDelay = false;
  /** The maskable interrupt line. Level sensitive: the hardware raises and lowers it. */
  irqLine = false;
  /** Byte on the data bus when an interrupt is acknowledged (modes 0 and 2). */
  irqData = 0xff;
  /** Running total of T-states (clock cycles). */
  cycles = 0;
  /** Count of instructions executed (interrupt entries included). */
  instructions = 0;
  /** Count of maskable interrupts accepted. */
  interrupts = 0;

  private nmiPending = false;
  private rHigh = 0;
  private readonly bus: Z80Bus;

  constructor(bus: Z80Bus) {
    this.bus = bus;
  }

  /** Reset sets AF and SP as at power-on and leaves the other general registers alone. */
  reset(): void {
    this.a = this.f = 0xff;
    this.sp = 0xffff;
    this.pc = 0;
    this.i = 0;
    this.r = 0;
    this.rHigh = 0;
    this.iff1 = false;
    this.iff2 = false;
    this.im = 0;
    this.halted = false;
    this.eiDelay = false;
    this.nmiPending = false;
  }

  /** Requests a non-maskable interrupt (edge triggered): taken before the next instruction. */
  nmi(): void {
    this.nmiPending = true;
  }

  getR(): number {
    return (this.r & 0x7f) | this.rHigh;
  }

  get bc(): number {
    return (this.b << 8) | this.c;
  }
  get de(): number {
    return (this.d << 8) | this.e;
  }
  get hl(): number {
    return (this.h << 8) | this.l;
  }
  get af(): number {
    return (this.a << 8) | this.f;
  }

  snapshot(): Z80State {
    return {
      regs: [
        this.a,
        this.f,
        this.b,
        this.c,
        this.d,
        this.e,
        this.h,
        this.l,
        this.a2,
        this.f2,
        this.b2,
        this.c2,
        this.d2,
        this.e2,
        this.h2,
        this.l2,
      ],
      ix: this.ix,
      iy: this.iy,
      sp: this.sp,
      pc: this.pc,
      i: this.i,
      r: this.getR(),
      iff1: this.iff1,
      iff2: this.iff2,
      im: this.im,
      halted: this.halted,
      eiDelay: this.eiDelay,
      irqLine: this.irqLine,
      nmiPending: this.nmiPending,
      cycles: this.cycles,
      instructions: this.instructions,
    };
  }

  restore(s: Z80State): void {
    [
      this.a,
      this.f,
      this.b,
      this.c,
      this.d,
      this.e,
      this.h,
      this.l,
      this.a2,
      this.f2,
      this.b2,
      this.c2,
      this.d2,
      this.e2,
      this.h2,
      this.l2,
    ] = s.regs;
    this.ix = s.ix;
    this.iy = s.iy;
    this.sp = s.sp;
    this.pc = s.pc;
    this.i = s.i;
    this.r = s.r & 0x7f;
    this.rHigh = s.r & 0x80;
    this.iff1 = s.iff1;
    this.iff2 = s.iff2;
    this.im = s.im;
    this.halted = s.halted;
    this.eiDelay = s.eiDelay;
    this.irqLine = s.irqLine;
    this.nmiPending = s.nmiPending;
    this.cycles = s.cycles;
    this.instructions = s.instructions;
  }

  /** Executes one instruction, or accepts one interrupt. Returns the T-states it took. */
  step(): number {
    const before = this.cycles;
    this.instructions++;
    if (this.nmiPending) {
      this.nmiPending = false;
      this.halted = false;
      this.r++;
      this.iff1 = false;
      this.push16(this.pc);
      this.pc = 0x66;
      this.cycles += 11;
      return this.cycles - before;
    }
    if (this.irqLine && this.iff1 && !this.eiDelay) {
      this.acceptIrq();
      return this.cycles - before;
    }
    this.eiDelay = false;
    this.r++;
    if (this.halted) {
      this.cycles += 4;
      return 4;
    }
    const op = this.bus.read(this.pc);
    this.pc = (this.pc + 1) & 0xffff;
    this.exec(op);
    return this.cycles - before;
  }

  private acceptIrq(): void {
    this.halted = false;
    this.iff1 = false;
    this.iff2 = false;
    this.r++; // The interrupt acknowledge is an M1 cycle.
    this.interrupts++;
    this.push16(this.pc);
    if (this.im === 2) {
      this.pc = this.read16((this.i << 8) | this.irqData);
      this.cycles += 19;
    } else if (this.im === 1) {
      this.pc = 0x38;
      this.cycles += 13;
    } else {
      // Mode 0 runs the opcode the interrupting device supplies. Only restarts are handled; a
      // bus left floating reads $FF, which is the restart to $38.
      this.pc = (this.irqData & 0xc7) === 0xc7 ? this.irqData & 0x38 : 0x38;
      this.cycles += 13;
    }
  }

  private fetch8(): number {
    const v = this.bus.read(this.pc);
    this.pc = (this.pc + 1) & 0xffff;
    return v;
  }

  private fetch16(): number {
    const lo = this.bus.read(this.pc);
    const hi = this.bus.read((this.pc + 1) & 0xffff);
    this.pc = (this.pc + 2) & 0xffff;
    return (hi << 8) | lo;
  }

  /** A displacement byte, sign extended. */
  private fetchD(): number {
    const v = this.bus.read(this.pc);
    this.pc = (this.pc + 1) & 0xffff;
    return (v << 24) >> 24;
  }

  private read16(a: number): number {
    return this.bus.read(a) | (this.bus.read((a + 1) & 0xffff) << 8);
  }

  private write16(a: number, v: number): void {
    this.bus.write(a, v & 0xff);
    this.bus.write((a + 1) & 0xffff, v >> 8);
  }

  private push16(v: number): void {
    this.sp = (this.sp - 1) & 0xffff;
    this.bus.write(this.sp, v >> 8);
    this.sp = (this.sp - 1) & 0xffff;
    this.bus.write(this.sp, v & 0xff);
  }

  private pop16(): number {
    const lo = this.bus.read(this.sp);
    const hi = this.bus.read((this.sp + 1) & 0xffff);
    this.sp = (this.sp + 2) & 0xffff;
    return (hi << 8) | lo;
  }

  /** 0 B, 1 C, 2 D, 3 E, 4 H, 5 L, 6 the byte at (HL), 7 A. */
  private getReg(n: number): number {
    switch (n) {
      case 0:
        return this.b;
      case 1:
        return this.c;
      case 2:
        return this.d;
      case 3:
        return this.e;
      case 4:
        return this.h;
      case 5:
        return this.l;
      case 6:
        return this.bus.read((this.h << 8) | this.l);
      default:
        return this.a;
    }
  }

  private setReg(n: number, v: number): void {
    switch (n) {
      case 0:
        this.b = v;
        return;
      case 1:
        this.c = v;
        return;
      case 2:
        this.d = v;
        return;
      case 3:
        this.e = v;
        return;
      case 4:
        this.h = v;
        return;
      case 5:
        this.l = v;
        return;
      case 6:
        this.bus.write((this.h << 8) | this.l, v);
        return;
      default:
        this.a = v;
    }
  }

  /** 0 BC, 1 DE, 2 HL, 3 SP. */
  private getPair(n: number): number {
    switch (n) {
      case 0:
        return (this.b << 8) | this.c;
      case 1:
        return (this.d << 8) | this.e;
      case 2:
        return (this.h << 8) | this.l;
      default:
        return this.sp;
    }
  }

  private setPair(n: number, v: number): void {
    switch (n) {
      case 0:
        this.b = v >> 8;
        this.c = v & 0xff;
        return;
      case 1:
        this.d = v >> 8;
        this.e = v & 0xff;
        return;
      case 2:
        this.h = v >> 8;
        this.l = v & 0xff;
        return;
      default:
        this.sp = v;
    }
  }

  /** 0 NZ, 1 Z, 2 NC, 3 C, 4 PO, 5 PE, 6 P, 7 M. */
  private cond(n: number): boolean {
    switch (n) {
      case 0:
        return (this.f & FZ) === 0;
      case 1:
        return (this.f & FZ) !== 0;
      case 2:
        return (this.f & FC) === 0;
      case 3:
        return (this.f & FC) !== 0;
      case 4:
        return (this.f & FP) === 0;
      case 5:
        return (this.f & FP) !== 0;
      case 6:
        return (this.f & FS) === 0;
      default:
        return (this.f & FS) !== 0;
    }
  }

  private add8(v: number, carry: number): void {
    const a = this.a;
    const r = a + v + carry;
    this.f = SZ[r & 0xff] | (r >> 8) | ((a ^ v ^ r) & FH) | ((((a ^ r) & (v ^ r)) >> 5) & FP);
    this.a = r & 0xff;
  }

  private sub8(v: number, carry: number): void {
    const a = this.a;
    const r = a - v - carry;
    this.f = SZ[r & 0xff] | ((r >> 8) & FC) | FN | ((a ^ v ^ r) & FH) | ((((a ^ v) & (a ^ r)) >> 5) & FP);
    this.a = r & 0xff;
  }

  private cp8(v: number): void {
    const a = this.a;
    const r = a - v;
    // Bits 3 and 5 come from the operand, not the result.
    this.f = (SZ[r & 0xff] & (FS | FZ)) | (v & FXY) | ((r >> 8) & FC) | FN | ((a ^ v ^ r) & FH) | ((((a ^ v) & (a ^ r)) >> 5) & FP);
  }

  /** 0 ADD, 1 ADC, 2 SUB, 3 SBC, 4 AND, 5 XOR, 6 OR, 7 CP: all on A. */
  private alu(kind: number, v: number): void {
    switch (kind) {
      case 0:
        this.add8(v, 0);
        return;
      case 1:
        this.add8(v, this.f & FC);
        return;
      case 2:
        this.sub8(v, 0);
        return;
      case 3:
        this.sub8(v, this.f & FC);
        return;
      case 4:
        this.a &= v;
        this.f = SZP[this.a] | FH;
        return;
      case 5:
        this.a ^= v;
        this.f = SZP[this.a];
        return;
      case 6:
        this.a |= v;
        this.f = SZP[this.a];
        return;
      default:
        this.cp8(v);
    }
  }

  private inc8(v: number): number {
    const r = (v + 1) & 0xff;
    this.f = (this.f & FC) | SZ[r] | ((r & 0x0f) === 0 ? FH : 0) | (r === 0x80 ? FP : 0);
    return r;
  }

  private dec8(v: number): number {
    const r = (v - 1) & 0xff;
    this.f = (this.f & FC) | FN | SZ[r] | ((r & 0x0f) === 0x0f ? FH : 0) | (r === 0x7f ? FP : 0);
    return r;
  }

  private add16(a: number, v: number): number {
    const r = a + v;
    this.f = (this.f & (FS | FZ | FP)) | (((a ^ v ^ r) >> 8) & FH) | (r >> 16) | ((r >> 8) & FXY);
    return r & 0xffff;
  }

  private adcHl(v: number): void {
    const hl = (this.h << 8) | this.l;
    const r = hl + v + (this.f & FC);
    this.f =
      (((hl ^ v ^ r) >> 8) & FH) |
      ((r >> 16) & FC) |
      ((r >> 8) & (FS | FXY)) |
      ((r & 0xffff) === 0 ? FZ : 0) |
      ((((hl ^ r) & (v ^ r) & 0x8000) >> 13) & FP);
    this.h = (r >> 8) & 0xff;
    this.l = r & 0xff;
  }

  private sbcHl(v: number): void {
    const hl = (this.h << 8) | this.l;
    const r = hl - v - (this.f & FC);
    this.f =
      FN |
      (((hl ^ v ^ r) >> 8) & FH) |
      ((r >> 16) & FC) |
      ((r >> 8) & (FS | FXY)) |
      ((r & 0xffff) === 0 ? FZ : 0) |
      ((((hl ^ v) & (hl ^ r) & 0x8000) >> 13) & FP);
    this.h = (r >> 8) & 0xff;
    this.l = r & 0xff;
  }

  /** The CB page's shifts: 0 RLC, 1 RRC, 2 RL, 3 RR, 4 SLA, 5 SRA, 6 SLL, 7 SRL. */
  private shift(kind: number, v: number): number {
    let r: number;
    let c: number;
    switch (kind) {
      case 0:
        c = v >> 7;
        r = ((v << 1) | c) & 0xff;
        break;
      case 1:
        c = v & 1;
        r = (v >> 1) | (c << 7);
        break;
      case 2:
        c = v >> 7;
        r = ((v << 1) | (this.f & FC)) & 0xff;
        break;
      case 3:
        c = v & 1;
        r = (v >> 1) | ((this.f & FC) << 7);
        break;
      case 4:
        c = v >> 7;
        r = (v << 1) & 0xff;
        break;
      case 5:
        c = v & 1;
        r = (v >> 1) | (v & 0x80);
        break;
      case 6:
        c = v >> 7;
        r = ((v << 1) | 1) & 0xff;
        break;
      default:
        c = v & 1;
        r = v >> 1;
    }
    this.f = SZP[r] | c;
    return r;
  }

  /** BIT: `xy` supplies flag bits 3 and 5 (the operand for a register, an address byte otherwise). */
  private bit(n: number, v: number, xy: number): void {
    const set = (v >> n) & 1;
    this.f = (this.f & FC) | FH | (set ? (n === 7 ? FS : 0) : FZ | FP) | (xy & FXY);
  }

  private daa(): void {
    let a = this.a;
    let correction = 0;
    let carry = this.f & FC;
    if ((this.f & FH) !== 0 || (a & 0x0f) > 9) correction = 0x06;
    if (carry !== 0 || a > 0x99) {
      correction |= 0x60;
      carry = FC;
    }
    let half: number;
    if (this.f & FN) {
      half = (this.f & FH) !== 0 && (a & 0x0f) < 6 ? FH : 0;
      a = (a - correction) & 0xff;
    } else {
      half = (a & 0x0f) > 9 ? FH : 0;
      a = (a + correction) & 0xff;
    }
    this.f = SZP[a] | carry | half | (this.f & FN);
    this.a = a;
  }

  // ---------------------------------------------------------------- the main page

  private exec(op: number): void {
    const y = (op >> 3) & 7;
    const z = op & 7;
    switch (op >> 6) {
      case 1:
        if (op === 0x76) {
          this.halted = true;
          this.cycles += 4;
          return;
        }
        this.setReg(y, this.getReg(z));
        this.cycles += y === 6 || z === 6 ? 7 : 4;
        return;
      case 2:
        this.alu(y, this.getReg(z));
        this.cycles += z === 6 ? 7 : 4;
        return;
      case 0:
        this.execLow(y, z);
        return;
      default:
        this.execHigh(y, z);
    }
  }

  /** Opcodes $00-$3F. */
  private execLow(y: number, z: number): void {
    switch (z) {
      case 0:
        if (y === 0) {
          this.cycles += 4; // NOP
        } else if (y === 1) {
          // EX AF,AF'
          let t = this.a;
          this.a = this.a2;
          this.a2 = t;
          t = this.f;
          this.f = this.f2;
          this.f2 = t;
          this.cycles += 4;
        } else if (y === 2) {
          // DJNZ
          const d = this.fetchD();
          this.b = (this.b - 1) & 0xff;
          if (this.b !== 0) {
            this.pc = (this.pc + d) & 0xffff;
            this.cycles += 13;
          } else {
            this.cycles += 8;
          }
        } else {
          // JR and JR cc
          const d = this.fetchD();
          if (y === 3 || this.cond(y - 4)) {
            this.pc = (this.pc + d) & 0xffff;
            this.cycles += 12;
          } else {
            this.cycles += 7;
          }
        }
        return;
      case 1:
        if (y & 1) {
          const r = this.add16((this.h << 8) | this.l, this.getPair(y >> 1));
          this.h = r >> 8;
          this.l = r & 0xff;
          this.cycles += 11;
        } else {
          this.setPair(y >> 1, this.fetch16());
          this.cycles += 10;
        }
        return;
      case 2:
        switch (y) {
          case 0:
            this.bus.write((this.b << 8) | this.c, this.a);
            this.cycles += 7;
            return;
          case 1:
            this.a = this.bus.read((this.b << 8) | this.c);
            this.cycles += 7;
            return;
          case 2:
            this.bus.write((this.d << 8) | this.e, this.a);
            this.cycles += 7;
            return;
          case 3:
            this.a = this.bus.read((this.d << 8) | this.e);
            this.cycles += 7;
            return;
          case 4:
            this.write16(this.fetch16(), (this.h << 8) | this.l);
            this.cycles += 16;
            return;
          case 5: {
            const v = this.read16(this.fetch16());
            this.h = v >> 8;
            this.l = v & 0xff;
            this.cycles += 16;
            return;
          }
          case 6:
            this.bus.write(this.fetch16(), this.a);
            this.cycles += 13;
            return;
          default:
            this.a = this.bus.read(this.fetch16());
            this.cycles += 13;
            return;
        }
      case 3:
        this.setPair(y >> 1, (this.getPair(y >> 1) + (y & 1 ? -1 : 1)) & 0xffff);
        this.cycles += 6;
        return;
      case 4:
        this.setReg(y, this.inc8(this.getReg(y)));
        this.cycles += y === 6 ? 11 : 4;
        return;
      case 5:
        this.setReg(y, this.dec8(this.getReg(y)));
        this.cycles += y === 6 ? 11 : 4;
        return;
      case 6:
        this.setReg(y, this.fetch8());
        this.cycles += y === 6 ? 10 : 7;
        return;
      default: {
        this.cycles += 4;
        const a = this.a;
        switch (y) {
          case 0: {
            const c = a >> 7; // RLCA
            this.a = ((a << 1) | c) & 0xff;
            this.f = (this.f & (FS | FZ | FP)) | c | (this.a & FXY);
            return;
          }
          case 1: {
            const c = a & 1; // RRCA
            this.a = (a >> 1) | (c << 7);
            this.f = (this.f & (FS | FZ | FP)) | c | (this.a & FXY);
            return;
          }
          case 2: {
            const c = a >> 7; // RLA
            this.a = ((a << 1) | (this.f & FC)) & 0xff;
            this.f = (this.f & (FS | FZ | FP)) | c | (this.a & FXY);
            return;
          }
          case 3: {
            const c = a & 1; // RRA
            this.a = (a >> 1) | ((this.f & FC) << 7);
            this.f = (this.f & (FS | FZ | FP)) | c | (this.a & FXY);
            return;
          }
          case 4:
            this.daa();
            return;
          case 5:
            this.a = a ^ 0xff; // CPL
            this.f = (this.f & (FS | FZ | FP | FC)) | FH | FN | (this.a & FXY);
            return;
          case 6:
            this.f = (this.f & (FS | FZ | FP)) | FC | (a & FXY); // SCF
            return;
          default:
            this.f = (this.f & (FS | FZ | FP)) | (this.f & FC ? FH : FC) | (a & FXY); // CCF
            return;
        }
      }
    }
  }

  /** Opcodes $C0-$FF. */
  private execHigh(y: number, z: number): void {
    switch (z) {
      case 0:
        if (this.cond(y)) {
          this.pc = this.pop16();
          this.cycles += 11;
        } else {
          this.cycles += 5;
        }
        return;
      case 1:
        if ((y & 1) === 0) {
          const v = this.pop16();
          if (y === 6) {
            this.a = v >> 8;
            this.f = v & 0xff;
          } else {
            this.setPair(y >> 1, v);
          }
          this.cycles += 10;
        } else if (y === 1) {
          this.pc = this.pop16(); // RET
          this.cycles += 10;
        } else if (y === 3) {
          // EXX
          let t = this.b;
          this.b = this.b2;
          this.b2 = t;
          t = this.c;
          this.c = this.c2;
          this.c2 = t;
          t = this.d;
          this.d = this.d2;
          this.d2 = t;
          t = this.e;
          this.e = this.e2;
          this.e2 = t;
          t = this.h;
          this.h = this.h2;
          this.h2 = t;
          t = this.l;
          this.l = this.l2;
          this.l2 = t;
          this.cycles += 4;
        } else if (y === 5) {
          this.pc = (this.h << 8) | this.l; // JP (HL)
          this.cycles += 4;
        } else {
          this.sp = (this.h << 8) | this.l; // LD SP,HL
          this.cycles += 6;
        }
        return;
      case 2: {
        const target = this.fetch16();
        if (this.cond(y)) this.pc = target;
        this.cycles += 10;
        return;
      }
      case 3:
        switch (y) {
          case 0:
            this.pc = this.fetch16();
            this.cycles += 10;
            return;
          case 1:
            this.execCB();
            return;
          case 2:
            this.bus.portOut((this.a << 8) | this.fetch8(), this.a);
            this.cycles += 11;
            return;
          case 3:
            this.a = this.bus.portIn((this.a << 8) | this.fetch8()) & 0xff;
            this.cycles += 11;
            return;
          case 4: {
            const v = this.read16(this.sp); // EX (SP),HL
            this.write16(this.sp, (this.h << 8) | this.l);
            this.h = v >> 8;
            this.l = v & 0xff;
            this.cycles += 19;
            return;
          }
          case 5: {
            let t = this.d; // EX DE,HL
            this.d = this.h;
            this.h = t;
            t = this.e;
            this.e = this.l;
            this.l = t;
            this.cycles += 4;
            return;
          }
          case 6:
            this.iff1 = false; // DI
            this.iff2 = false;
            this.cycles += 4;
            return;
          default:
            this.iff1 = true; // EI: interrupts are taken after the instruction that follows
            this.iff2 = true;
            this.eiDelay = true;
            this.cycles += 4;
            return;
        }
      case 4: {
        const target = this.fetch16();
        if (this.cond(y)) {
          this.push16(this.pc);
          this.pc = target;
          this.cycles += 17;
        } else {
          this.cycles += 10;
        }
        return;
      }
      case 5:
        if ((y & 1) === 0) {
          this.push16(y === 6 ? (this.a << 8) | this.f : this.getPair(y >> 1));
          this.cycles += 11;
        } else if (y === 1) {
          const target = this.fetch16(); // CALL
          this.push16(this.pc);
          this.pc = target;
          this.cycles += 17;
        } else if (y === 5) {
          this.execED();
        } else {
          this.execIndex(y === 7);
        }
        return;
      case 6:
        this.alu(y, this.fetch8());
        this.cycles += 7;
        return;
      default:
        this.push16(this.pc); // RST
        this.pc = y << 3;
        this.cycles += 11;
    }
  }

  private execCB(): void {
    const op = this.fetch8();
    this.r++;
    const y = (op >> 3) & 7;
    const z = op & 7;
    const v = this.getReg(z);
    switch (op >> 6) {
      case 0:
        this.setReg(z, this.shift(y, v));
        this.cycles += z === 6 ? 15 : 8;
        return;
      case 1:
        this.bit(y, v, z === 6 ? this.h : v);
        this.cycles += z === 6 ? 12 : 8;
        return;
      case 2:
        this.setReg(z, v & ~(1 << y));
        this.cycles += z === 6 ? 15 : 8;
        return;
      default:
        this.setReg(z, v | (1 << y));
        this.cycles += z === 6 ? 15 : 8;
    }
  }

  private execED(): void {
    const op = this.fetch8();
    this.r++;
    const y = (op >> 3) & 7;
    const z = op & 7;
    if ((op & 0xc0) === 0x40) {
      switch (z) {
        case 0: {
          const v = this.bus.portIn((this.b << 8) | this.c) & 0xff; // IN r,(C)
          if (y !== 6) this.setReg(y, v);
          this.f = (this.f & FC) | SZP[v];
          this.cycles += 12;
          return;
        }
        case 1:
          this.bus.portOut((this.b << 8) | this.c, y === 6 ? 0 : this.getReg(y)); // OUT (C),r
          this.cycles += 12;
          return;
        case 2:
          if (y & 1) this.adcHl(this.getPair(y >> 1));
          else this.sbcHl(this.getPair(y >> 1));
          this.cycles += 15;
          return;
        case 3:
          if (y & 1) this.setPair(y >> 1, this.read16(this.fetch16()));
          else this.write16(this.fetch16(), this.getPair(y >> 1));
          this.cycles += 20;
          return;
        case 4: {
          const v = this.a; // NEG
          this.a = 0;
          this.sub8(v, 0);
          this.cycles += 8;
          return;
        }
        case 5:
          this.pc = this.pop16(); // RETN, RETI
          this.iff1 = this.iff2;
          this.cycles += 14;
          return;
        case 6:
          this.im = (y & 3) < 2 ? 0 : (y & 3) - 1;
          this.cycles += 8;
          return;
        default:
          switch (y) {
            case 0:
              this.i = this.a;
              this.cycles += 9;
              return;
            case 1:
              this.r = this.a & 0x7f;
              this.rHigh = this.a & 0x80;
              this.cycles += 9;
              return;
            case 2:
              this.a = this.i;
              this.f = (this.f & FC) | SZ[this.a] | (this.iff2 ? FP : 0);
              this.cycles += 9;
              return;
            case 3:
              this.a = this.getR();
              this.f = (this.f & FC) | SZ[this.a] | (this.iff2 ? FP : 0);
              this.cycles += 9;
              return;
            case 4: {
              const hl = (this.h << 8) | this.l; // RRD
              const m = this.bus.read(hl);
              this.bus.write(hl, ((this.a << 4) | (m >> 4)) & 0xff);
              this.a = (this.a & 0xf0) | (m & 0x0f);
              this.f = (this.f & FC) | SZP[this.a];
              this.cycles += 18;
              return;
            }
            case 5: {
              const hl = (this.h << 8) | this.l; // RLD
              const m = this.bus.read(hl);
              this.bus.write(hl, ((m << 4) | (this.a & 0x0f)) & 0xff);
              this.a = (this.a & 0xf0) | (m >> 4);
              this.f = (this.f & FC) | SZP[this.a];
              this.cycles += 18;
              return;
            }
            default:
              this.cycles += 8;
              return;
          }
      }
    }
    if ((op & 0xe4) === 0xa0) {
      this.block(z, (y & 1) !== 0, (y & 2) !== 0);
      return;
    }
    this.cycles += 8; // every other ED opcode does nothing
  }

  /** LDI/CPI/INI/OUTI and their decrementing and repeating forms. */
  private block(kind: number, down: boolean, repeat: boolean): void {
    const step = down ? -1 : 1;
    let hl = (this.h << 8) | this.l;
    let again = false;
    switch (kind) {
      case 0: {
        const v = this.bus.read(hl); // LDI, LDD
        const de = (this.d << 8) | this.e;
        this.bus.write(de, v);
        const de2 = (de + step) & 0xffff;
        this.d = de2 >> 8;
        this.e = de2 & 0xff;
        const bc = (((this.b << 8) | this.c) - 1) & 0xffff;
        this.b = bc >> 8;
        this.c = bc & 0xff;
        const n = this.a + v;
        this.f = (this.f & (FS | FZ | FC)) | (bc !== 0 ? FP : 0) | (n & FX) | (n & 2 ? FY : 0);
        again = bc !== 0;
        break;
      }
      case 1: {
        const v = this.bus.read(hl); // CPI, CPD
        const r = (this.a - v) & 0xff;
        const half = (this.a ^ v ^ r) & FH;
        const bc = (((this.b << 8) | this.c) - 1) & 0xffff;
        this.b = bc >> 8;
        this.c = bc & 0xff;
        const n = r - (half ? 1 : 0);
        this.f = (this.f & FC) | FN | (SZ[r] & (FS | FZ)) | half | (bc !== 0 ? FP : 0) | (n & FX) | (n & 2 ? FY : 0);
        again = bc !== 0 && r !== 0;
        break;
      }
      case 2: {
        const v = this.bus.portIn((this.b << 8) | this.c) & 0xff; // INI, IND
        this.bus.write(hl, v);
        this.b = (this.b - 1) & 0xff;
        const k = v + ((this.c + step) & 0xff);
        this.f = SZ[this.b] | (v & 0x80 ? FN : 0) | (k > 255 ? FH | FC : 0) | (SZP[(k & 7) ^ this.b] & FP);
        again = this.b !== 0;
        break;
      }
      default: {
        const v = this.bus.read(hl); // OUTI, OUTD
        this.b = (this.b - 1) & 0xff;
        this.bus.portOut((this.b << 8) | this.c, v);
        const k = v + ((hl + step) & 0xff);
        this.f = SZ[this.b] | (v & 0x80 ? FN : 0) | (k > 255 ? FH | FC : 0) | (SZP[(k & 7) ^ this.b] & FP);
        again = this.b !== 0;
      }
    }
    hl = (hl + step) & 0xffff;
    this.h = hl >> 8;
    this.l = hl & 0xff;
    if (repeat && again) {
      this.pc = (this.pc - 2) & 0xffff;
      this.cycles += 21;
    } else {
      this.cycles += 16;
    }
  }

  /** An opcode after DD (IX) or FD (IY): HL, H, L and (HL) become the index register's. */
  private execIndex(useIy: boolean): void {
    const op = this.fetch8();
    this.r++;
    let xy = useIy ? this.iy : this.ix;
    switch (op) {
      case 0x09:
        xy = this.add16(xy, (this.b << 8) | this.c);
        this.cycles += 15;
        break;
      case 0x19:
        xy = this.add16(xy, (this.d << 8) | this.e);
        this.cycles += 15;
        break;
      case 0x29:
        xy = this.add16(xy, xy);
        this.cycles += 15;
        break;
      case 0x39:
        xy = this.add16(xy, this.sp);
        this.cycles += 15;
        break;
      case 0x21:
        xy = this.fetch16();
        this.cycles += 14;
        break;
      case 0x22:
        this.write16(this.fetch16(), xy);
        this.cycles += 20;
        break;
      case 0x2a:
        xy = this.read16(this.fetch16());
        this.cycles += 20;
        break;
      case 0x23:
        xy = (xy + 1) & 0xffff;
        this.cycles += 10;
        break;
      case 0x2b:
        xy = (xy - 1) & 0xffff;
        this.cycles += 10;
        break;
      case 0x24:
        xy = (this.inc8(xy >> 8) << 8) | (xy & 0xff);
        this.cycles += 8;
        break;
      case 0x25:
        xy = (this.dec8(xy >> 8) << 8) | (xy & 0xff);
        this.cycles += 8;
        break;
      case 0x26:
        xy = (this.fetch8() << 8) | (xy & 0xff);
        this.cycles += 11;
        break;
      case 0x2c:
        xy = (xy & 0xff00) | this.inc8(xy & 0xff);
        this.cycles += 8;
        break;
      case 0x2d:
        xy = (xy & 0xff00) | this.dec8(xy & 0xff);
        this.cycles += 8;
        break;
      case 0x2e:
        xy = (xy & 0xff00) | this.fetch8();
        this.cycles += 11;
        break;
      case 0x34: {
        const addr = (xy + this.fetchD()) & 0xffff;
        this.bus.write(addr, this.inc8(this.bus.read(addr)));
        this.cycles += 23;
        break;
      }
      case 0x35: {
        const addr = (xy + this.fetchD()) & 0xffff;
        this.bus.write(addr, this.dec8(this.bus.read(addr)));
        this.cycles += 23;
        break;
      }
      case 0x36: {
        const addr = (xy + this.fetchD()) & 0xffff;
        this.bus.write(addr, this.fetch8());
        this.cycles += 19;
        break;
      }
      case 0xcb:
        this.execIndexCB(xy);
        return;
      case 0xe1:
        xy = this.pop16();
        this.cycles += 14;
        break;
      case 0xe3: {
        const v = this.read16(this.sp);
        this.write16(this.sp, xy);
        xy = v;
        this.cycles += 23;
        break;
      }
      case 0xe5:
        this.push16(xy);
        this.cycles += 15;
        break;
      case 0xe9:
        this.pc = xy;
        this.cycles += 8;
        break;
      case 0xf9:
        this.sp = xy;
        this.cycles += 10;
        break;
      default: {
        const y = (op >> 3) & 7;
        const z = op & 7;
        const page = op >> 6;
        if (page === 1 && op !== 0x76 && (z === 6 || y === 6)) {
          // LD r,(IX+d) and LD (IX+d),r: here H and L are the real ones.
          const addr = (xy + this.fetchD()) & 0xffff;
          if (z === 6) this.setReg(y, this.bus.read(addr));
          else this.bus.write(addr, this.getReg(z));
          this.cycles += 19;
        } else if (page === 1 && op !== 0x76 && ((z & 6) === 4 || (y & 6) === 4)) {
          // Undocumented: the two halves of the index register as 8-bit registers.
          const v = z === 4 ? xy >> 8 : z === 5 ? xy & 0xff : this.getReg(z);
          if (y === 4) xy = (v << 8) | (xy & 0xff);
          else if (y === 5) xy = (xy & 0xff00) | v;
          else this.setReg(y, v);
          this.cycles += 8;
        } else if (page === 2 && z === 6) {
          this.alu(y, this.bus.read((xy + this.fetchD()) & 0xffff));
          this.cycles += 19;
        } else if (page === 2 && (z & 6) === 4) {
          this.alu(y, z === 4 ? xy >> 8 : xy & 0xff);
          this.cycles += 8;
        } else {
          // The prefix changes nothing about this opcode: it only costs its own fetch.
          this.cycles += 4;
          this.exec(op);
          return;
        }
      }
    }
    if (useIy) this.iy = xy;
    else this.ix = xy;
  }

  /** DD CB d op and FD CB d op: shifts and bit operations on the byte at (IX+d). */
  private execIndexCB(xy: number): void {
    const addr = (xy + this.fetchD()) & 0xffff;
    const op = this.fetch8();
    const y = (op >> 3) & 7;
    const z = op & 7;
    const v = this.bus.read(addr);
    let r: number;
    switch (op >> 6) {
      case 0:
        r = this.shift(y, v);
        break;
      case 1:
        this.bit(y, v, addr >> 8);
        this.cycles += 20;
        return;
      case 2:
        r = v & ~(1 << y);
        break;
      default:
        r = v | (1 << y);
    }
    this.bus.write(addr, r);
    // Undocumented: every form but the (HL) one also leaves the result in a register.
    if (z !== 6) this.setReg(z, r);
    this.cycles += 23;
  }
}
