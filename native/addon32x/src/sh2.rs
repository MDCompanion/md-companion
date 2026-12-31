// SPDX-License-Identifier: GPL-3.0-only
//! The SH-2 processor (Hitachi SH7604), of which the 32X has two. Instructions, flags and cycle counts follow Hitachi's
//! SH-1/SH-2 Programming Manual; the DMA controller, divider and timers on the chip are in `onchip`.
//!
//! The cache is taken to always hold what memory holds, and its misses cost no time, so this processor is a little faster
//! than the real one. Slower areas (frame buffer, registers) do cost their waits. A short loop that only waits, with the
//! same registers and nothing written since its last pass, gives up the rest of its turn.

use crate::bus::{Bus, FRAME_BYTES, ROM_BYTES, SDRAM_BYTES};
use crate::onchip::OnChip;
use mdengine::state::keep;

/// Bit 29 of an address only means "past the cache"; the bits here tell the areas apart.
const AREA: u32 = 0xdf00_0000;
const SDRAM: u32 = 0x0600_0000;
const ROM: u32 = 0x0200_0000;
const FRAMES: u32 = 0x0400_0000;
const REGISTERS: u32 = 0;
/// The cache's memory, for programs that use it as fast RAM.
const CACHE: u32 = 0xc000_0000;
const ON_CHIP: u32 = 0xffff_fe00;
const CACHE_BYTES: usize = 0x1000;
/// Passes of a loop that does work before it is looked at again.
const LEAVE_ALONE: u32 = 24;

pub struct Sh2 {
    /// 0 for the master, 1 for the slave.
    pub index: usize,
    pub r: [u32; 16],
    /// The next instruction, and the one after it: a delayed branch changes only the second.
    pub pc: u32,
    pub next: u32,
    pub pr: u32,
    pub gbr: u32,
    pub vbr: u32,
    pub mach: u32,
    pub macl: u32,
    /// The parts of the status register, each 0 or 1, and the interrupt mask.
    pub t: u32,
    pub s: u32,
    pub q: u32,
    pub m: u32,
    pub imask: u32,
    pub sleeping: bool,
    /// The program ran into a word that is no instruction, or left the memory: it stops for good.
    pub halted: bool,
    /// Cycles left in this turn; below zero they come off the next one.
    pub left: i32,
    /// Cycles given so far: the time now is `total - left`.
    pub total: i64,
    /// The interrupt level that the 32X asks for (0: none).
    pub irl: u32,
    /// An interrupt above the mask is waiting.
    attention: bool,
    /// Set by every write, and by every read of something that changes by itself.
    pub touched: bool,
    pub chip: OnChip,
    pub cache: Box<[u8; CACHE_BYTES]>,
    /// The instruction that ran last: after some of them no interrupt is taken.
    last: u32,
    /// The DMA is in the middle of a unit.
    pub copying: bool,
    /// The last short backward jump, for `waiting`.
    loop_pc: u32,
    loop_miss: u32,
    loop_regs: [u32; 16],
}

keep!(Sh2: r, pc, next, pr, gbr, vbr, mach, macl, t, s, q, m, imask, sleeping, halted, left, total, chip, cache, last);

/// Whether an interrupt has to wait for the instruction after this one. From Hitachi's SH7604 Hardware Manual, section 4.6:
/// after a delayed branch, and after every move between a register and SR, GBR, VBR, MACH, MACL or PR.
fn holds(op: u32) -> bool {
    match op >> 12 {
        0 => matches!(op & 15, 2 | 10) || op & 0xdf == 0x03 || op & 0xdf == 0x0b,
        4 => 0x44cc >> (op & 15) & 1 != 0 || op & 0xdf == 0x0b,
        8 => op >> 8 & 0xd == 0xd,
        10 | 11 => true,
        _ => false,
    }
}

#[inline(always)]
pub fn get16<const N: usize>(from: &[u8; N], at: usize) -> u32 {
    let at = at & (N - 2);
    u16::from_be_bytes([from[at], from[at + 1]]) as u32
}

#[inline(always)]
pub fn get32<const N: usize>(from: &[u8; N], at: usize) -> u32 {
    let at = at & (N - 4);
    u32::from_be_bytes([from[at], from[at + 1], from[at + 2], from[at + 3]])
}

#[inline(always)]
pub fn put16<const N: usize>(to: &mut [u8; N], at: usize, v: u32) {
    let at = at & (N - 2);
    to[at..at + 2].copy_from_slice(&(v as u16).to_be_bytes());
}

#[inline(always)]
pub fn put32<const N: usize>(to: &mut [u8; N], at: usize, v: u32) {
    let at = at & (N - 4);
    to[at..at + 4].copy_from_slice(&v.to_be_bytes());
}

