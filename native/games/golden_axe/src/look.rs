// SPDX-License-Identifier: GPL-3.0-only
//! The game's own look for the pages, from the cartridge: the white capitals of its menus and counters, on
//! the dark red window of the instructions before a stage.

use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;
use mdpages::unpack::nemesis;

/// The packed letters and window tiles with their numbers, and the window's palette line, in both revisions.
const LETTERS_AT: (usize, usize) = (0x7f852, 51);
const WINDOW_AT: (usize, usize) = (0x2f170, 7);
const LINE_AT: usize = 0x2ef78;

/// The window's corner, edge, side and middle: they follow the letters.
const CORNER: u16 = LETTERS_AT.1 as u16 + 1;
const EDGE: u16 = CORNER + 1;
const SIDE: u16 = CORNER + 2;
const ACROSS: u16 = 0x800;
const DOWN: u16 = 0x1000;

const FACTS: StyleFacts = StyleFacts {
    text: 6,
    back: 9,
    shadows: &[0, 11],
    frame: Some([CORNER, EDGE, CORNER | ACROSS, SIDE, CORNER + 3, SIDE | ACROSS, CORNER | DOWN, EDGE | DOWN, CORNER | ACROSS | DOWN]),
    frame_line: Some(0),
    capitals: true,
    accept: |look| look.text == [204, 238, 238, 255] && look.back == [34, 0, 0, 255],
    ..StyleFacts::new(0, LETTERS_AT.1 + 4, |tile| {
        Some(match tile as u8 {
            tile @ 1..=10 => char::from(b'0' + tile - 1),
            tile @ 11..=36 => char::from(b'A' + tile - 11),
            37 => '?',
            38 => '!',
            39 => '.',
            41 => ',',
            42 => '"',
            44 => '\'',
            45 => '-',
            _ => return None,
        })
    })
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    let mut own = nemesis(rom, LETTERS_AT.0, LETTERS_AT.1)?;
    own.extend(nemesis(rom, WINDOW_AT.0, WINDOW_AT.1)?);
    let line = own.len();
    own.extend(rom.get(LINE_AT..)?.get(..32)?);
    gamestyle::from_rom(&FACTS, &own, 0, line)
}
