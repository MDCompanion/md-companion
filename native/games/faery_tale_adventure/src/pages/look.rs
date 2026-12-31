// SPDX-License-Identifier: GPL-3.0-only
//! The game's own letters for the pages, from the cartridge, a bit a pixel. They stand in the parchment colour of the
//! game's menu palette on its black. Capitals throughout: its small n, r and m are hard to tell apart in running words.

use crate::world::{letter, ICON_PALETTE};
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::Look;
use shared::Bytes;

/// Where the letters are laid out as tiles, the space first; tile 0 stays clear.
const FIRST_TILE: usize = 0x100;
/// Colour indices in the menu's palette line.
const TEXT: u8 = 1;
const BACK: u8 = 7;

const FACTS: StyleFacts = StyleFacts {
    text: TEXT,
    back: BACK,
    // No window: nine clear tiles.
    frame: Some([0; 9]),
    frame_line: Some(0),
    accents: &[("gold", 0, 10)],
    stand_ins: &[('’', '\'')],
    capitals: true,
    ..StyleFacts::new(FIRST_TILE, (b'Z' - b' ') as usize, |code| Some((code as u8 + b' ') as char))
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    if !crate::known(rom) {
        return None;
    }
    let mut tiles = vec![0; 0x10000];
    for code in 1..=FACTS.last_code {
        let rows = letter(rom, b' ' + code as u8);
        let tile = &mut tiles[(FIRST_TILE + code) * 32..][..32];
        for (bits, row) in rows.into_iter().zip(tile.chunks_exact_mut(4)) {
            for (x, two) in row.iter_mut().enumerate() {
                let [left, right] = [0, 1].map(|n| if bits & (0x80 >> (2 * x + n)) != 0 { TEXT } else { BACK });
                *two = left << 4 | right;
            }
        }
    }
    let mut colours = [0; 64];
    for (i, colour) in colours[..16].iter_mut().enumerate() {
        *colour = rom.u16(ICON_PALETTE + 2 * i as i32) as u16;
    }
    read_from(&FACTS, &Source { vram: &tiles, cram: &colours, reg: &[0; 24] })
}
