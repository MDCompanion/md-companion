// SPDX-License-Identifier: GPL-3.0-only
//! The sound hardware: the Z80, its memory map, the FM chip and the PSG, and the mixing of both chips to 48 kHz stereo.
//!
//! Time is counted in master clocks, on the console's clock. The 68000 side calls `sync_to` before it touches anything
//! here, so that both processors see events in the right order. That runs the Z80 at once but only moves the chips'
//! deadline: the FM chip advances its timers and renders when it must, writes to the PSG are queued, and both are mixed
//! when the samples are drained.
//!
//! Both processors share the cartridge's bus: each Z80 access through its bank window stalls the 68000 (collected in
//! `stolen_mclk`, which the console charges to the 68000) and makes the Z80 itself wait.
//!
//! Mixing: each output sample is the average of the chips' output over its duration, followed by a DC blocker and the
//! console's output low-pass at 5 kHz.

mod pair;
pub mod tables;

use alloc::vec;
use alloc::vec::Vec;

use crate::genesis::Mem;
use crate::psg::{Psg, PSG_MCLK_PER_TICK};
use crate::timing::MCLK_PER_68K;
use crate::ym2612::{Ym2612, YM_BUFFER, YM_MCLK_PER_SAMPLE};
use crate::z80::{Z80Bus, Z80};
use pair::Pair;
use tables::LP_MIX;

/// Output samples per second.
pub const SAMPLE_RATE: i64 = 48000;
pub const MCLK_PER_Z80_CYCLE: i64 = 15;
/// Master clocks the Z80 waits for each access to the 68000's bus (3 of its cycles).
const BUS_WAIT_MCLK: i64 = 3 * MCLK_PER_Z80_CYCLE;
/// The FM chip's own clock: one tick per 42 master clocks. Its busy flag lasts 32 ticks from the next tick.
const YM_TICK_MCLK: i64 = 42;
const YM_BUSY_TICKS: i64 = 32;
/// The longest time the FM chip can buffer, in master clocks.
const YM_MAX_RUN: i64 = (YM_BUFFER as i64 - 1) * YM_MCLK_PER_SAMPLE;
/// Capacity of the queue of PSG writes.
const PSG_WRITES: usize = 64;
/// Capacity of the ring buffer of output samples (a power of two).
const BUFFER: usize = 1 << 11;
/// Two seconds of the master clock: far more than ever lies between the chips' times.
pub const FAR: i64 = 2 * 53_693_175;

/// `a / b`, rounded up. `b` is above 0.
fn ceil_div(a: i64, b: i64) -> i64 {
    -(-a).div_euclid(b)
}

/// A 68000-bus DMA in progress.
#[derive(Clone, Copy)]
pub struct BusDmaInfo {
    /// When its current slice ends, on the console's clock.
    pub end: i64,
    /// Words left after that.
    pub remaining: i32,
}

/// The bus of the scratch Z80: nothing on it.
struct NoBus;

impl Z80Bus for NoBus {
    fn read(&mut self, _z: &mut Z80, _addr: i32) -> i32 {
        0
    }
    fn write(&mut self, _z: &mut Z80, _addr: i32, _value: i32) {}
    fn port_in(&mut self, _z: &mut Z80, _port: i32) -> i32 {
        0xff
    }
    fn port_out(&mut self, _z: &mut Z80, _port: i32, _value: i32) {}
}

/// What the Z80 sees outside its RAM.
struct SoundBus<'a> {
    s: &'a mut SoundInner,
    mem: &'a mut Mem,
}

impl Z80Bus for SoundBus<'_> {
    fn read(&mut self, z: &mut Z80, addr: i32) -> i32 {
        let time = self.s.access_clock(z, addr);
        self.s.map_read(self.mem, addr, time)
    }
    fn write(&mut self, z: &mut Z80, addr: i32, value: i32) {
        let time = self.s.access_clock(z, addr);
        self.s.map_write(self.mem, addr, value, time);
    }
    /// The Genesis has nothing on the Z80's ports.
    fn port_in(&mut self, _z: &mut Z80, _port: i32) -> i32 {
        0xff
    }
    fn port_out(&mut self, _z: &mut Z80, _port: i32, _value: i32) {}
}

pub struct SoundBoard {
    pub z80: Z80,
    pub inner: SoundInner,
}

