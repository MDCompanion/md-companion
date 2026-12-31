// SPDX-License-Identifier: GPL-3.0-only
//! What lies between the console and the two SH-2s: the shared memories and every register of the 32X, seen from both
//! sides. From Sega's 32X Hardware Manual and its supplements. Memories are big-endian, as on the bus.

use crate::pwm::Pwm;
use crate::sh2::{get16, put16};
use mdengine::state::{keep, Keep, Stream};

pub const ROM_BYTES: usize = 0x40_0000;
pub const SDRAM_BYTES: usize = 0x4_0000;
/// Both picture memories, one after the other.
pub const FRAME_BYTES: usize = 0x4_0000;
/// One of them.
const FRAME: usize = FRAME_BYTES / 2;

// Interrupts, as the bits of an SH-2's mask register.
pub const INT_V: u32 = 8;
pub const INT_H: u32 = 4;
pub const INT_CMD: u32 = 2;
pub const INT_PWM: u32 = 1;

/// Colours a line of the picture holds.
pub const WIDTH: usize = 320;
const FIFO: usize = 8;

pub struct Bus {
    /// The cartridge, with $FF after its end.
    pub rom: Box<[u8; ROM_BYTES]>,
    pub sdram: Box<[u8; SDRAM_BYTES]>,
    pub frames: Box<[u8; FRAME_BYTES]>,
    /// 256 colours, 5 bits each of red (lowest), green and blue; bit 15 reverses the priority.
    pub cram: [u16; 256],
    /// The eight shared words.
    pub comm: [u16; 8],
    pub pwm: Pwm,
    pub pal: bool,
    /// The SH-2s have the picture chip, not the 68000.
    sh_has_picture: bool,
    /// The 32X is switched on: for the 68000 the cartridge is at $880000.
    pub on: bool,
    /// The SH-2s may run.
    pub running: bool,
    /// Which megabyte the 68000 sees at $900000.
    pub bank: u32,
    /// Bit 0: the 68000 sees the cartridge at $000000 again, for the VDP's DMA. Bit 2: copying through the FIFO.
    pub dreq: u32,
    h_count: u32,
    /// Picture registers: the mode (with bits 6 and 7), the shift, and the memory on show now and from the next change on.
    mode: u32,
    shift: u32,
    shown: u32,
    wanted: u32,
    pub vblank: bool,
    pub hblank: bool,
    /// The interrupts that each SH-2 lets through, and those that wait.
    mask: [u32; 2],
    pending: [u32; 2],
    /// Line interrupts also in vertical blanking.
    h_in_vblank: bool,
    h_left: i32,
    tv: u32,
    fill_length: u32,
    fill_start: u32,
    fill_data: u32,
    /// The FIFO's source and target (high and low words) and its length.
    dreq_regs: [u16; 5],
    fifo: [u16; FIFO],
    pub fifo_count: usize,
}

keep!(Bus: sdram, frames, cram, comm, pwm, sh_has_picture, on, running, bank, dreq, h_count, mode, shift, shown, wanted,
    vblank, hblank, mask, pending, h_in_vblank, h_left, tv, fill_length, fill_start, fill_data, dreq_regs, fifo, fifo_count);

fn memory<const N: usize>(fill: u8) -> Box<[u8; N]> {
    vec![fill; N].try_into().unwrap()
}

impl Bus {
    pub fn new(cartridge: &[u8]) -> Bus {
        let mut rom = memory(0xff);
        let size = cartridge.len().min(ROM_BYTES);
        rom[..size].copy_from_slice(&cartridge[..size]);
        Bus {
            rom,
            sdram: memory(0),
            frames: memory(0),
            cram: [0; 256],
            comm: [0; 8],
            pwm: Pwm::new(),
            pal: false,
            sh_has_picture: false,
            on: false,
            running: false,
            bank: 0,
            dreq: 0,
            h_count: 0,
            mode: 0,
            shift: 0,
            shown: 0,
            wanted: 0,
            vblank: false,
            hblank: false,
            mask: [0; 2],
            pending: [0; 2],
            h_in_vblank: false,
            h_left: 0,
            tv: 0,
            fill_length: 0,
            fill_start: 0,
            fill_data: 0,
            dreq_regs: [0; 5],
            fifo: [0; FIFO],
            fifo_count: 0,
        }
    }

