// SPDX-License-Identifier: GPL-3.0-only
//! The World cartridge's options lettering and colours. The map keeps its own stage artwork.

use mdpages::console::Bytes;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::unpack::nemesis;

const FONT: usize = 0x1e2c6;
const PALETTE: usize = 0xb936;
const TILES: usize = 127;

// The bank starts at tile $64. The printer at $BE58 adds $65, so the
// first digit is the second tile. The badge caps are codes $34 and $37.
const BLANK: u16 = 1 + 0x33;
const LEFT: u16 = 1 + 0x34;
const RIGHT: u16 = 1 + 0x37;
const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 0,
    capitals: true,
    frame_line: Some(2),
    frame: Some([LEFT, BLANK, RIGHT, BLANK, BLANK, BLANK, LEFT | 0x1000, BLANK, RIGHT | 0x1000]),
    accents: &[("points", 2, 6), ("best", 2, 2), ("selected", 3, 1)],
    ..StyleFacts::new(0, 1 + 0x2a, |tile| {
        Some(match (tile - 1) as u8 {
            n @ 0..=9 => char::from(b'0' + n),
            n @ 10..=35 => char::from(b'A' + (n - 10)),
            0x24 => '.',
            0x25 => '\'',
            0x26 => '?',
            0x27 => '!',
            0x28 => '-',
            0x2a => ',',
            _ => return None,
        })
    })
};

pub fn read(rom: &[u8]) -> Option<Look> {
    // Match the loader, printer and both menu palette transfers before reading.
    if rom.u32(0xd958) != 0x4c800000 || rom.u32(0xd962) != FONT as u32 || rom.u16(0xbe70) != 0x65
        || rom.u32(0xc150) != 0xbdde || rom.u16(0xc156) != 0x4000
        || rom.u32(0xbfbe) != PALETTE as u32 || rom.u32(0xbfce) != (PALETTE + 32) as u32
        || rom.u16(FONT) != TILES as i32
    {
        return None;
    }
    let tiles = nemesis(rom.get(FONT..FONT + 0x2000)?, 0, TILES)?;
    // Unpack the whole stream, but stop before the larger letters overwrite $1900 onwards.
    let vram = tiles.get(..(0x1900 - 0x0c80))?;
    let mut cram = [0; 64];
    for (i, word) in cram[32..].iter_mut().enumerate() {
        *word = rom.u16(PALETTE + 2 * i) as u16;
    }
    let mut look = read_from(&FACTS, &Source { vram, cram: &cram, reg: &[0; 24] })?;
    // The printer leaves the top row clear. The panel baseline is one row higher.
    for (_, rows) in &mut look.letters {
        if rows[0] != 0 || rows[1..8] == [0; 7] {
            return None;
        }
        rows[..8].rotate_left(1);
    }
    // Extend the plain end of the game's red label instead of repeating its lettering.
    for row in look.frame.chunks_exact_mut(24) {
        let middle = row[7];
        row[8..16].fill(middle);
    }
    let readable = |ink| contrast(ink, look.back) >= 4.5;
    (readable(look.text) && look.accents.iter().all(|&(_, ink)| readable(ink))).then_some(look)
}
