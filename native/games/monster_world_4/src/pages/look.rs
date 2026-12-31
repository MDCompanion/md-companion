// SPDX-License-Identifier: GPL-3.0-only
//! The game's own letters for the pages, from the cartridge: the white capitals on black that it writes gold and its item
//! screen with. They stay in video memory from tile $7A0 on, one tile for each character from the space on; a
//! copyright sign stands in the place of the @.

use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::Look;
use mdpages::unpack::westone_page;
use shared::Bytes;

/// The two packed pages of 32 tiles, as entries of the directory of pages. A Russian translation has other ones: there the
/// pages stay in the app's own letters.
const PAGES_AT: [i32; 2] = [0xc0104, 0xc0108];
const PAGE: usize = 32 * 32;
const FIRST_TILE: usize = 0x7a0;
/// Palette line 0 as it is all through play.
const COLOURS: [u16; 16] = [0, 0, 0x444, 0x888, 0x226, 0x46e, 0x6ae, 0x6ce, 0x00c, 0xe4e, 0xe60, 0xec0, 0x0a0, 0x6e6, 0x0ee, 0xeee];

const FACTS: StyleFacts = StyleFacts {
    text: 15,
    back: 1,
    // No window: nine clear tiles.
    frame: Some([0; 9]),
    frame_line: Some(0),
    accents: &[("gold", 0, 7), ("sky", 0, 11), ("green", 0, 13)],
    capitals: true,
    stand_ins: &[('’', '\'')],
    ..StyleFacts::new(FIRST_TILE - 0x20, 0x5a, |code| Some(code as u8 as char).filter(|&c| c.is_ascii_graphic() && c != '@'))
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    let mut tiles = vec![0; 0x10000];
    for (entry, page) in PAGES_AT.into_iter().zip(tiles[FIRST_TILE * 32..].chunks_exact_mut(PAGE)) {
        let [start, end] = [entry, entry + 4].map(|at| rom.u32(at));
        if start >> 24 != 2 {
            return None;
        }
        westone_page(rom.get((start & 0xff_ffff) as usize..(end & 0xff_ffff) as usize)?, page)?;
    }
    let mut colours = [0; 64];
    colours[..16].copy_from_slice(&COLOURS);
    read_from(&FACTS, &Source { vram: &tiles, cram: &colours, reg: &[0; 24] })
}
