// SPDX-License-Identifier: GPL-3.0-only
//! The display over the street. Each release sends a Nemesis sheet to tile
//! $6b5. Digits start at $6c0 and the capitals of the names at $6ce.

use mdpages::console::Bytes;
use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;
use mdpages::unpack::nemesis;

// Video destination command, address of the packed sheet, palette line zero.
const SHEETS: [(usize, usize, usize); 3] = [
    (0x3c7e, 0x2695d0, 0x48784), // US and Europe, April
    (0x3b1a, 0x2695d0, 0x48620), // Europe, May
    (0x4b86, 0x26cdb8, 0x49134), // Bare Knuckle III
];
const TILES: usize = 67;

const HUD: StyleFacts = StyleFacts {
    text: 1,
    back: 15,
    edges: &[8, 9],
    shadows: &[0],
    frame: Some([0x100; 9]),
    frame_line: Some(0),
    capitals: true,
    accept: |look| look.text == [238, 238, 238, 255] && look.back == [0, 0, 0, 255],
    ..StyleFacts::new(0x6b5, 50, |code| match code {
        11..=20 => Some((b'0' + (code - 11) as u8) as char),
        25..=50 => Some((b'A' + (code - 25) as u8) as char),
        _ => None,
    })
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    // The instruction loading the sheet pointer follows the video write.
    let (_, font, palette) = SHEETS.into_iter().find(|&(at, font, _)| {
        rom.u32(at) == 0x56a0_0003 && rom.u32(at + 10) as usize == font
    })?;
    let mut tiles = nemesis(rom, font, TILES)?;
    if tiles.len() != TILES * 32 {
        return None;
    }
    let line = tiles.len();
    tiles.extend_from_slice(rom.get(palette..palette + 32)?);
    // The Japanese digits have a different ramp from the letters.
    let facts = if font == 0x26cdb8 { StyleFacts { edges: &[8, 9, 3, 13, 14], ..HUD } } else { HUD };
    gamestyle::from_rom(&facts, &tiles, 0, line)
}
