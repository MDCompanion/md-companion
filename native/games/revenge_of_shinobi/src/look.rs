// SPDX-License-Identifier: GPL-3.0-only
//! The game's own look for the pages, from the cartridge: the letters, the box and the colours of its pause window.

use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;
use mdpages::unpack::nemesis;

/// Where revision 00 and the later ones have the packed tiles, which the game puts at the start of video memory.
const TILES_AT: [usize; 2] = [0x6ccea, 0x6cbd0];
const TILES: usize = 117;
/// The window's palette line, in every revision.
const LINE_AT: usize = 0x6a9c0;

const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 15,
    // The grey edge of a letter.
    shadows: &[13],
    frame: Some([0x39, 0x3a, 0x3b, 0x3c, 0x01, 0x0f, 0x3d, 0x3e, 0x3f]),
    frame_line: Some(0),
    capitals: true,
    accept: |look| look.text == [238, 238, 238, 255] && look.back == [34, 34, 34, 255],
    ..StyleFacts::new(0, 0x3f, |tile| {
        Some(match tile as u8 {
            tile @ 2..=11 => char::from(b'0' + tile - 2),
            tile @ 16..=41 => char::from(b'A' + tile - 16),
            12 => '?',
            13 => '\'',
            42 => '-',
            44 => '.',
            45 => ',',
            46 => '"',
            47 => '!',
            _ => return None,
        })
    })
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    TILES_AT.into_iter().find_map(|at| {
        let mut own = nemesis(rom, at, TILES)?;
        let line = own.len();
        own.extend(rom.get(LINE_AT..)?.get(..32)?);
        gamestyle::from_rom(&FACTS, &own, 0, line)
    })
}
