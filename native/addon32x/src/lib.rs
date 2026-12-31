// SPDX-License-Identifier: GPL-3.0-only
//! The 32X: its shared memories and registers on the 68000's bus, and the two SH-2s kept in step with the console.
//!
//! The SH-2s run behind the 68000. They are brought up to its time before each of its accesses to something shared, at the
//! start of each line, and where horizontal blanking begins. So each side sees the other's writes in order, to one
//! instruction of the 68000.
//!
//! No start-up code of Sega's is needed or included: `start_up` does what the 32X Hardware Manual says has been done by the
//! time a cartridge's program begins.

mod bus;
mod onchip;
mod picture;
mod pwm;
pub mod sh2;

pub use bus::Bus;
pub use picture::Picture;

use bus::{INT_PWM, WIDTH};
use mdengine::addon::AddOn;
use mdengine::cartridge::Region;
use mdengine::sound::{FAR, SAMPLE_RATE};
use mdengine::state::{Keep, Stream};
use onchip::AT_ONCE;
use sh2::{get16, get32, Sh2};

/// An SH-2 does 3 cycles in 7 master clocks.
const CYCLES: i64 = 3;
const CLOCKS: i64 = 7;
/// Where horizontal blanking begins in a line, in master clocks: after the 320 points.
const HBLANK_AT: i64 = 2640;
/// The longest turn of one SH-2 before the other gets its own: an eighth of a line.
const TURN: i32 = 183;
/// Where a cartridge's header describes its SH-2 programs.
const HEADER: usize = 0x3d4;

pub struct Mars {
    pub bus: Bus,
    pub cpus: [Sh2; 2],
    /// The 68000's vector of the line interrupt, the only one that can be changed while the 32X is on.
    line_vector: [u16; 2],
    /// How far the SH-2s have run in this frame, in thirds of a master clock.
    reached: i64,
    line_start: i64,
    /// Horizontal blanking has begun on this line.
    blanked: bool,
}

/// Whether a cartridge's header says that it is made for the 32X.
pub fn is_32x(rom: &[u8]) -> bool {
    rom.len() > 0x400 && rom[0x100..].starts_with(b"SEGA 32X")
}

/// The 32X with this cartridge in it, for `mdengine::genesis::Settings::addon`.
pub fn plugged(rom: &[u8]) -> Box<dyn AddOn> {
    Box::new(Mars::new(rom))
}

/// The word at `a` of the 68000's exception vectors while the 32X is on: each leads to its own jump in the cartridge, six
/// bytes apart from $880200.
fn vector(a: u32) -> u32 {
    let target = match a / 4 {
        0 => 0,
        n => 0x88_0200 + (n - 1) * 6,
    };
    if a & 2 != 0 {
        target & 0xffff
    } else {
        target >> 16
    }
}

impl Mars {
    pub fn new(rom: &[u8]) -> Mars {
        Mars {
            bus: Bus::new(rom),
            cpus: [0, 1].map(Sh2::new),
            line_vector: [vector(0x70) as u16, vector(0x72) as u16],
            reached: 0,
            line_start: 0,
            blanked: true,
        }
    }

    /// What both SH-2s have done when the 68000 lets them go: the master has copied the program and posted "M_OK" and the
    /// cartridge's checksum in the shared words, the slave "S_OK".
    fn start_up(&mut self) {
        let bus = &mut self.bus;
        let [from, to, size, master, slave, master_vbr, slave_vbr] =
            std::array::from_fn(|n| get32(&bus.rom, HEADER + 4 * n));
        let room = bus.sdram.len();
        for i in 0..(size as usize).min(room) {
            let byte = bus.rom.get((from as usize).saturating_add(i)).copied().unwrap_or(0xff);
            bus.sdram[(to as usize).wrapping_add(i) % room] = byte;
        }
        self.cpus[0].start(master, 0x0604_0000, master_vbr);
        self.cpus[1].start(slave, 0x0603_f800, slave_vbr);
        for cpu in &mut self.cpus {
            cpu.gbr = 0x2000_4000;
        }
        for (word, letters) in bus.comm.iter_mut().zip([b"M_", b"OK", b"S_", b"OK"]) {
            *word = u16::from_be_bytes(*letters);
        }
        bus.comm[4] = get16(&bus.rom, 0x18e) as u16;
    }

    fn take_levels(&mut self) {
        for cpu in &mut self.cpus {
            cpu.set_irl(self.bus.level(cpu.index));
        }
    }

    /// Runs both SH-2s and the sound, in short turns.
    pub fn run(&mut self, mut cycles: i32) {
        while cycles > 0 {
            let turn = cycles.min(TURN);
            if self.bus.running {
                for cpu in &mut self.cpus {
                    cpu.run(&mut self.bus, turn);
                }
            }
            for _ in 0..self.bus.pwm.advance(turn as u32) {
                self.bus.raise(INT_PWM);
                self.take_levels();
                if self.bus.pwm.asks_dma() {
                    for cpu in &mut self.cpus {
                        cpu.pwm_request(&mut self.bus);
                    }
                }
            }
            cycles -= turn;
        }
    }

    /// Runs the SH-2s up to a time of this frame, in master clocks.
    fn catch_up(&mut self, now: i64) {
        if !self.blanked && now >= self.line_start + HBLANK_AT {
            self.run_to(self.line_start + HBLANK_AT);
            self.blanked = true;
            self.bus.begin_hblank();
            self.take_levels();
        }
        self.run_to(now);
    }

