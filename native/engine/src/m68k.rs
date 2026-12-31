// SPDX-License-Identifier: GPL-3.0-only
//! Motorola 68000 interpreter: the whole user and supervisor instruction set, the status register, exceptions through
//! the vector table, and autovectored interrupts. Cycle counts follow the tables of the Motorola M68000 User's Manual,
//! with data-dependent multiply and divide times (`div_timing`). NBCD, ABCD and SBCD follow Musashi (MIT licence, Karl
//! Stenerud).
//!
//! Address errors are modelled (M68000 User's Manual, sections 6.3.9.1, 6.3.10 and table 8-14).
//! Not modelled: bus errors, the trace bit's exception, and the two-word prefetch queue.

use crate::div_timing::{divs_cycles, divu_cycles};

/// The hardware the 68000 sees. Addresses are 24 bits; values are unsigned and no wider than the access. The bus may
/// change the processor, above all its cycle count and interrupt level.
pub trait Bus: 'static {
    /// Whether TAS can write its result back, which it cannot on the Genesis's own bus.
    const TAS_WRITES: bool = false;

    fn read8(&mut self, cpu: &mut M68k, addr: u32) -> u32;
    fn read16(&mut self, cpu: &mut M68k, addr: u32) -> u32;
    fn write8(&mut self, cpu: &mut M68k, addr: u32, value: u32);
    fn write16(&mut self, cpu: &mut M68k, addr: u32, value: u32);
    /// A long word: two words, the upper one first.
    #[inline]
    fn read32(&mut self, cpu: &mut M68k, addr: u32) -> u32 {
        let hi = self.read16(cpu, addr);
        (hi << 16) | self.read16(cpu, addr.wrapping_add(2) & 0xff_ffff)
    }
    #[inline]
    fn write32(&mut self, cpu: &mut M68k, addr: u32, value: u32) {
        self.write16(cpu, addr, value >> 16);
        self.write16(cpu, addr.wrapping_add(2) & 0xff_ffff, value & 0xffff);
    }
    /// An instruction word. `pc` has all its 32 bits.
    #[inline]
    fn fetch16(&mut self, cpu: &mut M68k, pc: u32) -> u32 {
        self.read16(cpu, pc & 0xff_ffff)
    }
    /// An interrupt is accepted; its handler has not started.
    fn on_irq_ack(&mut self, _cpu: &mut M68k, _level: u32) {}
}

/// Aborts an instruction; the details are in the `fault_` fields.
struct AddressError;
type Step<T = ()> = Result<T, AddressError>;

// Indexed by operand size in bytes: 1, 2 or 4.
const MASK: [u32; 8] = [0, 0xff, 0xffff, 0, 0xffff_ffff, 0, 0, 0];
const MSB: [u32; 8] = [0, 0x80, 0x8000, 0, 0x8000_0000, 0, 0, 0];

// Clocks to fetch an operand, indexed by addressing mode, which this file numbers 0 to 11:
// Dn, An, (An), (An)+, -(An), d16(An), d8(An,Xn), abs.W, abs.L, d16(PC), d8(PC,Xn), #imm.
// 0 also stands for a mode the instruction does not have.
const FETCH_BW: [i64; 12] = [0, 0, 4, 4, 6, 8, 10, 8, 12, 8, 10, 4];
const FETCH_L: [i64; 12] = [0, 0, 8, 8, 10, 12, 14, 12, 16, 12, 14, 8];
const MOVE_DST_BW: [i64; 12] = [0, 0, 4, 4, 4, 8, 10, 8, 12, 0, 0, 0];
const MOVE_DST_L: [i64; 12] = [0, 0, 8, 8, 8, 12, 14, 12, 16, 0, 0, 0];
const LEA_CYC: [i64; 12] = [0, 0, 4, 0, 0, 8, 12, 8, 12, 8, 12, 0];
const PEA_CYC: [i64; 12] = [0, 0, 12, 0, 0, 16, 20, 16, 20, 16, 20, 0];
const JMP_CYC: [i64; 12] = [0, 0, 8, 0, 0, 10, 14, 10, 12, 10, 14, 0];
const JSR_CYC: [i64; 12] = [0, 0, 16, 0, 0, 18, 22, 18, 20, 18, 22, 0];
const MOVEM_RM: [i64; 12] = [0, 0, 8, 0, 8, 12, 14, 12, 16, 0, 0, 0];
const MOVEM_MR: [i64; 12] = [0, 0, 12, 12, 0, 16, 18, 16, 20, 16, 18, 0];
const IMMEDIATE: usize = 11;

#[inline]
fn sext8(v: u32) -> u32 {
    v as i8 as u32
}
#[inline]
fn sext16(v: u32) -> u32 {
    v as i16 as u32
}
/// The addressing mode in the low six bits of an instruction, numbered as in the tables above. Above 11 the mode does
/// not exist.
#[inline]
const fn ea(op: u32) -> usize {
    let mode = (op >> 3) & 7;
    (if mode < 7 { mode } else { 7 + (op & 7) }) as usize
}
/// `long` for a 32-bit operation, `short` for a byte or word one.
#[inline(always)]
fn by_size(size: u32, long: i64, short: i64) -> i64 {
    if size == 4 {
        long
    } else {
        short
    }
}
fn exception_group_of(vector: u32) -> i32 {
    match vector {
        0..=3 => 0,
        4 | 8..=11 | 24..=31 => 1,
        _ => 2,
    }
}

pub struct M68k {
    /// D0-D7 then A0-A7. A7 is the active stack pointer.
    pub r: [u32; 16],
    pub pc: u32,
    // Condition codes, each 0 or 1.
    pub n: u32,
    pub z: u32,
    pub v: u32,
    pub c: u32,
    pub x: u32,
    /// Supervisor bit, trace bit, interrupt mask.
    pub s: u32,
    pub t: u32,
    pub imask: u32,
    /// The stack pointer not in use (the user one while in supervisor mode, and the reverse).
    pub other_sp: u32,
    /// Running total of CPU clock cycles.
    pub cycles: i64,
    /// Interrupt level currently requested by hardware (0 = none).
    pub irq_level: u32,
    pub stopped: bool,
    /// Set when execution cannot continue (for example an exception whose vector is unusable).
    pub halted: bool,
    pub halt_reason: &'static str,
    /// Address of the instruction being executed, and its first word.
    pub opcode_pc: u32,
    pub opcode: u32,
    /// When set, one more instruction runs before a pending interrupt is accepted. The caller clears it.
    pub irq_inhibit: bool,
    /// True while an instruction executes: an interrupt accepted now is due to that instruction lowering the mask.
    pub mid_instruction: bool,
    /// `cycles` at the start of the current instruction.
    pub start: i64,
    /// The caller runs instructions until `cycles` reaches this: see `pause`.
    pub until: i64,

    // Valid only inside one instruction, so not in a saved state.
    ea_a: u32,
    // Active exception group (-1 = normal instruction, 0 = reset/bus/address error,
    // 1 = trace/interrupt/illegal/privilege, 2 = TRAP/TRAPV/CHK/zero-divide;
    // Motorola M68000 User's Manual, table 6-3).
    exception_group: i32,
    fault_addr: u32,
    fault_read: bool,
    fault_program: bool,
    fault_pc: u32,
}

impl Default for M68k {
    fn default() -> Self {
        Self::new()
    }
}

impl M68k {
    pub fn new() -> Self {
        M68k {
            r: [0; 16],
            pc: 0,
            n: 0,
            z: 0,
            v: 0,
            c: 0,
            x: 0,
            s: 1,
            t: 0,
            imask: 7,
            other_sp: 0,
            cycles: 0,
            irq_level: 0,
            stopped: false,
            halted: false,
            halt_reason: "",
            opcode_pc: 0,
            opcode: 0,
            irq_inhibit: false,
            mid_instruction: false,
            start: i64::MIN,
            until: i64::MIN,
            ea_a: 0,
            exception_group: -1,
            fault_addr: 0,
            fault_read: false,
            fault_program: false,
            fault_pc: 0,
        }
    }

    /// Power-on or reset: loads the stack pointer and program counter from vectors 0 and 1.
    pub fn reset<B: Bus>(&mut self, bus: &mut B) {
        self.s = 1;
        self.t = 0;
        self.imask = 7;
        self.stopped = false;
        self.halted = false;
        self.halt_reason = "";
        self.irq_level = 0;
        self.r[15] = self.long_at(bus, 0);
        self.pc = self.long_at(bus, 4);
        if self.pc & 1 != 0 {
            self.halt("double bus fault: odd reset vector");
        }
        self.exception_group = -1;
    }

    fn halt(&mut self, reason: &'static str) {
        self.halted = true;
        self.halt_reason = reason;
        self.exception_group = -1;
        self.pause();
    }

