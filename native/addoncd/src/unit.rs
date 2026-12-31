// SPDX-License-Identifier: GPL-3.0-only
//! What the two 68000s share: the memories, and every register of the gate array, seen from both sides. From the
//! register notes of the megadev kit, and measurements told on the SpritesMind forum.
//!
//! Not here, because no public source says enough: the disc's subcode.

use crate::decoder::Decoder;
use crate::drive::Drive;
use crate::graphics::{passes, Graphics};
use crate::pcm::Pcm;
use mdengine::m68k::{Bus, M68k};
use mdengine::state::keep;

pub const PROGRAM_BYTES: usize = 0x8_0000;
pub const WORD_BYTES: usize = 0x4_0000;
/// An instruction that changes a bit writes so many cycles later than one that tests a bit reads, counted from the start of
/// each. Both take one moment here, so the console's request for a bank shows so much later on the other side: otherwise a
/// processor that waits for it could answer before the console has seen its own request.
const ANSWER: i64 = 6;
const SAVE_BYTES: usize = 0x2000;
/// The end of an empty save RAM, as the console's own "format" leaves it: 125 blocks are free. A new one starts like this
/// here, since games only send the player to that menu otherwise.
const EMPTY_SAVE: &[u8; 64] =
    b"___________\0\0\0\0\x40\0\x7d\0\x7d\0\x7d\0\x7d\0\0\0\0\0\0\0\0SEGA_CD_ROM\0\x01\0\0\0RAM_CARTRIDGE___";

// Interrupts of the Sega CD's processor, by level.
pub const INT_GRAPHICS: u32 = 1;
const INT_CONSOLE: u32 = 2;
pub const INT_TIMER: u32 = 3;
pub const INT_DRIVE: u32 = 4;
const INT_DECODER: u32 = 5;

// Where the decoder's data go.
const TO_CONSOLE: u8 = 2;
const TO_PROCESSOR: u8 = 3;
const TO_PCM: u8 = 4;
const TO_PROGRAM: u8 = 5;
const TO_WORD: u8 = 7;

pub struct Unit {
    pub program: Vec<u8>,
    /// As it is in 2M mode. The two banks of 1M mode are its even and its odd words.
    pub word: Vec<u8>,
    pub save: Vec<u8>,
    /// It was changed, and nobody asked since.
    pub saved: bool,
    pub graphics: Graphics,
    pub pcm: Pcm,
    pub drive: Drive,
    pub decoder: Decoder,
    /// The time by the Sega CD's own clock, as of the last event or register written.
    pub time: i64,
    /// The processor is let go, and its bus is taken from it.
    go: bool,
    held: bool,
    /// The processor starts anew.
    pub restart: bool,
    /// The program RAM below this many times $200 cannot be written by its processor; the 128 KB the console sees.
    protect: u8,
    bank: u8,
    /// 1M mode; the return bit; the console's request; and whose the word RAM is in 2M mode.
    split: bool,
    ret: bool,
    request: bool,
    /// From when the other side sees the request.
    request_at: i64,
    consoles: bool,
    priority: u8,
    /// The lower word of the console's line interrupt vector.
    pub line_vector: u16,
    flags: [u8; 2],
    /// Commands from the console, then status words for it.
    words: [u16; 16],
    leds: u8,
    stopwatch: u16,
    timer: u8,
    timer_left: u16,
    enabled: u8,
    pending: u8,
    /// The drive's clock line is on.
    talks: bool,
    font: [u16; 2],
    destination: u8,
    copy_to: u16,
    /// The decoder's word that waits for a processor.
    host: u16,
    ready: bool,
    ended: bool,
}

keep!(Unit:
    program, word, save, graphics, pcm, drive, decoder, time, go, held, restart, protect, bank, split, ret, request, request_at, consoles,
    priority, line_vector, flags, words, leds, stopwatch, timer, timer_left, enabled, pending, talks, font, destination,
    copy_to, host, ready, ended
);