    // Interrupts. After `raise` or a register write the processors must take their new `level`.

    pub fn raise(&mut self, bit: u32) {
        self.pending = self.pending.map(|p| p | bit);
    }

    /// The interrupt level asked of an SH-2.
    pub fn level(&self, cpu: usize) -> u32 {
        match self.pending[cpu] & self.mask[cpu] {
            0 => 0,
            asked if asked & INT_V != 0 => 12,
            asked if asked & INT_H != 0 => 10,
            asked if asked & INT_CMD != 0 => 8,
            _ => 6,
        }
    }

    /// Vertical blanking begins: a picture that waits is shown.
    pub fn begin_vblank(&mut self) {
        self.vblank = true;
        self.shown = self.wanted;
        self.raise(INT_V);
    }

    /// Horizontal blanking begins on a line.
    pub fn begin_hblank(&mut self) {
        self.hblank = true;
        self.h_left -= 1;
        if self.vblank && !self.h_in_vblank {
            self.h_left = self.h_count as i32;
        } else if self.h_left < 0 {
            self.h_left = self.h_count as i32;
            self.raise(INT_H);
        }
    }

    // The picture memory. Both sides see the one that is not on show. From $20000 on is the "overwrite" view, in which a
    // zero byte is not written. `sh`: the access is an SH-2's.

    fn frame_at(&self, a: u32) -> usize {
        (self.shown as usize ^ 1) * FRAME | a as usize & (FRAME - 1)
    }

    pub fn frame_read16(&self, a: u32, sh: bool) -> u32 {
        if sh != self.sh_has_picture {
            return 0xffff;
        }
        get16(&self.frames, self.frame_at(a))
    }

    pub fn frame_write16(&mut self, a: u32, v: u32, sh: bool) {
        if sh != self.sh_has_picture {
            return;
        }
        let at = self.frame_at(a);
        let mut v = v;
        if a & 0x20000 != 0 {
            let old = get16(&self.frames, at);
            v |= if v & 0xff00 == 0 { old & 0xff00 } else { 0 };
            v |= if v & 0xff == 0 { old & 0xff } else { 0 };
        }
        put16(&mut self.frames, at, v);
    }

    /// A zero byte is never written, in either view.
    pub fn frame_write8(&mut self, a: u32, v: u32, sh: bool) {
        if sh == self.sh_has_picture && v != 0 {
            let at = self.frame_at(a);
            self.frames[at] = v as u8;
        }
    }

    /// Fills up to 256 words, inside one block of 256, at once.
    fn fill(&mut self, v: u32) {
        self.fill_data = v;
        let block = self.frame_at((self.fill_start & 0xff00) * 2);
        let words = self.frames[block..block + 0x200].as_chunks_mut::<2>().0;
        let (from, to) = ((self.fill_start & 0xff) as usize, (self.fill_start & 0xff) as usize + self.fill_length as usize + 1);
        words[from..to.min(0x100)].fill((v as u16).to_be_bytes());
        words[..to.saturating_sub(0x100)].fill((v as u16).to_be_bytes());
        self.fill_start = self.fill_start & 0xff00 | to as u32 & 0xff;
    }

    fn picture_read(&self, o: u32) -> u32 {
        match o {
            0 => (!self.pal as u32) << 15 | self.mode,
            2 => self.shift,
            4 => self.fill_length,
            6 => self.fill_start,
            8 => self.fill_data,
            10 => {
                // Colours may be changed outside the lines being drawn, or whenever they are not in use.
                let free = self.vblank || self.hblank || self.mode & 1 == 0;
                (self.vblank as u32) << 15 | (self.hblank as u32) << 14 | (free as u32) << 13 | self.shown
            }
            _ => 0,
        }
    }

    fn picture_write(&mut self, o: u32, v: u32) {
        match o {
            0 => self.mode = v & 0xc3,
            2 => self.shift = v & 1,
            4 => self.fill_length = v & 0xff,
            6 => self.fill_start = v,
            8 => self.fill(v),
            10 => {
                self.wanted = v & 1;
                if self.vblank || self.mode & 3 == 0 {
                    self.shown = self.wanted;
                }
            }
            _ => {}
        }
    }

