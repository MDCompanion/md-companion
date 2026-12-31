// SPDX-License-Identifier: GPL-3.0-only
//! The game's look for the pages: the dark brown letters of its story card and inventory on the light tan of the parchment,
//! and the figures of the strip under the picture.
//!
//! The letters are 8 by 16 dots: glyph g is tile g, 40 more for the capitals, with its lower half 40 tiles on. The table at
//! $5626 has the glyph of each character from the space on. Of the figures the font has only 1, 3 and 9, so all ten are
//! those of the strip. Both are packed in the cartridge as the tiles of the areas are. There is no frame.

use crate::art::{registers, BUILD_TABLES, STEPS, TILES, UNPACK};
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use shared::twin::Twin;

const GLYPHS: usize = 0x5626 - 0x20;
/// Where the look is laid out for the shared reader, in tiles of a video memory of its own: at each character's code.
const LETTERS: usize = 0x200;
const LOWER: usize = 0x80;
/// The code that the curly apostrophe gets here.
const CURLY: usize = 0x7b;

fn letter(code: usize) -> Option<char> {
    let c = char::from(code as u8);
    if code == CURLY { Some('’') } else { (c.is_ascii_alphanumeric() || ",.!'?".contains(c)).then_some(c) }
}

const FACTS: StyleFacts = StyleFacts {
    lower_tile: Some(LOWER),
    text: 3,
    back: 9,
    edges: &[4, 6],
    shadows: &[0],
    frame: Some([0x100; 9]),
    frame_line: Some(1),
    // The boxes of the inventory.
    accents: &[("box", 1, 6)],
    ..StyleFacts::new(LETTERS, CURLY, letter)
};

/// The packed letters and figures in the cartridge, with their numbers of tiles, and the colours of a page of text.
const LETTERS_AT: (u32, usize) = (0x73638, 160);
const FIGURES_AT: (u32, usize) = (0x735cc, 18);
const COLOURS_AT: usize = 0x13852;

/// The look from the cartridge, unpacked by the game's own routine on a processor with a copy of it.
pub fn look(rom: &[u8]) -> Option<Look> {
    let mut twin = Twin::new(rom.to_vec());
    twin.start(BUILD_TABLES, registers(0));
    if !twin.run(0, STEPS, |_, _| {}) {
        return None;
    }
    let mut unpack = |(at, tiles): (u32, usize)| {
        twin.start(UNPACK, registers(at));
        let done = twin.run(0, 10 * STEPS, |_, _| {}) && twin.cpu.r[1] as usize == tiles * 32;
        done.then(|| twin.ram()[TILES..][..tiles * 32].to_vec())
    };
    let laid = letters(rom, &unpack(LETTERS_AT)?)?;
    let figures = unpack(FIGURES_AT)?;
    let mut cram = [0; 64];
    for (to, two) in cram[16..32].iter_mut().zip(rom.get(COLOURS_AT..)?.get(..32)?.chunks_exact(2)) {
        *to = u16::from_be_bytes([two[0], two[1]]);
    }
    read(laid, &cram, &figures)
}

/// Lays out the letters of the font.
fn letters(rom: &[u8], font: &[u8]) -> Option<Vec<u8>> {
    let glyph = |code: usize| usize::from(rom.get(GLYPHS + code).copied().unwrap_or(0xff));
    if glyph(0x41) != 40 || glyph(0x61) != 0 {
        return None;
    }
    let mut laid = vec![0; 0x10000];
    for code in (1..=CURLY).filter(|&code| letter(code).is_some_and(|c| !c.is_ascii_digit())) {
        let g = glyph(if code == CURLY { 0x27 } else { code });
        let top = g + if g >= 40 { 40 } else { 0 };
        for (half, tile) in [top, top + 40].into_iter().enumerate() {
            let to = (LETTERS + code + half * LOWER) * 32;
            laid[to..to + 32].copy_from_slice(font.get(tile * 32..)?.get(..32)?);
        }
    }
    Some(laid)
}

/// The look, with the figures of the strip: their own colour alone, without the plate behind them, and
/// a row lower, on the letters' line.
fn read(mut laid: Vec<u8>, cram: &[u16; 64], figures: &[u8]) -> Option<Look> {
    for figure in 0..10 {
        let (from, to) = (figure * 32, (LETTERS + 0x30 + figure) * 32 + 4);
        for i in 0..28 {
            let two = figures[from + i];
            laid[to + i] = if two >> 4 == 3 { 0x30 } else { 0 } | if two & 15 == 3 { 3 } else { 0 };
        }
    }
    let look = read_from(&FACTS, &Source { vram: &laid, cram, reg: &[0; 24] })?;
    (contrast(look.text, look.back) >= 4.5).then_some(look)
}
