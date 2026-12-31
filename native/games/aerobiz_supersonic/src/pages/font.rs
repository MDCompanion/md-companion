// SPDX-License-Identifier: GPL-3.0-only
//! The letters and the message window as they lie packed in the cartridge, so that the pages wear the game's look before
//! its first frame. The game unpacks each letter on its own and the window's tiles together, all in one format.

use super::LOOK;
use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;

/// Addresses of the packed letters, one tile each, from `!` to `z`.
const LETTERS_AT: usize = 0x780bc;
/// The window's tiles, $2E1 to $2EA in video memory and more. The map's buttons use the same places there.
const WINDOW_AT: usize = 0x4dfb8;
/// Palette line 0.
const LINE_AT: usize = 0x7651e;

/// The window's tiles stand at the codes 1 to 10, which are no letters, and its black inside at 11.
const FACTS: StyleFacts = StyleFacts { frame: Some([0x3e5, 0x3e6, 0x3e7, 0x3e8, 0x3ef, 0x3e8, 0x3ea, 0x3eb, 0x3ee]), frame_line: Some(0), ..LOOK };

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    let mut tiles = vec![0; (LOOK.last_code + 1) * 32];
    tiles[32..][..320].copy_from_slice(unpack(rom, WINDOW_AT, 0x1000)?.get(..320)?);
    tiles[11 * 32..][..32].fill(0x55);
    for (n, at) in rom.get(LETTERS_AT..)?.chunks_exact(4).take(LOOK.last_code - 0x20).enumerate() {
        let at = u32::from_be_bytes([at[0], at[1], at[2], at[3]]) as usize;
        tiles[(0x21 + n) * 32..][..32].copy_from_slice(unpack(rom, at, 32)?.get(..32)?);
    }
    let line = tiles.len();
    tiles.extend(rom.get(LINE_AT..)?.get(..32)?);
    gamestyle::from_rom(&FACTS, &tiles, 0, line)
}

/// The codes for lengths and distances: words with their low byte first, read from the highest bit down. `window` holds
/// the next sixteen bits.
struct Bits {
    window: u32,
    word: u32,
    left: u32,
}

impl Bits {
    fn skip(&mut self, count: u32, rom: &[u8], at: &mut usize) -> Option<()> {
        for _ in 0..count {
            if self.left == 0 {
                self.word = u32::from(*rom.get(*at)?) | u32::from(*rom.get(*at + 1)?) << 8;
                (self.left, *at) = (16, *at + 2);
            }
            self.left -= 1;
            self.window = (self.window << 1 | self.word >> self.left & 1) & 0xffff;
        }
        Some(())
    }
}

/// Bytes, each announced by a bit of a byte before the eight: 1 for the byte itself, 0 for a stretch of what came
/// before, given by the length and the distance in `Bits`. None for what is not packed so, or longer than `most`.
fn unpack(rom: &[u8], mut at: usize, most: usize) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut bits = Bits { window: 0, word: 0, left: 0 };
    bits.skip(16, rom, &mut at)?;
    loop {
        let kinds = *rom.get(at)?;
        at += 1;
        for bit in (0..8).rev() {
            if out.len() > most {
                return None;
            }
            if kinds >> bit & 1 == 1 {
                out.push(*rom.get(at)?);
                at += 1;
                continue;
            }
            // The length: as many zeros as its size in bits, or seven and seven bits more.
            let zeros = (bits.window << 16).leading_zeros().min(7);
            let long = if zeros < 7 { bits.window >> (15 - 2 * zeros) & ((2 << zeros) - 1) } else { (bits.window >> 2 & 0x7f) + 0x80 };
            if long == 0xff {
                return Some(out);
            }
            bits.skip(if zeros < 7 { 2 * zeros } else { 13 }, rom, &mut at)?;
            // The last bit of the length is the highest of the window still, and no part of the distance.
            bits.window &= 0x7fff;
            let w = bits.window;
            let (back, size) = match w {
                0..0x800 => (w >> 9, 7),
                0x800..0xc00 => ((w >> 8 & 3) + 4, 8),
                0xc00..0x1800 => ((w - 0xc00 >> 7) + 8, 9),
                0x1800..0x3000 => ((w - 0x1800 >> 6) + 0x20, 10),
                _ => ((w & 0x1fff | 0x1000) >> (8 - (w >> 12)), 8 + (w >> 12)),
            };
            bits.skip(size, rom, &mut at)?;
            let from = out.len().checked_sub(back as usize + 1)?;
            for n in 0..=long as usize {
                out.push(out[from + n]);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unpacks_bytes_and_stretches() {
        // Two bytes; five more from two back (0010, 0 0000 01); the end (seven zeros, seven ones).
        let packed = [0x20, 0x20, 0b1100_0000, b'a', b'b', 0x80, 0x3f];
        assert_eq!(unpack(&packed, 0, 32).as_deref(), Some(&b"abababa"[..]));
        assert_eq!(unpack(&packed[..5], 0, 32), None);
        assert!(from_rom(&packed).is_none());
    }
}
