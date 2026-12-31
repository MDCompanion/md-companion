// SPDX-License-Identifier: GPL-3.0-only
//! The tall capitals and figures of the menu ("SELECT GAME"), read from the cartridge before the first page shows.
//! White on black until the menu is up; then the colours for what stands out are taken from the console. The game
//! draws the letters over black without a window, so the look has no frame.

use crate::track::known_cartridge;
use mdengine::vdp::Vdp;
use mdpages::console::colour;
use mdpages::ui::{contrast, Look};

/// Where each half of each character lies in the cartridge, the upper one first, one tile each. These are the places
/// at which the tiles seen on the menu were found; halves that look the same are read from one place, and 0 is a blank
/// half. The face has no colon, comma, hyphen or apostrophe: those stay plain.
const SIGNS: [(char, usize, usize); 41] = [
    ('A', 0x29152, 0x29512), ('B', 0x29172, 0x29532), ('C', 0x29192, 0x29552), ('D', 0x291b2, 0x29532),
    ('E', 0x291d2, 0x28f72), ('F', 0x291d2, 0x28fb4), ('G', 0x29212, 0x295d2), ('H', 0x29232, 0x29512),
    ('I', 0x29252, 0x28f52), ('J', 0x29272, 0x28f32), ('K', 0x29292, 0x29512), ('L', 0x28993, 0x28f72),
    ('M', 0x292d2, 0x29692), ('N', 0x292f2, 0x29512), ('O', 0x28b72, 0x28f32), ('P', 0x29332, 0x28fb4),
    ('Q', 0x29352, 0x29712), ('R', 0x29172, 0x29512), ('S', 0x29392, 0x28fd2), ('T', 0x293b2, 0x28fb3),
    ('U', 0x293d2, 0x295d2), ('V', 0x293d2, 0x297b2), ('W', 0x29412, 0x297d2), ('X', 0x29432, 0x29512),
    ('Y', 0x29452, 0x28fb3), ('Z', 0x29472, 0x29832), ('0', 0x28b72, 0x28f32), ('1', 0x28b92, 0x28f52),
    ('2', 0x28bb2, 0x28f72), ('3', 0x28bd2, 0x28f92), ('4', 0x28bf2, 0x28fb2), ('5', 0x28c12, 0x28fd2),
    ('6', 0x28c32, 0x28f32), ('7', 0x28c52, 0x28fb3), ('8', 0x28c72, 0x28f32), ('9', 0x28c92, 0x29052),
    ('!', 0x28992, 0x28d52), ('(', 0x28a72, 0x28e32), (')', 0x28a92, 0x28e52), ('.', 0, 0x28ef2),
    ('?', 0x29112, 0x28d52),
];
/// The tile of the space in video memory on the menu. A character's upper half is two tiles further for each step of
/// its code, the lower half is the next tile.
const SPACE: usize = 0x3c0;
/// So many of the capitals must stand on the plane before its colours are believed.
const ENOUGH: usize = 6;
/// Entries of palette line 0 for what stands out: the player's car and the drivers who are out.
pub const GOLD: usize = 6;
pub const RED: usize = 7;

pub const STYLE: &str = "
.look .machines { background: var(--gs-back); }
.look .note { font-size: var(--gs-body); }
";

/// None for a copy whose code is not the known one: the pages stay plain.
pub fn read(rom: &[u8]) -> Option<Look> {
    known_cartridge(rom).then(|| letters(rom)).flatten()
}

fn letters(rom: &[u8]) -> Option<Look> {
    // No blank among them: an empty shape would be one dot wide, and the page has a space of its own.
    let mut letters = Vec::new();
    for (sign, upper, lower) in SIGNS {
        let mut rows = [0u8; 16];
        for (half, at) in [upper, lower].into_iter().enumerate() {
            if at == 0 {
                continue;
            }
            for (i, byte) in rom.get(at..at + 32)?.iter().enumerate() {
                for (x, dot) in [byte >> 4, byte & 15].into_iter().enumerate() {
                    match dot {
                        // The letter and its edge.
                        13 | 14 => rows[half * 8 + i / 4] |= 0x80 >> (i % 4 * 2 + x),
                        // Clear, and the shadow, which the single-colour page font leaves out.
                        0 | 15 => (),
                        _ => return None,
                    }
                }
            }
        }
        if rows == [0; 16] {
            return None;
        }
        letters.push((sign, rows));
        if sign.is_ascii_uppercase() {
            letters.push((sign.to_ascii_lowercase(), rows));
        }
    }
    Some(Look {
        text: [255; 4], back: [0, 0, 0, 255], palette: [[0; 4]; 16], frame: vec![0; 24 * 24], accents: Vec::new(),
        letters, wide: Vec::new(), tall: true, slant: [0; 8],
    })
}

