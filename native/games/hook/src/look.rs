// SPDX-License-Identifier: GPL-3.0-only
//! The letters and colours of the story between levels, and the parchment of the status strip as a frame, read from the
//! cartridge before the first page shows.

use mdpages::console::colour;
use mdpages::ui::{contrast, Colour, Look};
use mdpages::Bytes;

/// $55B4 loads the story's face from here: capitals and digits, then from the 38th tile the small letters and the signs
/// (the same code sends those two tiles further on in video memory).
const FONT: usize = 0x04ccf2;
/// The two palette lines of the story, loaded by $DDE: the words and the speaker's name.
const WORDS: usize = 0x04d612;
const NAME: usize = 0x04d632;
/// The colour number the letters are drawn in, on nothing.
const INK: u8 = 3;
/// The parchment strip behind the status in play, loaded at $1F594: the tiles of its lower left corner, its torn lower
/// edge and its left side.
const CORNER: usize = 0x050bdc;
const EDGE: usize = 0x050c9c;
const SIDE: usize = 0x0508dc;
/// The instruction that gives colour 3 the parchment's shade while the strip is drawn: the shade is its second word.
const PARCHMENT: usize = 0x4b16;

/// Each sign the story's face has and the pages may use, with its tile from the first one.
fn letters() -> impl Iterator<Item = (char, usize)> {
    let capitals = ('A'..='Z').zip(0..);
    let digits = ('0'..='9').zip(26..);
    let small = ('a'..='z').zip(37..);
    let signs = ['.', ',', '\'', '?', '!'].into_iter().zip(63..).chain([('-', 69)]);
    capitals.chain(digits).chain(small).chain(signs)
}

pub fn read(rom: &[u8]) -> Option<Look> {
    // The code that loads the letters and the colours names the places read here.
    if rom.len() != 0x100000
        || rom.u16(0x55b4) != 0x203c
        || rom.u32(0x55b6) != FONT as u32
        || rom.u16(0x55c2) != 0x04a0
        || rom.u32(0x55d6) != FONT as u32 + 37 * 32
        || rom.u32(0x0de4) != WORDS as u32
        || rom.u32(0x0df2) != NAME as u32
        || rom.u32(0x1f594) != 0x41f9_0005
        || rom.u16(0x1f598) != 0x05ae
        || rom.u32(PARCHMENT - 6) != 0xc046_0000
        || rom.u16(PARCHMENT) != 0x3cbc
    {
        return None;
    }
    let mut palette: [Colour; 16] = std::array::from_fn(|i| colour(rom.u16(WORDS + 2 * i) as u16));
    palette[0] = [0; 4];
    let text = palette[INK as usize];
    let name = colour(rom.u16(NAME + 2 * INK as usize) as u16);
    // The story stands on black.
    let back = [0, 0, 0, 255];
    if contrast(text, back) < 4.5 || contrast(name, back) < 4.5 {
        return None;
    }
    let mut own = Vec::new();
    for (letter, tile) in letters() {
        let mut rows = [0u8; 16];
        for (row, four) in rows.iter_mut().zip(rom.get(FONT + tile * 32..)?.get(..32)?.chunks_exact(4)) {
            for x in 0..8 {
                match (four[x / 2] >> (4 - 4 * (x % 2))) & 15 {
                    0 => (),
                    INK => *row |= 0x80 >> x,
                    _ => return None,
                }
            }
        }
        if rows == [0; 16] {
            return None;
        }
        own.push((letter, rows));
    }
    // The strip uses the words' line of colours but for its parchment.
    palette[3] = colour(rom.u16(PARCHMENT + 2) as u16);
    // Nine parts, each a tile turned left to right or upside down: the torn lower edge serves the top too. The middle
    // stays clear.
    let parts = [
        Some((CORNER, false, true)),
        Some((EDGE, false, true)),
        Some((CORNER, true, true)),
        Some((SIDE, false, false)),
        None,
        Some((SIDE, true, false)),
        Some((CORNER, false, false)),
        Some((EDGE, false, false)),
        Some((CORNER, true, false)),
    ];
    let mut frame = vec![0; 24 * 24];
    for (part, tile) in parts.into_iter().enumerate() {
        let Some((at, across, down)) = tile else { continue };
        let tile = rom.get(at..at + 32)?;
        for y in 0..8 {
            for x in 0..8 {
                let (tx, ty) = (if across { 7 - x } else { x }, if down { 7 - y } else { y });
                frame[(part / 3 * 8 + y) * 24 + part % 3 * 8 + x] = (tile[ty * 4 + tx / 2] >> (4 - 4 * (tx % 2))) & 15;
            }
        }
    }
    Some(Look {
        text,
        back,
        palette,
        frame,
        // What is chosen, and a page's heading, in the colour of the speaker's name.
        accents: vec![("light".into(), name), ("name".into(), name)],
        letters: own,
        wide: Vec::new(),
        tall: false,
        slant: [0; 8],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cartridge() -> Vec<u8> {
        let mut rom = vec![0; 0x100000];
        let mut put = |at: usize, bytes: &[u8]| rom[at..at + bytes.len()].copy_from_slice(bytes);
        put(0x55b4, &[0x20, 0x3c]);
        put(0x55b6, &(FONT as u32).to_be_bytes());
        put(0x55c2, &[0x04, 0xa0]);
        put(0x55d6, &(FONT as u32 + 37 * 32).to_be_bytes());
        put(0x0de4, &(WORDS as u32).to_be_bytes());
        put(0x0df2, &(NAME as u32).to_be_bytes());
        put(WORDS + 6, &[0x0e, 0xee]);
        put(NAME + 6, &[0x00, 0xee]);
        put(0x1f594, &[0x41, 0xf9, 0x00, 0x05, 0x05, 0xae]);
        put(PARCHMENT - 6, &[0xc0, 0x46, 0x00, 0x00]);
        put(PARCHMENT, &[0x3c, 0xbc, 0x08, 0xae]);
        // One dot at the top left of each tile of the strip.
        for at in [CORNER, EDGE, SIDE] {
            put(at, &[0x40]);
        }
        for (_, tile) in letters() {
            put(FONT + tile * 32, &[0x30]);
        }
        rom
    }

    #[test]
    fn the_letters_and_colours_come_from_the_cartridge() {
        let mut rom = cartridge();
        let look = read(&rom).unwrap();
        assert_eq!(look.letters.len(), 26 + 10 + 26 + 6);
        assert_eq!(look.letters[0].1[0], 0x80);
        assert_eq!(look.text, colour(0x0eee));
        assert_eq!(look.accents[0].1, colour(0x00ee));
        // The one dot turned into each corner, the middle clear.
        for (x, y) in [(0, 7), (23, 7), (0, 16), (23, 16)] {
            assert_eq!(look.frame[y * 24 + x], 4);
        }
        assert_eq!(look.frame[12 * 24 + 12], 0);
        assert_eq!(look.palette[3], colour(0x08ae));
        // A blank letter, then other code: the pages stay plain.
        rom[FONT] = 0;
        assert!(read(&rom).is_none());
        rom = cartridge();
        rom[0x55b7] ^= 1;
        assert!(read(&rom).is_none());
    }
}
