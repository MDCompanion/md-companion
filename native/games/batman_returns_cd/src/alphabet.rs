// SPDX-License-Identifier: GPL-3.0-only
//! The outlined capitals and figures of the driving stages, those of the word PAUSED, as the game keeps them unpacked in
//! Word RAM: one picture sixteen dots high, stored in strips of eight dots. The letters stand close together at their own
//! widths, not at the edges of the strips.

use mdpages::ui::Look;

/// Where the picture begins. A missile and a heart come before the letters.
const PICTURE: std::ops::Range<usize> = 0xc00..0x2000;
const STRIP: usize = 64;
/// The first dot of A, and the width of each letter with the black line on both sides.
const FIRST: usize = 48;
const WIDTHS: [usize; 26] = [18, 15, 16, 18, 15, 15, 17, 16, 8, 13, 16, 15, 21, 15, 18, 14, 20, 16, 15, 17, 16, 18, 21, 16, 16, 16];
/// Clear dots before M and before X.
const GAPS: [(char, usize); 2] = [('M', 10), ('X', 1)];
const FIGURE: usize = 16;
/// Colour indices of the light face; 4 is a dark joint in it, 7 the black line round it.
const FACE: std::ops::RangeInclusive<u8> = 2..=3;
const DARK: [u8; 3] = [0, 4, 7];

/// Letter, sixteen rows, advance. One wider than sixteen dots goes on in a second entry (`Look::wide`).
pub type Letters = Vec<(char, [u16; 16], u8)>;

/// The letters with their first dot and their width.
fn places() -> impl Iterator<Item = (char, usize, usize)> {
    let mut next = FIRST;
    ('A'..='Z').zip(WIDTHS).chain(('0'..='9').map(|figure| (figure, FIGURE))).map(move |(letter, width)| {
        let left = next + GAPS.iter().find(|gap| gap.0 == letter).map_or(0, |gap| gap.1);
        next = left + width;
        (letter, left, width)
    })
}

/// All 36, or none unless every dot has one of the letters' colours, each letter has its dark line or nothing on both
/// sides, the room before M is clear and the letters differ.
pub fn read(word: &[u8]) -> Option<Letters> {
    let picture = word.get(PICTURE)?;
    let dot = |x: usize, y: usize| picture[x / 8 * STRIP + y * 4 + x % 8 / 2] >> if x % 2 == 0 { 4 } else { 0 } & 15;
    let mut shapes: Vec<(char, [u32; 16])> = Vec::new();
    for (letter, left, width) in places() {
        let mut rows = [0u32; 16];
        for (y, x) in (0..16).flat_map(|y| (0..width).map(move |x| (y, x))) {
            let colour = dot(left + x, y);
            if FACE.contains(&colour) && x > 0 && x + 1 < width {
                rows[y] |= 0x8000_0000 >> x;
            } else if !DARK.contains(&colour) {
                return None;
            }
        }
        if rows.iter().map(|row| row.count_ones()).sum::<u32>() < 40 || shapes.iter().any(|shape| shape.1 == rows) {
            return None;
        }
        if letter == 'M' && (0..160).any(|n| dot(left - 10 + n % 10, n / 10) != 0) {
            return None;
        }
        shapes.push((letter, rows));
    }
    // All down by as much as the lowest allows, so that they stand on the page's line.
    let down = shapes.iter().map(|(_, rows)| rows.iter().rev().take_while(|row| **row == 0).count()).min()?;
    let mut letters = Letters::new();
    for (letter, mut rows) in shapes {
        rows.rotate_right(down);
        let all = rows.iter().fold(0u32, |all, row| all | row);
        let first = all.leading_zeros();
        // The black line on both sides keeps the game's letters two dots apart.
        let advance = (32 - all.trailing_zeros() - first + 2) as u8;
        letters.push((letter, rows.map(|row| (row << first >> 16) as u16), advance.min(16)));
        if advance > 16 {
            letters.push((letter, rows.map(|row| (row << first) as u16), advance - 16));
        }
    }
    Some(letters)
}

/// The dashboard's frame and colours with these letters in place of its digits.
pub fn dress(dashboard: &Look, letters: &Letters) -> Look {
    Look { letters: Vec::new(), wide: letters.clone(), tall: true, ..dashboard.clone() }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(word: &mut [u8], x: usize, y: usize, colour: u8) {
        let at = PICTURE.start + x / 8 * STRIP + y * 4 + x % 8 / 2;
        let shift = if x % 2 == 0 { 4 } else { 0 };
        word[at] = word[at] & !(15 << shift) | colour << shift;
    }

    /// Made-up letters: seven full rows of face inside the line, and under them the letter's number in dots.
    fn stage() -> Vec<u8> {
        let mut word = vec![0; 0x4_0000];
        for (n, (_, left, width)) in places().enumerate() {
            for (y, x) in (0..16).flat_map(|y| (0..width).map(move |x| (y, x))) {
                let inside = (1..width - 1).contains(&x);
                let face = inside && ((1..8).contains(&y) || y == 8 && x < 7 && (n + 1) >> (x - 1) & 1 == 1);
                put(&mut word, left + x, y, if face { 2 + (y % 2) as u8 } else { 7 });
            }
        }
        word
    }

    #[test]
    fn the_picture_gives_every_letter_or_none() {
        let place = |letter: char| places().find(|place| place.0 == letter).unwrap();
        assert_eq!((place('M').1, place('X').1, place('0').1, place('9').1), (240, 432, 480, 624));
        assert!(read(&[]).is_none());
        assert!(read(&vec![0; 0x4_0000]).is_none());
        let word = stage();
        let letters = read(&word).unwrap();
        let of = |letter: char| letters.iter().filter(|l| l.0 == letter).map(|l| (l.1[14], l.1[15], l.2)).collect::<Vec<_>>();
        assert_eq!(of('B'), [(0xfff8, 0x4000, 15)]);
        assert_eq!(of('I'), [(0xfc00, 0x9000, 8)]);
        // Wider than sixteen dots: on in a second entry.
        assert_eq!(of('M'), [(0xffff, 0xb000, 16), (0xe000, 0, 5)]);
        // Another colour, a dot in the room before M, and a face on the line between A and B.
        for (x, y, colour) in [(50, 9, 5), (235, 0, 7), (66, 9, 2)] {
            let mut other = word.clone();
            put(&mut other, x, y, colour);
            assert!(read(&other).is_none());
        }
        // E and F are of one width; F made like E.
        let mut twice = word;
        (0..15).for_each(|x| put(&mut twice, 130 + x, 8, if x == 1 || x == 3 { 2 } else { 7 }));
        assert!(read(&twice).is_none());
    }

    #[test]
    fn the_letters_leave_the_dashboards_frame_and_colours() {
        let dashboard = Look {
            text: [204, 170, 170, 255], back: [0, 0, 0, 255], palette: [[7; 4]; 16], frame: vec![1; 24 * 24],
            accents: vec![("well".into(), [1; 4])], letters: vec![('1', [1; 16])], wide: Vec::new(), tall: false, slant: [0; 8],
        };
        let look = dress(&dashboard, &read(&stage()).unwrap());
        assert!(look.letters.is_empty() && look.tall && look.wide.len() > 36);
        assert_eq!((look.text, look.back, look.palette, look.frame, look.accents), (dashboard.text, dashboard.back, dashboard.palette, dashboard.frame, dashboard.accents));
    }
}