    /// Makes the caller stop after this instruction and check the 68000's state, for example for an interrupt or a
    /// changed mask.
    #[inline]
    pub fn pause(&mut self) {
        self.until = i64::MIN;
    }

    pub fn get_sr(&self) -> u32 {
        (self.t << 15) | (self.s << 13) | (self.imask << 8) | self.get_ccr()
    }

    pub fn get_ccr(&self) -> u32 {
        (self.x << 4) | (self.n << 3) | (self.z << 2) | (self.v << 1) | self.c
    }

    pub fn set_ccr(&mut self, v: u32) {
        self.x = (v >> 4) & 1;
        self.n = (v >> 3) & 1;
        self.z = (v >> 2) & 1;
        self.v = (v >> 1) & 1;
        self.c = v & 1;
    }

    pub fn set_sr(&mut self, v: u32) {
        self.set_ccr(v);
        self.t = (v >> 15) & 1;
        self.imask = (v >> 8) & 7;
        self.set_s((v >> 13) & 1);
        self.pause();
    }

    fn set_s(&mut self, s: u32) {
        if s != self.s {
            core::mem::swap(&mut self.r[15], &mut self.other_sp);
            self.s = s;
        }
    }

    /// Accepts the pending interrupt, if there is one above the mask.
    pub fn check_interrupt<B: Bus>(&mut self, bus: &mut B) {
        if self.irq_level > self.imask && !self.irq_inhibit && self.interrupt(bus, self.irq_level).is_err() {
            self.on_fault(bus);
        }
    }

    /// Executes one instruction. The caller handles pending interrupts and `stopped`. The program counter is always
    /// even: setting an odd one is an address error.
    #[inline(always)]
    pub fn step<B: Bus>(&mut self, bus: &mut B) {
        let pc = self.pc;
        self.start = self.cycles;
        self.opcode_pc = pc;
        let op = bus.fetch16(self, pc) & 0xffff;
        self.opcode = op;
        self.pc = pc.wrapping_add(2);
        if Handlers::<B>::ALL[DECODED[op as usize] as usize](self, bus, op).is_err() {
            self.on_fault(bus);
        }
    }

    #[cold]
    #[inline(never)]
    fn on_fault<B: Bus>(&mut self, bus: &mut B) {
        self.mid_instruction = false;
        self.take_address_error(bus);
        self.pause();
    }

    /// A pending interrupt is accepted as soon as an instruction lowers the mask far enough, before
    /// that instruction's own time is added to `cycles`.
    #[inline]
    fn after_sr_change<B: Bus>(&mut self, bus: &mut B) -> Step {
        if self.irq_level > self.imask && !self.irq_inhibit {
            self.interrupt(bus, self.irq_level)?;
        }
        Ok(())
    }

    #[cold]
    fn fault<T>(&mut self, addr: u32, is_read: bool, is_program: bool) -> Step<T> {
        self.fault_addr = addr;
        self.fault_read = is_read;
        self.fault_program = is_program;
        self.fault_pc = self.pc;
        Err(AddressError)
    }
    fn fault_prog_read<T>(&mut self, a: u32) -> Step<T> {
        self.fault(a, true, true)
    }

    #[inline]
    fn rd8<B: Bus>(&mut self, bus: &mut B, a: u32) -> u32 {
        bus.read8(self, a & 0xff_ffff)
    }
    /// A long word from an even address.
    #[inline]
    fn long_at<B: Bus>(&mut self, bus: &mut B, a: u32) -> u32 {
        bus.read32(self, a & 0xff_ffff)
    }
    /// `prog`: the address is relative to the program counter, which only the address error's status word shows.
    #[inline(always)]
    fn rd<B: Bus>(&mut self, bus: &mut B, a: u32, size: u32, prog: bool) -> Step<u32> {
        if size == 1 {
            return Ok(self.rd8(bus, a));
        }
        if a & 1 != 0 {
            return self.fault(a, true, prog);
        }
        Ok(if size == 2 { bus.read16(self, a & 0xff_ffff) } else { self.long_at(bus, a) })
    }
    #[inline]
    fn wr8<B: Bus>(&mut self, bus: &mut B, a: u32, v: u32) {
        bus.write8(self, a & 0xff_ffff, v & 0xff);
    }
    #[inline(always)]
    fn wr<B: Bus>(&mut self, bus: &mut B, a: u32, size: u32, v: u32) -> Step {
        if size == 1 {
            self.wr8(bus, a, v);
            return Ok(());
        }
        if a & 1 != 0 {
            return self.fault(a, false, false);
        }
        if size == 2 {
            bus.write16(self, a & 0xff_ffff, v & 0xffff);
        } else {
            bus.write32(self, a & 0xff_ffff, v);
        }
        Ok(())
    }

    #[inline(always)]
    fn fetch16<B: Bus>(&mut self, bus: &mut B) -> u32 {
        let v = bus.fetch16(self, self.pc);
        self.pc = self.pc.wrapping_add(2);
        v
    }
    #[inline]
    fn fetch32<B: Bus>(&mut self, bus: &mut B) -> u32 {
        let hi = self.fetch16(bus);
        (hi << 16) | self.fetch16(bus)
    }
    #[inline(always)]
    fn fetch_imm<B: Bus>(&mut self, bus: &mut B, size: u32) -> u32 {
        match size {
            1 => self.fetch16(bus) & 0xff,
            2 => self.fetch16(bus),
            _ => self.fetch32(bus),
        }
    }
    #[inline]
    fn jump_to(&mut self, target: u32) -> Step {
        if target & 1 != 0 {
            return self.fault_prog_read(target);
        }
        self.pc = target;
        Ok(())
    }

    fn push16<B: Bus>(&mut self, bus: &mut B, v: u32) -> Step {
        let a = self.r[15].wrapping_sub(2);
        self.wr(bus, a, 2, v)?;
        self.r[15] = a;
        Ok(())
    }
    fn push32<B: Bus>(&mut self, bus: &mut B, v: u32) -> Step {
        let a = self.r[15].wrapping_sub(4);
        self.wr(bus, a, 4, v)?;
        self.r[15] = a;
        Ok(())
    }
    fn pop16<B: Bus>(&mut self, bus: &mut B) -> Step<u32> {
        let v = self.rd(bus, self.r[15], 2, false)?;
        self.r[15] = self.r[15].wrapping_add(2);
        Ok(v)
    }
    fn pop32<B: Bus>(&mut self, bus: &mut B) -> Step<u32> {
        let v = self.rd(bus, self.r[15], 4, false)?;
        self.r[15] = self.r[15].wrapping_add(4);
        Ok(v)
    }

    #[inline]
    fn get_a(&self, reg: u32) -> u32 {
        self.r[(8 + (reg & 7)) as usize]
    }
    #[inline]
    fn set_a(&mut self, reg: u32, v: u32) {
        self.r[(8 + (reg & 7)) as usize] = v;
    }
    #[inline]
    fn get_d(&self, reg: u32, size: u32) -> u32 {
        self.r[(reg & 7) as usize] & MASK[(size & 7) as usize]
    }
    #[inline]
    fn set_d(&mut self, reg: u32, size: u32, v: u32) {
        let mask = MASK[(size & 7) as usize];
        let d = &mut self.r[(reg & 7) as usize];
        *d = (*d & !mask) | (v & mask);
    }

    /// Brief extension word: base + index register + 8-bit displacement.
    fn indexed<B: Bus>(&mut self, bus: &mut B, base: u32) -> u32 {
        let ext = self.fetch16(bus);
        let mut xn = self.r[((ext >> 12) & 15) as usize];
        if ext & 0x800 == 0 {
            xn = sext16(xn);
        }
        base.wrapping_add(xn).wrapping_add(sext8(ext))
    }

    /// Effective address of a memory operand by its addressing mode `e`, 2 to 10. Applies (An)+ and -(An). Adds no
    /// cycles.
    #[inline(always)]
    fn address<B: Bus>(&mut self, bus: &mut B, e: usize, reg: u32, size: u32) -> u32 {
        // The stack pointer stays even.
        let by = if size == 1 && reg == 7 { 2 } else { size };
        match e {
            2 => self.get_a(reg),
            3 => {
                let a = self.get_a(reg);
                // An stays unchanged when a word or long access will fault, as in MOVEM; the manual does not say.
                if a & 1 == 0 || size == 1 {
                    self.set_a(reg, a.wrapping_add(by));
                }
                a
            }
            4 => {
                let a = self.get_a(reg).wrapping_sub(by);
                if a & 1 == 0 || size == 1 {
                    self.set_a(reg, a);
                }
                a
            }
            5 => {
                let disp = sext16(self.fetch16(bus));
                self.get_a(reg).wrapping_add(disp)
            }
            6 => self.indexed(bus, self.get_a(reg)),
            7 => sext16(self.fetch16(bus)),
            8 => self.fetch32(bus),
            9 => {
                let base = self.pc;
                base.wrapping_add(sext16(self.fetch16(bus)))
            }
            _ => self.indexed(bus, self.pc),
        }
    }

