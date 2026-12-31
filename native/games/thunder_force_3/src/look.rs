// SPDX-License-Identifier: GPL-3.0-only
//! The status font in the Japan/US cartridge. At $080c the game selects
//! sheet 1 from the table at $5a080 and sends it to tile $780.

use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;

const PALETTE: usize = 0x5a000;
const SHEET: usize = 0x5bb80;
const NEXT: usize = 0x5c74e;

const HUD: StyleFacts = StyleFacts {
    text: 7,
    back: 1,
    edges: &[11],
    shadows: &[5, 9],
    frame: Some([0x100; 9]),
    frame_line: Some(3),
    capitals: true,
    accept: |look| look.back == [0, 0, 0, 255],
    ..StyleFacts::new(0x77f, 43, |code| match code {
        1..=10 => Some((b'0' + (code - 1) as u8) as char),
        18..=43 => Some((b'A' + (code - 18) as u8) as char),
        _ => None,
    })
};

/// Each run gives a colour in the high nibble and its length minus one
/// in the low nibble or the bytes after it. Stop at the last capital.
pub fn from_rom(rom: &[u8]) -> Option<Look> {
    let mut source = rom.get(SHEET..NEXT)?.iter().copied();
    let size = u32::from_be_bytes([source.next()?, source.next()?, source.next()?, source.next()?]);
    if size != 4096 {
        return None;
    }
    // Leave a blank before the first digit for the reader's unused code zero.
    let mut tiles = vec![0; 44 * 32];
    let mut pixel = 64;
    while pixel < tiles.len() * 2 {
        let run = source.next()?;
        let colour = run >> 4;
        let extra = match run & 15 {
            13 => usize::from(source.next()?),
            n @ 14..=15 => (usize::from(n - 14) << 16) | usize::from(u16::from_be_bytes([source.next()?, source.next()?])),
            n => usize::from(n),
        };
        let end = (pixel + extra + 1).min(tiles.len() * 2);
        while pixel < end {
            tiles[pixel / 2] |= if pixel % 2 == 0 { colour << 4 } else { colour };
            pixel += 1;
        }
    }
    let line = tiles.len();
    tiles.extend_from_slice(rom.get(PALETTE..PALETTE + 32)?);
    gamestyle::from_rom(&HUD, &tiles, 0, line)
}
