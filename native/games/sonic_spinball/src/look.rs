// SPDX-License-Identifier: GPL-3.0-only
//! The letters of the display line at the top of the table. The cartridge says which tiles make each letter; the tiles
//! themselves are packed, and are taken from the player's console while the line shows them.

use mdpages::console::colour;
use mdpages::ui::{contrast, Colour, Look};
use mdpages::Bytes;

/// In the cartridge: for each of 128 codes where its letter lies, in words from `GLYPHS` ($DE04 to $DE22).
const OFFSETS: usize = 0x7e45a;
/// Sixteen words of the name table a letter, four to a row. The fourth row is not shown.
const GLYPHS: usize = 0x7de1a;
/// The columns each code takes, one byte a code ($DE774 adds them up).
const ADVANCES: usize = 0x0c1430;
/// In work RAM: the colours the game means to show, from the first of palette line two, which the display line uses.
const LINE: usize = 0x41c4 + 2 * 32;
/// Beside capitals and digits. Each is used only where it has dots of its own.
const SIGNS: &str = "!\"',-.:?";

struct Glyph {
    ch: char,
    /// The columns of tiles it takes.
    wide: usize,
    /// Name table words, row by row.
    words: [[u16; 2]; 3],
}

/// The letters no wider than the pages can draw, and the space.
fn glyphs(rom: &[u8]) -> Option<Vec<Glyph>> {
    let offset = |ch: char| rom.get(OFFSETS + 2 * ch as usize..).filter(|r| r.len() >= 2).map(|r| r.u16(0) as usize);
    let mut glyphs = Vec::new();
    let mut taken = vec![offset(' ')?];
    for ch in ('A'..='Z').chain('0'..='9').chain(SIGNS.chars()).chain([' ']) {
        let wide = usize::from(*rom.get(ADVANCES + ch as usize)?);
        let at = offset(ch)?;
        // A code without a letter of its own may point at another's.
        if !(1..=2).contains(&wide) || SIGNS.contains(ch) && taken.contains(&at) {
            continue;
        }
        taken.push(at);
        let own = rom.get(GLYPHS + 2 * at..)?.get(..24)?;
        let mut words = [[0; 2]; 3];
        for (row, to) in words.iter_mut().enumerate() {
            for (x, word) in to.iter_mut().enumerate().take(wide) {
                *word = own.u16(8 * row + 2 * x) as u16;
            }
        }
        glyphs.push(Glyph { ch, wide, words });
    }
    // The order of the words, as the display line shows these letters: equal parts are the same tiles.
    let of = |ch: char| glyphs.iter().find(|g| g.ch == ch).map(|g| g.words);
    let [a, b, d, e, h, p] = [of('A')?, of('B')?, of('D')?, of('E')?, of('H')?, of('P')?];
    let top = e[0][0] == b[0][0] && e[0][0] == d[0][0] && e[0][0] == p[0][0];
    (top && e[1][0] == b[1][0] && e[1][0] == h[1][0] && h[2][0] == a[2][0]).then_some(glyphs)
}

/// Whether the window plane, where the display line is, holds some of these letters now.
fn shown(glyphs: &[Glyph], vram: &[u8], window: usize) -> bool {
    let cell = |row: usize, x: usize| vram.get(window + 128 * row + 2 * x..).filter(|v| v.len() >= 2).map_or(0, |v| v.u16(0) as u16);
    let letters = glyphs.iter().filter(|g| g.ch.is_ascii_uppercase());
    let found = |x: usize| letters.clone().any(|g| cell(0, x) == g.words[0][0] && cell(1, x) == g.words[1][0]);
    (0..40).filter(|&x| found(x)).count() >= 2
}

