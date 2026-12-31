// SPDX-License-Identifier: GPL-3.0-only
//! The chip that turns and scales: for each line of a picture it follows a straight path through a large map of small
//! pictures ("stamps"), and writes the dots it meets as cells for the console's video chip. From the public notes of
//! people who tested it (Devon Artmeier's demo, Michael Pavone, the SpritesMind forum).

use mdengine::state::keep;

/// Cycles of the Sega CD's processor for one access to word RAM.
const ACCESS: i64 = 3;
/// Accesses for a line's entry in the table of paths, and for a dot: map, stamp, and the picture read and written. An
/// estimate by the same people; Sega's own figures are not public.
const PER_LINE: i64 = 4;
const PER_DOT: i64 = 4;

/// Which of the four dots of a word may be written over `old`, by the two bits in the memory mode register: all (0), only
/// into empty dots (1), or only those that are not empty themselves (2). From the names of the two modes, "underwrite" and
/// "overwrite"; no public source says more.
pub fn passes(mode: u8, old: u32, new: u32) -> u32 {
    let filled = |v: u32| ((v | v >> 1 | v >> 2 | v >> 3) & 0x1111) * 15;
    match mode {
        1 => !filled(old) & 0xffff,
        2 => filled(new),
        _ => 0xffff,
    }
}

pub struct Graphics {
    /// $FF8058 to $FF8066.
    regs: [u16; 8],
    pub busy: bool,
    /// When it is done, by the Sega CD's clock.
    pub done_at: i64,
}

keep!(Graphics: regs, busy, done_at);

fn word(ram: &[u8], at: u32) -> u32 {
    let at = at as usize & 0x3fffe;
    (ram[at] as u32) << 8 | ram[at + 1] as u32
}

/// The bits that the registers have.
const USED: [u32; 8] = [7, 0xffe0, 0x1f, 0xfff8, 0x3f, 0x1ff, 0xff, 0xfffe];

impl Graphics {
    pub fn new() -> Graphics {
        Graphics { regs: [0; 8], busy: false, done_at: 0 }
    }

    /// `n`: the register's word from $FF8058.
    pub fn read(&self, n: usize) -> u32 {
        self.regs[n] as u32 | if n == 0 { (self.busy as u32) << 15 } else { 0 }
    }

    /// True when the write asks for a picture.
    pub fn write(&mut self, n: usize, v: u32, mask: u32) -> bool {
        let mask = mask & USED[n];
        self.regs[n] = (self.regs[n] as u32 & !mask | v & mask) as u16;
        n == 7
    }

    /// Begins a picture in word RAM, if the chip has that now.
    /// shortcut: all of it is drawn at once here, until a game is found that reads it half done.
    pub fn start(&mut self, now: i64, ram: Option<&mut [u8]>, mode: u8) {
        let [_, _, _, _, _, width, height, _] = self.regs.map(i64::from);
        self.busy = true;
        self.done_at = now + ACCESS * height * (PER_LINE + PER_DOT * width);
        if let Some(ram) = ram {
            self.draw(ram, mode);
        }
    }

    /// After reading a state: the registers hold no more than the program could write.
    pub fn bound(&mut self) {
        self.regs.iter_mut().zip(USED).for_each(|(reg, used)| *reg &= used as u16);
    }

    pub fn finish(&mut self) {
        self.busy = false;
        self.regs[6] = 0;
    }

    fn draw(&self, ram: &mut [u8], mode: u8) {
        let [size, _, cells, buffer, offset, width, height, paths] = self.regs.map(u32::from);
        for y in 0..height {
            let path = paths * 4 + y * 8;
            let [mut at_x, mut at_y] = [0, 2].map(|o| word(ram, path + o) << 8);
            let [step_x, step_y] = [4, 6].map(|o| word(ram, path + o) as u16 as i16 as u32);
            let down = y + (offset >> 3);
            for x in 0..width {
                let dot = self.dot(ram, size, at_x >> 11, at_y >> 11);
                at_x = at_x.wrapping_add(step_x) & 0xff_ffff;
                at_y = at_y.wrapping_add(step_y) & 0xff_ffff;
                let across = x + (offset & 7);
                // The cells of a column follow each other.
                let cell = (across >> 3) * (cells + 1) + (down >> 3);
                let at = (buffer * 4 + cell * 32 + (down & 7) * 4 + (across >> 1 & 3)) as usize & 0x3ffff;
                let (new, mask) = if across & 1 == 0 { (dot << 4, 0xf0) } else { (dot, 0x0f) };
                let mask = mask & passes(mode, ram[at] as u32, new as u32) as u8;
                ram[at] = ram[at] & !mask | new & mask;
            }
        }
    }

    /// The dot of the map at `x`, `y`.
    fn dot(&self, ram: &[u8], size: u32, x: u32, y: u32) -> u8 {
        let whole = if size & 4 != 0 { 4096 } else { 256 };
        if size & 1 == 0 && (x >= whole || y >= whole) {
            return 0;
        }
        let bits = 4 + (size >> 1 & 1); // 16 or 32 dots
        let across = whole >> bits;
        let table = across * across * 2;
        // A map lies at a multiple of its own size.
        let base = self.regs[1] as u32 * 4 & !(table - 1);
        let entry = word(ram, base + ((y & whole - 1) >> bits) * across * 2 + ((x & whole - 1) >> bits) * 2);
        let stamp = entry & if bits == 5 { 0x7fc } else { 0x7ff };
        if stamp == 0 {
            return 0;
        }
        let last = (1 << bits) - 1;
        let (mut x, mut y) = (x & last, y & last);
        // No public note says which way a quarter turn goes, nor whether the mirror comes before it: clockwise, and
        // mirrored last, are a reading, not a measurement.
        if entry & 0x8000 != 0 {
            x = last - x;
        }
        (x, y) = match entry >> 13 & 3 {
            0 => (x, y),
            1 => (y, last - x),
            2 => (last - x, last - y),
            _ => (last - y, x),
        };
        let cell = (x >> 3) << (bits - 3) | y >> 3;
        let pair = ram[(stamp * 0x80 + cell * 32 + (y & 7) * 4 + (x >> 1 & 3)) as usize & 0x3ffff];
        if x & 1 == 0 {
            pair >> 4
        } else {
            pair & 15
        }
    }
}