    // The SH-2s' registers, from $4000 on.

    pub fn sh_read(&mut self, cpu: usize, o: u32) -> u32 {
        match o {
            0x200.. if self.sh_has_picture => self.cram[(o as usize - 0x200) / 2] as u32,
            0x100.. if self.sh_has_picture => self.picture_read(o - 0x100),
            0x100.. => 0xffff,
            0x00 => {
                (self.sh_has_picture as u32) << 15
                    | (self.on as u32) << 9
                    | (self.h_in_vblank as u32) << 7
                    | self.mask[cpu]
            }
            0x04 => self.h_count,
            0x06 => ((self.fifo_count == FIFO) as u32) << 15 | ((self.fifo_count == 0) as u32) << 14 | self.dreq,
            0x12 => self.fifo_pull(),
            _ => self.shared_read(o),
        }
    }

    pub fn sh_write16(&mut self, cpu: usize, o: u32, v: u32) {
        match o {
            0x200.. if self.sh_has_picture => self.cram[(o as usize - 0x200) / 2] = v as u16,
            0x100.. if self.sh_has_picture => self.picture_write(o - 0x100, v),
            0x100.. => {}
            0x00 => {
                self.sh_has_picture = v >> 15 != 0;
                self.set_mask(cpu, v & 0xff);
            }
            0x04 => self.h_count = v & 0xff,
            0x16 => self.pending[cpu] &= !INT_V,
            0x18 => self.pending[cpu] &= !INT_H,
            0x1a => self.pending[cpu] &= !INT_CMD,
            0x1c => self.pending[cpu] &= !INT_PWM,
            0x20..0x30 => self.comm[(o as usize - 0x20) / 2] = v as u16,
            0x30..0x3a => self.pwm.write(o, v),
            _ => {}
        }
    }

    pub fn sh_write8(&mut self, cpu: usize, o: u32, v: u32) {
        match o {
            0 => self.sh_has_picture = v >> 7 != 0,
            1 => self.set_mask(cpu, v),
            _ => {
                let even = o & !1;
                let old = if even == 0x12 { 0 } else { self.sh_read(cpu, even) };
                self.sh_write16(cpu, even, one_byte(old, o, v));
            }
        }
    }

    fn set_mask(&mut self, cpu: usize, v: u32) {
        self.h_in_vblank = v & 0x80 != 0;
        self.mask[cpu] = v & 15;
    }

    /// The registers that both sides see alike.
    fn shared_read(&self, o: u32) -> u32 {
        match o {
            0x08..0x12 => self.dreq_regs[(o as usize - 8) / 2] as u32,
            0x20..0x30 => self.comm[(o as usize - 0x20) / 2] as u32,
            0x30..0x3a => self.pwm.read(o),
            _ => 0,
        }
    }

    // The FIFO.

    fn fifo_pull(&mut self) -> u32 {
        let v = self.fifo[0];
        if self.fifo_count > 0 {
            self.fifo.copy_within(1.., 0);
            self.fifo_count -= 1;
        }
        v as u32
    }

    fn fifo_push(&mut self, v: u32) {
        if self.dreq & 4 == 0 || self.fifo_count >= FIFO {
            return;
        }
        self.fifo[self.fifo_count] = v as u16;
        self.fifo_count += 1;
        // The length counts words down; at the end the copy switches itself off.
        self.dreq_regs[4] = self.dreq_regs[4].wrapping_sub(1);
        if self.dreq_regs[4] == 0 {
            self.dreq &= !4;
        }
    }

    // The 68000's registers, from $A15100 on.

    pub fn md_read(&self, o: u32) -> u32 {
        match o {
            0x100.. if !self.sh_has_picture => self.cram[(o as usize - 0x100) / 2] as u32,
            0x80.. if !self.sh_has_picture => self.picture_read(o - 0x80),
            0x80.. => 0xffff,
            0x00 => (self.sh_has_picture as u32) << 15 | 0x80 | (self.running as u32) << 1 | self.on as u32,
            0x02 => self.pending[1] & INT_CMD | (self.pending[0] & INT_CMD) >> 1,
            0x04 => self.bank,
            0x06 => ((self.fifo_count == FIFO) as u32) << 7 | self.dreq,
            0x1a => self.tv,
            _ => self.shared_read(o),
        }
    }