/// Sixteen rows of a letter: dots 4 to 19 of its three tile rows. The game lights only every other line, with the ground
/// between; here each lit line also fills the one above it, which reads better at small sizes.
fn rows(glyph: &Glyph, vram: &[u8]) -> Option<[u16; 16]> {
    let mut rows = [0u16; 16];
    for (n, row) in rows.iter_mut().enumerate() {
        let line = (n + 4) | 1;
        for x in 0..glyph.wide * 8 {
            let word = glyph.words[line / 8][x / 8];
            if word & 0xe000 != 0xc000 || word & 0x7ff == 0 {
                return None;
            }
            let across = if word & 0x800 != 0 { 7 - x % 8 } else { x % 8 };
            let down = if word & 0x1000 != 0 { 7 - line % 8 } else { line % 8 };
            let byte = *vram.get(usize::from(word & 0x7ff) * 32 + down * 4 + across / 2)?;
            if (byte >> (4 - 4 * (across % 2))) & 15 >= 12 {
                *row |= 0x8000 >> x;
            }
        }
    }
    Some(rows)
}

/// The look, once the display line stands on the player's screen with letters and colours that can be read.
pub fn read(rom: &[u8], ram: &[u8], vram: &[u8], window: usize) -> Option<Look> {
    let glyphs = glyphs(rom)?;
    if !shown(&glyphs, vram, window) {
        return None;
    }
    let of = |i: usize| colour(ram.u16(LINE + 2 * i) as u16);
    let back = of(1);
    // The game writes the message's own three colours to 12, 13 and 14: the one that stands out most.
    let text: Colour = [of(12), of(13), of(14)].into_iter().max_by(|&a, &b| contrast(a, back).total_cmp(&contrast(b, back)))?;
    if contrast(text, back) < 4.5 {
        return None;
    }
    let mut wide = Vec::new();
    for glyph in &glyphs {
        let step = 8 * glyph.wide as u8;
        if glyph.ch == ' ' {
            wide.push((' ', [0; 16], step));
            continue;
        }
        let rows = rows(glyph, vram);
        match rows.filter(|rows| *rows != [0; 16]) {
            Some(rows) => wide.push((glyph.ch, rows, step)),
            // A letter without dots means that the tiles are not there yet.
            None if glyph.ch.is_ascii_alphanumeric() => return None,
            None => (),
        }
    }
    Some(Look {
        text, back, palette: [[0; 4]; 16], frame: vec![0; 24 * 24], accents: Vec::new(),
        letters: Vec::new(), wide, tall: true, slant: [0; 8],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(to: &mut [u8], at: usize, word: u16) {
        to[at..at + 2].copy_from_slice(&word.to_be_bytes());
    }

    #[test]
    fn made_up_letters_are_read_from_the_line_that_shows_them() {
        let (mut rom, mut ram, mut vram) = (vec![0; 0x0c1500], vec![0; 0x10000], vec![0; 0x10000]);
        // Made-up tile 1 is lit all over; all letters are made of it.
        vram[32..64].fill(0xcc);
        for (n, ch) in "ABDEHP".chars().enumerate() {
            put(&mut rom, OFFSETS + 2 * ch as usize, 16 * (n as u16 + 1));
            rom[ADVANCES + ch as usize] = 2;
            for word in 0..12 {
                put(&mut rom, GLYPHS + 32 * (n + 1) + 2 * word, 0xc001);
            }
        }
        rom[ADVANCES + ' ' as usize] = 1;
        put(&mut ram, LINE + 2 * 13, 0x0eee);
        assert!(read(&rom, &ram, &vram, 0xd000).is_none(), "no letters on the screen");
        for cell in [0, 2, 128, 130] {
            put(&mut vram, 0xd000 + cell, 0xc001);
        }
        let look = read(&rom, &ram, &vram, 0xd000).unwrap();
        assert_eq!(look.wide.len(), 7);
        assert_eq!(look.wide[0], ('A', [0xffff; 16], 16));
        assert_eq!(look.wide[6], (' ', [0; 16], 8));
        assert!(read(&[], &ram, &vram, 0xd000).is_none());
    }
}