#[inline(always)]
fn signed8(v: u32) -> u32 {
    v as i8 as u32
}

#[inline(always)]
fn signed16(v: u32) -> u32 {
    v as i16 as u32
}

impl Sh2 {
    pub fn new(index: usize) -> Sh2 {
        let mut cpu = Sh2 {
            index,
            r: [0; 16],
            pc: 0,
            next: 2,
            pr: 0,
            gbr: 0,
            vbr: 0,
            mach: 0,
            macl: 0,
            t: 0,
            s: 0,
            q: 0,
            m: 0,
            imask: 15,
            sleeping: false,
            halted: false,
            left: 0,
            total: 0,
            irl: 0,
            attention: false,
            touched: true,
            chip: OnChip::default(),
            cache: vec![0; CACHE_BYTES].try_into().unwrap(),
            last: 0,
            copying: false,
            loop_pc: 0,
            loop_miss: 0,
            loop_regs: [0; 16],
        };
        cpu.reset_chip();
        cpu
    }

    /// Starts a program, with everything else as after a reset.
    pub fn start(&mut self, pc: u32, sp: u32, vbr: u32) {
        self.r = [0; 16];
        self.r[15] = sp;
        self.pc = pc;
        self.next = pc.wrapping_add(2);
        self.vbr = vbr;
        (self.gbr, self.pr, self.mach, self.macl) = (0, 0, 0, 0);
        (self.sleeping, self.halted, self.last) = (false, false, 0);
        self.reset_chip();
        self.set_sr(0xf0);
    }

    pub fn sr(&self) -> u32 {
        self.m << 9 | self.q << 8 | self.imask << 4 | self.s << 1 | self.t
    }

    pub fn set_sr(&mut self, v: u32) {
        self.m = v >> 9 & 1;
        self.q = v >> 8 & 1;
        self.imask = v >> 4 & 15;
        self.s = v >> 1 & 1;
        self.t = v & 1;
        self.update_irq();
    }

    /// To be called when a request or the mask changes.
    pub fn update_irq(&mut self) {
        self.attention = self.irl.max(self.chip.level) > self.imask;
    }

    pub fn set_irl(&mut self, level: u32) {
        self.irl = level;
        self.update_irq();
    }

    fn take_interrupt(&mut self, bus: &mut Bus) {
        let (mut level, mut vector) = (self.irl, 64 + (self.irl >> 1));
        if self.chip.level > level {
            (level, vector) = (self.chip.level, self.chip.vector);
        }
        self.exception(bus, vector);
        self.imask = level;
        self.left -= 13;
        self.sleeping = false;
        self.update_irq();
    }

    fn exception(&mut self, bus: &mut Bus, vector: u32) {
        for v in [self.sr(), self.pc] {
            self.r[15] = self.r[15].wrapping_sub(4);
            self.write32(bus, self.r[15], v);
        }
        self.pc = self.read32(bus, self.vbr.wrapping_add(vector * 4));
        self.next = self.pc.wrapping_add(2);
    }

    // Memory. The common areas are handled inline. `left` is `self.left`, which `execute` holds in a register: only the other
    // areas take time or look at it.

    #[inline(always)]
    fn load8(&mut self, bus: &mut Bus, left: &mut i32, a: u32) -> u32 {
        match a & AREA {
            SDRAM => bus.sdram[a as usize & (SDRAM_BYTES - 1)] as u32,
            ROM => bus.rom[a as usize & (ROM_BYTES - 1)] as u32,
            _ => self.outside(left, |cpu| cpu.far_read8(bus, a)),
        }
    }

    #[inline(always)]
    fn load16(&mut self, bus: &mut Bus, left: &mut i32, a: u32) -> u32 {
        match a & AREA {
            SDRAM => get16(&bus.sdram, a as usize),
            ROM => get16(&bus.rom, a as usize),
            _ => self.outside(left, |cpu| cpu.far_read16(bus, a)),
        }
    }

    #[inline(always)]
    fn load32(&mut self, bus: &mut Bus, left: &mut i32, a: u32) -> u32 {
        match a & AREA {
            SDRAM => get32(&bus.sdram, a as usize),
            ROM => get32(&bus.rom, a as usize),
            _ => self.outside(left, |cpu| cpu.far_read32(bus, a)),
        }
    }

    #[inline(always)]
    fn store8(&mut self, bus: &mut Bus, left: &mut i32, a: u32, v: u32) {
        self.touched = true;
        if a & AREA == SDRAM {
            bus.sdram[a as usize & (SDRAM_BYTES - 1)] = v as u8;
        } else {
            self.outside(left, |cpu| cpu.far_write8(bus, a, v & 0xff));
        }
    }