/// Everything but the Z80.
pub struct SoundInner {
    /// The console's clock at the start of the current video frame, set by the console. The Z80's bus-access phase and
    /// FM busy ticks are counted from there.
    pub frame_start: i64,
    /// Master clocks the 68000 has lost to the Z80's bus accesses and has not yet been charged for; the console takes
    /// them.
    pub stolen_mclk: i64,
    /// The console sets it before each call that may run the Z80.
    pub bus_dma: Option<BusDmaInfo>,
    ym: Ym2612,
    psg: Psg,

    /// The nine bits of the bank register.
    bank: u32,
    reset_released: bool,
    bus_requested: bool,
    /// The Z80 waits for the bus until the VDP's DMA is over.
    dma_wait: bool,
    /// While the Z80 runs: the time it runs to, the time at which its cycle count was 0 (each bus wait moves it
    /// forward), and the address of the current instruction.
    run_to: i64,
    cycles_from: i64,
    step_pc: i32,
    /// See `base_cycles`; 0 while unknown.
    base_cache: [u8; 5 * 256],
    scratch: Z80,

    /// The last short backward jump (see `skip_loop`): its target (-1: none), and the main registers, cycle count and R
    /// at the jump.
    loop_start: i32,
    loop_regs: [i32; 11],
    loop_cycles: i64,
    loop_r: i32,

    /// The Z80 has executed up to this time (it overshoots by part of an instruction).
    z_clock: i64,
    /// The chips have been advanced to this time.
    pub(crate) now: i64,
    /// The time the chips must be advanced to when something depends on them.
    due: i64,
    /// When the first FM sample begins that the FM chip's timers have not counted yet.
    next_ym: i64,
    grid_origin: i64,
    /// Queued writes to the PSG, with their times.
    psg_writes: Vec<(i64, i32)>,
    /// When the PSG's next tick is.
    next_psg: i64,
    /// Master clocks per output sample: about 1118.6, or 1108.4 in Europe.
    period: f64,
    /// Each chip's share of an output sample, per unit of its output and master clock.
    fm_gain: f64,
    psg_gain: f64,
    next_out: f64,
    // The chips' output integrated over time since the last output sample.
    acc_l: f64,
    acc_r: f64,
    acc_psg: f64,
    // The filters' state: the DC blocker's last input and output, and the low-pass.
    dc_in_l: f64,
    dc_in_r: f64,
    dc_out_l: f64,
    dc_out_r: f64,
    lp_l: f64,
    lp_r: f64,
    buf: Vec<[f32; 2]>,
    buf_read: usize,
    buf_count: usize,
}

impl SoundBoard {
    /// The board as at power-on. `master_clock` as in `set_master_clock`.
    pub fn new(master_clock: f64) -> Self {
        let mut board = SoundBoard { z80: Z80::new(), inner: SoundInner::new() };
        board.set_master_clock(master_clock);
        board.inner.next_out = board.inner.period;
        board
    }

    /// The console's clock in Hz: it sets the pitch.
    pub fn set_master_clock(&mut self, master_clock: f64) {
        let s = &mut self.inner;
        s.period = master_clock / SAMPLE_RATE as f64;
        s.fm_gain = 1.0 / (6.0 * 8192.0) / s.period;
        s.psg_gain = 1.0 / 12.0 / s.period;
    }

    /// Sets the phase of the FM chip's sample clock: one sample every 1008 master clocks from `origin` (the start of the
    /// first video frame). To an access, a sample is complete one master clock after it began.
    pub fn set_sample_grid(&mut self, origin: i64) {
        self.inner.set_sample_grid(origin);
    }

    /// The VDP's interrupt line to the Z80. The console asserts it at the V-Int and releases it at the end of that
    /// scanline, each time after `sync_to`.
    pub fn set_interrupt(&mut self, on: bool) {
        self.z80.irq_line = on;
    }

    /// The VDP has done another slice of a 68000-bus DMA, ending at `end`. A Z80 that was waiting for the bus is moved to
    /// that time, and goes on once the DMA is `finished`.
    pub fn dma_progress(&mut self, end: i64, finished: bool) {
        let s = &mut self.inner;
        if !s.dma_wait {
            return;
        }
        s.z_clock = end;
        if finished {
            s.dma_wait = false;
        }
    }