fn get(memory: &[u8], at: usize) -> u32 {
    (memory[at] as u32) << 8 | memory[at + 1] as u32
}

/// Writes the bytes of `v` that `mask` names to an even address.
fn put(memory: &mut [u8], at: usize, v: u32, mask: u32) {
    if mask & 0xff00 != 0 {
        memory[at] = (v >> 8) as u8;
    }
    if mask & 0xff != 0 {
        memory[at + 1] = v as u8;
    }
}

/// The console sees its 1M bank a second time, for the video chip: a picture 512 dots wide that is stored line by line appears
/// cell by cell there, and the cells of a column follow each other. The bank is five such pictures, of 32, 16, 8, 4 and 4
/// rows of cells. Gives the place in the bank for an address in that view. No public source could be read for this; the
/// pictures of Heart of the Alien and Mary Shelley's Frankenstein are whole with it.
fn by_lines(a: u32) -> u32 {
    let a = a & 0x1_ffff;
    let (from, line_bits) = match a {
        0..0x1_0000 => (0, 8),
        0x1_0000..0x1_8000 => (0x1_0000, 7),
        0x1_8000..0x1_c000 => (0x1_8000, 6),
        _ => (a & 0x1_e000, 5),
    };
    let line = a >> 2 & ((1 << line_bits) - 1);
    let column = a >> (2 + line_bits) & 0x3f;
    from | line << 8 | column << 2 | a & 3
}

/// The place in word RAM of an address of a 1M bank.
fn in_bank(bank: bool, a: u32) -> usize {
    ((a & 0x1_fffe) << 1 | (bank as u32) << 1) as usize
}

impl Unit {
    pub fn new() -> Unit {
        Unit {
            program: vec![0; PROGRAM_BYTES],
            word: vec![0; WORD_BYTES],
            saved: false,
            save: [&[0; SAVE_BYTES - EMPTY_SAVE.len()], &EMPTY_SAVE[..]].concat(),
            graphics: Graphics::new(),
            pcm: Pcm::new(),
            drive: Drive::new(),
            decoder: Decoder::new(),
            time: 0,
            go: false,
            held: false,
            restart: false,
            protect: 0,
            bank: 0,
            split: false,
            ret: true,
            request: false,
            request_at: 0,
            consoles: true,
            priority: 0,
            line_vector: 0xffff,
            flags: [0; 2],
            words: [0; 16],
            leds: 0,
            stopwatch: 0,
            timer: 0,
            timer_left: 0,
            enabled: 0,
            pending: 0,
            talks: false,
            font: [0; 2],
            destination: 0,
            copy_to: 0,
            host: 0,
            ready: false,
            ended: false,
        }
    }

    pub fn running(&self) -> bool {
        self.go && !self.held
    }

    /// The highest interrupt that waits and is let through.
    pub fn level(&self) -> u32 {
        let decoder = (self.decoder.calls as u8) << INT_DECODER;
        let waiting = (self.pending | decoder) & self.enabled;
        waiting.checked_ilog2().unwrap_or(0)
    }

    pub fn raise(&mut self, level: u32) {
        self.pending |= 1 << level;
    }

    /// Every 384 cycles: the stopwatch and the timer.
    pub fn tick(&mut self) {
        self.stopwatch = self.stopwatch.wrapping_add(1) & 0xfff;
        if self.timer == 0 {
            return;
        }
        if self.timer_left > 0 {
            self.timer_left -= 1;
        } else {
            // From n down to zero and round again takes n + 1 ticks.
            self.timer_left = self.timer as u16;
            self.raise(INT_TIMER);
        }
    }

    /// 75 times a second.
    pub fn drive_turn(&mut self) {
        if !self.talks {
            return;
        }
        if let Some(sector) = self.drive.turn() {
            self.decoder.sector(&sector);
        }
        self.raise(INT_DRIVE);
    }

