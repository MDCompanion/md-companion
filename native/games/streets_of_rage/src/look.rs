// SPDX-License-Identifier: GPL-3.0-only
//! The status display in both World revisions. The transfer at $87fc expands
//! the sheet with Kosinski and writes fifty tiles starting at $7c0.

use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;
use mdpages::unpack::kosinski;

const FONT: usize = 0x389a0;
const PALETTE: usize = 0x115ac;

const HUD: StyleFacts = StyleFacts {
    text: 1,
    back: 2,
    shadows: &[12],
    frame: Some([0x100; 9]),
    frame_line: Some(0),
    capitals: true,
    accept: |look| look.text == [238, 238, 238, 255] && look.back == [34, 34, 34, 255],
    ..StyleFacts::new(0x7c0, 36, |code| match code {
        1..=26 => Some((b'A' + (code - 1) as u8) as char),
        27..=36 => Some((b'0' + (code - 27) as u8) as char),
        _ => None,
    })
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    let mut tiles = kosinski(rom, FONT)?;
    let line = tiles.len();
    if line < 50 * 32 {
        return None;
    }
    tiles.extend_from_slice(rom.get(PALETTE..PALETTE + 32)?);
    gamestyle::from_rom(&HUD, &tiles, 0, line)
}