    /// The 68000's reset register: while not released the Z80 and the FM chip are held in reset.
    pub fn set_reset(&mut self, mclk: i64, released: bool, mem: &mut Mem) {
        // Only a Z80 that was running and is now stopped has anything to catch up on.
        if !released && self.inner.reset_released && !self.inner.bus_requested {
            self.sync_to(mclk, mem);
        }
        let s = &mut self.inner;
        s.chips_to(mclk);
        if !released {
            // Into reset (or held there): the FM chip is reset at once, the Z80's registers on release.
            s.run_chips();
            s.ym.reset();
        } else if !s.reset_released {
            // Out of reset: the program starts from address 0, at the 68000's time if nothing else holds it.
            self.z80.reset();
            s.run_chips();
            s.ym.reset();
            if !s.bus_requested {
                s.align_clock(mclk);
            }
        }
        s.reset_released = released;
        s.loop_start = -1;
    }

    /// The 68000's bus-request register: the Z80 stands still while the bus is requested.
    pub fn set_bus_request(&mut self, mclk: i64, requested: bool, mem: &mut Mem) {
        if requested && !self.inner.bus_requested && self.inner.reset_released {
            self.sync_to(mclk, mem);
        }
        let s = &mut self.inner;
        s.chips_to(mclk);
        // Released: the Z80 carries on from the 68000's time.
        if !requested && s.bus_requested && s.reset_released {
            s.align_clock(mclk);
        }
        s.bus_requested = requested;
        s.loop_start = -1; // the 68000 may change the RAM now
    }

    /// A 68000 read of the Z80's address `addr`, above its RAM.
    pub fn bus_read(&mut self, mclk: i64, addr: i32, mem: &mut Mem) -> i32 {
        self.inner.map_read(mem, addr, mclk)
    }

    /// A 68000 write to the Z80's address `addr`, above its RAM.
    pub fn bus_write(&mut self, mclk: i64, addr: i32, value: i32, mem: &mut Mem) {
        self.inner.map_write(mem, addr, value & 0xff, mclk);
    }

    /// A 68000 write to the PSG's own port, $C00011. (The Z80 is not run for it.)
    pub fn psg_write(&mut self, mclk: i64, value: i32) {
        self.inner.psg_write(mclk, value & 0xff);
    }

    /// Moves buffered samples (-1 to 1) into `left` and `right`, oldest first, and returns how many. When the buffer is
    /// full, new samples overwrite the oldest.
    pub fn drain(&mut self, left: &mut [f32], right: &mut [f32]) -> usize {
        let s = &mut self.inner;
        s.run_chips();
        let n = s.buf_count.min(left.len()).min(right.len());
        for (l, r) in left[..n].iter_mut().zip(&mut right[..n]) {
            [*l, *r] = s.buf[s.buf_read];
            s.buf_read = (s.buf_read + 1) & (BUFFER - 1);
        }
        s.buf_count -= n;
        n
    }

    /// Runs the Z80 up to time `t`, and sets the chips' deadline. Earlier times are ignored.
    pub fn sync_to(&mut self, t: i64, mem: &mut Mem) {
        let z = &mut self.z80;
        let mut bus = SoundBus { s: &mut self.inner, mem };
        if bus.s.reset_released && !bus.s.bus_requested && !bus.s.dma_wait {
            bus.s.run_to = t;
            bus.s.cycles_from = bus.s.z_clock - z.cycles * MCLK_PER_Z80_CYCLE;
            loop {
                z.until = bus.s.last_cycle();
                if z.halted && !(z.irq_line && z.iff1) {
                    // Nothing can wake it before `t`: skip the wait.
                    let n = ceil_div(z.until - z.cycles, 4).max(0);
                    z.cycles += 4 * n;
                    z.r = ((z.r as i64 + n) & 0x7f) as i32;
                    break;
                }
                if z.cycles >= z.until {
                    break;
                }
                if z.irq_line {
                    // An interrupt is checked before every instruction. The slice ends after taking
                    // one if that used up the time.
                    bus.s.step_pc = z.pc;
                    z.step(&mut bus);
                    continue;
                }
                z.ei_delay = false;
                while z.cycles < z.until {
                    bus.s.step_pc = z.pc;
                    z.next(&mut bus);
                }
                if z.pc <= bus.s.step_pc && z.pc < 0x4000 {
                    bus.s.skip_loop(z);
                }
            }
            bus.s.z_clock = bus.s.cycles_from + z.cycles * MCLK_PER_Z80_CYCLE;
        } else if bus.s.z_clock < t && !bus.s.dma_wait {
            bus.s.z_clock = t;
        }
        bus.s.chips_to(t);
    }
}