    /// `address` for an instruction whose handler is not specialised by addressing mode.
    #[inline(never)]
    fn any_address<B: Bus>(&mut self, bus: &mut B, op: u32, size: u32) -> u32 {
        self.address(bus, ea(op), op & 7, size)
    }

    /// Reads an operand by its addressing mode `e` and adds its fetch time. Returns the value and, for
    /// one in memory, its address.
    #[inline(always)]
    fn operand<B: Bus>(&mut self, bus: &mut B, e: usize, reg: u32, size: u32) -> Step<(u32, u32)> {
        match e {
            0 => return Ok((self.get_d(reg, size), 0)),
            1 => return Ok((self.get_a(reg) & MASK[(size & 7) as usize], 0)),
            IMMEDIATE => {
                self.cycles += by_size(size, 8, 4);
                return Ok((self.fetch_imm(bus, size), 0));
            }
            _ => {}
        }
        let a = self.address(bus, e, reg, size);
        // Read before adding operand fetch cycles so a faulting read aborts without counting them.
        let v = self.rd(bus, a, size, e >= 9)?;
        self.cycles += by_size(size, FETCH_L[e % 12], FETCH_BW[e % 12]);
        Ok((v, a))
    }

    /// `operand` for an instruction whose handler is not specialised by addressing mode. Remembers the address for
    /// `write_op`.
    #[inline(never)]
    fn read_op<B: Bus>(&mut self, bus: &mut B, op: u32, size: u32) -> Step<u32> {
        let (v, a) = self.operand(bus, ea(op), op & 7, size)?;
        self.ea_a = a;
        Ok(v)
    }

    /// Writes back to the operand last read with read_op.
    #[inline]
    fn write_op<B: Bus>(&mut self, bus: &mut B, op: u32, size: u32, v: u32) -> Step {
        if ea(op) == 0 {
            self.set_d(op, size, v);
            Ok(())
        } else {
            self.wr(bus, self.ea_a, size, v)
        }
    }

    #[inline(always)]
    fn logic(&mut self, res: u32, size: u32) {
        self.n = (res & MSB[(size & 7) as usize] != 0) as u32;
        self.z = (res == 0) as u32;
        self.v = 0;
        self.c = 0;
    }

    /// d + s + x. Sets N, V, C. Operands are already masked to `size`.
    #[inline(always)]
    fn add_op(&mut self, s: u32, d: u32, x: u32, size: u32) -> u32 {
        let mask = MASK[(size & 7) as usize];
        let msb = MSB[(size & 7) as usize];
        let sum = s as u64 + d as u64 + x as u64;
        let r = sum as u32 & mask;
        self.c = (sum > mask as u64) as u32;
        self.v = ((s ^ r) & (d ^ r) & msb != 0) as u32;
        self.n = (r & msb != 0) as u32;
        r
    }

    /// d - s - x. Sets N, V, C.
    #[inline(always)]
    fn sub_op(&mut self, s: u32, d: u32, x: u32, size: u32) -> u32 {
        let msb = MSB[(size & 7) as usize];
        let r = d.wrapping_sub(s).wrapping_sub(x) & MASK[(size & 7) as usize];
        self.c = ((d as u64) < s as u64 + x as u64) as u32;
        self.v = ((s ^ d) & (r ^ d) & msb != 0) as u32;
        self.n = (r & msb != 0) as u32;
        r
    }

    /// Z from the result, X from C: the rest of the flags after ADD, SUB and NEG.
    #[inline]
    fn set_zx(&mut self, res: u32) {
        self.z = (res == 0) as u32;
        self.x = self.c;
    }

    /// Z only ever cleared, X from C: the rest of the flags after ADDX, SUBX and NEGX.
    #[inline]
    fn clear_zx(&mut self, res: u32) {
        if res != 0 {
            self.z = 0;
        }
        self.x = self.c;
    }

    #[inline(always)]
    fn cond(&self, cc: u32) -> bool {
        match cc & 15 {
            0 => true,
            1 => false,
            2 => (self.c | self.z) == 0,
            3 => (self.c | self.z) != 0,
            4 => self.c == 0,
            5 => self.c != 0,
            6 => self.z == 0,
            7 => self.z != 0,
            8 => self.v == 0,
            9 => self.v != 0,
            10 => self.n == 0,
            11 => self.n != 0,
            12 => self.n == self.v,
            13 => self.n != self.v,
            14 => self.z == 0 && self.n == self.v,
            _ => self.z != 0 || self.n != self.v,
        }
    }

    fn enter_supervisor(&mut self) -> u32 {
        let sr = self.get_sr();
        self.set_s(1);
        self.t = 0;
        sr
    }

    fn vector_to<B: Bus>(&mut self, bus: &mut B, vector: u32) -> Step {
        let target = self.long_at(bus, vector * 4);
        if target & 1 != 0 {
            // Motorola M68000 User's Manual, section 6.3.9.1: a fault while fetching the handler
            // instruction from an exception vector saves the address of the exception vector as PC.
            self.fault_addr = target;
            self.fault_read = true;
            self.fault_program = true;
            self.fault_pc = vector * 4;
            return Err(AddressError);
        }
        self.pc = target;
        Ok(())
    }

    /// Takes an exception in the middle of an instruction, saving `return_pc`.
    #[cold]
    fn exception<B: Bus>(&mut self, bus: &mut B, vector: u32, cyc: i64, return_pc: u32) -> Step {
        self.exception_group = exception_group_of(vector);
        let sr = self.enter_supervisor();
        self.push32(bus, return_pc)?;
        self.push16(bus, sr)?;
        self.cycles += cyc;
        self.vector_to(bus, vector)?;
        self.exception_group = -1;
        Ok(())
    }

    #[cold]
    fn privilege<B: Bus>(&mut self, bus: &mut B) -> Step {
        self.exception(bus, 8, 34, self.opcode_pc)
    }

    #[cold]
    fn interrupt<B: Bus>(&mut self, bus: &mut B, level: u32) -> Step {
        self.exception_group = 1;
        let sr = self.enter_supervisor();
        self.imask = level;
        self.stopped = false;
        bus.on_irq_ack(self, level);
        self.push32(bus, self.pc)?;
        self.push16(bus, sr)?;
        self.opcode_pc = self.pc;
        self.cycles += 44;
        self.vector_to(bus, 24 + level)?;
        self.exception_group = -1;
        Ok(())
    }

    /// Takes the address error exception (vector 3) with the 7-word group 0 stack frame
    /// (Motorola M68000 User's Manual, sections 6.3.9.1, 6.3.10, figure 6-7, table 8-14).
    ///
    /// Saved PC rule: without a prefetch queue, instruction faults save `pc` as advanced past
    /// the instruction words already fetched (2 to 10 bytes past the first word, within the
    /// manual's section 6.3.9.1 range); odd exception vectors save the vector address (vector * 4).
    /// Timing rule: completed steps before the fault (such as a source operand read or an earlier
    /// exception's stacking) keep their cycles, plus 50 cycles for the address error itself
    /// (sections 6.2.3 and 8.12, table 8-14).
    /// An address error while taking a group 0 exception halts the CPU (double bus fault, section 6.3.10).
    fn take_address_error<B: Bus>(&mut self, bus: &mut B) {
        let addr = self.fault_addr;
        let saved_pc = self.fault_pc;
        let group = self.exception_group;
        if group == 0 {
            self.halt("double bus fault: address error during a group 0 exception");
            return;
        }
        // Table 3-3: FC2 = S, FC1:FC0 = 10 (program) or 01 (data).
        let fc = (self.s << 2) | if self.fault_program { 2 } else { 1 };
        // Section 6.3.9.1: I/N = 0 while processing an instruction or group 2 exception; I/N = 1 for group 0/1.
        let status_word = ((self.fault_read as u32) << 4) | (((group == 1) as u32) << 3) | fc;
        let sr = self.enter_supervisor();
        self.exception_group = 0;
        if self.r[15] & 1 != 0 {
            self.halt("double bus fault: odd supervisor stack pointer during an address error");
            return;
        }
        // The stack pointer is even, so none of these can fail.
        let _ = self.push32(bus, saved_pc);
        let _ = self.push16(bus, sr);
        let _ = self.push16(bus, self.opcode);
        let _ = self.push32(bus, addr);
        let _ = self.push16(bus, status_word);
        let target = self.long_at(bus, 3 * 4);
        if target & 1 != 0 {
            self.halt("double bus fault: odd address error vector");
            return;
        }
        self.pc = target;
        // Table 8-14: Address Error = 50(4/7) clock periods.
        self.cycles += 50;
        self.exception_group = -1;
    }