    #[inline(always)]
    fn store16(&mut self, bus: &mut Bus, left: &mut i32, a: u32, v: u32) {
        self.touched = true;
        if a & AREA == SDRAM {
            put16(&mut bus.sdram, a as usize, v);
        } else {
            self.outside(left, |cpu| cpu.far_write16(bus, a, v & 0xffff));
        }
    }

    #[inline(always)]
    fn store32(&mut self, bus: &mut Bus, left: &mut i32, a: u32, v: u32) {
        self.touched = true;
        if a & AREA == SDRAM {
            put32(&mut bus.sdram, a as usize, v);
        } else {
            self.outside(left, |cpu| cpu.far_write32(bus, a, v));
        }
    }

    #[inline(always)]
    fn outside<T>(&mut self, left: &mut i32, access: impl FnOnce(&mut Sh2) -> T) -> T {
        self.left = *left;
        let got = access(self);
        *left = self.left;
        got
    }

    pub fn read8(&mut self, bus: &mut Bus, a: u32) -> u32 {
        let mut left = self.left;
        self.load8(bus, &mut left, a)
    }

    pub fn write8(&mut self, bus: &mut Bus, a: u32, v: u32) {
        let mut left = self.left;
        self.store8(bus, &mut left, a, v);
    }

    pub fn read16(&mut self, bus: &mut Bus, a: u32) -> u32 {
        let mut left = self.left;
        self.load16(bus, &mut left, a)
    }

    pub fn write16(&mut self, bus: &mut Bus, a: u32, v: u32) {
        let mut left = self.left;
        self.store16(bus, &mut left, a, v);
    }

    pub fn read32(&mut self, bus: &mut Bus, a: u32) -> u32 {
        let mut left = self.left;
        self.load32(bus, &mut left, a)
    }

    pub fn write32(&mut self, bus: &mut Bus, a: u32, v: u32) {
        let mut left = self.left;
        self.store32(bus, &mut left, a, v);
    }

    #[inline(never)]
    fn far_read8(&mut self, bus: &mut Bus, a: u32) -> u32 {
        match a & AREA {
            FRAMES | REGISTERS => self.far_read16(bus, a) >> (8 * (!a & 1)) & 0xff,
            CACHE => self.cache[a as usize & (CACHE_BYTES - 1)] as u32,
            _ if a >= ON_CHIP => self.chip_read8(a & 0x1ff),
            _ => 0,
        }
    }

    #[inline(never)]
    fn far_read16(&mut self, bus: &mut Bus, a: u32) -> u32 {
        match a & AREA {
            FRAMES => {
                self.left -= 5;
                bus.frame_read16(a, true)
            }
            REGISTERS => {
                self.left -= 1;
                match a & 0x1fff_fffe {
                    o @ 0x4000..0x4400 => {
                        // Most registers change by themselves or by the other processors, but only between two turns.
                        // The queue of the FIFO moves on by being read.
                        self.touched |= o == 0x4012;
                        bus.sh_read(self.index, o & 0x3fe)
                    }
                    _ => 0,
                }
            }
            CACHE => get16(&self.cache, a as usize),
            _ if a >= ON_CHIP => self.chip_read16(a & 0x1fe),
            _ => 0,
        }
    }

    #[inline(never)]
    fn far_read32(&mut self, bus: &mut Bus, a: u32) -> u32 {
        match a & AREA {
            FRAMES | REGISTERS => self.far_read16(bus, a) << 16 | self.far_read16(bus, a.wrapping_add(2)),
            CACHE => get32(&self.cache, a as usize),
            _ if a >= ON_CHIP => self.chip_read32(a & 0x1fc),
            _ => 0,
        }
    }

    #[inline(never)]
    fn far_write8(&mut self, bus: &mut Bus, a: u32, v: u32) {
        match a & AREA {
            FRAMES => {
                self.left -= 2;
                bus.frame_write8(a, v, true);
            }
            REGISTERS => {
                self.left -= 1;
                if let o @ 0x4000..0x4400 = a & 0x1fff_ffff {
                    bus.sh_write8(self.index, o & 0x3ff, v);
                    self.set_irl(bus.level(self.index));
                }
            }
            CACHE => self.cache[a as usize & (CACHE_BYTES - 1)] = v as u8,
            _ if a >= ON_CHIP => self.chip_write8(bus, a & 0x1ff, v),
            _ => {}
        }
    }

    #[inline(never)]
    fn far_write16(&mut self, bus: &mut Bus, a: u32, v: u32) {
        match a & AREA {
            FRAMES => {
                self.left -= 2;
                bus.frame_write16(a, v, true);
            }
            REGISTERS => {
                self.left -= 1;
                if let o @ 0x4000..0x4400 = a & 0x1fff_fffe {
                    bus.sh_write16(self.index, o & 0x3fe, v);
                    self.set_irl(bus.level(self.index));
                }
            }
            CACHE => put16(&mut self.cache, a as usize, v),
            _ if a >= ON_CHIP => self.chip_write16(bus, a & 0x1fe, v),
            _ => {}
        }
    }