impl SoundInner {
    /// `set_master_clock` must follow.
    fn new() -> Self {
        SoundInner {
            frame_start: 0,
            stolen_mclk: 0,
            bus_dma: None,
            ym: Ym2612::new(),
            psg: Psg::new(),
            bank: 0,
            reset_released: false,
            bus_requested: false,
            dma_wait: false,
            run_to: 0,
            cycles_from: 0,
            step_pc: 0,
            base_cache: [0; 5 * 256],
            scratch: Z80::new(),
            loop_start: -1,
            loop_regs: [0; 11],
            loop_cycles: 0,
            loop_r: 0,
            z_clock: 0,
            now: 0,
            due: 0,
            next_ym: 0,
            grid_origin: 0,
            psg_writes: Vec::with_capacity(PSG_WRITES),
            next_psg: PSG_MCLK_PER_TICK,
            period: 0.0,
            fm_gain: 0.0,
            psg_gain: 0.0,
            next_out: 0.0,
            acc_l: 0.0,
            acc_r: 0.0,
            acc_psg: 0.0,
            dc_in_l: 0.0,
            dc_in_r: 0.0,
            dc_out_l: 0.0,
            dc_out_r: 0.0,
            lp_l: 0.0,
            lp_r: 0.0,
            buf: vec![[0.0; 2]; BUFFER],
            buf_read: 0,
            buf_count: 0,
        }
    }

    fn set_sample_grid(&mut self, origin: i64) {
        self.run_chips();
        self.grid_origin = origin;
        let first = origin + 1;
        self.next_ym = first + ceil_div(self.now - first, YM_MCLK_PER_SAMPLE).max(0) * YM_MCLK_PER_SAMPLE;
        if self.next_ym <= self.now {
            self.next_ym += YM_MCLK_PER_SAMPLE;
        }
    }

    /// The Z80's clock is kept on its own grid of 15 master clocks, counted from the frame's start.
    fn align_clock(&mut self, mclk: i64) {
        self.z_clock = self.frame_start + ceil_div(mclk - self.frame_start, MCLK_PER_Z80_CYCLE) * MCLK_PER_Z80_CYCLE;
    }

    /// The cycle count at which the Z80 has to stop: at the time it runs to, or at once while it waits for a DMA.
    fn last_cycle(&self) -> i64 {
        if self.dma_wait { 0 } else { ceil_div(self.run_to - self.cycles_from, MCLK_PER_Z80_CYCLE) }
    }

    /// The time of an access outside the Z80's RAM: the end of the instruction without repeats (`Z80::cycles` still
    /// holds its start). An access to the 68000's bus ($7F00 and up) also costs both processors time.
    fn access_clock(&mut self, z: &mut Z80, addr: i32) -> i64 {
        let cycles = z.cycles + self.base_cycles(&z.ram, self.step_pc);
        let mut at = self.cycles_from + cycles * MCLK_PER_Z80_CYCLE;
        if addr < 0x7f00 {
            return at;
        }
        if let Some(dma) = self.bus_dma {
            if at < dma.end {
                self.cycles_from += dma.end - at;
                at = dma.end;
                if dma.remaining != 0 {
                    self.dma_wait = true;
                }
            }
        }
        let phase = (at - self.frame_start) % MCLK_PER_68K;
        // Whole cycles of the 68000.
        self.stolen_mclk += (phase + 72) / MCLK_PER_68K * MCLK_PER_68K;
        self.cycles_from += BUS_WAIT_MCLK;
        z.until = self.last_cycle();
        at
    }