    /// ORI, ANDI, SUBI, ADDI, EORI, CMPI. `KIND` is bits 11 to 9 of the instruction.
    fn immediate<B: Bus, const KIND: u32, const SIZE: u32>(&mut self, bus: &mut B, op: u32) -> Step {
        let imm = self.fetch_imm(bus, SIZE);
        let direct = ea(op) == 0;
        let dst = if direct { self.get_d(op, SIZE) } else { self.read_op(bus, op, SIZE)? };
        let res = match KIND {
            2 | 6 => self.sub_op(imm, dst, 0, SIZE),
            3 => self.add_op(imm, dst, 0, SIZE),
            _ => {
                let res = match KIND {
                    0 => dst | imm,
                    1 => dst & imm,
                    _ => dst ^ imm,
                };
                self.logic(res, SIZE);
                res
            }
        };
        if KIND == 6 {
            self.z = (res == 0) as u32;
            self.cycles += by_size(SIZE, if direct { 14 } else { 12 }, 8);
            return Ok(());
        }
        if KIND == 2 || KIND == 3 {
            self.set_zx(res);
        }
        self.write_op(bus, op, SIZE, res)?;
        self.cycles += if direct { by_size(SIZE, 16, 8) } else { by_size(SIZE, 20, 12) };
        Ok(())
    }

