// SPDX-License-Identifier: GPL-3.0-only
//! The parts on the SH-2's chip that games use: DMA, divider, free-running timer, watchdog as an interval timer, and the
//! interrupt priorities. From Hitachi's SH7604 Hardware Manual.
//!
//! Offsets are from $FFFFFE00. A division, and a DMA copy that needs no outside request, are done at once when they are
//! started; a copy on request goes on as requests come (0: the 68000's FIFO, 1: the PWM timer). Not emulated: the serial
//! port, the break controller, the cache's address array, and the waits set in the bus controller.

use crate::bus::Bus;
use crate::sh2::Sh2;
use mdengine::state::keep;

// The free-running timer.
const TIER: usize = 0x10;
const FTCSR: usize = 0x11;
const FRC: usize = 0x12;
const OCR: usize = 0x14;
const TCR: usize = 0x16;
const TOCR: usize = 0x17;
const FRT_END: usize = 0x1a;
// Interrupt priorities and vectors.
const IPRB: usize = 0x60;
const VCRC: usize = 0x66;
const VCRD: usize = 0x68;
const DRCR0: usize = 0x71;
const WTCSR: usize = 0x80;
const WTCNT: usize = 0x81;
const CCR: usize = 0x92;
const IPRA: usize = 0xe2;
const VCRWDT: usize = 0xe4;
// Places in `div` and `dma`.
const DVSR: usize = 0;
const DVDNT: usize = 1;
const DVCR: usize = 2;
const VCRDIV: usize = 3;
const DVDNTH: usize = 4;
const DVDNTL: usize = 5;
const CHCR: usize = 3;
const VCRDMA: usize = 8;
const DMAOR: usize = 12;

const FRT_SHIFT: [u32; 3] = [3, 5, 7];
const WDT_SHIFT: [u32; 8] = [1, 6, 7, 8, 9, 10, 12, 13];
/// Bytes a unit, by the size in CHCR.
const DMA_STEP: [u32; 4] = [1, 2, 4, 16];
/// A copy is made at once, up to so many units. They come back by more in a turn than the chip itself could copy, so only a
/// program that asks for the impossible has to wait.
pub const AT_ONCE: u32 = 0x1_0000;
const BACK_IN_A_TURN: u32 = 0x80;

pub struct OnChip {
    /// The highest interrupt level that these parts ask for (0: none), and its vector.
    pub level: u32,
    pub vector: u32,
    bytes: [u8; 0x200],
    div: [u32; 8],
    dma: [u32; 13],
    frc: u32,
    ocra: u32,
    ocrb: u32,
    /// The low half of the counter as it was when the high half was read.
    frc_low: u32,
    frt_at: i64,
    wdt_at: i64,
    /// Units that the DMA may still copy in this turn. What is left over goes on in the next ones.
    pub spare: u32,
}

impl Default for OnChip {
    fn default() -> Self {
        let mut bytes = [0; 0x200];
        (bytes[TIER], bytes[TOCR], bytes[WTCSR]) = (1, 0xe0, 0x18);
        OnChip {
            level: 0,
            vector: 0,
            bytes,
            div: [0; 8],
            dma: [0; 13],
            frc: 0,
            ocra: 0xffff,
            ocrb: 0xffff,
            frc_low: 0,
            frt_at: 0,
            wdt_at: 0,
            spare: AT_ONCE,
        }
    }
}

keep!(OnChip: bytes, div, dma, frc, ocra, ocrb, frc_low, frt_at, wdt_at, spare);

impl Sh2 {
    pub fn reset_chip(&mut self) {
        let now = self.now();
        self.chip = OnChip { frt_at: now, wdt_at: now, ..OnChip::default() };
        self.update_chip_irq();
    }

    fn now(&self) -> i64 {
        self.total - self.left as i64
    }

    /// At the start of each turn: brings the timers that may interrupt up to date.
    #[inline(always)]
    pub fn chip_advance(&mut self) {
        if self.chip.bytes[TIER] & 0x8e != 0 {
            self.frt_to_now();
        }
        if self.chip.bytes[WTCSR] & 0x20 != 0 {
            self.wdt_to_now();
        }
    }