    fn run_to(&mut self, now: i64) {
        let cycles = (now * CYCLES - self.reached).div_euclid(CLOCKS);
        if cycles > 0 {
            self.reached += cycles * CLOCKS;
            self.run(cycles as i32);
        }
    }

    fn write_register(&mut self, now: i64, o: u32, write: impl FnOnce(&mut Bus)) {
        self.catch_up(now);
        let running = self.bus.running;
        write(&mut self.bus);
        if self.bus.running && !running {
            self.start_up();
        }
        self.take_levels();
        if o & !1 == 0x12 {
            for cpu in &mut self.cpus {
                cpu.dma_run(&mut self.bus, 0);
            }
        }
    }
}

/// The offset of one of the 32X's registers on the 68000's bus.
fn register(a: u32) -> Option<u32> {
    (0xa1_5100..0xa1_5400).contains(&a).then(|| a - 0xa1_5100)
}

impl AddOn for Mars {
    fn set_pal(&mut self, pal: bool) {
        self.bus.pal = pal;
        let region = if pal { Region::Europe } else { Region::Overseas };
        let clocks = region.master_clock() / SAMPLE_RATE as f64;
        self.bus.pwm.set_sample_period(clocks * CYCLES as f64 / CLOCKS as f64);
    }

    fn begin_line(&mut self, now: i64, line: i32, vblank: bool) {
        self.catch_up(now);
        self.line_start = now;
        self.blanked = false;
        self.bus.hblank = false;
        if vblank {
            self.bus.begin_vblank();
            self.take_levels();
        } else if line == 0 {
            self.bus.vblank = false;
        }
    }

    fn end_frame(&mut self, length: i64) {
        self.catch_up(length);
        self.reached -= length * CYCLES;
    }

    fn rom16(&self, a: u32) -> Option<u32> {
        let bus = &self.bus;
        if !bus.on {
            return None;
        }
        match a {
            0x88_0000..0xa0_0000 => Some(get16(&bus.rom, self.cartridge(a)? as usize)),
            0..0x40_0000 if bus.dreq & 1 == 0 => Some(match a & !1 {
                0x70 => self.line_vector[0] as u32,
                0x72 => self.line_vector[1] as u32,
                a @ 0..0x100 => vector(a),
                _ => 0xffff,
            }),
            _ => None,
        }
    }

    /// shortcut: the SH-2s see only the ROM, until a game is found that has them read its save memory.
    fn cartridge(&self, a: u32) -> Option<u32> {
        match a {
            0x88_0000..0x90_0000 if self.bus.on => Some(a & 0x7_ffff),
            0x90_0000..0xa0_0000 if self.bus.on => Some(self.bus.bank << 20 | a & 0xf_ffff),
            _ => None,
        }
    }

    fn read16(&mut self, now: i64, a: u32) -> Option<u32> {
        if let Some(o) = register(a) {
            self.catch_up(now);
            return Some(self.bus.md_read(o & !1));
        }
        match a {
            // "MARS": the 32X is there.
            0xa1_30ec..0xa1_30ee => Some(0x4d41),
            0xa1_30ee..0xa1_30f0 => Some(0x5253),
            0x84_0000..0x88_0000 if self.bus.on => {
                self.catch_up(now);
                Some(self.bus.frame_read16(a, false))
            }
            _ => None,
        }
    }

    fn write16(&mut self, now: i64, a: u32, v: u32) -> bool {
        if let Some(o) = register(a) {
            self.write_register(now, o, |bus| bus.md_write16(o & !1, v));
            return true;
        }
        if !self.bus.on {
            return false;
        }
        match a {
            0x84_0000..0x88_0000 => {
                self.catch_up(now);
                self.bus.frame_write16(a, v, false);
            }
            0x70..0x74 => self.line_vector[(a as usize - 0x70) / 2] = v as u16,
            0..0x100 => {}
            _ => return false,
        }
        true
    }

    fn write8(&mut self, now: i64, a: u32, v: u32) -> bool {
        if let Some(o) = register(a) {
            self.write_register(now, o, |bus| bus.md_write8(o, v));
            return true;
        }
        if self.bus.on && (0x84_0000..0x88_0000).contains(&a) {
            self.catch_up(now);
            self.bus.frame_write8(a, v, false);
            return true;
        }
        false
    }

    fn line(&self, y: usize, line: &mut [u16; WIDTH]) -> Option<bool> {
        self.bus.line(y, line)
    }

    fn mix(&mut self, left: &mut [f32], right: &mut [f32]) {
        self.bus.pwm.mix(left, right);
    }

    fn keep(&mut self, s: &mut Stream) {
        s.field("line_vector", |s| self.line_vector.keep(s));
        s.field("reached", |s| self.reached.keep(s));
        s.field("line_start", |s| self.line_start.keep(s));
        s.field("blanked", |s| self.blanked.keep(s));
        s.field("bus", |s| self.bus.keep_all(s));
        for (name, cpu) in ["master", "slave"].into_iter().zip(&mut self.cpus) {
            s.field(name, |s| cpu.keep(s));
        }
        if s.reading() {
            self.take_levels();
            for cpu in &mut self.cpus {
                cpu.chip.spare = cpu.chip.spare.min(AT_ONCE);
                cpu.update_chip_irq();
            }
        }
    }

    fn fits(&self) -> bool {
        let far = FAR * CYCLES;
        (-far..=far).contains(&self.reached)
            && (-FAR..=FAR).contains(&self.line_start)
            && self.cpus.iter().all(|cpu| (0..1 << 52).contains(&cpu.total) && (-FAR..=TURN as i64).contains(&(cpu.left as i64)))
    }
}
