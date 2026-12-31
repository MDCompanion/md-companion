// SPDX-License-Identifier: GPL-3.0-only
//! The Sega CD: a second computer at the console's side, with a 68000, memories, a graphics chip and a sample player of its
//! own, and a disc drive.
//!
//! Its processor runs behind the console's. It is brought up to the console's time before each access of that to something
//! shared, and at the start of each line, so each side sees the other's writes in order, to one instruction.
//!
//! It takes Sega's start-up program, which belongs in every Sega CD and is not part of this one. Whoever plays supplies it,
//! as the console's cartridge. Accesses to memory are taken to need no waiting.

mod decoder;
pub mod disc;
pub mod drive;
mod graphics;
mod output;
pub mod pcm;
pub mod unit;

use disc::Disc;
use mdengine::addon::AddOn;
use mdengine::cartridge::Region;
use mdengine::m68k::M68k;
use mdengine::sound::FAR;
use mdengine::state::{Keep, Stream};
use output::Output;
use pcm::SAMPLE_CYCLES;
use std::any::Any;
use unit::{Unit, INT_GRAPHICS};

/// Cycles of its processor in a second.
pub const CLOCK: i64 = 12_500_000;
/// Samples of a sound track in a second.
const MUSIC_RATE: i64 = 44_100;
/// The drive turns 75 times a second: three times in so many cycles.
const THREE_TURNS: i64 = CLOCK / 25;
/// The size of the start-up program.
const START_BYTES: u32 = 0x2_0000;
/// Loudness of the samples and of the disc's music against the console's own sound (-1 to 1). A choice: no public source
/// gives a figure.
const GAIN: f32 = 0.5 / 32768.0;

pub struct Cd {
    pub cpu: M68k,
    pub unit: Unit,
    /// The start-up program.
    start: Vec<u8>,
    /// Up to when the console's frame is accounted for, in master clocks, and what was left over in changing to cycles.
    now: i64,
    rest: i64,
    /// Master clocks a second.
    master: i64,
    /// How far this side is to run, in its own cycles; when the next sample is due; and the drive's turns so far.
    end: i64,
    sample_at: i64,
    turns: i64,
    music_rest: i64,
    /// The word that the last copy by the video chip left behind.
    late: u32,
    samples: Output,
    music: Output,
}

/// The Sega CD with this start-up program, for `mdengine::genesis::Settings::addon`.
pub fn plugged(rom: &[u8]) -> Box<dyn AddOn> {
    Box::new(Cd::new(rom))
}

/// Puts a disc into the console's Sega CD, or takes it out. False when the console has none.
pub fn insert(addon: &mut dyn AddOn, disc: Option<Disc>) -> bool {
    let cd = (addon as &mut dyn Any).downcast_mut::<Cd>();
    cd.map(|cd| cd.unit.drive.insert(disc)).is_some()
}

/// True once when the disc can no longer be read; see `drive::Drive::take_failure`.
pub fn read_failed(addon: &mut dyn AddOn) -> bool {
    (addon as &mut dyn Any).downcast_mut::<Cd>().is_some_and(|cd| cd.unit.drive.take_failure())
}

/// Whether the game has gone on without a part of its disc; see `drive::Drive::lost`.
pub fn disc_lost(addon: &dyn AddOn) -> bool {
    (addon as &dyn Any).downcast_ref::<Cd>().is_some_and(|cd| cd.unit.drive.lost)
}

impl Cd {
    pub fn new(start: &[u8]) -> Cd {
        Cd {
            cpu: M68k::new(),
            unit: Unit::new(),
            start: start.to_vec(),
            now: 0,
            rest: 0,
            master: Region::Overseas.master_clock() as i64,
            end: 0,
            sample_at: SAMPLE_CYCLES,
            turns: 0,
            music_rest: 0,
            late: 0,
            samples: Output::new(),
            music: Output::new(),
        }
    }

    fn catch_up(&mut self, now: i64) {
        if now > self.now {
            let cycles = (now - self.now) * CLOCK + self.rest;
            self.now = now;
            self.rest = cycles % self.master;
            self.run(cycles / self.master);
        }
    }