    /// The part of word RAM that the console reaches at `a`, if it does.
    fn console_word(&self, a: u32) -> Option<usize> {
        match (self.split, a & 0x2_0000) {
            (false, _) => self.consoles.then_some(a as usize & 0x3_fffe),
            (true, 0) => Some(in_bank(self.ret, a)),
            (true, _) => Some(in_bank(self.ret, by_lines(a))),
        }
    }

    /// The same for the other side, at $080000 to $0DFFFF.
    fn processor_word(&self, a: u32) -> Option<usize> {
        match (self.split, a & 0x4_0000) {
            (false, 0) => (!self.consoles).then_some(a as usize & 0x3_fffe),
            (true, 0x4_0000) => Some(in_bank(!self.ret, a)),
            _ => None,
        }
    }

    /// The byte in word RAM with the two dots at `a`, where the other side has an address for each dot of its 1M bank. No
    /// public source gives the order; this one, the plain one, shows the films of Dune.
    fn dots(&self, a: u32) -> Option<usize> {
        let pair = a >> 1 & 0x1_ffff;
        (self.split && a & 0x4_0000 == 0).then(|| in_bank(!self.ret, pair) | pair as usize & 1)
    }

    /// The 128 KB of program RAM that the console sees, which it reaches only while the processor is off its bus.
    fn console_program(&self, a: u32) -> Option<usize> {
        (!self.running()).then_some((self.bank as usize & 3) << 17 | a as usize & 0x1_fffe)
    }

    /// `a` from $020000 to $03FFFF or from $200000 on.
    pub fn console_read(&self, a: u32) -> u32 {
        if a & 0x20_0000 == 0 {
            self.console_program(a).map_or(0, |at| get(&self.program, at))
        } else {
            self.console_word(a).map_or(0, |at| get(&self.word, at))
        }
    }

    pub fn console_write(&mut self, a: u32, v: u32, mask: u32) {
        if a & 0x20_0000 != 0 {
            if let Some(at) = self.console_word(a) {
                put(&mut self.word, at, v, mask);
            }
        } else if let Some(at) = self.console_program(a) {
            put(&mut self.program, at, v, mask);
        }
    }

    fn memory_mode(&self) -> u32 {
        (self.split as u32) << 2 | (self.request as u32) << 1 | self.ret as u32
    }

    /// A register from $A12000, by its even offset.
    pub fn console_register(&mut self, o: u32) -> u32 {
        match o {
            0x00 => {
                let console = 1 << INT_CONSOLE;
                (self.enabled & console != 0) as u32 * 0x8000
                    | (self.pending & console != 0) as u32 * 0x100
                    | (self.held as u32) << 1
                    | self.go as u32
            }
            0x02 => (self.protect as u32) << 8 | (self.bank as u32) << 6 | self.memory_mode(),
            0x04 => self.decoder_mode(),
            0x06 => self.line_vector as u32,
            0x08 => self.take_host(TO_CONSOLE),
            _ => self.shared_register(o),
        }
    }

    /// Those that both sides read alike.
    fn shared_register(&self, o: u32) -> u32 {
        match o {
            0x0c => self.stopwatch as u32,
            0x0e => (self.flags[0] as u32) << 8 | self.flags[1] as u32,
            0x10..0x30 => self.words[(o as usize - 0x10) / 2] as u32,
            _ => 0,
        }
    }

