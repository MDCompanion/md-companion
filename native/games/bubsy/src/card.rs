// SPDX-License-Identifier: GPL-3.0-only
//! Chapter card sprite lettering on the US/European cartridge.

use mdpages::console::{colour, tile};
use mdpages::ui::{contrast, Look};
use mdpages::Console;

const BASE: usize = 0x18ccda;
const FIRST_TILE: usize = 0x680;

/// A two by two sprite is stored down columns. Keep the visible face and
/// its highlights separate from the shadow, which would close the counters.
fn glyph(tiles: &[u8], index: u16) -> Option<[u16; 16]> {
    let mut rows = [0u16; 16];
    for part in 0..4 {
        let pixels = tile(tiles, index * 4 + part);
        let x = usize::from(part / 2) * 8;
        let y = usize::from(part % 2) * 8;
        for (i, pixel) in pixels.into_iter().enumerate() {
            match pixel {
                0 | 12 | 13 => (),
                14 | 15 => rows[y + i / 8] |= 0x8000 >> (x + i % 8),
                _ => return None,
            }
        }
    }
    (rows != [0; 16]).then_some(rows)
}

pub fn read(rom: &[u8]) -> Option<Look> {
    if rom.len() != 0x200000 || !crate::map::same_code(rom) || !rom[0x180..].starts_with(b"GM T-119026-00") {
        return None;
    }
    // The chapter card sprite bases $690, $69c and $6b8 match E, H and O.
    let tiles = rom.get(BASE..BASE + 40 * 128)?;
    let mut wide = Vec::new();
    // There is no distinct zero in this bank. Let the shared renderer
    // supply missing characters rather than substituting a letter.
    let chars = ('A'..='Z').chain([',']).chain('1'..='9').chain([':', '!', '?', '.']);
    for (index, ch) in chars.enumerate() {
        let rows = glyph(tiles, index as u16)?;
        wide.push((ch, rows, 16));
    }
    wide.push((' ', [0; 16], 8));
    // No verified window frame. Start with high contrast until
    // the chapter palette is available, including when loading mid-level.
    Some(Look {
        text: [255; 4],
        back: [0, 0, 0, 255],
        palette: [[0; 4]; 16],
        frame: vec![0; 24 * 24],
        accents: Vec::new(),
        letters: Vec::new(),
        wide,
        tall: true,
        slant: [0; 8],
    })
}

/// The first card's sprite attributes use line three. Only take the ink
/// while the same three sprite bases are resident and the display is lit.
/// Keep the clearest reading through the fade and later reuse of the bank.
pub fn ink(c: &Console, look: &mut Look) {
    if c.vdp.reg[1] & 0x40 == 0 {
        return;
    }
    for (tile, offset) in [(0x690, 0x2550), (0x69c, 0x2530), (0x6b8, 0x25c8)] {
        let attr = (0xe000 | tile as u16).to_be_bytes();
        if c.ram.get(offset..offset + 2) != Some(&attr[..]) {
            return;
        }
        let at = BASE + (tile - FIRST_TILE) * 32;
        if c.rom.get(at..at + 32) != Some(&c.vdp.vram[tile * 32..][..32]) {
            return;
        }
    }
    let mut face = colour(c.vdp.cram[62]);
    let highlight = colour(c.vdp.cram[63]);
    if contrast(highlight, look.back) > contrast(face, look.back) {
        face = highlight;
    }
    let ratio = contrast(face, look.back);
    if ratio >= 4.5 && (look.palette[15][3] == 0 || ratio > contrast(look.text, look.back)) {
        look.text = face;
        for n in 12..=15 {
            look.palette[n] = colour(c.vdp.cram[48 + n]);
        }
    }
}