/// Takes the colours for what stands out from palette line 0 while the menu's big capitals are on plane A. The
/// clearest reading of each is kept: a fade gives a weaker one.
pub fn ink(v: &Vdp, rom: &[u8], look: &mut Look) {
    if v.reg[1] & 0x40 == 0 {
        return;
    }
    let side = |bits: u8| [32usize, 64, 32, 128][usize::from(bits & 3)];
    let (wide, high) = (side(v.reg[16]), side(v.reg[16] >> 4));
    let plane = usize::from(v.reg[2] & 0x38) << 10;
    let cell = |n: usize| {
        let at = plane + n * 2;
        u16::from_be_bytes([v.vram[at & 0xffff], v.vram[(at + 1) & 0xffff]])
    };
    // An upper half in palette line 0 with its lower half under it, holding the cartridge's own dots.
    let capital = |n: usize| {
        let entry = cell(n);
        let tile = usize::from(entry & 0x7ff);
        entry & 0x6000 == 0
            && cell(n + wide) == entry + 1
            && SIGNS[..26].iter().any(|&(sign, upper, _)| {
                tile == SPACE + 2 * (sign as usize - 0x20) && rom.get(upper..upper + 32) == Some(&v.vram[tile * 32..][..32])
            })
    };
    if (0..wide * (high - 1)).filter(|&n| capital(n)).count() < ENOUGH {
        return;
    }
    for entry in [GOLD, RED] {
        let now = colour(v.cram[entry]);
        let ratio = contrast(now, look.back);
        if ratio >= 4.5 && (look.palette[entry][3] == 0 || ratio > contrast(look.palette[entry], look.back)) {
            look.palette[entry] = now;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cartridge() -> Vec<u8> {
        let mut rom = vec![0; 0x30000];
        for (_, upper, lower) in SIGNS {
            for at in [upper, lower].into_iter().filter(|&at| at != 0) {
                // One lit dot, and a shadow beside it.
                rom[at] = 0xdf;
            }
        }
        rom
    }

    #[test]
    fn letters_from_made_up_tiles() {
        let mut rom = cartridge();
        let look = letters(&rom).unwrap();
        let of = |c| look.letters.iter().find(|l| l.0 == c).unwrap().1;
        assert_eq!((of('a')[0] & 0x80, of('a')[8] & 0x80, of('.')[0], look.tall), (0x80, 0x80, 0, true));
        assert!(!look.letters.iter().any(|l| l.0 == ':' || l.0 == ' '));
        assert!(read(&rom).is_none(), "not the known code");
        // A character without dots.
        rom[0x28c92..0x28c92 + 32].fill(0);
        rom[0x29052..0x29052 + 32].fill(0);
        assert!(letters(&rom).is_none());
    }

    #[test]
    fn colours_only_while_the_capitals_stand_on_the_plane() {
        let rom = cartridge();
        let mut look = letters(&rom).unwrap();
        let mut v = Box::new(Vdp::new(false));
        (v.reg[1], v.reg[2], v.reg[16], v.cram[GOLD], v.cram[RED]) = (0x40, 0x30, 0x11, 0x0ee, 0x002);
        // Six capitals on the plane at $C000, 64 cells wide, with their tiles.
        for (i, &(sign, upper, lower)) in SIGNS[..6].iter().enumerate() {
            let tile = SPACE + 2 * (sign as usize - 0x20);
            v.vram[tile * 32..][..32].copy_from_slice(&rom[upper..upper + 32]);
            v.vram[(tile + 1) * 32..][..32].copy_from_slice(&rom[lower..lower + 32]);
            v.vram[0xc000 + i * 2..][..2].copy_from_slice(&(tile as u16).to_be_bytes());
            v.vram[0xc000 + 128 + i * 2..][..2].copy_from_slice(&(tile as u16 + 1).to_be_bytes());
        }
        v.vram[0xc000..0xc002].fill(0);
        ink(&v, &rom, &mut look);
        assert_eq!(look.palette[GOLD], [0; 4], "five are not enough");
        v.vram[0xc000..0xc002].copy_from_slice(&(SPACE as u16 + 66).to_be_bytes());
        ink(&v, &rom, &mut look);
        // Red too dark to read stays out.
        assert_eq!((look.palette[GOLD], look.palette[RED]), (colour(0x0ee), [0; 4]));
    }
}