    /// ORI, ANDI, EORI to CCR (byte) or SR (word).
    fn immediate_sr<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let byte = op & 0x40 == 0;
        if !byte && self.s == 0 {
            return self.privilege(bus);
        }
        let imm = self.fetch16(bus);
        let old = if byte { self.get_ccr() } else { self.get_sr() };
        let res = match (op >> 9) & 7 {
            0 => old | imm,
            1 => old & imm,
            _ => old ^ imm,
        };
        if byte {
            self.set_ccr(res);
        } else {
            self.set_sr(res);
            self.after_sr_change(bus)?;
        }
        self.cycles += 20;
        Ok(())
    }

    /// BTST, BCHG, BCLR, BSET. `STATIC`: the bit number is in the instruction, otherwise in a register.
    fn bit<B: Bus, const STATIC: bool>(&mut self, bus: &mut B, op: u32) -> Step {
        let bit = if STATIC { self.fetch16(bus) } else { self.r[((op >> 9) & 7) as usize] };
        let extra = if STATIC { 4 } else { 0 };
        let kind = (op >> 6) & 3;
        let changed = |v: u32, m: u32| match kind {
            0 => v,
            1 => v ^ m,
            2 => v & !m,
            _ => v | m,
        };
        if ea(op) == 0 {
            let m = 1 << (bit & 31);
            let d = &mut self.r[(op & 7) as usize];
            self.z = (*d & m == 0) as u32;
            *d = changed(*d, m);
            // BCHG, BCLR and BSET take two cycles longer when the bit is in the upper word.
            let high = if kind != 0 && bit & 31 > 15 { 2 } else { 0 };
            self.cycles += if kind == 2 { 8 } else { 6 } + extra + high;
            return Ok(());
        }
        let v = self.read_op(bus, op, 1)?;
        let m = 1 << (bit & 7);
        self.z = (v & m == 0) as u32;
        if kind == 0 {
            self.cycles += 4 + extra;
            return Ok(());
        }
        self.write_op(bus, op, 1, changed(v, m))?;
        self.cycles += 8 + extra;
        Ok(())
    }

    fn movep<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let dreg = (op >> 9) & 7;
        let disp = sext16(self.fetch16(bus));
        let a = self.get_a(op).wrapping_add(disp);
        let bytes = if op & 0x40 == 0 { 2 } else { 4 };
        if op & 0x80 == 0 {
            let mut v = 0;
            for i in 0..bytes {
                v = (v << 8) | self.rd8(bus, a.wrapping_add(2 * i));
            }
            self.set_d(dreg, bytes, v);
        } else {
            let v = self.r[dreg as usize];
            for i in 0..bytes {
                self.wr8(bus, a.wrapping_add(2 * i), v >> (8 * (bytes - 1 - i)));
            }
        }
        self.cycles += by_size(bytes, 24, 16);
        Ok(())
    }

    fn move_to_d<B: Bus, const SIZE: u32, const EA: usize>(&mut self, bus: &mut B, op: u32) -> Step {
        let (src, _) = self.operand(bus, EA, op & 7, SIZE)?;
        self.logic(src, SIZE);
        self.set_d(op >> 9, SIZE, src);
        self.cycles += 4;
        Ok(())
    }

    fn move_to_memory<B: Bus, const SIZE: u32, const EA: usize>(&mut self, bus: &mut B, op: u32) -> Step {
        let (src, _) = self.operand(bus, EA, op & 7, SIZE)?;
        let reg = (op >> 9) & 7;
        let mode = (op >> 6) & 7;
        let e = if mode < 7 { mode } else { 7 + (reg & 1) } as usize;
        let a = self.address(bus, e, reg, SIZE);
        self.wr(bus, a, SIZE, src)?;
        self.logic(src, SIZE);
        self.cycles += 4 + by_size(SIZE, MOVE_DST_L[e], MOVE_DST_BW[e]);
        Ok(())
    }

    fn move_to_a<B: Bus, const SIZE: u32>(&mut self, bus: &mut B, op: u32) -> Step {
        let src = self.read_op(bus, op, SIZE)?;
        self.set_a(op >> 9, if SIZE == 2 { sext16(src) } else { src });
        self.cycles += 4;
        Ok(())
    }

    fn moveq<B: Bus>(&mut self, _bus: &mut B, op: u32) -> Step {
        let v = sext8(op);
        self.r[((op >> 9) & 7) as usize] = v;
        self.logic(v, 4);
        self.cycles += 4;
        Ok(())
    }

    fn lea<B: Bus, const EA: usize>(&mut self, bus: &mut B, op: u32) -> Step {
        let a = self.address(bus, EA, op & 7, 4);
        self.set_a(op >> 9, a);
        self.cycles += LEA_CYC[EA];
        Ok(())
    }

    fn chk<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let bound = self.read_op(bus, op, 2)? as i16;
        let d = self.r[((op >> 9) & 7) as usize] as i16;
        self.cycles += 10;
        if d >= 0 && d <= bound {
            return Ok(());
        }
        self.n = (d < 0) as u32;
        self.exception(bus, 6, 30, self.pc)
    }

    /// NEGX, CLR, NEG, NOT. On the 68000 CLR reads its operand too before writing it.
    fn unary<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let size = 1 << ((op >> 6) & 3);
        let dst = self.read_op(bus, op, size)?;
        let res = match (op >> 9) & 3 {
            0 => {
                let res = self.sub_op(dst, 0, self.x, size);
                self.clear_zx(res);
                res
            }
            1 => {
                self.logic(0, size);
                0
            }
            2 => {
                let res = self.sub_op(dst, 0, 0, size);
                self.set_zx(res);
                res
            }
            _ => {
                let res = !dst & MASK[(size & 7) as usize];
                self.logic(res, size);
                res
            }
        };
        self.write_op(bus, op, size, res)?;
        self.cycles += if ea(op) == 0 { by_size(size, 6, 4) } else { by_size(size, 12, 8) };
        Ok(())
    }

    fn move_from_sr<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        if ea(op) == 0 {
            self.set_d(op, 2, self.get_sr());
            self.cycles += 6;
        } else {
            self.read_op(bus, op, 2)?;
            self.write_op(bus, op, 2, self.get_sr())?;
            self.cycles += 8;
        }
        Ok(())
    }

    fn move_to_ccr<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let v = self.read_op(bus, op, 2)?;
        self.set_ccr(v);
        self.cycles += 12;
        Ok(())
    }

    fn move_to_sr<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        if self.s == 0 {
            return self.privilege(bus);
        }
        let v = self.read_op(bus, op, 2)?;
        self.set_sr(v);
        self.after_sr_change(bus)?;
        self.cycles += 12;
        Ok(())
    }

    /// The BCD arithmetic and flag handling follow Musashi (MIT licence).
    fn nbcd<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let dst = self.read_op(bus, op, 1)?;
        let mut res = 0x9a_u32.wrapping_sub(dst).wrapping_sub(self.x) & 0xff;
        if res != 0x9a {
            let v = !res;
            if res & 0x0f == 0x0a {
                res = (res & 0xf0) + 0x10;
            }
            res &= 0xff;
            self.v = ((v & res) >> 7) & 1;
            self.write_op(bus, op, 1, res)?;
            if res != 0 {
                self.z = 0;
            }
            self.c = 1;
            self.x = 1;
        } else {
            self.v = 0;
            self.c = 0;
            self.x = 0;
        }
        self.n = (res >> 7) & 1;
        self.cycles += if ea(op) == 0 { 6 } else { 8 };
        Ok(())
    }

    fn swap<B: Bus>(&mut self, _bus: &mut B, op: u32) -> Step {
        let d = &mut self.r[(op & 7) as usize];
        *d = d.rotate_left(16);
        let res = *d;
        self.logic(res, 4);
        self.cycles += 4;
        Ok(())
    }

    fn ext<B: Bus>(&mut self, _bus: &mut B, op: u32) -> Step {
        let size = if op & 0x40 == 0 { 2 } else { 4 };
        let v = self.r[(op & 7) as usize];
        let res = if size == 2 { sext8(v) & 0xffff } else { sext16(v) };
        self.set_d(op, size, res);
        self.logic(res, size);
        self.cycles += 4;
        Ok(())
    }

    fn pea<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let a = self.any_address(bus, op, 4);
        self.push32(bus, a)?;
        self.cycles += PEA_CYC[ea(op) % 12];
        Ok(())
    }

    fn movem_to_memory<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let size = if op & 0x40 == 0 { 2 } else { 4 };
        let mut list = self.fetch16(bus);
        let time = MOVEM_RM[ea(op) % 12] + list.count_ones() as i64 * by_size(size, 8, 4);
        if ea(op) == 4 {
            let mut a = self.get_a(op);
            while list != 0 {
                a = a.wrapping_sub(size);
                let i = 15 - (list.trailing_zeros() & 15);
                self.wr(bus, a, size, self.r[i as usize])?;
                list &= list - 1;
            }
            self.set_a(op, a);
        } else {
            let mut a = self.any_address(bus, op, size);
            while list != 0 {
                self.wr(bus, a, size, self.r[(list.trailing_zeros() & 15) as usize])?;
                a = a.wrapping_add(size);
                list &= list - 1;
            }
        }
        self.cycles += time;
        Ok(())
    }

    fn movem_to_registers<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let size = if op & 0x40 == 0 { 2 } else { 4 };
        let mut list = self.fetch16(bus);
        let time = MOVEM_MR[ea(op) % 12] + list.count_ones() as i64 * by_size(size, 8, 4);
        let mut a = if ea(op) == 3 { self.get_a(op) } else { self.any_address(bus, op, size) };
        while list != 0 {
            let v = self.rd(bus, a, size, ea(op) >= 9)?;
            self.r[(list.trailing_zeros() & 15) as usize] = if size == 2 { sext16(v) } else { v };
            a = a.wrapping_add(size);
            list &= list - 1;
        }
        if ea(op) == 3 {
            self.set_a(op, a);
        }
        self.cycles += time;
        Ok(())
    }

    fn tst<B: Bus, const SIZE: u32, const EA: usize>(&mut self, bus: &mut B, op: u32) -> Step {
        let (v, _) = self.operand(bus, EA, op & 7, SIZE)?;
        self.logic(v, SIZE);
        self.cycles += 4;
        Ok(())
    }

    fn tas<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let v = self.read_op(bus, op, 1)?;
        self.logic(v, 1);
        if ea(op) == 0 {
            self.set_d(op, 1, v | 0x80);
            self.cycles += 4;
        } else {
            if B::TAS_WRITES {
                self.write_op(bus, op, 1, v | 0x80)?;
            }
            self.cycles += 10;
        }
        Ok(())
    }

    fn jsr<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let a = self.any_address(bus, op, 4);
        if a & 1 != 0 {
            return self.fault_prog_read(a);
        }
        self.push32(bus, self.pc)?;
        self.pc = a;
        self.cycles += JSR_CYC[ea(op) % 12];
        Ok(())
    }

    fn jmp<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let a = self.any_address(bus, op, 4);
        self.jump_to(a)?;
        self.cycles += JMP_CYC[ea(op) % 12];
        Ok(())
    }

    fn rts<B: Bus>(&mut self, bus: &mut B, _op: u32) -> Step {
        let target = self.pop32(bus)?;
        self.jump_to(target)?;
        self.cycles += 16;
        Ok(())
    }

    fn trap<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        self.exception(bus, 32 + (op & 15), 34, self.pc)
    }

    fn link<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        self.push32(bus, self.get_a(op))?;
        self.set_a(op, self.r[15]);
        let disp = sext16(self.fetch16(bus));
        self.r[15] = self.r[15].wrapping_add(disp);
        self.cycles += 16;
        Ok(())
    }

    fn unlk<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        self.r[15] = self.get_a(op);
        let v = self.pop32(bus)?;
        self.set_a(op, v);
        self.cycles += 12;
        Ok(())
    }

    /// MOVE USP, RESET, STOP and RTE, for the supervisor only.
    fn privileged<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        if self.s == 0 {
            return self.privilege(bus);
        }
        match op & 0x1f {
            0x10 => {
                // RESET has no effect on the other chips here.
                self.cycles += 132;
            }
            0x12 => {
                // STOP
                let sr = self.fetch16(bus);
                self.set_sr(sr);
                self.stopped = true;
                self.cycles += 4;
            }
            0x13 => {
                // RTE
                let sr = self.pop16(bus)?;
                let target = self.pop32(bus)?;
                self.set_sr(sr);
                self.jump_to(target)?;
                self.after_sr_change(bus)?;
                self.cycles += 20;
            }
            _ => {
                if op & 8 == 0 {
                    self.other_sp = self.get_a(op);
                } else {
                    self.set_a(op, self.other_sp);
                }
                self.cycles += 4;
            }
        }
        Ok(())
    }

    fn nop<B: Bus>(&mut self, _bus: &mut B, _op: u32) -> Step {
        self.cycles += 4;
        Ok(())
    }

    fn trapv<B: Bus>(&mut self, bus: &mut B, _op: u32) -> Step {
        if self.v != 0 {
            return self.exception(bus, 7, 34, self.pc);
        }
        self.cycles += 4;
        Ok(())
    }

    fn rtr<B: Bus>(&mut self, bus: &mut B, _op: u32) -> Step {
        let ccr = self.pop16(bus)?;
        let target = self.pop32(bus)?;
        self.set_ccr(ccr);
        self.jump_to(target)?;
        self.cycles += 20;
        Ok(())
    }

    /// Line A and line F opcodes, each with a vector of its own.
    fn line_a_or_f<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        self.exception(bus, if op >> 12 == 10 { 10 } else { 11 }, 34, self.opcode_pc)
    }

    fn illegal<B: Bus>(&mut self, bus: &mut B, _op: u32) -> Step {
        self.exception(bus, 4, 34, self.opcode_pc)
    }

    fn quick<B: Bus, const SUB: u32, const SIZE: u32>(&mut self, bus: &mut B, op: u32) -> Step {
        let direct = ea(op) == 0;
        let data = quick_data(op);
        let dst = if direct { self.get_d(op, SIZE) } else { self.read_op(bus, op, SIZE)? };
        let res = if SUB != 0 { self.sub_op(data, dst, 0, SIZE) } else { self.add_op(data, dst, 0, SIZE) };
        self.set_zx(res);
        self.write_op(bus, op, SIZE, res)?;
        self.cycles += if direct { by_size(SIZE, 8, 4) } else { by_size(SIZE, 12, 8) };
        Ok(())
    }

    fn quick_a<B: Bus>(&mut self, _bus: &mut B, op: u32) -> Step {
        let a = self.get_a(op);
        let data = quick_data(op);
        self.set_a(op, if op & 0x100 != 0 { a.wrapping_sub(data) } else { a.wrapping_add(data) });
        self.cycles += 8;
        Ok(())
    }

    fn scc<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let take = self.cond(op >> 8);
        let res = if take { 0xff } else { 0 };
        if ea(op) == 0 {
            self.set_d(op, 1, res);
            self.cycles += if take { 6 } else { 4 };
        } else {
            self.read_op(bus, op, 1)?;
            self.write_op(bus, op, 1, res)?;
            self.cycles += 8;
        }
        Ok(())
    }

    /// DBcc. `COUNTS_ONLY` is DBRA (DBF): its condition is never true.
    fn dbcc<B: Bus, const COUNTS_ONLY: bool>(&mut self, bus: &mut B, op: u32) -> Step {
        let base = self.pc;
        let disp = sext16(self.fetch16(bus));
        if !COUNTS_ONLY && self.cond(op >> 8) {
            self.cycles += 12;
            return Ok(());
        }
        let count = self.r[(op & 7) as usize].wrapping_sub(1) & 0xffff;
        self.set_d(op, 2, count);
        if count != 0xffff {
            self.jump_to(base.wrapping_add(disp))?;
            self.cycles += 10;
        } else {
            self.cycles += 14;
        }
        Ok(())
    }

    fn branch<B: Bus, const CC: u32>(&mut self, bus: &mut B, op: u32) -> Step {
        let base = self.pc;
        let mut disp = sext8(op);
        let wide = disp == 0;
        if wide {
            disp = sext16(self.fetch16(bus));
        }
        if !self.cond(CC) {
            self.cycles += if wide { 12 } else { 8 };
            return Ok(());
        }
        self.jump_to(base.wrapping_add(disp))?;
        self.cycles += 10;
        if disp >> 31 != 0 {
            // Possibly an idle loop.
            self.pause();
        }
        Ok(())
    }

    fn bsr<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let base = self.pc;
        let mut disp = sext8(op);
        if disp == 0 {
            disp = sext16(self.fetch16(bus));
        }
        let target = base.wrapping_add(disp);
        if target & 1 != 0 {
            return self.fault_prog_read(target);
        }
        self.push32(bus, self.pc)?;
        self.pc = target;
        self.cycles += 18;
        Ok(())
    }

    /// OR, SUB, CMP, AND, ADD (`KIND` 0 to 4) of any operand to a data register.
    fn alu_to_d<B: Bus, const KIND: u32, const SIZE: u32>(&mut self, bus: &mut B, op: u32) -> Step {
        let e = ea(op);
        let s = if e == 0 { self.get_d(op, SIZE) } else { self.read_op(bus, op, SIZE)? };
        let d = self.get_d(op >> 9, SIZE);
        let res = match KIND {
            1 | 2 => self.sub_op(s, d, 0, SIZE),
            4 => self.add_op(s, d, 0, SIZE),
            _ => {
                let res = if KIND == 0 { s | d } else { s & d };
                self.logic(res, SIZE);
                res
            }
        };
        if KIND == 2 {
            self.z = (res == 0) as u32;
            self.cycles += by_size(SIZE, 6, 4);
            return Ok(());
        }
        if KIND == 1 || KIND == 4 {
            self.set_zx(res);
        }
        self.set_d(op >> 9, SIZE, res);
        self.cycles += by_size(SIZE, if e <= 1 || e == IMMEDIATE { 8 } else { 6 }, 4);
        Ok(())
    }

    /// OR, SUB, EOR, AND, ADD of a data register to an operand in memory; EOR also to a data register.
    fn alu_to_memory<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let size = 1 << ((op >> 6) & 3);
        let dst = self.read_op(bus, op, size)?;
        let d = self.get_d(op >> 9, size);
        let res = match op >> 12 {
            0x9 => self.sub_op(d, dst, 0, size),
            0xd => self.add_op(d, dst, 0, size),
            kind => {
                let res = match kind {
                    0x8 => dst | d,
                    0xb => dst ^ d,
                    _ => dst & d,
                };
                self.logic(res, size);
                res
            }
        };
        if op >> 12 & 3 == 1 {
            self.set_zx(res);
        }
        self.write_op(bus, op, size, res)?;
        self.cycles += if ea(op) == 0 { by_size(size, 8, 4) } else { by_size(size, 12, 8) };
        Ok(())
    }

    /// SUBA, CMPA, ADDA.
    fn alu_to_a<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let e = ea(op);
        let short = op & 0x100 == 0;
        let mut src = self.read_op(bus, op, if short { 2 } else { 4 })?;
        if short {
            src = sext16(src);
        }
        let a = self.get_a(op >> 9);
        if op >> 12 == 0xb {
            let res = self.sub_op(src, a, 0, 4);
            self.z = (res == 0) as u32;
            self.cycles += 6;
            return Ok(());
        }
        self.set_a(op >> 9, if op >> 12 == 0xd { a.wrapping_add(src) } else { a.wrapping_sub(src) });
        self.cycles += if short || e <= 1 || e == IMMEDIATE { 8 } else { 6 };
        Ok(())
    }

    /// ADDX, SUBX, register or -(Ay),-(Ax) form.
    fn alu_x<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let size = 1 << ((op >> 6) & 3);
        let memory = op & 8 != 0;
        let (src, dst);
        let mut da = 0;
        if memory {
            let sa = self.address(bus, 4, op & 7, size);
            src = self.rd(bus, sa, size, false)?;
            da = self.address(bus, 4, (op >> 9) & 7, size);
            dst = self.rd(bus, da, size, false)?;
        } else {
            src = self.get_d(op, size);
            dst = self.get_d(op >> 9, size);
        }
        let x = self.x;
        let res = if op >> 12 == 0xd { self.add_op(src, dst, x, size) } else { self.sub_op(src, dst, x, size) };
        self.clear_zx(res);
        if memory {
            self.wr(bus, da, size, res)?;
            self.cycles += by_size(size, 30, 18);
        } else {
            self.set_d(op >> 9, size, res);
            self.cycles += by_size(size, 8, 4);
        }
        Ok(())
    }

    fn cmpm<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let size = 1 << ((op >> 6) & 3);
        let sa = self.address(bus, 3, op & 7, size);
        let src = self.rd(bus, sa, size, false)?;
        let da = self.address(bus, 3, (op >> 9) & 7, size);
        let dst = self.rd(bus, da, size, false)?;
        let res = self.sub_op(src, dst, 0, size);
        self.z = (res == 0) as u32;
        self.cycles += by_size(size, 20, 12);
        Ok(())
    }

    fn exg<B: Bus>(&mut self, _bus: &mut B, op: u32) -> Step {
        let (x, y) = (((op >> 9) & 7) as usize, (op & 7) as usize);
        let (a, b) = match op & 0xf8 {
            0x40 => (x, y),
            0x48 => (8 + x, 8 + y),
            _ => (x, 8 + y),
        };
        self.r.swap(a, b);
        self.cycles += 6;
        Ok(())
    }

    fn mul<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let src = self.read_op(bus, op, 2)?;
        let d = &mut self.r[((op >> 9) & 7) as usize];
        let res;
        let bits;
        if op & 0x100 != 0 {
            res = sext16(src).wrapping_mul(sext16(*d));
            bits = ((src << 1) ^ src) & 0xffff;
        } else {
            res = src * (*d & 0xffff);
            bits = src;
        }
        *d = res;
        self.cycles += 38 + 2 * bits.count_ones() as i64;
        self.logic(res, 4);
        Ok(())
    }

    fn div<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let src = self.read_op(bus, op, 2)?;
        if src == 0 {
            return self.exception(bus, 5, 38, self.pc);
        }
        self.c = 0;
        let dreg = ((op >> 9) & 7) as usize;
        let dividend = self.r[dreg];
        let (q, rem, overflow);
        if op & 0x100 != 0 {
            let (dividend, divisor) = (dividend as i32, src as i16 as i32);
            self.cycles += divs_cycles(dividend, divisor);
            let quot = dividend.wrapping_div(divisor);
            overflow = quot as i16 as i32 != quot;
            q = quot as u32 & 0xffff;
            rem = dividend.wrapping_rem(divisor) as u32;
        } else {
            self.cycles += divu_cycles(dividend, src);
            q = dividend / src;
            overflow = q > 0xffff;
            rem = dividend % src;
        }
        if overflow {
            self.v = 1;
            self.n = 1;
            return Ok(());
        }
        self.r[dreg] = (rem << 16) | q;
        self.n = q >> 15;
        self.z = (q == 0) as u32;
        self.v = 0;
        Ok(())
    }

    /// ABCD or SBCD, register or -(Ay),-(Ax) form. The BCD arithmetic and flag handling follow Musashi (MIT licence).
    fn bcd<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let is_add = op >> 12 == 0xc;
        let memory = op & 8 != 0;
        let src;
        let dst;
        let mut da = 0;
        if memory {
            let sa = self.address(bus, 4, op & 7, 1);
            src = self.rd8(bus, sa);
            da = self.address(bus, 4, (op >> 9) & 7, 1);
            dst = self.rd8(bus, da);
        } else {
            src = self.get_d(op, 1);
            dst = self.get_d(op >> 9, 1);
        }
        let mut res;
        let v;
        if is_add {
            res = (src & 0x0f) + (dst & 0x0f) + self.x;
            v = !res;
            if res > 9 {
                res += 6;
            }
            res += (src & 0xf0) + (dst & 0xf0);
            self.c = (res > 0x99) as u32;
            if self.c != 0 {
                res = res.wrapping_sub(0xa0);
            }
        } else {
            res = (dst & 0x0f).wrapping_sub(src & 0x0f).wrapping_sub(self.x);
            v = !res;
            if res > 9 {
                res = res.wrapping_sub(6);
            }
            res = res.wrapping_add(dst & 0xf0).wrapping_sub(src & 0xf0);
            self.c = (res > 0x99) as u32;
            if self.c != 0 {
                res = res.wrapping_add(0xa0);
            }
        }
        res &= 0xff;
        self.v = ((v & res) >> 7) & 1;
        self.n = (res >> 7) & 1;
        self.clear_zx(res);
        if memory {
            self.wr8(bus, da, res);
            self.cycles += 18;
        } else {
            self.set_d(op >> 9, 1, res);
            self.cycles += 6;
        }
        Ok(())
    }

    /// The memory form: a word, by one bit.
    fn shift_memory<B: Bus>(&mut self, bus: &mut B, op: u32) -> Step {
        let v = self.read_op(bus, op, 2)?;
        let res = self.shift((op >> 9) & 3, op & 0x100 != 0, 1, v, 2);
        self.write_op(bus, op, 2, res)?;
        self.cycles += 8;
        Ok(())
    }

    /// `KIND` as for `shift`, plus 4 for a left shift.
    fn shift_d<B: Bus, const KIND: u32, const SIZE: u32>(&mut self, _bus: &mut B, op: u32) -> Step {
        let count = if op & 0x20 != 0 { self.r[((op >> 9) & 7) as usize] & 63 } else { quick_data(op) };
        let res = self.shift(KIND & 3, KIND & 4 != 0, count, self.get_d(op, SIZE), SIZE);
        self.set_d(op, SIZE, res);
        self.cycles += by_size(SIZE, 8, 6) + 2 * count as i64;
        Ok(())
    }

    /// `kind`: 0 arithmetic, 1 logical, 2 rotate through X, 3 rotate. `count` is 0 to 63.
    #[inline(always)]
    fn shift(&mut self, kind: u32, left: bool, count: u32, v: u32, size: u32) -> u32 {
        let width = 8 * size;
        let mask = MASK[(size & 7) as usize];
        let mut overflow = 0;
        let mut carry;
        let res;
        match kind {
            0 | 1 => {
                if left {
                    let wide = (v as u64) << count;
                    res = wide as u32 & mask;
                    carry = (wide >> width) as u32 & 1;
                    if kind == 0 {
                        // V is set when the sign bit changed at any time during the shift: when the bits that passed
                        // through it, including the zeros shifted in, are not all the same.
                        overflow = if count < width {
                            let passed = v >> (width - 1 - count);
                            (passed != 0 && passed as u64 != (2 << count) - 1) as u32
                        } else {
                            (v != 0) as u32
                        };
                    }
                } else {
                    // One place to the left first, so that the last bit out is bit 0.
                    let wide = if kind == 0 { ((v << (32 - width)) as i32 >> (32 - width)) as i64 } else { v as i64 };
                    let out = (wide << 1) >> count;
                    res = (out >> 1) as u32 & mask;
                    carry = out as u32 & 1;
                }
                if count != 0 {
                    self.x = carry;
                }
            }
            2 => {
                // X is one more bit above the others.
                let ring = width + 1;
                let n = count % ring;
                let n = if left || n == 0 { n } else { ring - n };
                let all = (self.x as u64) << width | v as u64;
                let turned = all << n | all >> (ring - n);
                res = turned as u32 & mask;
                carry = (turned >> width) as u32 & 1;
                self.x = carry;
            }
            _ => {
                let n = if left { count } else { count.wrapping_neg() } & (width - 1);
                let wide = (v as u64) << n;
                res = (wide | wide >> width) as u32 & mask;
                carry = if left { res & 1 } else { res >> (width - 1) };
                if count == 0 {
                    carry = 0;
                }
            }
        }
        self.c = carry;
        self.v = overflow;
        self.n = res >> (width - 1);
        self.z = (res == 0) as u32;
        res
    }
}