    fn frt_to_now(&mut self) {
        let now = self.now();
        let c = &mut self.chip;
        let Some(shift) = FRT_SHIFT.get(c.bytes[TCR] as usize & 3) else {
            c.frt_at = now; // counts an outside signal that the 32X does not give
            return;
        };
        let ticks = (now - c.frt_at) >> shift;
        if ticks <= 0 {
            return;
        }
        c.frt_at += ticks << shift;
        let from = c.frc as i64;
        let to = from + ticks;
        let meets = |at: u32| (from < at as i64 && to >= at as i64) || to >= 0x10000 + at as i64;
        let mut flags = (meets(c.ocra) as u8) << 3 | (meets(c.ocrb) as u8) << 2;
        if c.bytes[FTCSR] & 1 != 0 && c.frc <= c.ocra {
            c.frc = (to % (c.ocra as i64 + 1)) as u32;
        } else {
            flags |= ((to > 0xffff) as u8) << 1;
            c.frc = to as u32 & 0xffff;
        }
        if flags & !c.bytes[FTCSR] != 0 {
            c.bytes[FTCSR] |= flags;
            self.update_chip_irq();
        }
    }

    fn wdt_to_now(&mut self) {
        let now = self.now();
        let c = &mut self.chip;
        if c.bytes[WTCSR] & 0x20 == 0 {
            c.wdt_at = now;
            return;
        }
        let shift = WDT_SHIFT[c.bytes[WTCSR] as usize & 7];
        let ticks = (now - c.wdt_at) >> shift;
        if ticks <= 0 {
            return;
        }
        c.wdt_at += ticks << shift;
        let to = c.bytes[WTCNT] as i64 + ticks;
        c.bytes[WTCNT] = to as u8;
        if to > 0xff && c.bytes[WTCSR] & 0xc0 == 0 {
            c.bytes[WTCSR] |= 0x80;
            self.update_chip_irq();
        }
    }

    pub fn update_chip_irq(&mut self) {
        let c = &mut self.chip;
        let b = &c.bytes;
        let timer = b[TIER] & b[FTCSR];
        // Of equal levels the first one counts.
        let asked = [
            (c.div[DVCR] & 3 == 3, b[IPRA] >> 4, c.div[VCRDIV] as u8),
            (c.dma[CHCR] & 6 == 6, b[IPRA] & 15, c.dma[VCRDMA] as u8),
            (c.dma[4 + CHCR] & 6 == 6, b[IPRA] & 15, c.dma[VCRDMA + 2] as u8),
            (b[WTCSR] & 0xc0 == 0x80, b[IPRA + 1] >> 4, b[VCRWDT]),
            (timer & 0x80 != 0, b[IPRB] & 15, b[VCRC]),
            (timer & 0x0c != 0, b[IPRB] & 15, b[VCRC + 1]),
            (timer & 0x02 != 0, b[IPRB] & 15, b[VCRD]),
        ];
        (c.level, c.vector) = (0, 0);
        for (on, level, vector) in asked {
            if on && level as u32 > c.level {
                (c.level, c.vector) = (level as u32, vector as u32 & 0x7f);
            }
        }
        self.update_irq();
    }

    // The processor's side.

    pub fn chip_read8(&mut self, o: u32) -> u32 {
        if o >= 0x100 {
            return self.chip_read32(o & 0x1fc) >> ((3 - (o & 3)) * 8) & 0xff;
        }
        let o = o as usize;
        if (TIER..FRT_END).contains(&o) {
            self.touched = true;
            self.frt_to_now();
            let c = &mut self.chip;
            let compare = if c.bytes[TOCR] & 0x10 != 0 { c.ocrb } else { c.ocra };
            match o {
                FRC => {
                    c.frc_low = c.frc & 0xff;
                    return c.frc >> 8;
                }
                0x13 => return c.frc_low,
                OCR => return compare >> 8,
                0x15 => return compare & 0xff,
                _ => {}
            }
        } else if o == WTCSR || o == WTCNT {
            self.touched = true;
            self.wdt_to_now();
        }
        self.chip.bytes[o] as u32
    }

    pub fn chip_read16(&mut self, o: u32) -> u32 {
        self.chip_read8(o) << 8 | self.chip_read8(o + 1)
    }

