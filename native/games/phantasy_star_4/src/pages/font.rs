// SPDX-License-Identifier: GPL-3.0-only
//! The windows' letters, frame and colours: where they stand in video memory, and where the cartridge holds them, so that
//! the pages wear the game's look before its first window.

use super::read::rom::{self, WINDOW_COLOURS};
use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;
use mdpages::unpack::nemesis;

/// Packed tiles: 128 from tile $680 on, with the frame and a Japanese copy's kana, and the Latin letters that a US copy
/// lays over the kana from tile $681 on. A Japanese copy has these as capitals and digits only.
const WINDOW_AT: usize = 0x2a2b7e;
const LATIN_AT: usize = 0x2a303a;

pub const FACTS: StyleFacts = StyleFacts {
    // In a Japanese copy these are kana, whose shapes stand for no letter here: the full stop's place is filled to the top.
    accept: |look| look.letters.iter().all(|l| l.0 != '.' || l.1[..3] == [0; 3]),
    ..StyleFacts::new(0x680, 85, letter)
};

/// The same up to the last tile of the frame, for the tiles from the cartridge.
const PACKED: StyleFacts = StyleFacts {
    last_code: 0x73,
    // Not $6E8 for the inside: that is the box of a choice.
    frame: Some([0x6e9, 0x6ea, 0xee9, 0x6f3, 0x680, 0xef3, 0x16e9, 0x16ea, 0x1ee9]),
    frame_line: Some(0),
    ..FACTS
};

fn letter(code: usize) -> Option<char> {
    Some(match code {
        37..=46 => (b'0' + code as u8 - 37) as char,
        27..=36 => return None,
        50 => '!',
        51 => '?',
        52 => ':',
        85 => ',',
        _ => rom::letter(code as u8),
    })
    .filter(|c| *c != ' ')
}

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    let mut tiles = nemesis(rom, WINDOW_AT, 128).filter(|t| t.len() == 128 * 32)?;
    let latin = nemesis(rom, LATIN_AT, 87)?;
    tiles[32..][..latin.len()].copy_from_slice(&latin);
    let line = tiles.len();
    tiles.extend(rom.get(WINDOW_COLOURS..)?.get(..32)?);
    let capitals = StyleFacts { capitals: true, letter: |code| letter(code).filter(|_| code <= 52), ..PACKED };
    gamestyle::from_rom(if latin.len() == 87 * 32 { &PACKED } else { &capitals }, &tiles, 0, line)
}