/// The count of 1 to 8 encoded in ADDQ, SUBQ and the shifts.
#[inline]
fn quick_data(op: u32) -> u32 {
    ((op >> 9).wrapping_sub(1) & 7) + 1
}

// Indices of the instruction handlers in `Handlers::ALL`. A handler specialised by size takes three entries, by
// addressing mode twelve, by both 36.
const ILLEGAL: usize = 0;
const LINE_A_OR_F: usize = 1;
const MOVEQ: usize = 2;
const MOVEP: usize = 3;
const BIT_STATIC: usize = 4;
const BIT_DYNAMIC: usize = 5;
const IMMEDIATE_SR: usize = 6;
const CHK: usize = 7;
const UNARY: usize = 8;
const MOVE_FROM_SR: usize = 9;
const MOVE_TO_CCR: usize = 10;
const MOVE_TO_SR: usize = 11;
const NBCD: usize = 12;
const SWAP: usize = 13;
const EXT: usize = 14;
const PEA: usize = 15;
const MOVEM_TO_MEMORY: usize = 16;
const MOVEM_TO_REGISTERS: usize = 17;
const TAS: usize = 18;
const JSR: usize = 19;
const JMP: usize = 20;
const RTS: usize = 21;
const TRAP: usize = 22;
const LINK: usize = 23;
const UNLK: usize = 24;
const PRIVILEGED: usize = 25;
const NOP: usize = 26;
const TRAPV: usize = 27;
const RTR: usize = 28;
const QUICK_A: usize = 29;
const SCC: usize = 30;
const DBCC: usize = 31;
const DBRA: usize = 32;
const ALU_TO_MEMORY: usize = 33;
const ALU_TO_A: usize = 34;
const ALU_X: usize = 35;
const CMPM: usize = 36;
const EXG: usize = 37;
const MUL: usize = 38;
const DIV: usize = 39;
const BCD: usize = 40;
const SHIFT_MEMORY: usize = 41;
const MOVE_TO_A: usize = 42; // word, long
/// One entry for each condition; BSR is encoded as condition F (never).
const BRANCH: usize = 45;
/// By kind and size.
const QUICK: usize = 61;
const ALU_TO_D: usize = 67;
const IMMEDIATES: usize = 82;
const LEA: usize = 103;
const TST: usize = 115;
const MOVE_TO_D: usize = 151;
const MOVE_TO_MEMORY: usize = 187;
const SHIFT_D: usize = 223;