    #[inline(never)]
    fn far_write32(&mut self, bus: &mut Bus, a: u32, v: u32) {
        match a & AREA {
            CACHE => put32(&mut self.cache, a as usize, v),
            _ if a >= ON_CHIP => self.chip_write32(bus, a & 0x1fc, v),
            _ => {
                self.far_write16(bus, a, v >> 16);
                self.far_write16(bus, a.wrapping_add(2), v & 0xffff);
            }
        }
    }

    // Parts of single instructions.

    /// Pushes onto the stack at register `n`.
    #[inline(always)]
    fn push(&mut self, bus: &mut Bus, left: &mut i32, n: usize, v: u32) {
        self.r[n] = self.r[n].wrapping_sub(4);
        self.store32(bus, left, self.r[n], v);
    }

    #[inline(always)]
    fn pop(&mut self, bus: &mut Bus, left: &mut i32, n: usize) -> u32 {
        let v = self.load32(bus, left, self.r[n]);
        self.r[n] = self.r[n].wrapping_add(4);
        v
    }

    #[inline(always)]
    fn set_mac(&mut self, v: u64) {
        (self.mach, self.macl) = ((v >> 32) as u32, v as u32);
    }

    fn mac(&self) -> i64 {
        ((self.mach as u64) << 32 | self.macl as u64) as i64
    }

    fn mac_long(&mut self, a: u32, b: u32) {
        let product = a as i32 as i64 * b as i32 as i64;
        if self.s == 0 {
            self.set_mac(self.mac().wrapping_add(product) as u64);
            return;
        }
        // Saturating: the sum is limited to 48 bits, and the upper 16 of MACH repeat its sign.
        let old = self.mac() << 16 >> 16;
        self.set_mac(old.saturating_add(product).clamp(-(1 << 47), (1 << 47) - 1) as u64);
    }

    fn mac_word(&mut self, a: u32, b: u32) {
        let product = a as i16 as i32 * b as i16 as i32;
        if self.s == 0 {
            self.set_mac(self.mac().wrapping_add(product as i64) as u64);
            return;
        }
        let (sum, over) = (self.macl as i32).overflowing_add(product);
        self.macl = sum as u32;
        if over {
            self.macl = if product > 0 { i32::MAX } else { i32::MIN } as u32;
            self.mach |= 1;
        }
    }

    /// One step of a division: subtracts or adds the divisor by the signs of the step before.
    #[inline(always)]
    fn div1(&mut self, n: usize, m: usize) {
        let top = self.r[n] >> 31;
        let by = self.r[m];
        let from = self.r[n] << 1 | self.t;
        let (v, over) = if self.q == self.m { from.overflowing_sub(by) } else { from.overflowing_add(by) };
        self.r[n] = v;
        self.q = top ^ self.m ^ over as u32;
        self.t = (self.q == self.m) as u32;
    }

    /// Called where a `bf` or `bf/s` jumps back a few words. A loop that only counts a register down to 0 is not run pass by
    /// pass: all but the last two passes that fit into the turn are taken off at once. `end`: after its last word.
    #[inline(always)]
    fn counting(&mut self, bus: &mut Bus, left: &mut i32, target: u32, end: u32) -> bool {
        const NOP: u32 = 0x0009;
        // Every such loop begins with one of these.
        let first = self.program_word(bus, target);
        (first == NOP || first & 0xf0ff == 0x4010) && self.count_down(bus, left, target, end)
    }

    #[inline(never)]
    fn count_down(&mut self, bus: &mut Bus, left: &mut i32, target: u32, end: u32) -> bool {
        let (mut cycles, mut counter) = (0, None);
        for at in (target..end).step_by(2) {
            cycles += match self.program_word(bus, at) {
                0x0009 => 1,
                op if op & 0xf0ff == 0x4010 && counter.is_none() => {
                    counter = Some((op >> 8 & 15) as usize);
                    1
                }
                op if op >> 8 == 0x8b => 3,
                op if op >> 8 == 0x8f => 2,
                _ => return false,
            };
        }
        let Some(n) = counter.filter(|_| !self.attention) else { return false };
        let passes = self.r[n].saturating_sub(2).min(((*left - 1) / cycles).max(0) as u32);
        self.r[n] -= passes;
        *left -= passes as i32 * cycles;
        true
    }

    #[inline(always)]
    fn program_word(&self, bus: &Bus, a: u32) -> u32 {
        match a & AREA {
            SDRAM => get16(&bus.sdram, a as usize),
            ROM => get16(&bus.rom, a as usize),
            _ => get16(&self.cache, a as usize),
        }
    }