    /// `mask`: the bytes that are written.
    pub fn console_write_register(&mut self, now: i64, o: u32, v: u32, mask: u32) {
        let (upper, lower) = (mask & 0xff00 != 0, mask & 0xff != 0);
        match o {
            0x00 => {
                if upper && v & 0x100 != 0 {
                    self.raise(INT_CONSOLE);
                }
                if lower {
                    self.held = v & 2 != 0;
                    self.restart |= v & 1 != 0 && !self.go;
                    self.go = v & 1 != 0;
                }
            }
            0x02 => {
                if upper {
                    self.protect = (v >> 8) as u8;
                }
                if lower {
                    self.bank = (v >> 6) as u8 & 3;
                    let before = self.request;
                    self.give_word_ram(v & 2 != 0);
                    if self.request && !before {
                        self.request_at = now + ANSWER;
                    }
                }
            }
            0x06 => self.line_vector = (self.line_vector as u32 & !mask | v & mask) as u16,
            0x0e if upper => self.flags[0] = (v >> 8) as u8,
            0x10..0x20 => self.write_word(o, v, mask),
            _ => {}
        }
    }

    fn write_word(&mut self, o: u32, v: u32, mask: u32) {
        let word = &mut self.words[(o as usize - 0x10) / 2];
        *word = (*word as u32 & !mask | v & mask) as u16;
    }

    /// The console's bit. In 2M mode setting it gives the memory away. In 1M mode clearing it asks for the other bank,
    /// and setting it shows only after the return to 2M mode.
    fn give_word_ram(&mut self, give: bool) {
        if give {
            self.consoles = false;
        }
        if self.split {
            self.request |= !give;
        } else if give {
            (self.ret, self.request) = (false, true);
        }
    }

    /// The other side's bits.
    fn return_word_ram(&mut self, split: bool, ret: bool) {
        self.consoles |= ret;
        if split {
            if !self.split || ret != self.ret {
                self.request = false;
            }
            self.ret = ret;
        } else {
            (self.ret, self.request) = (self.consoles, !self.consoles);
        }
        self.split = split;
    }

    fn decoder_mode(&self) -> u32 {
        (self.ended as u32) << 15 | (self.ready as u32) << 14 | (self.destination as u32) << 8 | self.decoder.address as u32 & 15
    }

    /// The next word for one of the processors.
    fn load_host(&mut self) {
        let Some(first) = self.decoder.take() else {
            return self.ready = false;
        };
        let second = self.decoder.take().unwrap_or(0);
        self.host = u16::from_be_bytes([first, second]);
        self.ready = true;
        self.ended = !self.decoder.busy;
    }

    fn take_host(&mut self, side: u8) -> u32 {
        let word = self.host;
        if self.destination == side && self.ready {
            self.load_host();
        }
        word as u32
    }

    /// Begins a transfer from the decoder. One to a processor waits for it to read.
    /// shortcut: one to memory is done at once, until a game is found that needs the time it takes.
    fn transfer(&mut self) {
        (self.ready, self.ended) = (false, false);
        if let TO_CONSOLE | TO_PROCESSOR = self.destination {
            return self.load_host();
        }
        let start = (self.copy_to as u32) << 3;
        let mut at = start;
        while let Some(byte) = self.decoder.take() {
            match self.destination {
                TO_PCM => {
                    // The sample memory has every other address on this bus.
                    let place = self.pcm.place((start & 0x1fff) / 2 + (at - start));
                    self.pcm.ram[place] = byte;
                }
                TO_PROGRAM => self.program[at as usize % PROGRAM_BYTES] = byte,
                TO_WORD => {
                    let own = if self.split { at & 0x1_ffff | 0x4_0000 } else { at & 0x3_ffff };
                    if let Some(place) = self.processor_word(own) {
                        self.word[place | at as usize & 1] = byte;
                    }
                }
                _ => {}
            }
            at += 1;
        }
        // The address moves on, so that a second transfer follows the first. An assumption: no public source says so.
        let passed = (at - start) * if self.destination == TO_PCM { 2 } else { 1 };
        self.copy_to = self.copy_to.wrapping_add((passed >> 3) as u16);
        self.ended = true;
    }

