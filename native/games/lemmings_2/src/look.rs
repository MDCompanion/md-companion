// SPDX-License-Identifier: GPL-3.0-only
//! The US skill bar's type, palette and empty skill button, before any level has started.

use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use shared::Bytes;

pub(super) const TABLE: i32 = 0x74ad4;
pub(super) const PALETTE: i32 = 0x106d8;
const MAP: i32 = 0x1066a;
const FONT: usize = 0x106f8;

/// The printer at $FE4A uses a byte indexed by the character less space, relative to tile $554.
fn letter(tile: usize) -> Option<char> {
    match tile {
        1..=26 => Some(char::from(b'A' + (tile - 1) as u8)),
        27..=52 => Some(char::from(b'a' + (tile - 27) as u8)),
        53..=62 => Some(char::from(b'0' + (tile - 53) as u8)),
        64 => Some('-'),
        65 => Some(':'),
        67 => Some('('),
        68 => Some(')'),
        _ => None,
    }
}

const BAR: StyleFacts = StyleFacts {
    text: 11,
    edges: &[5],
    back: 3,
    // $FB12 copies the bare button eight times. $FBC6 overlays the icon in four tile columns.
    // Place one bare button after the 80 font tiles. Take its corners and a middle stretch
    // of each edge, with the font's space for the centre.
    frame: Some([80, 84, 92, 81, 0, 93, 83, 87, 95]),
    frame_line: Some(2),
    ..StyleFacts::new(0, 68, letter)
};

pub(super) fn from_rom(rom: &[u8]) -> Option<Look> {
    if rom.len() != 0x200000
        || !rom.get(0x1f0..0x200)?.contains(&b'U')
        || rom.address(0xfb16) != TABLE
        || rom.address(0xfb6e) != FONT as i32
        || rom.u16(0xfb74) + 1 != 80 * 8
        || rom.address(0xfbd6) != TABLE
        || rom.address(0xfe3c) != PALETTE
        || 0xfe58 + rom.s16(0xfe58) != MAP
        || rom.u16(0xfe6a) != 0x554
        || rom.u8(MAP) != 0
    {
        return None;
    }
    for tile in 1..=BAR.last_code {
        if let Some(ch) = letter(tile) {
            if rom.u8(MAP + ch as i32 - 0x20) != tile as i32 {
                return None;
            }
        }
    }
    let font = rom.get(FONT..FONT + 80 * 32)?;
    if !font[..32].iter().all(|&pair| pair == BAR.back * 17) {
        return None;
    }
    let table = rom.get(TABLE as usize..)?;
    let offset = table.u32(0x198) as usize;
    if offset <= 0x198 || offset % 2 != 0 {
        return None;
    }
    let button = table.get(offset..)?.get(..16 * 32)?;
    let vram = [font, button].concat();
    let mut cram = [0; 64];
    for (i, colour) in cram[32..48].iter_mut().enumerate() {
        *colour = rom.u16(PALETTE + 2 * i as i32) as u16;
    }
    let mut look = read_from(&BAR, &Source { vram: &vram, cram: &cram, reg: &[0; 24] })?;
    // The purple face and its darker edge both form the letters. Keep that shape, but
    // use the same bar's light grey where purple on the dark fill would be hard to read.
    if contrast(look.text, look.back) < 4.5 {
        look.text = look.palette[1];
    }
    let dots = |rows: &[u8; 16]| rows[..8] != [0; 8] && rows[..8] != [0xff; 8];
    // A sign without dots is left to the app's letters; a letter or figure without them drops the look.
    look.letters.retain(|(ch, rows)| !"-()".contains(*ch) || dots(rows));
    let readable = look.letters.iter().all(|(_, rows)| dots(rows));
    (contrast(look.text, look.back) >= 4.5 && readable).then_some(look)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_signs_of_the_printer_are_read_and_a_blank_one_is_left_out() {
        let mut rom = vec![0u8; 0x200000];
        rom[0x1f0] = b'U';
        let mut put = |at: usize, bytes: &[u8]| rom[at..at + bytes.len()].copy_from_slice(bytes);
        for (at, long) in [(0xfb16, TABLE), (0xfb6e, FONT as i32), (0xfbd6, TABLE), (0xfe3c, PALETTE)] {
            put(at, &long.to_be_bytes());
        }
        put(0xfb74, &639u16.to_be_bytes());
        put(0xfe58, &((MAP - 0xfe58) as u16).to_be_bytes());
        put(0xfe6a, &0x554u16.to_be_bytes());
        for tile in 1..=68 {
            if let Some(ch) = letter(tile) {
                put(MAP as usize + ch as usize - 0x20, &[tile as u8]);
            }
        }
        put(FONT, &[0x33; 80 * 32]);
        for tile in (1..=68).filter(|&tile| tile != 68) {
            put(FONT + tile * 32, &[0xbb]);
        }
        put(PALETTE as usize + 2 * 11, &0x0eeeu16.to_be_bytes());
        put(TABLE as usize + 0x198, &0x200u32.to_be_bytes());

        let look = from_rom(&rom).unwrap();
        let has = |ch| look.letters.iter().any(|l| l.0 == ch);
        assert!(has('-') && has('(') && has(':'));
        assert!(!has(')') && !has('+') && !has(','));
    }
}