    /// Runs this side for so many of its cycles.
    pub fn run(&mut self, cycles: i64) {
        self.end += cycles;
        loop {
            let turn_at = (self.turns + 1) * THREE_TURNS / 3;
            let drawn_at = if self.unit.graphics.busy { self.unit.graphics.done_at } else { i64::MAX };
            let event = turn_at.min(self.sample_at).min(drawn_at);
            self.run_processor(event.min(self.end));
            if self.cpu.cycles < event.min(self.end) {
                continue; // what it did may have changed what comes next
            }
            if event > self.end {
                return;
            }
            self.unit.time = event;
            if event == self.sample_at {
                self.sample_at += SAMPLE_CYCLES;
                self.unit.tick();
                self.sound();
            }
            if event == turn_at {
                self.turns += 1;
                self.unit.drive_turn();
            }
            if event == drawn_at {
                self.unit.graphics.finish();
                self.unit.raise(INT_GRAPHICS);
            }
            self.cpu.irq_level = self.unit.level();
        }
    }

    /// Runs the processor until `end`, or until it has done something that others must know of.
    fn run_processor(&mut self, end: i64) {
        let (cpu, unit) = (&mut self.cpu, &mut self.unit);
        // It takes its first two words when it gets its bus, which may be later than it is let go.
        if unit.running() && std::mem::take(&mut unit.restart) {
            cpu.reset(unit);
            cpu.irq_level = unit.level();
        }
        if cpu.cycles >= end {
            return;
        }
        if !unit.running() || cpu.halted {
            cpu.cycles = end;
            return;
        }
        cpu.until = end;
        if cpu.irq_level > cpu.imask {
            cpu.check_interrupt(unit);
            // One instruction: the handler's first, or the one that still runs before a newly enabled interrupt.
            cpu.until = cpu.cycles;
        }
        if cpu.stopped {
            cpu.cycles = end;
            return;
        }
        cpu.irq_inhibit = false;
        cpu.mid_instruction = true;
        loop {
            cpu.step(unit);
            if cpu.cycles >= cpu.until {
                break;
            }
        }
        cpu.mid_instruction = false;
    }

    /// Both kinds of sound, for the length of one sample of the player.
    fn sound(&mut self) {
        let level = self.unit.pcm.sample().map(|side| side as f32 * GAIN);
        self.samples.push(level, SAMPLE_CYCLES as f64);
        self.music_rest += SAMPLE_CYCLES * MUSIC_RATE;
        while self.music_rest >= CLOCK {
            self.music_rest -= CLOCK;
            let level = self.unit.drive.sample().map(|side| side * GAIN);
            self.music.push(level, CLOCK as f64 / MUSIC_RATE as f64);
        }
    }

    fn write(&mut self, now: i64, a: u32, v: u32, mask: u32) -> bool {
        match a {
            0xa1_2000..0xa1_2100 => {
                self.catch_up(now);
                self.unit.console_write_register(self.end, a & 0x3e, v, mask);
                self.cpu.irq_level = self.unit.level();
            }
            0..0x40_0000 if is_ram(a) => {
                self.catch_up(now);
                self.unit.console_write(a & !1, v, mask);
            }
            _ => return a < 0x40_0000,
        }
        true
    }
}

/// Below $400000, whether an address is in the memories and not in the start-up program. Both repeat every 256 KB.
fn is_ram(a: u32) -> bool {
    a >= 0x20_0000 || a & START_BYTES != 0
}

impl AddOn for Cd {
    fn set_pal(&mut self, pal: bool) {
        let region = if pal { Region::Europe } else { Region::Overseas };
        self.master = region.master_clock() as i64;
    }

    fn begin_line(&mut self, now: i64, _line: i32, _vblank: bool) {
        self.catch_up(now);
    }

    fn end_frame(&mut self, length: i64) {
        self.catch_up(length);
        self.now -= length;
    }