    pub fn md_write8(&mut self, o: u32, v: u32) {
        let even = o & !1;
        self.md_write16(even, one_byte(self.md_read(even), o, v));
    }

    pub fn md_write16(&mut self, o: u32, v: u32) {
        match o {
            0x100.. if !self.sh_has_picture => self.cram[(o as usize - 0x100) / 2] = v as u16,
            0x80.. if !self.sh_has_picture => self.picture_write(o - 0x80, v),
            0x80.. => {}
            0x00 => {
                self.sh_has_picture = v >> 15 != 0;
                self.on = v & 1 != 0;
                self.running = v & 2 != 0;
            }
            // Writing 0 does nothing: only the SH-2 itself takes a request back.
            0x02 => (0..2).filter(|cpu| v >> cpu & 1 != 0).for_each(|cpu| self.pending[cpu] |= INT_CMD),
            0x04 => self.bank = v & 3,
            0x06 => {
                self.dreq = v & 7;
                if v & 4 == 0 {
                    self.fifo_count = 0;
                }
            }
            // Addresses count words, the length blocks of four.
            0x08..0x12 => {
                let fixed = [0, 1, 0, 0, 3][(o as usize - 8) / 2];
                self.dreq_regs[(o as usize - 8) / 2] = v as u16 & !fixed;
            }
            0x12 => self.fifo_push(v),
            0x1a => self.tv = v & 1,
            0x20..0x30 => self.comm[(o as usize - 0x20) / 2] = v as u16,
            0x30 => self.pwm.write_speakers(v),
            0x31..0x3a => self.pwm.write(o, v),
            _ => {}
        }
    }

    // The picture. From Sega's 32X Hardware Manual: the first 256 words of a picture memory tell where each line begins. A
    // line is bytes (each one of 256 colours), words (each a colour), or runs (length and colour).

    /// Puts line `y` of the memory on show into `line`. None while no picture is shown, otherwise whether the 32X is in
    /// front of the console where bit 15 of a colour does not say the opposite.
    pub fn line(&self, y: usize, line: &mut [u16; WIDTH]) -> Option<bool> {
        if !self.on || self.mode & 3 == 0 {
            return None;
        }
        let base = self.shown as usize * FRAME;
        let memory: &[u8; FRAME] = self.frames[base..base + FRAME].try_into().unwrap();
        let start = get16(memory, y * 2) as usize;
        match self.mode & 3 {
            1 => {
                // The chip leaves out the shift when the line's address ends in $FF.
                let from = start * 2 + if start & 0xff == 0xff { 0 } else { self.shift as usize };
                for (x, dot) in line.iter_mut().enumerate() {
                    *dot = self.cram[memory[(from + x) % FRAME] as usize];
                }
            }
            2 => {
                for (x, dot) in line.iter_mut().enumerate() {
                    *dot = get16(memory, (start + x) * 2) as u16;
                }
            }
            _ => {
                let (mut x, mut at) = (0, start);
                while x < WIDTH {
                    let run = get16(memory, at * 2);
                    let end = (x + (run >> 8) as usize + 1).min(WIDTH);
                    line[x..end].fill(self.cram[run as usize & 0xff]);
                    (x, at) = (end, at + 1);
                }
            }
        }
        Some(self.mode & 0x80 != 0)
    }

    /// Saves or restores all but the cartridge.
    pub fn keep_all(&mut self, s: &mut Stream) {
        self.keep(s);
        if s.reading() {
            // These are used as places in memory.
            self.shown &= 1;
            self.fifo_count = self.fifo_count.min(FIFO);
            self.pwm.forget_sound();
            // No more than the registers hold.
            self.wanted &= 1;
            (self.shift, self.bank) = (self.shift & 1, self.bank & 3);
            (self.fill_length, self.fill_start) = (self.fill_length & 0xff, self.fill_start & 0xffff);
        }
    }
}

/// A register's word `old` with the byte at `o` replaced.
fn one_byte(old: u32, o: u32, v: u32) -> u32 {
    if o & 1 != 0 {
        old & 0xff00 | v
    } else {
        old & 0xff | v << 8
    }
}
