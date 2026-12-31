// SPDX-License-Identifier: GPL-3.0-only
//! The letters and colours of the European cartridge's first screen, the only place its whole set is in video memory
//! at once. The tiles are packed in the cartridge, so they are read from the running console.

use mdengine::renderer::word;
use mdengine::vdp::Vdp;
use mdpages::console::colour;
use mdpages::gamestyle::{read, StyleFacts};
use mdpages::ui::{contrast, Colour, Look};

/// The tile of code 0: a letter's tile is its character code less `$20`, a figure's `$10` further on.
const FIRST: usize = 0x20;
/// Plane A, 64 cells wide, not scrolled on this screen.
const PLANE: usize = 0xc000;
/// Known words of the screen: column, row, and the tiles that stand there.
const LANDMARKS: [(usize, usize, &[u8]); 2] = [
    (4, 8, &[0x32, 0x2f, 0x23, 0x2b, 0x25, 0x34, 0x2b, 0x2e, 0x29, 0x27, 0x28, 0x34]),
    (14, 14, &[0x41, 0x49, 0x49, 0x43]),
];

fn character(code: usize) -> Option<char> {
    match code {
        0x01..=0x1a => Some(char::from(b'A' + code as u8 - 1)),
        0x1c => Some(','),
        0x20..=0x29 => Some(char::from(b'0' + code as u8 - 0x20)),
        0x2e => Some('.'),
        _ => None,
    }
}

/// The first tile of the stage card's gold border, which is drawn in the last palette line.
const BORDER: usize = 0x200;
/// Cells of the card's top left corner: column, row and nametable word.
const CARD: [(usize, usize, i32); 8] =
    [(1, 1, 0xe201), (2, 1, 0xe202), (3, 1, 0xe203), (4, 1, 0xe204), (1, 3, 0xe201), (2, 3, 0xe207), (3, 2, 0xf204), (4, 2, 0xf203)];

/// The face of a letter alone: its outline (colour 9) touches the next one.
const FACTS: StyleFacts = StyleFacts {
    text: 15,
    back: 0,
    shadows: &[9],
    capitals: true,
    frame: Some([0; 9]),
    frame_line: Some(0),
    ..StyleFacts::new(FIRST, 0x2e, character)
};

/// The look, while the first screen is shown. It fades, so the caller keeps the reading with the most contrast.
pub fn first_screen(v: &Vdp) -> Option<Look> {
    if v.reg[1] & 0x40 == 0 {
        return None;
    }
    for (column, row, tiles) in LANDMARKS {
        for (i, &tile) in tiles.iter().enumerate() {
            if word(v, (PLANE + 2 * (row * 64 + column + i)) as i32) != i32::from(tile) {
                return None;
            }
        }
    }
    let mut look = read(&FACTS, v)?;
    look.frame.fill(0);
    (contrast(look.text, look.back) >= 4.5).then_some(look)
}

/// The border of a stage card, while one is shown: the frame and its colours. The small jewel stands in the corners and
/// the bud of the vine repeats along the edges, turned over at the foot as the card does it. Its tiles are packed in the
/// cartridge, so they too are read from the running console.
pub fn stage_card(v: &Vdp) -> Option<([Colour; 16], Vec<u8>)> {
    let stands = |&(column, row, cell): &(usize, usize, i32)| word(v, (PLANE + 2 * (row * 64 + column)) as i32) == cell;
    if v.reg[1] & 0x40 == 0 || !CARD.iter().all(stands) {
        return None;
    }
    let dot = |tile: usize, x: usize, y: usize| {
        let two = v.vram[(BORDER + tile) * 32 + y * 4 + x / 2];
        if x % 2 == 0 { two >> 4 } else { two & 15 }
    };
    let frame = (0..24 * 24)
        .map(|i| {
            let (x, y) = (i % 24, i / 24);
            match (x / 8, y / 8) {
                (1, 1) => 0,
                (0 | 2, 0 | 2) => dot(7, x % 8, y % 8),
                (1, 2) => dot(4, x % 8, 7 - y % 8),
                _ => dot(4, x % 8, y % 8),
            }
        })
        .collect();
    let palette = std::array::from_fn(|n| if n == 0 { [0; 4] } else { colour(v.cram[48 + n]) });
    Some((palette, frame))
}

/// How bright a border's colours are: the card fades, so the brightest reading is kept.
pub fn brightness(palette: &[Colour; 16]) -> u32 {
    palette.iter().map(|c| c[..3].iter().map(|&n| u32::from(n)).sum::<u32>()).sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn made_up_letters_are_read_only_under_the_known_words() {
        let mut v = Box::new(Vdp::new(false));
        v.reg[1] = 0x40;
        v.cram[15] = 0x0eee;
        // Every tile: one row of face with outline beside it.
        for code in 1..=0x2e {
            v.vram[(FIRST + code) * 32..][..2].copy_from_slice(&[0x9f, 0xf9]);
        }
        assert!(first_screen(&v).is_none());
        for (column, row, tiles) in LANDMARKS {
            for (i, &tile) in tiles.iter().enumerate() {
                v.vram[PLANE + 2 * (row * 64 + column + i) + 1] = tile;
            }
        }
        let look = first_screen(&v).expect("the words stand");
        let rows = |c| look.letters.iter().find(|l| l.0 == c).map(|l| l.1[0]);
        assert_eq!([rows('A'), rows('a'), rows('9'), rows('.'), rows(',')], [Some(0x60); 5]);
        assert_eq!(look.letters.len(), 26 * 2 + 12);
        v.cram[15] = 0x0222;
        assert!(first_screen(&v).is_none());
    }

    #[test]
    fn the_border_is_taken_only_under_the_stage_card() {
        let mut v = Box::new(Vdp::new(false));
        v.reg[1] = 0x40;
        v.cram[48 + 5] = 0x000e;
        v.vram[(BORDER + 4) * 32] = 0x50;
        v.vram[(BORDER + 7) * 32] = 0x05;
        assert!(stage_card(&v).is_none());
        for (column, row, cell) in CARD {
            v.vram[PLANE + 2 * (row * 64 + column)..][..2].copy_from_slice(&(cell as u16).to_be_bytes());
        }
        let (palette, frame) = stage_card(&v).expect("the card stands");
        let at = |x: usize, y: usize| frame[y * 24 + x];
        // The corner jewel, the bud above and at the side, and turned over at the foot.
        assert_eq!([at(1, 0), at(17, 16), at(8, 0), at(0, 8), at(8, 23), at(8, 16), at(12, 12)], [5, 5, 5, 5, 5, 0, 0]);
        assert!(brightness(&palette) > 0 && palette[0] == [0; 4]);
    }
}
