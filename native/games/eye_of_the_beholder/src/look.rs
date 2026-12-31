// SPDX-License-Identifier: GPL-3.0-only
//! The game's own letters, window colours and button edge for the pages. The letters are read from the disc, the colours
//! from the console while the party walks. Where they lie was learnt from how ScummVM's Kyra engine reads this game
//! (engines/kyra/graphics/screen_eob_segacd.cpp and gui/gui_eob_segacd.cpp, github.com/scummvm/scummvm); no code of it is
//! used. A file or colours that do not fit leave the app's look.

use mdpages::console::colour;
use mdpages::ui::{contrast, Look};
use shared::pages::Sectors;

/// The font file in the disc's main directory.
const NAME: &[u8] = b"FONTK12";
/// Where the file's set of twelve rows starts: a byte a row, a bit each dot, in the order of the Japanese standard
/// JIS X 0208, the 94 cells of its row 1 (signs) and then those of its row 3 (figures and letters). The order was read from
/// pictures of the file, and the cells of the signs are those of the public table
/// (unicode.org/Public/MAPPINGS/OBSOLETE/EASTASIA/JIS/JIS0208.TXT). The set of eight rows before it has its g, p, q and y
/// cut off.
const TALL: usize = 0x2_0800;
const HIGH: usize = 12;
/// Glyphs up to the small z, which is cell 90 of row 3.
const GLYPHS: usize = 94 + 90;
/// The signs, by their glyph: one less than their cell of row 1. The minus sign serves as the hyphen too.
const SIGNS: [(char, usize); 15] = [
    ('!', 9), ('?', 8), (',', 3), ('.', 4), (':', 6), (';', 7), ('/', 30), ('\'', 38), ('’', 38), ('(', 41), (')', 42),
    ('+', 59), ('-', 60), ('%', 82), ('&', 84),
];
const SECTOR: usize = 2048;
/// Sectors of the directory that are searched, so that all stays within what a game may read.
const MOST_OF_DIRECTORY: usize = 5;

/// Places in the second palette line, which drew the party's boxes and the text window while the party walked (picture and
/// palette of one moment, European disc): white letters, the window's dark blue, and a box's top and right edge, lavender
/// face, and left and bottom edge.
const LINE: usize = 16;
const TEXT: usize = 15;
const GROUND: usize = 4;
const LIGHT: usize = 9;
const FACE: usize = 10;
const DARK: usize = 11;
/// The console's words for the white and the lavender. Another scene's colours, and a fade, do not have both.
const WHITE: u16 = 0xeee;
const LAVENDER: u16 = 0xa66;

type Letters = Vec<(char, [u8; 16])>;

fn number(bytes: &[u8], at: usize) -> Option<usize> {
    Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?) as usize)
}

/// The first sector and the length of the font file, by the disc's own directory (ISO 9660).
fn find(disc: &Sectors) -> Option<(usize, usize)> {
    let volume = disc(16, 1)?;
    if volume.get(1..6)? != b"CD001" {
        return None;
    }
    let (first, long) = (number(&volume, 158)?, number(&volume, 166)?);
    for sector in first..first.checked_add(long.div_ceil(SECTOR).min(MOST_OF_DIRECTORY))? {
        let data = disc(i32::try_from(sector).ok()?, 1)?;
        let mut at = 0;
        // A record of no length ends those of its sector.
        while let Some(record) = data.get(at..).filter(|r| r.first().is_some_and(|&n| n > 33)) {
            let record = record.get(..usize::from(record[0]))?;
            let name = record.get(33..33 + usize::from(record[32]))?;
            if name.split(|&b| b == b';' || b == b'.').next() == Some(NAME) {
                return Some((number(record, 2)?, number(record, 10)?));
            }
            at += record.len();
        }
    }
    None
}

/// Every letter, or none: the space blank, no other blank, no two capitals alike. The space is left out, so that the page
/// gives it its usual half letter: a blank letter would take one dot only, and words would run together.
fn letters(disc: &Sectors) -> Option<Letters> {
    let (first, long) = find(disc)?;
    if long < TALL + GLYPHS * HIGH {
        return None;
    }
    let data = disc(i32::try_from(first.checked_add(TALL / SECTOR)?).ok()?, (GLYPHS * HIGH).div_ceil(SECTOR))?;
    let glyph = |n: usize| data.get(n * HIGH..(n + 1) * HIGH);
    if glyph(0)? != [0; HIGH] {
        return None;
    }
    // Row 3 has the figures from its cell 16, the capitals from 33 and the small letters from 65.
    let others = ('0'..='9').zip(94 + 15..).chain(('A'..='Z').zip(94 + 32..)).chain(('a'..='z').zip(94 + 64..));
    let mut letters = Letters::new();
    for (letter, number) in SIGNS.into_iter().chain(others) {
        // The twelve rows start under the second of the sixteen, so that a line's letters stand about its middle.
        let mut rows = [0; 16];
        rows[2..2 + HIGH].copy_from_slice(glyph(number)?);
        if rows == [0; 16] || letter.is_ascii_uppercase() && letters.iter().any(|&(c, r)| c.is_ascii_uppercase() && r == rows) {
            return None;
        }
        letters.push((letter, rows));
    }
    Some(letters)
}