type Handler<B> = fn(&mut M68k, &mut B, u32) -> Step;
struct Handlers<B>(core::marker::PhantomData<B>);

macro_rules! by_mode {
    ($all:ident, $at:expr, $f:ident $(, $size:literal)?) => {
        by_mode!($all, $at, $f, ($($size)?), 0 1 2 3 4 5 6 7 8 9 10 11)
    };
    ($all:ident, $at:expr, $f:ident, $size:tt, $($e:literal)*) => {
        $(by_mode!(@one $all, $at, $f, $size, $e);)*
    };
    (@one $all:ident, $at:expr, $f:ident, (), $e:literal) => { $all[$at + $e] = M68k::$f::<B, $e> };
    (@one $all:ident, $at:expr, $f:ident, ($size:literal), $e:literal) => { $all[$at + $e] = M68k::$f::<B, $size, $e> };
}
macro_rules! by_mode_and_size {
    ($all:ident, $at:expr, $f:ident) => {
        by_mode!($all, $at, $f, 1);
        by_mode!($all, $at + 12, $f, 2);
        by_mode!($all, $at + 24, $f, 4);
    };
}
macro_rules! by_kind_and_size {
    ($all:ident, $at:expr, $f:ident, $($kind:literal)*) => {
        $($all[$at + 3 * $kind] = M68k::$f::<B, $kind, 1>;
        $all[$at + 3 * $kind + 1] = M68k::$f::<B, $kind, 2>;
        $all[$at + 3 * $kind + 2] = M68k::$f::<B, $kind, 4>;)*
    };
}
macro_rules! branches {
    ($all:ident, $($cc:literal)*) => { $($all[BRANCH + $cc] = M68k::branch::<B, $cc>;)* };
}

impl<B: Bus> Handlers<B> {
    const ALL: &'static [Handler<B>; 256] = &Self::all();

