// SPDX-License-Identifier: GPL-3.0-only
//! The game's own letters and colours for the pages, from the cartridge.
//!
//! The font lies there unpacked, code c being ASCII c: capitals, digits and a few marks in white and blue or gold with a
//! black shadow at their right and foot. Some codes hold pictures in the place of marks.

use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;

/// The tile of code 0, in all releases. The game copies the 95 from the space on to tile $780.
const FONT_AT: usize = 0x32000 - 0x20 * 32;
/// Palette line 0, in the US release and in the Japanese and European one.
const LINE_AT: [usize; 2] = [0xa5e0, 0xa5fe];

const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 15,
    edges: &[3, 8, 9, 13, 14],
    shadows: &[0],
    // No frame: nine tiles that stay empty.
    frame: Some([0x100, 0x101, 0x102, 0x103, 0x104, 0x105, 0x106, 0x107, 0x108]),
    frame_line: Some(0),
    capitals: true,
    // White, black and the letters' blue.
    accept: |look| look.text == [238, 238, 238, 255] && look.back == [0, 0, 0, 255] && look.palette[9] == [102, 102, 204, 255],
    ..StyleFacts::new(0x760, 0x5a, |code| match code as u8 as char {
        c @ ('A'..='Z' | '0'..='9' | '!' | '"' | '\'' | '(' | ')' | '-' | '.' | '/' | '?') => Some(c),
        _ => None,
    })
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    LINE_AT.into_iter().find_map(|line| gamestyle::from_rom(&FACTS, rom, FONT_AT, line))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_look_comes_from_the_cartridge() {
        let mut rom = vec![0; 0x33000];
        assert!(from_rom(&rom).is_none());
        // Every tile is shadow but for one lit pixel at its top left.
        rom[FONT_AT + 0x20 * 32..][..0x3b * 32].fill(0xff);
        (0x20..0x5b).for_each(|code| rom[FONT_AT + code * 32] = 0x1f);
        for (n, word) in [(1, 0x0eeeu16), (9, 0x0c66)] {
            rom[LINE_AT[1] + n * 2..][..2].copy_from_slice(&word.to_be_bytes());
        }
        let look = from_rom(&rom).unwrap();
        let rows = |c| look.letters.iter().find(|l| l.0 == c).map(|l| l.1[..2].to_vec());
        assert_eq!((rows('A'), rows('a'), rows('$')), (Some(vec![0x80, 0]), Some(vec![0x80, 0]), None));
    }
}
