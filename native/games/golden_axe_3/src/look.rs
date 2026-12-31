// SPDX-License-Identifier: GPL-3.0-only
//! The game's own look for the pages, from the cartridge: the white letters of its speeches and menus, on the
//! blue window of the speeches.

use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;
use mdpages::unpack::nemesis;

/// The packed letters and window tiles with their number, and the window's palette line.
const TILES_AT: (usize, usize) = (0x1d85e, 96);
const LINE_AT: usize = 0x32410;

/// Codes are those of ASCII less $20. Three signs that the game does not need are the window's top, side and corner.
const FACTS: StyleFacts = StyleFacts {
    text: 6,
    back: 12,
    frame: Some([0x3d, 0x3b, 0x83d, 0x3c, 0, 0x83c, 0x103d, 0x103b, 0x183d]),
    frame_line: Some(0),
    accept: |look| look.text == [238, 238, 238, 255] && look.back == [0, 68, 102, 255],
    ..StyleFacts::new(0, 0x5a, |code| match code {
        1 | 2 | 6..=9 | 0xc..=0x1b | 0x1d | 0x1f | 0x21..=0x3a | 0x41..=0x5a => char::from_u32(0x20 + code as u32),
        _ => None,
    })
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    let mut own = nemesis(rom, TILES_AT.0, TILES_AT.1)?;
    let line = own.len();
    own.extend(rom.get(LINE_AT..)?.get(..32)?);
    gamestyle::from_rom(&FACTS, &own, 0, line)
}
