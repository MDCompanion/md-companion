// SPDX-License-Identifier: GPL-3.0-only
//! The game's look for the pages: the white capitals of its menu screen on the blue of the status strip, inside the
//! strip's red and gold bevel; and for a deal in a shop the black window in a gold rope that people talk in.
//!
//! The font stays in video memory all through play, a tile for each character on palette line 0: tiles $7D4 to $7DD hold
//! the digits, $7DE to $7F7 the capitals, then '.', ',', '!', '?', a raised dot (left out), ':', '"' and an apostrophe at
//! $7FF.
//!
//! The frame is the strip at the top of the play screen: tile $6C0 its corners and joins, $6C1 the top edge, $6C2 the
//! sides, $6C3 the fill and $6C5 the bottom. The game lays the same tiles unmirrored at both ends. The colours 1 to 9 of
//! line 0 held still in every room measured; 10 to 14 change from room to room and are not used.
//!
//! The talk window is drawn with sprites, whose tiles stay in video memory too: $798 the corner, $790 the rope across,
//! $794 the rope down, on palette line 2, whose colour 15 is black. Its own letters are drawn as pictures, so the pages
//! keep the menu's.

use crate::status::in_play;
use mdpages::gamestyle::{read_from, Source, StyleFacts, StyleWatch};
use mdpages::ui::{contrast, Look};
use mdpages::Console;
use shared::Bytes;
use std::ops::Range;

fn letter(code: usize) -> Option<char> {
    let c = match code {
        1..=10 => b'0' + (code - 1) as u8,
        11..=36 => b'A' + (code - 11) as u8,
        _ => *b".,!?\0:\"'".get(code.checked_sub(37)?)?,
    };
    (c != 0).then_some(c as char)
}

const STRIP: StyleFacts = StyleFacts {
    text: 1,
    back: 8,
    shadows: &[0],
    frame: Some([0x6c0, 0x6c1, 0x6c0, 0x6c2, 0x6c3, 0x6c2, 0x6c5, 0x6c5, 0x6c5]),
    frame_line: Some(0),
    // The strip's bevel, the life orbs' sky blue, and its lighter blue for a heading's band.
    accents: &[("gold", 0, 2), ("orange", 0, 3), ("red", 0, 4), ("sky", 0, 5), ("band", 0, 7)],
    still_lines: &[0],
    accept: is_strip,
    ..StyleFacts::new(0x7d3, 0x2c, letter)
};

const WINDOW: StyleFacts = StyleFacts {
    back: 15,
    frame: Some([0x798, 0x790, 0xf98, 0x794, 0, 0xf94, 0x1798, 0x1790, 0x1f98]),
    frame_line: Some(2),
    accents: &[("gold", 0, 2), ("orange", 0, 3), ("red", 0, 4), ("sky", 0, 5), ("band", 2, 11)],
    still_lines: &[2],
    accept: |look| look.back[..3] == [0; 3],
    ..STRIP
};

/// On dark blue: anything else is a fade.
fn is_strip(look: &Look) -> bool {
    let [r, g, b, _] = look.back;
    b > r && b > g && (0x44..=0xaa).contains(&b)
}

/// The game's type 7 transfers (US $1046). Each block starts with the packed length in bytes.
/// A run can copy earlier output one byte at a time, including bytes just copied.
fn unpack(rom: &[u8], entry: i32, vram: &mut [u8], dest: Range<usize>) -> Option<()> {
    if rom.u16(entry) != 7 || rom.u16(entry + 6) as usize != dest.start {
        return None;
    }
    let source = (rom.u32(entry + 2) & 0xffffff) as i32;
    let data = rom.get(source as usize + 2..)?.get(..rom.u16(source) as usize)?;
    let mut input = data.iter().copied();
    let out = vram.get_mut(dest)?;
    let mut at = 0usize;
    while let Some(code) = input.next() {
        let code = usize::from(code);
        let count = (code & 31) + 2;
        match code >> 5 {
            0 => {
                for byte in out.get_mut(at..at + count - 1)? {
                    *byte = input.next()?;
                }
                at += count - 1;
            }
            1 => {
                out.get_mut(at..at + count)?.fill(input.next()?);
                at += count;
            }
            2 | 3 => {
                // Repeat a word, or just its high byte with a fresh low byte each time.
                let high = input.next()?;
                let low = if code >> 5 == 2 { Some(input.next()?) } else { None };
                for pair in out.get_mut(at..at + count * 2)?.chunks_exact_mut(2) {
                    pair[0] = high;
                    pair[1] = low.or_else(|| input.next())?;
                }
                at += count * 2;
            }
            _ => {
                let distance = ((code & 3) << 8) + usize::from(input.next()?) + 1;
                let length = ((code >> 2) & 31) + 2;
                for _ in 0..length {
                    let byte = out[at.checked_sub(distance)?];
                    *out.get_mut(at)? = byte;
                    at += 1;
                }
            }
        }
    }
    (at == out.len()).then_some(())
}

/// All four releases load the menu alphabet, then replace the colon at $7FD.
/// The alphabet block has one spare tile beyond $7FF. Only the strip's own
/// palette entries are needed before the first room supplies its colours.
fn opening(rom: &[u8]) -> Option<Look> {
    let mut vram = vec![0; 0x10020];
    unpack(rom, 0x90210, &mut vram, 0xfa80..0x10020)?;
    unpack(rom, 0x90218, &mut vram, 0xffa0..0xffc0)?;
    unpack(rom, 0x90232, &mut vram, 0xd800..0xde40)?;
    let mut cram = [0; 64];
    for (colour, bytes) in cram[..16].iter_mut().zip(rom.get(0x4383c..0x4385c)?.chunks_exact(2)) {
        *colour = u16::from_be_bytes([bytes[0], bytes[1]]);
    }
    let look = read_from(&STRIP, &Source { vram: &vram[..0x10000], cram: &cram, reg: &[0; 24] })?;
    (is_strip(&look) && contrast(look.text, look.back) >= 4.5).then_some(look)
}

#[derive(Default)]
pub struct Watch {
    strip: StyleWatch,
    window: StyleWatch,
}

impl Watch {
    pub(crate) fn start(&mut self, rom: &[u8]) {
        if let Some(look) = opening(rom) {
            self.strip.start_with(look);
        }
    }

    /// Only in play: a screen before it has other tiles in these places.
    pub fn after_frame(&mut self, c: &Console) {
        if in_play(c.ram) {
            self.strip.after_frame(&STRIP, c);
            self.window.after_frame(&WINDOW, c);
        }
    }

    /// `deal`: with a shop or a trader.
    pub fn look(&self, deal: bool) -> Option<&Look> {
        self.window.look().filter(|_| deal).or(self.strip.look())
    }
}