    const fn all() -> [Handler<B>; 256] {
        let mut all: [Handler<B>; 256] = [M68k::illegal::<B>; 256];
        all[LINE_A_OR_F] = M68k::line_a_or_f::<B>;
        all[MOVEQ] = M68k::moveq::<B>;
        all[MOVEP] = M68k::movep::<B>;
        all[BIT_STATIC] = M68k::bit::<B, true>;
        all[BIT_DYNAMIC] = M68k::bit::<B, false>;
        all[IMMEDIATE_SR] = M68k::immediate_sr::<B>;
        all[CHK] = M68k::chk::<B>;
        all[UNARY] = M68k::unary::<B>;
        all[MOVE_FROM_SR] = M68k::move_from_sr::<B>;
        all[MOVE_TO_CCR] = M68k::move_to_ccr::<B>;
        all[MOVE_TO_SR] = M68k::move_to_sr::<B>;
        all[NBCD] = M68k::nbcd::<B>;
        all[SWAP] = M68k::swap::<B>;
        all[EXT] = M68k::ext::<B>;
        all[PEA] = M68k::pea::<B>;
        all[MOVEM_TO_MEMORY] = M68k::movem_to_memory::<B>;
        all[MOVEM_TO_REGISTERS] = M68k::movem_to_registers::<B>;
        all[TAS] = M68k::tas::<B>;
        all[JSR] = M68k::jsr::<B>;
        all[JMP] = M68k::jmp::<B>;
        all[RTS] = M68k::rts::<B>;
        all[TRAP] = M68k::trap::<B>;
        all[LINK] = M68k::link::<B>;
        all[UNLK] = M68k::unlk::<B>;
        all[PRIVILEGED] = M68k::privileged::<B>;
        all[NOP] = M68k::nop::<B>;
        all[TRAPV] = M68k::trapv::<B>;
        all[RTR] = M68k::rtr::<B>;
        all[QUICK_A] = M68k::quick_a::<B>;
        all[SCC] = M68k::scc::<B>;
        all[DBCC] = M68k::dbcc::<B, false>;
        all[DBRA] = M68k::dbcc::<B, true>;
        all[ALU_TO_MEMORY] = M68k::alu_to_memory::<B>;
        all[ALU_TO_A] = M68k::alu_to_a::<B>;
        all[ALU_X] = M68k::alu_x::<B>;
        all[CMPM] = M68k::cmpm::<B>;
        all[EXG] = M68k::exg::<B>;
        all[MUL] = M68k::mul::<B>;
        all[DIV] = M68k::div::<B>;
        all[BCD] = M68k::bcd::<B>;
        all[SHIFT_MEMORY] = M68k::shift_memory::<B>;
        all[MOVE_TO_A] = M68k::move_to_a::<B, 2>;
        all[MOVE_TO_A + 1] = M68k::move_to_a::<B, 4>;
        branches!(all, 0 2 3 4 5 6 7 8 9 10 11 12 13 14 15);
        all[BRANCH + 1] = M68k::bsr::<B>;
        by_kind_and_size!(all, QUICK, quick, 0 1);
        by_kind_and_size!(all, ALU_TO_D, alu_to_d, 0 1 2 3 4);
        by_kind_and_size!(all, IMMEDIATES, immediate, 0 1 2 3 5 6);
        by_kind_and_size!(all, SHIFT_D, shift_d, 0 1 2 3 4 5 6 7);
        by_mode!(all, LEA, lea);
        by_mode_and_size!(all, TST, tst);
        by_mode_and_size!(all, MOVE_TO_D, move_to_d);
        by_mode_and_size!(all, MOVE_TO_MEMORY, move_to_memory);
        all
    }
}

/// The index in `Handlers::ALL` for each opcode word.
static DECODED: [u8; 0x10000] = {
    let mut all = [0; 0x10000];
    let mut op = 0;
    while op < all.len() {
        all[op] = decode(op as u32) as u8;
        op += 1;
    }
    all
};

/// Decodes an opcode word; combinations with an addressing mode that does not exist are illegal.
const fn decode(op: u32) -> usize {
    let e = ea(op);
    let size = ((op >> 6) & 3) as usize;
    let kind = ((op >> 9) & 7) as usize;
    let bit8 = op & 0x100 != 0;
    let any = e <= IMMEDIATE;
    let data = any && e != 1;
    // Data alterable: not An, PC-relative or immediate.
    let alterable = data && e <= 8;
    let control = e == 2 || (e >= 5 && e <= 10);
    match op >> 12 {
        0 => match kind {
            _ if bit8 && e == 1 => MOVEP,
            _ if bit8 && (if size == 0 { data } else { alterable }) => BIT_DYNAMIC,
            _ if bit8 => ILLEGAL,
            4 if if size == 0 { data } else { alterable } => BIT_STATIC,
            4 | 7 => ILLEGAL,
            0 | 1 | 5 if e == IMMEDIATE && size < 2 => IMMEDIATE_SR,
            _ if alterable && size < 3 => IMMEDIATES + 3 * kind + size,
            _ => ILLEGAL,
        },
        group @ 1..=3 => {
            let size = match group {
                1 => 0,
                3 => 1,
                _ => 2,
            };
            match (op >> 6) & 7 {
                _ if !any || (size == 0 && e == 1) => ILLEGAL,
                0 => MOVE_TO_D + 12 * size + e,
                1 if size == 0 => ILLEGAL,
                1 => MOVE_TO_A + size - 1,
                7 if kind > 1 => ILLEGAL,
                _ => MOVE_TO_MEMORY + 12 * size + e,
            }
        }
        4 => match (kind, size) {
            (_, 3) if bit8 && control => LEA + e,
            (_, 2) if bit8 && data => CHK,
            _ if bit8 => ILLEGAL,
            (0, 3) if alterable => MOVE_FROM_SR,
            (2, 3) if data => MOVE_TO_CCR,
            (3, 3) if data => MOVE_TO_SR,
            (0..=3, 0..=2) if alterable => UNARY,
            (4, 0) if alterable => NBCD,
            (4, 1) if e == 0 => SWAP,
            (4, 1) if control => PEA,
            (4, 2 | 3) if e == 0 => EXT,
            (4, 2 | 3) if any && MOVEM_RM[e] != 0 => MOVEM_TO_MEMORY,
            (5, 3) if alterable => TAS,
            (5, 0..=2) if alterable => TST + 12 * size + e,
            (6, 2 | 3) if any && MOVEM_MR[e] != 0 => MOVEM_TO_REGISTERS,
            (7, 2) if control => JSR,
            (7, 3) if control => JMP,
            (7, 1) => match op & 0x3f {
                0x00..=0x0f => TRAP,
                0x10..=0x17 => LINK,
                0x18..=0x1f => UNLK,
                0x20..=0x2f | 0x30 | 0x32 | 0x33 => PRIVILEGED,
                0x31 => NOP,
                0x35 => RTS,
                0x36 => TRAPV,
                0x37 => RTR,
                _ => ILLEGAL,
            },
            _ => ILLEGAL,
        },
        5 => match size {
            3 if e == 1 => {
                if (op >> 8) & 15 == 1 {
                    DBRA
                } else {
                    DBCC
                }
            }
            3 if alterable => SCC,
            1 | 2 if e == 1 => QUICK_A,
            0..=2 if alterable => QUICK + 3 * bit8 as usize + size,
            _ => ILLEGAL,
        },
        6 => BRANCH + ((op >> 8) & 15) as usize,
        7 => {
            if bit8 {
                ILLEGAL
            } else {
                MOVEQ
            }
        }
        group @ (0x8 | 0xc) => match size {
            3 if data => {
                if group == 8 {
                    DIV
                } else {
                    MUL
                }
            }
            0 if bit8 && e <= 1 => BCD,
            1 if bit8 && e <= 1 && group == 0xc => EXG,
            2 if bit8 && e == 1 && group == 0xc => EXG,
            0..=2 if bit8 && alterable && e >= 2 => ALU_TO_MEMORY,
            0..=2 if !bit8 && data => ALU_TO_D + (if group == 8 { 0 } else { 9 }) + size,
            _ => ILLEGAL,
        },
        group @ (0x9 | 0xb | 0xd) => match size {
            3 if any => ALU_TO_A,
            0..=2 if bit8 && group == 0xb && e == 1 => CMPM,
            0..=2 if bit8 && group == 0xb && e == 0 => ALU_TO_MEMORY,
            0..=2 if bit8 && e <= 1 => ALU_X,
            0..=2 if bit8 && alterable => ALU_TO_MEMORY,
            0 if e == 1 => ILLEGAL,
            0..=2 if !bit8 && any => ALU_TO_D + (match group { 0x9 => 3, 0xb => 6, _ => 12 }) + size,
            _ => ILLEGAL,
        },
        0xe => match size {
            3 if op & 0x800 == 0 && alterable && e >= 2 => SHIFT_MEMORY,
            3 => ILLEGAL,
            _ => SHIFT_D + 3 * (((op >> 3) & 3) as usize + 4 * bit8 as usize) + size,
        },
        _ => LINE_A_OR_F,
    }
}

crate::state::keep!(M68k:
    r, pc, n, z, v, c, x, s, t, imask, other_sp, cycles, irq_level, stopped, halted, opcode_pc, opcode, irq_inhibit
);