    /// The cycles of the instruction at `pc`, without the extra ones of a block instruction that repeats. Found by
    /// executing the same bytes once on a scratch Z80 set up so that nothing repeats, and cached.
    fn base_cycles(&mut self, ram: &[u8; 0x2000], pc: i32) -> i64 {
        let byte = |i: i32| ram[((pc + i) & 0x1fff) as usize];
        // The byte that holds the opcode: the first, the one after a prefix, or the last of DD CB d op.
        let (page, op) = match (byte(0), byte(1)) {
            (0xcb, op) => (1, op),
            (0xed, op) => (2, op),
            (0xdd | 0xfd, 0xcb) => (4, byte(3)),
            (0xdd | 0xfd, op) => (3, op),
            (op, _) => (0, op),
        };
        let key = page << 8 | op as usize;
        if self.base_cache[key] == 0 {
            let z = &mut self.scratch;
            for i in 0..4 {
                z.ram[i as usize] = byte(i);
            }
            z.reset();
            z.b = 0;
            z.c = 1; // a block instruction then ends after one step
            z.cycles = 0;
            z.step(&mut NoBus);
            self.base_cache[key] = z.cycles as u8;
        }
        self.base_cache[key] as i64
    }

    /// A read above the Z80's RAM.
    fn map_read(&mut self, mem: &mut Mem, addr: i32, time: i64) -> i32 {
        if addr < 0x6000 {
            // On the discrete YM2612 only the first of the four ports returns the status; the others read 0.
            if addr & 3 != 0 {
                return 0;
            }
            self.ym_to(time);
            return self.ym.read(time);
        }
        if addr >= 0x8000 {
            let a = self.bank << 15 | (addr as u32 & 0x7fff);
            if let Some(byte) = mem.addon_read8(time - self.frame_start, a) {
                return byte as i32;
            }
            if a < 0x400000 {
                return mem.cart8(a) as i32;
            }
        }
        0xff
    }

    /// A write above the Z80's RAM.
    fn map_write(&mut self, mem: &mut Mem, addr: i32, value: i32, time: i64) {
        if addr < 0x6000 {
            // Only a data write (odd ports) needs the chip up to date, not an address write.
            if addr & 1 != 0 {
                self.ym_to(time);
            }
            self.ym.write(addr & 3, value);
            if addr & 1 != 0 {
                let tick = ceil_div(time - self.frame_start, YM_TICK_MCLK);
                self.ym.set_busy_end(self.frame_start + (tick + YM_BUSY_TICKS) * YM_TICK_MCLK);
            }
        } else if addr < 0x6100 {
            self.bank = (self.bank >> 1 | (value as u32 & 1) << 8) & 0x1ff;
        } else if (0x7f10..=0x7f17).contains(&addr) {
            self.psg_write(time, value);
        } else if addr >= 0x8000 {
            let a = self.bank << 15 | (addr as u32 & 0x7fff);
            if a >= 0xe00000 {
                mem.ram[(a & 0xffff) as usize] = value as u8;
                mem.z80_wrote = true;
            } else {
                mem.addon_write8(time - self.frame_start, a, value as u32);
            }
        }
    }

    fn psg_write(&mut self, time: i64, value: i32) {
        self.chips_to(time);
        if self.psg_writes.len() == PSG_WRITES {
            self.run_chips();
        }
        self.psg_writes.push((self.due, value));
    }

    /// Skips idle loops; called after a short backward jump. Registers and counts end up as if every iteration had been
    /// executed. Two kinds of loop:
    /// - DJNZ to itself, a delay loop;
    /// - a loop that is back at the same registers with nothing written and nothing but RAM read. The next iterations
    ///   are then the same, until an interrupt (the line is low here, and changes only between calls) or until the
    ///   68000 changes the RAM (which takes a bus request).
    fn skip_loop(&mut self, z: &mut Z80) {
        let pc = z.pc;
        let left = (self.run_to - self.cycles_from).div_euclid(MCLK_PER_Z80_CYCLE) - z.cycles;
        if pc == self.step_pc {
            let op = z.ram[(pc & 0x1fff) as usize];
            if op == 0x10 {
                let n = (left / 13).min(z.b as i64 - 1);
                if n > 0 {
                    z.b -= n as i32;
                    skip_iterations(z, n, 13, 1);
                }
                return;
            }
            if op == 0xed {
                return; // a block instruction repeating
            }
        }
        let regs = [z.a, z.f, z.b, z.c, z.d, z.e, z.h, z.l, z.ix, z.iy, z.sp];
        if z.plain && pc == self.loop_start && regs == self.loop_regs {
            let cycles = z.cycles - self.loop_cycles;
            let n = left / cycles;
            if n > 0 {
                skip_iterations(z, n, cycles, z.r.wrapping_sub(self.loop_r));
            }
        }
        z.plain = true;
        self.loop_start = pc;
        self.loop_regs = regs;
        self.loop_cycles = z.cycles;
        self.loop_r = z.r;
    }

