// SPDX-License-Identifier: GPL-3.0-only
//! The console as a page reads it.

use mdengine::vdp::Vdp;
use mdui::Colour;

/// The console between two frames. Nothing here can change it.
#[derive(Clone, Copy)]
pub struct Console<'a> {
    pub rom: &'a [u8],
    /// Work RAM or the bank selected for this game's pages.
    pub ram: &'a [u8],
    /// The second bank of a CD game whose pages ask for two, otherwise empty.
    pub more: &'a [u8],
    pub vdp: &'a Vdp,
    /// The cartridge's battery RAM, empty where it has none.
    pub battery: &'a [u8],
    /// Frames since power on. A rewind lowers it.
    pub frame: u64,
}

/// Big-endian numbers in memory, as the 68000 has them. Reads past the end give 0.
pub trait Bytes {
    fn u8(&self, at: usize) -> i32;
    fn u16(&self, at: usize) -> i32 {
        self.u8(at) << 8 | self.u8(at + 1)
    }
    fn s16(&self, at: usize) -> i32 {
        i32::from(self.u16(at) as i16)
    }
    fn u32(&self, at: usize) -> u32 {
        (self.u16(at) as u32) << 16 | self.u16(at + 2) as u32
    }
    /// A 24-bit address; the 68000 does not use the upper byte.
    fn address(&self, at: usize) -> usize {
        self.u32(at) as usize & 0xff_ffff
    }
}

impl Bytes for [u8] {
    fn u8(&self, at: usize) -> i32 {
        self.get(at).map_or(0, |&b| i32::from(b))
    }
}

/// The colour of a CRAM word.
pub fn colour(word: u16) -> Colour {
    let part = |shift: u32| (word >> shift & 7) as u8 * 34;
    [part(1), part(5), part(9), 255]
}

/// True while the display is disabled or all of CRAM is black.
pub fn is_dark(vdp: &Vdp) -> bool {
    vdp.reg[1] & 0x40 == 0 || vdp.cram.iter().all(|c| c & 0xeee == 0)
}

/// The 64 colour indices of the tile that a nametable entry names, flipped as it says.
pub fn tile(vram: &[u8], entry: u16) -> [u8; 64] {
    let from = usize::from(entry & 0x7ff) * 32;
    std::array::from_fn(|i| {
        let (x, y) = (i % 8, i / 8);
        let x = if entry & 0x800 != 0 { 7 - x } else { x };
        let y = if entry & 0x1000 != 0 { 7 - y } else { y };
        vram[from + y * 4 + x / 2] >> (if x % 2 == 0 { 4 } else { 0 }) & 15
    })
}