    /// A register from $FF8000, by its even offset.
    fn register(&mut self, o: u32) -> u32 {
        match o {
            0x00 => (self.leds as u32) << 8 | 1,
            0x02 => {
                let unseen = if self.time < self.request_at { 2 } else { 0 };
                (self.protect as u32) << 8 | (self.priority as u32) << 3 | self.memory_mode() & !unseen
            }
            0x04 => self.decoder_mode(),
            0x06 => self.decoder.read() as u32,
            0x08 => self.take_host(TO_PROCESSOR),
            0x0a => self.copy_to as u32,
            0x30 => self.timer as u32,
            0x32 => self.enabled as u32,
            // The fader takes its volume at once: bit 15, "busy", is never seen.
            0x34 => 0,
            0x36 => (!self.drive.plays_music() as u32) << 8 | (self.talks as u32) << 2,
            0x38..0x4c => {
                let digits = if o < 0x42 { &self.drive.answer } else { &self.drive.command };
                let n = (o as usize - 0x38) % 10;
                (digits[n] as u32) << 8 | digits[n + 1] as u32
            }
            0x4c => self.font[0] as u32,
            0x4e => self.font[1] as u32,
            0x50..0x58 => self.font_data(3 - (o - 0x50) / 2),
            0x58..0x68 => self.graphics.read((o as usize - 0x58) / 2),
            _ => self.shared_register(o),
        }
    }

    /// Four dots of the font: each bit chooses one of two colours.
    fn font_data(&self, n: u32) -> u32 {
        let bits = self.font[1] as u32 >> (4 * n);
        (0..4).fold(0, |dots, bit| dots | (self.font[0] as u32 >> (4 * (bits >> bit & 1)) & 15) << (4 * bit))
    }

    fn write_register(&mut self, o: u32, v: u32, mask: u32) {
        let (upper, lower) = (mask & 0xff00 != 0, mask & 0xff != 0);
        match o {
            0x00 => {
                if upper {
                    self.leds = (v >> 8) as u8 & 3;
                }
                // What is around the processor starts anew. Sega's start-up program relies on that for the drive.
                if lower && v & 1 == 0 {
                    self.drive.reset();
                }
            }
            0x02 if lower => {
                self.priority = (v >> 3) as u8 & 3;
                self.return_word_ram(v & 4 != 0, v & 1 != 0);
            }
            0x04 => {
                if upper {
                    self.destination = (v >> 8) as u8 & 7;
                    (self.ready, self.ended) = (false, false);
                }
                if lower {
                    self.decoder.address = v as u8 & 15;
                }
            }
            0x06 if lower => {
                if self.decoder.write(v as u8) {
                    self.transfer();
                }
            }
            0x0a => self.copy_to = (self.copy_to as u32 & !mask | v & mask) as u16,
            0x0c => self.stopwatch = 0,
            // A byte to the console's half ends up in this one too: some games by ReadySoft wait for that.
            0x0e => self.flags[1] = v as u8,
            0x20..0x30 => self.write_word(o, v, mask),
            0x30 if lower => {
                self.timer = v as u8;
                self.timer_left = self.timer as u16;
            }
            0x32 if lower => {
                self.enabled = v as u8 & 0x7e;
                // The graphics chip's interrupt does not wait while it is off; the console's does.
                if self.enabled & 1 << INT_GRAPHICS == 0 {
                    self.pending &= !(1 << INT_GRAPHICS);
                }
            }
            0x34 => self.drive.volume_asked = (v & mask) as u16 >> 4 & 0x7ff,
            0x36 if lower => self.talks = v & 4 != 0,
            0x42..0x4c => {
                let n = o as usize - 0x42;
                if upper {
                    self.drive.command[n] = (v >> 8) as u8 & 15;
                }
                if lower {
                    self.drive.command[n + 1] = v as u8 & 15;
                    self.drive.sent |= n == 8;
                }
            }
            0x4c if lower => self.font[0] = v as u16 & 0xff,
            0x4e => self.font[1] = (self.font[1] as u32 & !mask | v & mask) as u16,
            0x58..0x68 => {
                if self.graphics.write((o as usize - 0x58) / 2, v, mask) {
                    let ram = (!self.split && !self.consoles).then_some(&mut self.word[..]);
                    self.graphics.start(self.time, ram, self.priority);
                }
            }
            _ => {}
        }
    }