    /// Sets the chips' deadline. Earlier times are ignored.
    fn chips_to(&mut self, t: i64) {
        self.due = self.due.max(t);
    }

    /// Brings the FM chip's timers to time `t`. They change only once a sample, and a write takes effect only from the
    /// next one: before that there is nothing to do.
    fn ym_to(&mut self, t: i64) {
        self.chips_to(t);
        if self.due >= self.next_ym {
            if self.due - self.now > YM_MAX_RUN {
                self.run_chips();
            } else {
                self.advance_ym(self.due);
            }
        }
    }

    /// Advances the FM chip by the samples that begin up to `end`.
    fn advance_ym(&mut self, end: i64) {
        let n = (end - self.next_ym).div_euclid(YM_MCLK_PER_SAMPLE) + 1;
        self.ym.advance(n as usize);
        self.next_ym += n * YM_MCLK_PER_SAMPLE;
    }

    /// Runs both chips to their deadline and mixes the output samples up to there.
    fn run_chips(&mut self) {
        while self.now < self.due {
            let end = self.due.min(self.now + YM_MAX_RUN);
            let buffered = self.ym.buffered() as i64;
            let mut fm_at = self.next_ym - buffered * YM_MCLK_PER_SAMPLE;
            self.advance_ym(end);
            self.ym.finish();
            let fm = core::mem::take(&mut self.ym.mix);
            let mut fm_left = &fm[..self.ym.buffered()];
            let mut writes = core::mem::take(&mut self.psg_writes);
            let due = writes.iter().take_while(|(at, _)| *at <= end).count();
            for (at, value) in writes.drain(..due) {
                self.mix_to(at, &mut fm_at, &mut fm_left);
                self.psg.write(value);
            }
            self.mix_to(end, &mut fm_at, &mut fm_left);
            self.psg_writes = writes;
            self.ym.mix = fm;
            self.ym.clear();
        }
    }

    /// Mixes up to time `end`, from one change of the PSG's output to the next. `fm` holds the FM samples from here on,
    /// of which the first begins at `fm_at`.
    fn mix_to(&mut self, end: i64, fm_at: &mut i64, fm: &mut &[i32]) {
        // A silent PSG is not run: its output is 0 and its counters cannot be heard.
        let psg_on = self.psg.audible();
        let mut psg_change = if psg_on { self.psg_change() } else { i64::MAX };
        while psg_change <= end {
            self.add_to(psg_change, fm_at, fm);
            self.psg.run(self.psg.until_change());
            self.next_psg = psg_change + PSG_MCLK_PER_TICK;
            psg_change = self.psg_change();
        }
        self.add_to(end, fm_at, fm);
        if self.next_psg <= end {
            // The PSG's ticks up to now, none of which changed its output.
            let ticks = (end - self.next_psg) / PSG_MCLK_PER_TICK + 1;
            self.next_psg += ticks * PSG_MCLK_PER_TICK;
            if psg_on {
                self.psg.run(ticks as i32);
            }
        }
    }

    /// When the PSG's output may change next.
    fn psg_change(&self) -> i64 {
        self.next_psg + (self.psg.until_change() as i64 - 1) * PSG_MCLK_PER_TICK
    }