    pub fn chip_read32(&mut self, o: u32) -> u32 {
        match o {
            0x100..0x140 => self.chip.div[o as usize >> 2 & 7],
            0x180..0x1b4 => self.chip.dma[(o as usize - 0x180) >> 2],
            0x100.. => crate::sh2::get32(&self.chip.bytes, o as usize),
            _ => self.chip_read16(o) << 16 | self.chip_read16(o + 2),
        }
    }

    pub fn chip_write8(&mut self, bus: &mut Bus, o: u32, v: u32) {
        if o >= 0x100 {
            let shift = (3 - (o & 3)) * 8;
            let old = self.chip_read32(o & 0x1fc);
            self.chip_write32(bus, o & 0x1fc, old & !(0xff << shift) | v << shift);
            return;
        }
        let o = o as usize;
        if (TIER..FRT_END).contains(&o) {
            self.frt_to_now();
        }
        let c = &mut self.chip;
        let compare = if c.bytes[TOCR] & 0x10 != 0 { &mut c.ocrb } else { &mut c.ocra };
        match o {
            TIER => c.bytes[o] = v as u8 | 1,
            // A flag is only ever cleared from here, by writing 0 over it.
            FTCSR => c.bytes[o] = c.bytes[o] & v as u8 & 0x8e | v as u8 & 1,
            FRC => c.frc = c.frc & 0xff | v << 8,
            0x13 => c.frc = c.frc & 0xff00 | v,
            OCR => *compare = *compare & 0xff | v << 8,
            0x15 => *compare = *compare & 0xff00 | v,
            WTCSR | WTCNT => return, // these take words only
            // The order to empty the cache is never read back.
            CCR => c.bytes[o] = v as u8 & 0xef,
            _ => c.bytes[o] = v as u8,
        }
        self.update_chip_irq();
    }

    pub fn chip_write16(&mut self, bus: &mut Bus, o: u32, v: u32) {
        if o as usize == WTCSR {
            self.wdt_to_now();
            let now = self.now();
            let b = &mut self.chip.bytes;
            let low = v as u8;
            match v >> 8 {
                0xa5 => {
                    b[WTCSR] = low & 0x7f | 0x18 | b[WTCSR] & low & 0x80;
                    if low & 0x20 == 0 {
                        b[WTCNT] = 0; // switched off, it also goes back to the start
                    }
                }
                0x5a => b[WTCNT] = low,
                _ => {}
            }
            self.chip.wdt_at = now;
            self.update_chip_irq();
        } else if o >= 0x100 {
            let shift = if o & 2 != 0 { 0 } else { 16 };
            let old = self.chip_read32(o & 0x1fc);
            self.chip_write32(bus, o & 0x1fc, old & !(0xffff << shift) | v << shift);
        } else {
            self.chip_write8(bus, o, v >> 8);
            self.chip_write8(bus, o + 1, v & 0xff);
        }
    }

    pub fn chip_write32(&mut self, bus: &mut Bus, o: u32, v: u32) {
        match o {
            0x100..0x140 => {
                let at = o as usize >> 2 & 7;
                let div = &mut self.chip.div;
                div[at] = v;
                match at {
                    DVDNT => {
                        div[DVDNTH] = (v as i32 >> 31) as u32;
                        div[DVDNTL] = v;
                        self.divide(true);
                    }
                    DVDNTL => self.divide(false),
                    DVCR => self.update_chip_irq(),
                    _ => {}
                }
            }
            0x180..0x1b4 => {
                let at = (o as usize - 0x180) >> 2;
                let old = self.chip.dma[at];
                self.chip.dma[at] = match at {
                    // The end flag can only be cleared.
                    CHCR | 7 => v & 0xfffd | old & v & 2,
                    DMAOR => v & 15,
                    _ => v,
                };
                self.update_chip_irq();
                self.dma_run(bus, 0);
                self.dma_run(bus, 1);
            }
            0x100.. => crate::sh2::put32(&mut self.chip.bytes, o as usize, v),
            _ => {
                self.chip_write16(bus, o, v >> 16);
                self.chip_write16(bus, o + 2, v & 0xffff);
            }
        }
    }

