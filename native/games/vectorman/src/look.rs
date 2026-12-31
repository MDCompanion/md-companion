// SPDX-License-Identifier: GPL-3.0-only
//! The game's own letters for the pages, from the cartridge: the capitals and small figures of the bar at the foot of its
//! picture, in the bar's colours.

use crate::facts::ART;
use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;

/// The bar's palette line.
const LINE_AT: usize = 0x1ea64;
/// The capitals and figures among the cartridge's pictures.
const LETTERS: [i32; 2] = ART[1];

/// Code 1 is A.
const FACTS: StyleFacts = StyleFacts {
    text: 8,
    back: 7,
    // The bar has no frame: nine tiles that stay empty.
    frame: Some([0x100, 0x101, 0x102, 0x103, 0x104, 0x105, 0x106, 0x107, 0x108]),
    frame_line: Some(0),
    capitals: true,
    // The bar's own cyan on black.
    accept: |look| look.text == [0, 238, 238, 255] && look.back == [0, 0, 0, 255],
    ..StyleFacts::new(0, LETTERS[1] as usize, |code| {
        Some(match code as u8 {
            code @ 1..=26 => char::from(b'A' + code - 1),
            code => char::from(b'0' + code - 27),
        })
    })
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    gamestyle::from_rom(&FACTS, rom, LETTERS[0] as usize - 32, LINE_AT)
}