    /// Adds the chips' output up to time `end` to the samples that span it. The FM part is exact in `f64`: the chip's
    /// output is a multiple of 32 and time a multiple of 2^-32, so a sample's sum fits the 53-bit significand.
    fn add_to(&mut self, end: i64, fm_at: &mut i64, fm: &mut &[i32]) {
        let end_f = end as f64;
        let mut now = self.now as f64;
        let mut next_fm = *fm_at as f64;
        let mut next_out = self.next_out;
        let mut rest = fm.iter();
        let mut level = Pair::new(self.ym.out_l as f64, self.ym.out_r as f64);
        let mut sum = Pair::new(self.acc_l, self.acc_r);
        let mut tone = self.acc_psg;
        let tone_level = self.psg.out;
        let mut dc_in = Pair::new(self.dc_in_l, self.dc_in_r);
        let mut dc_out = Pair::new(self.dc_out_l, self.dc_out_r);
        let mut lp = Pair::new(self.lp_l, self.lp_r);
        loop {
            let full = next_out <= end_f;
            let stop = if full { next_out } else { end_f };
            tone += tone_level * (stop - now);
            while next_fm <= stop {
                let Some(&sample) = rest.next() else { break };
                sum = sum.plus(level.times(next_fm - now));
                level = Pair::sample(sample);
                now = next_fm;
                next_fm += YM_MCLK_PER_SAMPLE as f64;
            }
            sum = sum.plus(level.times(stop - now));
            now = stop;
            if !full {
                break;
            }
            // An output sample is complete.
            next_out += self.period;
            let tone_part = tone * self.psg_gain;
            let input = sum.times(self.fm_gain).plus(Pair::new(tone_part, tone_part));
            sum = Pair::new(0.0, 0.0);
            tone = 0.0;
            // DC blocker (the PSG's output is unipolar): a 4 Hz high-pass.
            dc_out = input.minus(dc_in).plus(dc_out.times(0.9995));
            dc_in = input;
            lp = lp.plus(dc_out.minus(lp).times(LP_MIX));
            if self.buf_count == BUFFER {
                self.buf_read = (self.buf_read + 1) & (BUFFER - 1);
                self.buf_count -= 1;
            }
            let at = (self.buf_read + self.buf_count) & (BUFFER - 1);
            self.buf[at] = lp.limited();
            self.buf_count += 1;
        }
        self.now = end;
        self.next_out = next_out;
        self.acc_psg = tone;
        [self.acc_l, self.acc_r] = sum.sides();
        [self.ym.out_l, self.ym.out_r] = level.sides().map(|side| side as i32);
        [self.dc_in_l, self.dc_in_r] = dc_in.sides();
        [self.dc_out_l, self.dc_out_r] = dc_out.sides();
        [self.lp_l, self.lp_r] = lp.sides();
        *fm = rest.as_slice();
        *fm_at = next_fm as i64;
    }
}

/// Skips `n` iterations of an idle loop.
fn skip_iterations(z: &mut Z80, n: i64, cycles: i64, refreshes: i32) {
    z.cycles += n * cycles;
    z.r = z.r.wrapping_add((n as i32).wrapping_mul(refreshes));
}

crate::state::keep!(SoundInner:
    frame_start, stolen_mclk, ym, psg, bank, reset_released, bus_requested, dma_wait, z_clock, now, due, next_ym,
    grid_origin, next_psg, next_out, acc_l, acc_r, acc_psg, dc_in_l, dc_in_r, dc_out_l, dc_out_r, lp_l, lp_r
);

impl SoundBoard {
    /// Whether a state just loaded is one the chips can go on from. One changed by hand could hold them up for ever.
    pub(crate) fn fits(&self) -> bool {
        let inner = &self.inner;
        let near = |time: i64| time.checked_sub(inner.now).is_some_and(|away| away.abs() <= FAR);
        // Beyond this a time is no longer exact in `f64`.
        (-1 << 52..1 << 52).contains(&inner.now)
            && [inner.due, inner.next_psg, inner.z_clock].into_iter().all(near)
            && (inner.now - YM_MCLK_PER_SAMPLE + 1..=inner.now + YM_MCLK_PER_SAMPLE).contains(&inner.next_ym)
            && (-1 << 52..1 << 52).contains(&self.z80.cycles)
            && (0..=FAR).contains(&inner.stolen_mclk)
            && (inner.next_out - inner.now as f64).abs() <= FAR as f64
            && inner.ym.fits()
            && inner.psg.fits()
    }

    /// Nothing is left to run, so that another state can be loaded over one that does not fit.
    pub(crate) fn halt(&mut self) {
        self.inner.due = self.inner.now;
    }
}

impl crate::state::Keep for SoundBoard {
    fn keep(&mut self, s: &mut crate::state::Stream) {
        // The chips must be up to date, both before a state is written and before one is read.
        self.inner.run_chips();
        s.field("z80", |s| self.z80.keep(s));
        self.inner.keep(s);
        if s.reading() {
            self.inner.loop_start = -1;
            // The buffered sound belongs to the time before the state was loaded.
            (self.inner.buf_read, self.inner.buf_count) = (0, 0);
        }
    }
}