    /// `short`: the 32-bit division, started by DVDNT.
    fn divide(&mut self, short: bool) {
        let div = &mut self.chip.div;
        let by = div[DVSR] as i32 as i64;
        let (high, low) = (div[DVDNTH], div[DVDNTL]);
        let number = ((high as u64) << 32 | low as u64) as i64;
        let whole = if by == 0 { None } else { i32::try_from(number.wrapping_div(by)).ok() };
        let over = whole.is_none();
        let (quotient, rest) = match whole {
            Some(q) => (q as u32, number.wrapping_rem(by) as u32),
            // The chip stops early; with its interrupt off it leaves the largest value of the right sign.
            None => {
                div[DVCR] |= 1;
                (if (number < 0) != (by < 0) { 0x8000_0000 } else { 0x7fff_ffff }, if short { low } else { high })
            }
        };
        div[1] = quotient;
        div[DVDNTL] = quotient;
        div[DVDNTH] = rest;
        div[6] = rest;
        div[7] = quotient;
        if over {
            self.update_chip_irq();
        }
    }

    /// Whether channel `c` is on and has something left to copy: enabled and not at its end, the master switch on, no
    /// address error or NMI.
    fn dma_on(&self, c: usize) -> bool {
        self.chip.dma[c * 4 + CHCR] & 3 == 1 && self.chip.dma[DMAOR] & 7 == 1
    }

    /// At the start of each turn: goes on with what was too much for the last one.
    pub fn dma_advance(&mut self, bus: &mut Bus) {
        self.chip.spare = (self.chip.spare + BACK_IN_A_TURN).min(AT_ONCE);
        self.dma_run(bus, 0);
        self.dma_run(bus, 1);
    }

    /// Copies as far as the channel's requests allow.
    pub fn dma_run(&mut self, bus: &mut Bus, c: usize) {
        // A copy into the DMA's own registers starts nothing inside itself.
        if self.copying || !self.dma_on(c) {
            return;
        }
        let control = self.chip.dma[c * 4 + CHCR];
        if control & 0x200 != 0 {
            while self.chip.spare > 0 && self.dma_on(c) {
                self.dma_unit(bus, c);
            }
        } else if c == 0 && self.chip.bytes[DRCR0] & 3 == 0 {
            let words = (DMA_STEP[control as usize >> 10 & 3] / 2).max(1) as usize;
            while self.chip.spare > 0 && bus.fifo_count >= words && self.dma_on(0) {
                self.dma_unit(bus, 0);
            }
        }
    }

    /// One request from the PWM timer: one unit on channel 1.
    pub fn pwm_request(&mut self, bus: &mut Bus) {
        if self.dma_on(1) && self.chip.dma[4 + CHCR] & 0x200 == 0 && self.chip.bytes[DRCR0 + 1] & 3 == 0 {
            self.dma_unit(bus, 1);
        }
    }

    fn dma_unit(&mut self, bus: &mut Bus, c: usize) {
        let at = c * 4;
        let [source, target, left, control] = self.chip.dma[at..at + 4].try_into().unwrap();
        let size = control >> 10 & 3;
        let step = DMA_STEP[size as usize];
        let moved = |from: u32, mode: u32| match mode & 3 {
            1 => from.wrapping_add(step),
            2 => from.wrapping_sub(step),
            _ => from,
        };
        // The channel moves on before the copy, which may change these registers itself.
        let dma = &mut self.chip.dma;
        dma[at] = if size == 3 { source.wrapping_add(16) } else { moved(source, control >> 12) };
        dma[at + 1] = moved(target, control >> 14);
        // The count is 24 bits, where 0 means all of them. Units of 16 bytes count as four.
        let units = if size == 3 { 4 } else { 1 };
        let left = ((left.wrapping_sub(1) & 0xff_ffff) + 1).saturating_sub(units);
        dma[at + 2] = left;
        if left == 0 {
            dma[at + CHCR] |= 2;
            self.update_chip_irq();
        }
        self.chip.spare = self.chip.spare.saturating_sub(1);
        self.copying = true;
        match size {
            0 => {
                let v = self.read8(bus, source);
                self.write8(bus, target, v);
            }
            1 => {
                let v = self.read16(bus, source);
                self.write16(bus, target, v);
            }
            2 => {
                let v = self.read32(bus, source);
                self.write32(bus, target, v);
            }
            _ => {
                for i in (0..16).step_by(4) {
                    let v = self.read32(bus, source.wrapping_add(i));
                    self.write32(bus, target.wrapping_add(i), v);
                }
            }
        }
        self.copying = false;
    }
}