    /// Called at a short jump back. If nothing changed since the last pass, only waiting is left in this turn.
    #[inline(always)]
    fn waiting(&mut self, left: &mut i32, target: u32) {
        if self.loop_miss > 0 {
            self.loop_miss -= 1;
        } else {
            self.look_at_loop(left, target);
        }
    }

    #[inline(never)]
    fn look_at_loop(&mut self, left: &mut i32, target: u32) {
        if self.loop_pc != target {
            self.loop_pc = target;
            self.touched = false;
            self.loop_regs = self.r;
        } else if !self.touched && self.r == self.loop_regs {
            *left = (*left).min(0);
        } else {
            self.loop_miss = LEAVE_ALONE;
            self.loop_pc = 0;
        }
    }

    /// Runs for a turn of `cycles`.
    pub fn run(&mut self, bus: &mut Bus, cycles: i32) {
        self.total += cycles as i64;
        self.left += cycles;
        if self.halted {
            self.left = 0;
            return;
        }
        self.chip_advance();
        self.dma_advance(bus);
        if self.sleeping && !self.attention {
            self.left = self.left.min(0);
            return;
        }
        (self.loop_pc, self.loop_miss) = (0, 0);
        self.execute(bus);
    }

    fn execute(&mut self, bus: &mut Bus) {
        // `self.pc`, `self.next` and `self.left` are up to date only where something outside this loop looks at them.
        let mut here = self.pc;
        let mut next = self.next;
        let mut left = self.left;
        while left > 0 {
            if self.attention && next == here.wrapping_add(2) && !holds(self.last) {
                self.pc = here;
                self.outside(&mut left, |cpu| cpu.take_interrupt(bus));
                (here, next) = (self.pc, self.next);
            }
            let op = match here & AREA {
                SDRAM => get16(&bus.sdram, here as usize),
                ROM => get16(&bus.rom, here as usize),
                CACHE => get16(&self.cache, here as usize),
                _ => {
                    left = 0;
                    self.halted = true;
                    break;
                }
            };
            self.last = op;
            // From here on `pc` is what the manual calls PC, also in a delay slot.
            let pc = next.wrapping_add(2);
            here = next;
            next = pc;
            let n = (op >> 8 & 15) as usize;
            let m = (op >> 4 & 15) as usize;
            let disp4 = op & 15;
            let disp8 = op & 0xff;
            left -= 1;
            macro_rules! bad {
                () => {{
                    left = 0;
                    self.halted = true;
                    break;
                }};
            }
            // The upper digit of the word, then the lowest one, or in the groups 8 and C the second one: with that a single jump
            // finds almost every instruction.
            let low = if op & 0xb000 == 0x8000 { op >> 8 } else { op };
            match op >> 8 & 0xf0 | low & 15 {
                0x02 => {
                    self.r[n] = match m {
                        0 => self.sr(),
                        1 => self.gbr,
                        2 => self.vbr,
                        _ => bad!(),
                    }
                }
                0x03 => {
                    // bsrf, braf
                    left -= 1;
                    match m {
                        0 => self.pr = pc,
                        2 => {}
                        _ => bad!(),
                    }
                    next = pc.wrapping_add(self.r[n]);
                }
                0x04 => self.store8(bus, &mut left, self.r[n].wrapping_add(self.r[0]), self.r[m]),
                0x05 => self.store16(bus, &mut left, self.r[n].wrapping_add(self.r[0]), self.r[m]),
                0x06 => self.store32(bus, &mut left, self.r[n].wrapping_add(self.r[0]), self.r[m]),
                0x07 => {
                    left -= 1;
                    self.macl = self.r[n].wrapping_mul(self.r[m]);
                }
                0x08 => match op {
                    0x0008 => self.t = 0,
                    0x0018 => self.t = 1,
                    0x0028 => (self.mach, self.macl) = (0, 0),
                    _ => bad!(),
                },
                0x09 => match op {
                    0x0009 => {}
                    0x0019 => (self.m, self.q, self.t) = (0, 0, 0),
                    _ if m == 2 => self.r[n] = self.t,
                    _ => bad!(),
                },
                0x0a => {
                    self.r[n] = match m {
                        0 => self.mach,
                        1 => self.macl,
                        2 => self.pr,
                        _ => bad!(),
                    }
                }
                0x0b => match op {
                    0x000b => {
                        left -= 1;
                        next = self.pr;
                    }
                    0x001b => {
                        left -= 2;
                        self.sleeping = true;
                        if !self.attention {
                            left = left.min(0);
                            break;
                        }
                    }
                    0x002b => {
                        left -= 3;
                        next = self.pop(bus, &mut left, 15);
                        let sr = self.pop(bus, &mut left, 15);
                        self.set_sr(sr);
                    }
                    _ => bad!(),
                },
                0x0c => self.r[n] = signed8(self.load8(bus, &mut left, self.r[m].wrapping_add(self.r[0]))),
                0x0d => self.r[n] = signed16(self.load16(bus, &mut left, self.r[m].wrapping_add(self.r[0]))),
                0x0e => self.r[n] = self.load32(bus, &mut left, self.r[m].wrapping_add(self.r[0])),
                0x0f => {
                    left -= 2;
                    let a = self.pop(bus, &mut left, n);
                    let b = self.pop(bus, &mut left, m);
                    self.mac_long(a, b);
                }
                0x10..=0x1f => self.store32(bus, &mut left, self.r[n].wrapping_add(disp4 * 4), self.r[m]),
                0x20 => self.store8(bus, &mut left, self.r[n], self.r[m]),
                0x21 => self.store16(bus, &mut left, self.r[n], self.r[m]),
                0x22 => self.store32(bus, &mut left, self.r[n], self.r[m]),
                // With one register for both, its old value is written.
                0x24 => {
                    let v = self.r[m];
                    self.r[n] = self.r[n].wrapping_sub(1);
                    self.store8(bus, &mut left, self.r[n], v);
                }
                0x25 => {
                    let v = self.r[m];
                    self.r[n] = self.r[n].wrapping_sub(2);
                    self.store16(bus, &mut left, self.r[n], v);
                }
                0x26 => self.push(bus, &mut left, n, self.r[m]),
                0x27 => {
                    self.q = self.r[n] >> 31;
                    self.m = self.r[m] >> 31;
                    self.t = self.q ^ self.m;
                }
                0x28 => self.t = (self.r[n] & self.r[m] == 0) as u32,
                0x29 => self.r[n] &= self.r[m],
                0x2a => self.r[n] ^= self.r[m],
                0x2b => self.r[n] |= self.r[m],
                0x2c => {
                    // cmp/str: any of the four bytes the same
                    let x = self.r[n] ^ self.r[m];
                    self.t = x.to_ne_bytes().contains(&0) as u32;
                }
                0x2d => self.r[n] = self.r[m] << 16 | self.r[n] >> 16,
                0x2e => self.macl = (self.r[n] & 0xffff) * (self.r[m] & 0xffff),
                0x2f => self.macl = (self.r[n] as i16 as i32 * self.r[m] as i16 as i32) as u32,
                0x30 => self.t = (self.r[n] == self.r[m]) as u32,
                0x32 => self.t = (self.r[n] >= self.r[m]) as u32,
                0x33 => self.t = (self.r[n] as i32 >= self.r[m] as i32) as u32,
                0x34 => self.div1(n, m),
                0x35 => {
                    left -= 1;
                    self.set_mac(self.r[n] as u64 * self.r[m] as u64);
                }
                0x36 => self.t = (self.r[n] > self.r[m]) as u32,
                0x37 => self.t = (self.r[n] as i32 > self.r[m] as i32) as u32,
                0x38 => self.r[n] = self.r[n].wrapping_sub(self.r[m]),
                0x3a => {
                    let v = (self.r[n] as u64).wrapping_sub(self.r[m] as u64).wrapping_sub(self.t as u64);
                    self.r[n] = v as u32;
                    self.t = (v >> 32) as u32 & 1;
                }
                0x3b => {
                    let (v, over) = (self.r[n] as i32).overflowing_sub(self.r[m] as i32);
                    (self.r[n], self.t) = (v as u32, over as u32);
                }
                0x3c => self.r[n] = self.r[n].wrapping_add(self.r[m]),
                0x3d => {
                    left -= 1;
                    self.set_mac((self.r[n] as i32 as i64 * self.r[m] as i32 as i64) as u64);
                }
                0x3e => {
                    let v = self.r[n] as u64 + self.r[m] as u64 + self.t as u64;
                    (self.r[n], self.t) = (v as u32, (v >> 32) as u32);
                }
                0x3f => {
                    let (v, over) = (self.r[n] as i32).overflowing_add(self.r[m] as i32);
                    (self.r[n], self.t) = (v as u32, over as u32);
                }
                0x4f => {
                    left -= 1;
                    let a = self.load16(bus, &mut left, self.r[n]);
                    self.r[n] = self.r[n].wrapping_add(2);
                    let b = self.load16(bus, &mut left, self.r[m]);
                    self.r[m] = self.r[m].wrapping_add(2);
                    self.mac_word(a, b);
                }
                0x40..=0x4e => match op & 0xff {
                    // shll, shal
                    0x00 | 0x20 => {
                        self.t = self.r[n] >> 31;
                        self.r[n] <<= 1;
                    }
                    0x10 => {
                        self.r[n] = self.r[n].wrapping_sub(1);
                        self.t = (self.r[n] == 0) as u32;
                    }
                    0x01 => {
                        self.t = self.r[n] & 1;
                        self.r[n] >>= 1;
                    }
                    0x11 => self.t = (self.r[n] as i32 >= 0) as u32,
                    0x21 => {
                        self.t = self.r[n] & 1;
                        self.r[n] = (self.r[n] as i32 >> 1) as u32;
                    }
                    0x02 | 0x12 | 0x22 | 0x03 | 0x13 | 0x23 => {
                        left -= 1;
                        let v = match op & 0xff {
                            0x02 => self.mach,
                            0x12 => self.macl,
                            0x22 => self.pr,
                            0x03 => self.sr(),
                            0x13 => self.gbr,
                            _ => self.vbr,
                        };
                        self.push(bus, &mut left, n, v);
                    }
                    0x04 => {
                        self.t = self.r[n] >> 31;
                        self.r[n] = self.r[n].rotate_left(1);
                    }
                    0x24 => {
                        let v = self.r[n] << 1 | self.t;
                        self.t = self.r[n] >> 31;
                        self.r[n] = v;
                    }
                    0x05 => {
                        self.t = self.r[n] & 1;
                        self.r[n] = self.r[n].rotate_right(1);
                    }
                    0x15 => self.t = (self.r[n] as i32 > 0) as u32,
                    0x25 => {
                        let v = self.r[n] >> 1 | self.t << 31;
                        self.t = self.r[n] & 1;
                        self.r[n] = v;
                    }
                    0x06 => self.mach = self.pop(bus, &mut left, n),
                    0x16 => self.macl = self.pop(bus, &mut left, n),
                    0x26 => self.pr = self.pop(bus, &mut left, n),
                    0x07 => {
                        left -= 2;
                        let v = self.pop(bus, &mut left, n);
                        self.set_sr(v);
                    }
                    0x17 => {
                        left -= 2;
                        self.gbr = self.pop(bus, &mut left, n);
                    }
                    0x27 => {
                        left -= 2;
                        self.vbr = self.pop(bus, &mut left, n);
                    }
                    0x08 => self.r[n] <<= 2,
                    0x18 => self.r[n] <<= 8,
                    0x28 => self.r[n] <<= 16,
                    0x09 => self.r[n] >>= 2,
                    0x19 => self.r[n] >>= 8,
                    0x29 => self.r[n] >>= 16,
                    0x0a => self.mach = self.r[n],
                    0x1a => self.macl = self.r[n],
                    0x2a => self.pr = self.r[n],
                    0x0b => {
                        left -= 1;
                        self.pr = pc;
                        next = self.r[n];
                    }
                    0x1b => {
                        left -= 3;
                        let v = self.load8(bus, &mut left, self.r[n]);
                        self.t = (v == 0) as u32;
                        self.store8(bus, &mut left, self.r[n], v | 0x80);
                    }
                    0x2b => {
                        left -= 1;
                        next = self.r[n];
                    }
                    0x0e => self.set_sr(self.r[n]),
                    0x1e => self.gbr = self.r[n],
                    0x2e => self.vbr = self.r[n],
                    _ => bad!(),
                },
                0x50..=0x5f => self.r[n] = self.load32(bus, &mut left, self.r[m].wrapping_add(disp4 * 4)),
                0x60 => self.r[n] = signed8(self.load8(bus, &mut left, self.r[m])),
                0x61 => self.r[n] = signed16(self.load16(bus, &mut left, self.r[m])),
                0x62 => self.r[n] = self.load32(bus, &mut left, self.r[m]),
                0x63 => self.r[n] = self.r[m],
                // With one register for both, the value read stays.
                0x64 => {
                    let a = self.r[m];
                    self.r[m] = a.wrapping_add(1);
                    self.r[n] = signed8(self.load8(bus, &mut left, a));
                }
                0x65 => {
                    let a = self.r[m];
                    self.r[m] = a.wrapping_add(2);
                    self.r[n] = signed16(self.load16(bus, &mut left, a));
                }
                0x66 => {
                    let a = self.r[m];
                    self.r[m] = a.wrapping_add(4);
                    self.r[n] = self.load32(bus, &mut left, a);
                }
                0x67 => self.r[n] = !self.r[m],
                0x68 => {
                    let v = self.r[m];
                    self.r[n] = v & 0xffff_0000 | (v & 0xff) << 8 | v >> 8 & 0xff;
                }
                0x69 => self.r[n] = self.r[m].rotate_left(16),
                0x6a => {
                    let v = 0u64.wrapping_sub(self.r[m] as u64).wrapping_sub(self.t as u64);
                    self.r[n] = v as u32;
                    self.t = (v >> 32) as u32 & 1;
                }
                0x6b => self.r[n] = self.r[m].wrapping_neg(),
                0x6c => self.r[n] = self.r[m] & 0xff,
                0x6d => self.r[n] = self.r[m] & 0xffff,
                0x6e => self.r[n] = signed8(self.r[m]),
                0x6f => self.r[n] = signed16(self.r[m]),
                0x70..=0x7f => self.r[n] = self.r[n].wrapping_add(signed8(op)),
                0x80 => self.store8(bus, &mut left, self.r[m].wrapping_add(disp4), self.r[0]),
                0x81 => self.store16(bus, &mut left, self.r[m].wrapping_add(disp4 * 2), self.r[0]),
                0x84 => self.r[0] = signed8(self.load8(bus, &mut left, self.r[m].wrapping_add(disp4))),
                0x85 => self.r[0] = signed16(self.load16(bus, &mut left, self.r[m].wrapping_add(disp4 * 2))),
                0x88 => self.t = (self.r[0] == signed8(op)) as u32,
                // bt, bf
                0x89 | 0x8b => {
                    if (self.t != 0) == (n == 0x9) {
                        here = pc.wrapping_add(signed8(op) << 1);
                        next = here.wrapping_add(2);
                        left -= 2;
                        if (op as i8) < 0 && op as i8 > -24 {
                            let counts = n == 0xb && op as i8 >= -8 && self.counting(bus, &mut left, here, pc.wrapping_sub(2));
                            if !counts {
                                self.waiting(&mut left, here);
                            }
                        }
                    }
                }
                // bt/s, bf/s
                0x8d | 0x8f => {
                    if (self.t != 0) == (n == 0xd) {
                        next = pc.wrapping_add(signed8(op) << 1);
                        left -= 1;
                        if (op as i8) < 0 && op as i8 > -24 {
                            let counts = n == 0xf && op as i8 >= -8 && self.counting(bus, &mut left, next, pc);
                            if !counts {
                                self.waiting(&mut left, next);
                            }
                        }
                    }
                }
                0x90..=0x9f => self.r[n] = signed16(self.load16(bus, &mut left, pc.wrapping_add(disp8 * 2))),
                0xa0..=0xaf | 0xb0..=0xbf => {
                    left -= 1;
                    let words = (op as i32) << 20 >> 20;
                    next = pc.wrapping_add((words * 2) as u32);
                    if op >> 12 == 0xb {
                        self.pr = pc;
                    } else if words < 0 && words > -32 {
                        self.waiting(&mut left, next);
                    }
                }
                0xc0 => self.store8(bus, &mut left, self.gbr.wrapping_add(disp8), self.r[0]),
                0xc1 => self.store16(bus, &mut left, self.gbr.wrapping_add(disp8 * 2), self.r[0]),
                0xc2 => self.store32(bus, &mut left, self.gbr.wrapping_add(disp8 * 4), self.r[0]),
                0xc3 => {
                    left -= 7;
                    self.pc = here;
                    self.outside(&mut left, |cpu| cpu.exception(bus, disp8));
                    (here, next) = (self.pc, self.next);
                }
                0xc4 => self.r[0] = signed8(self.load8(bus, &mut left, self.gbr.wrapping_add(disp8))),
                0xc5 => self.r[0] = signed16(self.load16(bus, &mut left, self.gbr.wrapping_add(disp8 * 2))),
                0xc6 => self.r[0] = self.load32(bus, &mut left, self.gbr.wrapping_add(disp8 * 4)),
                0xc7 => self.r[0] = (pc & !3).wrapping_add(disp8 * 4),
                0xc8 => self.t = (self.r[0] & disp8 == 0) as u32,
                0xc9 => self.r[0] &= disp8,
                0xca => self.r[0] ^= disp8,
                0xcb => self.r[0] |= disp8,
                0xcc..=0xcf => {
                    let at = self.gbr.wrapping_add(self.r[0]);
                    left -= 2;
                    let v = self.load8(bus, &mut left, at);
                    match n {
                        0xc => self.t = (v & disp8 == 0) as u32,
                        0xd => self.store8(bus, &mut left, at, v & disp8),
                        0xe => self.store8(bus, &mut left, at, v ^ disp8),
                        _ => self.store8(bus, &mut left, at, v | disp8),
                    }
                }
                0xd0..=0xdf => self.r[n] = self.load32(bus, &mut left, (pc & !3).wrapping_add(disp8 * 4)),
                0xe0..=0xef => self.r[n] = signed8(op),
                _ => bad!(),
            }
        }
        (self.pc, self.next, self.left) = (here, next, left);
    }
}

const _: () = assert!(ROM_BYTES.is_power_of_two() && SDRAM_BYTES.is_power_of_two() && FRAME_BYTES.is_power_of_two());
