// SPDX-License-Identifier: GPL-3.0-only
//! The game's own look for the pages, from the cartridge: the white capitals of its story, menus and counters
//! on black. It has no window.

use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;
use mdpages::unpack::nemesis;

/// The packed letters with their number of tiles, and the palette line of the counters.
const LETTERS_AT: (usize, usize) = (0x4f6e0, 78);
const LINE_AT: usize = 0x73732;

/// Codes are the numbers of the tiles and 1.
const FACTS: StyleFacts = StyleFacts {
    text: 6,
    back: 0,
    edges: &[7],
    shadows: &[9],
    // Nine tiles that stay empty.
    frame: Some([0x100, 0x101, 0x102, 0x103, 0x104, 0x105, 0x106, 0x107, 0x108]),
    frame_line: Some(0),
    capitals: true,
    // The game writes the figure for the letter.
    stand_ins: &[('O', '0'), ('o', '0')],
    accept: |look| look.text == [238, 238, 238, 255] && look.back == [0, 0, 0, 255],
    ..StyleFacts::new(0, 39, |code| {
        Some(match code as u8 {
            code @ 1..=10 => char::from(b'0' + code - 1),
            11 => '.',
            12 => ',',
            13 => '!',
            code @ 14..=27 => char::from(b'A' + code - 14),
            code @ 28..=38 => char::from(b'P' + code - 28),
            39 => '\'',
            _ => return None,
        })
    })
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    let mut own = vec![0; 32];
    own.extend(nemesis(rom, LETTERS_AT.0, LETTERS_AT.1)?);
    let line = own.len();
    own.extend(rom.get(LINE_AT..)?.get(..32)?);
    gamestyle::from_rom(&FACTS, &own, 0, line)
}