    fn rom16(&self, a: u32) -> Option<u32> {
        match a {
            0x72..0x74 => Some(self.unit.line_vector as u32),
            0..0x40_0000 if !is_ram(a) => {
                let at = (a & (START_BYTES - 1) & !1) as usize;
                Some(self.start.get(at..at + 2).map_or(0xffff, |w| (w[0] as u32) << 8 | w[1] as u32))
            }
            _ => None,
        }
    }

    fn read16(&mut self, now: i64, a: u32) -> Option<u32> {
        match a {
            0xa1_2000..0xa1_2100 => {
                self.catch_up(now);
                let word = self.unit.console_register(a & 0x3e);
                self.cpu.irq_level = self.unit.level();
                Some(word)
            }
            0..0x40_0000 if is_ram(a) => {
                self.catch_up(now);
                Some(self.unit.console_read(a))
            }
            _ => None,
        }
    }

    /// Word RAM is too slow for the video chip, which gets each word one too late.
    fn dma16(&mut self, now: i64, a: u32) -> Option<u32> {
        let word = self.rom16(a).or_else(|| self.read16(now, a))?;
        Some(if (0x20_0000..0x40_0000).contains(&a) { std::mem::replace(&mut self.late, word) } else { word })
    }

    fn write16(&mut self, now: i64, a: u32, v: u32) -> bool {
        self.write(now, a, v & 0xffff, 0xffff)
    }

    fn write8(&mut self, now: i64, a: u32, v: u32) -> bool {
        self.write(now, a, (v & 0xff) * 0x101, if a & 1 == 0 { 0xff00 } else { 0xff })
    }

    fn mix(&mut self, left: &mut [f32], right: &mut [f32]) {
        self.samples.mix(left, right);
        self.music.mix(left, right);
    }

    fn keep(&mut self, s: &mut Stream) {
        s.field("now", |s| self.now.keep(s));
        s.field("rest", |s| self.rest.keep(s));
        s.field("end", |s| self.end.keep(s));
        s.field("sample_at", |s| self.sample_at.keep(s));
        s.field("turns", |s| self.turns.keep(s));
        s.field("late", |s| self.late.keep(s));
        s.field("cpu", |s| self.cpu.keep(s));
        s.field("unit", |s| self.unit.keep(s));
        if s.reading() {
            // The sound that waits belongs to the time before.
            (self.samples, self.music) = (Output::new(), Output::new());
            self.unit.drive.silence();
            self.unit.drive.bound();
            self.unit.graphics.bound();
            self.unit.pcm.bound();
            // The highest level there is.
            self.cpu.irq_level = self.cpu.irq_level.min(7);
        }
    }

    fn fits(&self) -> bool {
        let soon = |time: i64, most: i64| time.checked_sub(self.end).is_some_and(|ahead| (0..=most).contains(&ahead));
        (-FAR..=FAR).contains(&self.now)
            && (0..=FAR).contains(&self.rest)
            && (0..1 << 52).contains(&self.end)
            && (0..1 << 32).contains(&self.turns)
            // As `run` leaves them: what is due comes after the end, and the processor has reached it.
            && soon(self.sample_at, SAMPLE_CYCLES)
            && soon((self.turns + 1) * THREE_TURNS / 3, THREE_TURNS / 3)
            && soon(self.cpu.cycles, CLOCK)
            && (!self.unit.graphics.busy || soon(self.unit.graphics.done_at, CLOCK))
            && (0..=self.cpu.cycles).contains(&self.unit.time)
    }

    fn battery(&self) -> &[u8] {
        &self.unit.save
    }

    fn set_battery(&mut self, bytes: &[u8]) {
        self.unit.save.copy_from_slice(bytes);
    }

    fn battery_changed(&mut self) -> bool {
        std::mem::take(&mut self.unit.saved)
    }

    fn at_the_side(&self) -> bool {
        true
    }

    /// The disc stays in the drive, and a battery keeps the save RAM.
    fn take_over(&mut self, before: &mut dyn AddOn) {
        if let Some(before) = (before as &mut dyn Any).downcast_mut::<Cd>() {
            self.unit.drive.insert(before.unit.drive.disc.take());
            self.unit.save = std::mem::take(&mut before.unit.save);
        }
    }
}
