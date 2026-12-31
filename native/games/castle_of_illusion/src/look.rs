// SPDX-License-Identifier: GPL-3.0-only
//! The game's own look for the pages, from the cartridge: the letters, the strips and the colours of the bar at the foot of
//! its picture.

use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;
use mdpages::unpack::nemesis;

/// Where the US/European and the Japanese release have the packed letters, the packed pictures of the bar, and its palette
/// line. Each colour there also says which it is, in bits a colour does not use.
const AT: [[usize; 3]; 2] = [[0x146de, 0x14980, 0x68d04], [0x147de, 0x14a80, 0x687c4]];
const LETTERS: usize = 48;
const PICTURES: usize = 99;

/// The bar's inside, then the letters from code 1 on, then the pictures.
const INSIDE: u16 = 0;
/// The two tiles that take turns along the strip. The game mirrors them for the lower one.
const STRIP: [u16; 2] = [1 + LETTERS as u16 + 24, 1 + LETTERS as u16 + 25];
const LOWER: u16 = 0x1000;

const FACTS: StyleFacts = StyleFacts {
    text: 2,
    back: 15,
    // Brown under the letters, blue under the figures.
    shadows: &[4, 11],
    // The bar has no sides.
    frame: Some([
        STRIP[0],
        STRIP[1],
        STRIP[0],
        INSIDE,
        INSIDE,
        INSIDE,
        STRIP[0] | LOWER,
        STRIP[1] | LOWER,
        STRIP[0] | LOWER,
    ]),
    frame_line: Some(0),
    capitals: true,
    accept: |look| look.text == [238, 204, 170, 255] && look.back == [0, 0, 0, 255],
    ..StyleFacts::new(0, STRIP[1] as usize, |code| {
        Some(match code as u8 {
            code @ 1..=10 => char::from(b'0' + code - 1),
            code @ 11..=36 => char::from(b'A' + code - 11),
            37 => '?',
            38 => '!',
            39 => '.',
            40 => ',',
            43 => '-',
            44 => ':',
            46 => '\'',
            _ => return None,
        })
    })
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    AT.into_iter().find_map(|[letters, pictures, line]| {
        let letters = nemesis(rom, letters, LETTERS).filter(|t| t.len() == LETTERS * 32)?;
        let own = [vec![0xff; 32], letters, nemesis(rom, pictures, PICTURES)?, rom.get(line..)?.get(..32)?.to_vec()].concat();
        gamestyle::from_rom(&FACTS, &own, 0, own.len() - 32)
    })
}