/// The look with the letters in the colours of this palette line; none if the line is not the one of the party's boxes.
fn dressed(letters: &Letters, line: &[u16]) -> Option<Look> {
    if line[TEXT] != WHITE || line[FACE] != LAVENDER {
        return None;
    }
    let (text, back) = (colour(line[TEXT]), colour(line[GROUND]));
    if contrast(text, back) < 4.5 {
        return None;
    }
    let mut palette: [_; 16] = std::array::from_fn(|i| colour(line[i]));
    palette[0] = [0; 4];
    // A box of the game: one dot of light along the top and right, one of shade along the left and bottom.
    let frame = (0..24 * 24)
        .map(|i| match (i % 24, i / 24) {
            (_, 0) | (23, _) => LIGHT,
            (0, _) | (_, 23) => DARK,
            _ => FACE,
        } as u8)
        .collect();
    let accents = vec![("panel".to_string(), palette[FACE])];
    Some(Look { text, back, palette, frame, accents, letters: letters.clone(), wide: Vec::new(), tall: true, slant: [0; 8] })
}

#[derive(Default)]
pub struct Theme {
    letters: Option<Letters>,
    look: Option<Look>,
}

impl Theme {
    pub fn from_disc(disc: &Sectors) -> Theme {
        Theme { letters: letters(disc), ..Theme::default() }
    }

    pub fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    /// Takes the colours of the console, now and then, while the party walks, until they are the ones of its boxes. True
    /// if the look changed.
    pub fn see(&mut self, cram: &[u16; 64]) -> bool {
        let Some(letters) = self.letters.as_ref().filter(|_| self.look.is_none()) else { return false };
        self.look = dressed(letters, &cram[LINE..LINE + 16]);
        self.look.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A made-up disc: its volume at 16, a directory at 20 with the font file alone, and the file at 100.
    fn disc(sector: i32, _: usize) -> Option<Vec<u8>> {
        let mut data = vec![0; SECTOR];
        match sector {
            16 => {
                data[1..6].copy_from_slice(b"CD001");
                data[158..162].copy_from_slice(&20u32.to_le_bytes());
                data[166..170].copy_from_slice(&2048u32.to_le_bytes());
            }
            20 => {
                (data[0], data[32]) = (42, 9);
                data[2..6].copy_from_slice(&100u32.to_le_bytes());
                data[10..14].copy_from_slice(&0x2_1800u32.to_le_bytes());
                data[33..42].copy_from_slice(b"FONTK12;1");
            }
            // Every glyph but the space's with its own number in its first row.
            165 => {
                data = vec![0; 2 * SECTOR];
                (1..GLYPHS).for_each(|glyph| data[glyph * HIGH] = glyph as u8);
            }
            _ => return None,
        }
        Some(data)
    }

    #[test]
    fn letters_and_colours_make_a_look_that_can_be_read() {
        assert!(letters(&|_, _| None).is_none());
        let mut theme = Theme::from_disc(&disc);
        let mut cram = [0; 64];
        // Another scene's line is not taken.
        (cram[LINE + TEXT], cram[LINE + FACE]) = (WHITE, 0xa24);
        assert!(!theme.see(&cram));
        (cram[LINE + FACE], cram[LINE + GROUND]) = (LAVENDER, 0x200);
        assert!(theme.see(&cram));
        assert!(!theme.see(&cram));
        let look = theme.look().unwrap();
        assert_eq!((look.tall, look.back, look.frame.len()), (true, colour(0x200), 576));
        assert_eq!(look.accents, vec![("panel".to_string(), colour(LAVENDER))]);
        // The space is left to the page, so that words stand apart.
        assert!(look.letters.iter().all(|l| l.0 != ' '));
        // The small a is cell 65 of row 3, two rows down in the sixteen.
        assert_eq!(look.letters.iter().find(|l| l.0 == 'a').unwrap().1[..4], [0, 0, 158, 0]);
        // A capital B drawn as the A: nothing is taken.
        assert!(letters(&|sector, count| disc(sector, count).map(|mut data| {
            if sector == 165 {
                data[127 * HIGH] = 126;
            }
            data
        }))
        .is_none());
    }
}
