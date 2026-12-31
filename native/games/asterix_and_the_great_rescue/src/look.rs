// SPDX-License-Identifier: GPL-3.0-only
//! The US Options alphabet. The cartridge supplies the letters before the console starts.

use mdpages::console::{colour, tile, Bytes, Console};
use mdpages::ui::{contrast, Look};

const ALPHABET: usize = 0x1ace78;
const SIZE: usize = 26 * 32;

pub(super) fn from_rom(rom: &[u8]) -> Option<Look> {
    if rom.len() != 0x200000 || &rom[0x180..0x18e] != b"GM MK-1532 -00" {
        return None;
    }
    // The editor loads A through Z at tiles 2 through 27. Check the actual
    // transfer, independent of any changes to lives, time or food.
    let bank = rom.get(ALPHABET..ALPHABET + SIZE)?;
    if say::crc32(bank) != 0xae45_293a {
        return None;
    }
    let mut letters = Vec::with_capacity(26);
    for (index, ch) in ('A'..='Z').enumerate() {
        let mut rows = [0; 16];
        for (i, ink) in tile(bank, index as u16).into_iter().enumerate() {
            // Keep the black strokes and dark edge. Including the soft fringe
            // closes the loops of the round letters.
            if matches!(ink, 15 | 8) {
                rows[i / 8] |= 0x80 >> (i % 8);
            }
        }
        letters.push((ch, rows));
    }
    // Until the editor has actually shown its colours, use the app's plain
    // surface colours and no frame. The tile transfer does not own a palette.
    Some(Look {
        letters,
        text: [0xdf, 0xe4, 0xec, 255],
        back: [0x10, 0x13, 0x1a, 255],
        palette: [[0; 4]; 16],
        frame: vec![0; 24 * 24],
        accents: Vec::new(),
        wide: Vec::new(),
        tall: false,
        slant: [0; 8],
    })
}

/// A password cell in plane A names the palette. Do not sample the same
/// palette slots while they belong to another screen.
pub(super) fn editor_colours(c: &Console) -> Option<[u16; 2]> {
    let v = c.vdp;
    const FIRST: usize = 0xc7a2;
    let plane = usize::from(v.reg[2] & 0x38) << 10;
    let side = |bits: u8| [32usize, 64, 32, 128][usize::from(bits & 3)];
    let width = side(v.reg[16]);
    let height = side(v.reg[16] >> 4);
    // Six adjacent capitals on one row. The first slot is the one whose
    // orientation and palette the editor identifies.
    if v.reg[1] & 0x40 == 0
        || v.reg[12] & 14 != 0
        || FIRST < plane
        || FIRST + 12 > plane + width * height * 2
        || (FIRST - plane) / 2 % width + 6 > width
        || v.vram.u16(FIRST) & 0x7800 != 0
        || !(0..6).all(|i| (2..=27).contains(&(v.vram.u16(FIRST + i * 2) & 0x7ff)))
        || &v.vram[2 * 32..2 * 32 + SIZE] != c.rom.get(ALPHABET..ALPHABET + SIZE)?
    {
        return None;
    }
    let pair = [v.cram[15], v.cram[3]];
    (contrast(colour(pair[0]), colour(pair[1])) >= 4.5).then_some(pair)
}
