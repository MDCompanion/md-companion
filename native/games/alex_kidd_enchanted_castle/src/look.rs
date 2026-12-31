// SPDX-License-Identifier: GPL-3.0-only
//! The title card before a stage. Its letters and small mirrored stage marker are in the cartridge,
//! so the pages can use them even while the opening is on the game screen.

use crate::map::same_code;
use mdpages::console::{colour, tile};
use mdpages::ui::{contrast, Look, Pen};
use shared::Bytes;

const PATTERNS: usize = 0xca2e;
const CELLS: usize = 0xd056;
const COLOURS: i32 = 0x6d08;

pub struct Card {
    pub look: Look,
    mark: [u8; 256],
}

/// The stage names at $6C1C use both cases. $6BE2 selects four plane entries per character,
/// two across and two down. $6B30 steps two cells even for a space.
fn letter(code: u8) -> Option<char> {
    Some(match code {
        0 => ' ',
        1..=10 => char::from(b'0' + code - 1),
        0x0c..=0x25 => char::from(b'A' + code - 0x0c),
        0x26 => '.',
        0x27 => ',',
        0x28 => '\'',
        0x2b => '?',
        0x2c..=0x45 => char::from(b'a' + code - 0x2c),
        0x46 => '!',
        _ => return None,
    })
}

/// $C57A expands each pattern one bit per pixel, most significant first. The cell flips
/// apply to the individual quarters, not to the whole letter.
fn glyph(rom: &[u8], code: u8) -> Option<[u16; 16]> {
    let patterns = rom.get(PATTERNS..CELLS)?;
    let mut rows = [0; 16];
    for part in 0..4 {
        let at = CELLS + usize::from(code) * 8 + part * 2;
        let entry = u16::from_be_bytes(rom.get(at..at + 2)?.try_into().ok()?);
        if entry & 0x6000 != 0 {
            return None;
        }
        let start = usize::from(entry & 0x7ff) * 8;
        for (y, &bits) in patterns.get(start..start + 8)?.iter().enumerate() {
            let row = (part / 2) * 8 + if entry & 0x1000 != 0 { 7 - y } else { y };
            let bits = if entry & 0x800 != 0 { bits.reverse_bits() } else { bits };
            rows[row] |= u16::from(bits) << if part % 2 == 0 { 8 } else { 0 };
        }
    }
    Some(rows)
}

/// $6AFC expands two tiles into video memory at $4400. Each control byte gives the
/// number of byte-and-mask pairs, then unmasked positions take literal bytes ($1A80).
fn marker(rom: &[u8]) -> Option<[u8; 256]> {
    let mut packed = rom.get(0x6cd4..0x6d06)?.iter().copied();
    let mut bytes = [0; 64];
    for pattern in bytes.chunks_exact_mut(32) {
        let count = packed.next()?;
        if count >= 128 {
            return None;
        }
        let mut set = 0u32;
        for _ in 0..count {
            let value = packed.next()?;
            let mask = u32::from_be_bytes([packed.next()?, packed.next()?, packed.next()?, packed.next()?]);
            for (i, to) in pattern.iter_mut().enumerate() {
                if mask & (1 << (31 - i)) != 0 {
                    *to = value;
                }
            }
            set |= mask;
        }
        for (i, to) in pattern.iter_mut().enumerate() {
            if set & (1 << (31 - i)) == 0 {
                *to = packed.next()?;
            }
        }
    }
    if packed.next()? < 128 {
        return None;
    }
    // $6B52 uses these same two tiles for both halves, mirrored on the right.
    let mut mark = [0; 256];
    for part in 0..4 {
        let entry = rom.u16(0x6ccc + part * 2) as u16;
        if !(0x220..=0x221).contains(&(entry & 0x7ff)) || entry & 0x6000 != 0 {
            return None;
        }
        let block = tile(&bytes, entry - 0x220);
        let offset = part as usize / 2 * 128 + part as usize % 2 * 8;
        for (row, pixels) in block.chunks_exact(8).enumerate() {
            let at = offset + row * 16;
            mark[at..at + 8].copy_from_slice(pixels);
        }
    }
    Some(mark)
}

impl Card {
    pub fn read(rom: &[u8]) -> Option<Self> {
        if rom.len() != 0x40000
            || !same_code(rom)
            || &rom[0x180..0x18e] != b"GM 00054004-01"
            || rom.u32(0x6af0) != PATTERNS as u32
            || rom.u32(0x6be6) != CELLS as u32
            || rom.u32(0x6bd8) != 0x6d06
            || rom.u32(0x6afe) != 0x6cd4
            || rom.u32(0x6b54) != 0x6ccc
            || rom.u16(0x6d06) != 32
            || rom.u16(0x3822) & 0x3f != 32
        {
            return None;
        }
        let mut wide = Vec::new();
        for code in 0..=0x46 {
            let Some(ch) = letter(code) else { continue };
            let rows = glyph(rom, code)?;
            if (rows == [0; 16]) != (ch == ' ') {
                return None;
            }
            wide.push((ch, rows, 16));
        }
        // $6AEA uses ink 1 over transparent 0. $6BD6 loads the colours from index 0
        // through 32 ($1AE8). Register 7 at $3822 selects index 32 for the backdrop.
        let ink = |n: i32| colour(rom.u16(COLOURS + 2 * n) as u16);
        let palette = std::array::from_fn(|i| if i == 0 { [0; 4] } else { ink(i as i32) });
        let (text, back) = (palette[1], ink(32));
        if contrast(text, back) < 4.5 {
            return None;
        }
        let bright = if contrast(palette[11], back) >= 4.5 { palette[11] } else { text };
        let look = Look {
            text,
            back,
            palette,
            frame: vec![0; 24 * 24], // The title sits directly on the backdrop.
            accents: vec![("mark".into(), bright)],
            letters: Vec::new(),
            wide,
            tall: true,
            slant: [0; 8],
        };
        Some(Self { look, mark: marker(rom)? })
    }

    pub fn draw_mark(&self, pen: &mut Pen) {
        let dot = (pen.width.min(pen.height) / 16.0).floor().max(1.0);
        let left = ((pen.width - 16.0 * dot) / 2.0).round();
        let top = ((pen.height - 16.0 * dot) / 2.0).round();
        for (i, &index) in self.mark.iter().enumerate() {
            if index != 0 {
                let x = left + (i % 16) as f32 * dot;
                let y = top + (i / 16) as f32 * dot;
                pen.fill(x, y, dot, dot, self.look.palette[index as usize]);
            }
        }
    }
}