    /// Only 20 address lines leave the processor.
    fn read(&mut self, a: u32) -> u32 {
        match a & 0xf_fffe {
            a @ 0..0x8_0000 => get(&self.program, a as usize),
            a @ 0x8_0000..0xe_0000 => match self.dots(a) {
                Some(at) => (self.word[at] as u32 & 0xf0) << 4 | self.word[at] as u32 & 0x0f,
                None => self.processor_word(a).map_or(0, |at| get(&self.word, at)),
            },
            a @ 0xe_0000..0xf_0000 => self.save[a as usize / 2 % SAVE_BYTES] as u32,
            a @ 0xf_0000..0xf_8000 => self.pcm.read(a / 2) as u32,
            a => self.register(a & 0x1fe),
        }
    }

    fn write(&mut self, cpu: &mut M68k, a: u32, v: u32, mask: u32) {
        match a & 0xf_fffe {
            a @ 0..0x8_0000 => {
                if a >= self.protect as u32 * 0x200 {
                    put(&mut self.program, a as usize, v, mask);
                }
            }
            a @ 0x8_0000..0xe_0000 => {
                if let Some(at) = self.dots(a) {
                    // The dots are the lower halves of the two bytes.
                    let old = self.word[at] as u32;
                    let mask = mask & passes(self.priority, (old & 0xf0) << 4 | old & 0x0f, v & 0x0f0f);
                    let mask = (mask >> 4 & 0xf0 | mask & 0x0f) as u8;
                    self.word[at] = self.word[at] & !mask | (v >> 4 & 0xf0 | v & 0x0f) as u8 & mask;
                } else if let Some(at) = self.processor_word(a) {
                    // The two modes that keep dots are for the graphics chip and the addresses of single dots only.
                    put(&mut self.word, at, v, mask);
                }
            }
            _ if a & 0xf_8000 != 0xf_8000 && mask & 0xff == 0 => {}
            a @ 0xe_0000..0xf_0000 => {
                let old = std::mem::replace(&mut self.save[a as usize / 2 % SAVE_BYTES], v as u8);
                self.saved |= old != v as u8;
            }
            a @ 0xf_0000..0xf_8000 => self.pcm.write(a / 2, v as u8),
            a => {
                self.time = cpu.start;
                self.write_register(a & 0x1fe, v, mask);
                cpu.pause();
            }
        }
        cpu.irq_level = self.level();
    }
}

impl Bus for Unit {
    const TAS_WRITES: bool = true;

    fn read8(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        self.read16(cpu, a) >> (8 * (!a & 1)) & 0xff
    }

    fn read16(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        if a & 0xf_8000 == 0xf_8000 {
            self.time = cpu.start;
        }
        let word = self.read(a);
        // Reading can settle the decoder's interrupt.
        if a & 0xf_8000 == 0xf_8000 {
            cpu.irq_level = self.level();
        }
        word
    }

    fn write8(&mut self, cpu: &mut M68k, a: u32, v: u32) {
        let v = v & 0xff;
        self.write(cpu, a, v << 8 | v, if a & 1 == 0 { 0xff00 } else { 0xff });
    }

    fn write16(&mut self, cpu: &mut M68k, a: u32, v: u32) {
        self.write(cpu, a, v & 0xffff, 0xffff);
    }

    fn fetch16(&mut self, _cpu: &mut M68k, a: u32) -> u32 {
        self.read(a)
    }

    fn on_irq_ack(&mut self, cpu: &mut M68k, level: u32) {
        self.pending &= !(1 << level);
        self.decoder.calls &= level != INT_DECODER;
        cpu.irq_level = self.level();
    }
}
