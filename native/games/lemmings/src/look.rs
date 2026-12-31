// SPDX-License-Identifier: GPL-3.0-only
//! The game's own letters and colours for the pages, from the cartridge: those of its messages between the levels.
//!
//! A letter is two tiles, one above the other. The game unpacks them three times, each time with the colours four numbers
//! further, so that its lines differ in colour; the pages take the third, the green that is the lightest on black.

use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::{contrast, Look};

const LETTERS_AT: usize = 0x2a7d4;
const TILES: usize = 0x9c;
/// Palette line 2 of the messages, in the Japan/US revisions 01 and 00 and in the European release.
const LINE_AT: [usize; 3] = [0x6704, 0x6702, 0x656a];
/// How many colours the third set lies above the first.
const SET: usize = 8;

const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 0,
    edges: &[2, 3],
    // The dark rim.
    shadows: &[4],
    lower_tile: Some(1),
    // No frame: nine tiles that stay empty.
    frame: Some([0x100, 0x101, 0x102, 0x103, 0x104, 0x105, 0x106, 0x107, 0x108]),
    frame_line: Some(0),
    accept: |look| look.text == [102, 204, 68, 255] && look.back == [0, 0, 0, 255] && contrast(look.text, look.back) >= 7.0,
    ..StyleFacts::new(0, TILES - 1, letter)
};

/// The character whose upper half is this tile.
fn letter(tile: usize) -> Option<char> {
    let from = |first: u8, tiles: usize| Some(char::from(first + (tiles / 2) as u8));
    match tile {
        _ if tile % 2 == 1 => None,
        0x02..=0x14 => from(b'0', tile - 0x02),
        0x16..=0x48 => from(b'A', tile - 0x16),
        0x60..=0x92 => from(b'a', tile - 0x60),
        0x4a => Some('%'),
        0x4c => Some('-'),
        0x4e => Some('.'),
        0x50 => Some(','),
        0x52 => Some('/'),
        0x54 => Some('\''),
        0x56 => Some('!'),
        0x58 => Some('"'),
        0x5c => Some('('),
        0x5e => Some(')'),
        0x94 => Some('&'),
        0x96 => Some('?'),
        _ => None,
    }
}

/// A tile is its commonest byte, 32 bits that say where that stands, from the highest down, and the other bytes.
fn unpack(rom: &[u8]) -> Option<Vec<u8>> {
    let mut packed = rom.get(LETTERS_AT..)?.iter().copied();
    let mut out = Vec::new();
    for _ in 0..TILES {
        let usual = packed.next()?;
        let mut places = 0;
        for _ in 0..4 {
            places = places << 8 | u32::from(packed.next()?);
        }
        for bit in (0..32).rev() {
            out.push(if places >> bit & 1 == 1 { usual } else { packed.next()? });
        }
    }
    Some(out)
}

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    let tiles = unpack(rom)?;
    LINE_AT.into_iter().find_map(|at| {
        let line = rom.get(at..)?;
        // Colour 0, then those of the third set in the place of the first.
        let mut own = [&tiles[..], line.get(..2)?].concat();
        own.extend(line.get((SET + 1) * 2..)?.get(..30)?);
        gamestyle::from_rom(&FACTS, &own, 0, tiles.len())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_look_comes_from_the_cartridge() {
        let mut rom = vec![0; 0x2c000];
        assert!(from_rom(&rom).is_none());
        // Every tile is dark rim but for one lit pixel at its top left.
        for tile in rom[LETTERS_AT..].chunks_exact_mut(6).take(TILES) {
            tile.copy_from_slice(&[0x44, 0x7f, 0xff, 0xff, 0xff, 0x14]);
        }
        rom[LINE_AT[2] + 18..][..2].copy_from_slice(&[0x04, 0xc6]);
        let look = from_rom(&rom).unwrap();
        let (_, rows) = look.letters.iter().find(|l| l.0 == 'g').unwrap();
        assert_eq!((rows[0], rows[8], rows[1]), (0x80, 0x80, 0));
        assert!(look.tall && look.letters.len() == 74);
    }
}
