// SPDX-License-Identifier: GPL-3.0-only
//! The game's hand-drawn letters, cut out of its own pictures of words: it has no alphabet and prints no text.
//! The story, the title, the options and the prompts are all set in one face, in which a letter always has the same dots
//! and takes the same room. The figures are those of its status display, which stand beside that face in play.
//!
//! No picture has f, j, k, q, x, z, K, V, X or Z, so the pages say what they say without them while they wear this look.

use crate::level::{same_code, unpack};
use crate::sprites::unpacked;
use mdpages::console::{colour, tile};
use mdpages::ui::{contrast, Look};
use shared::Bytes;

/// How the tiles of a picture lie.
enum Laid {
    /// A screen of 40 cells across, with its map packed here.
    Screen(i32),
    /// Sprites two tiles high, one after the other from this tile on, each column downwards.
    Strip(i32),
}

/// Letters that stand on one line: the row under their feet, then the left edge and the width of each.
type Line = (i32, &'static [(char, i32, i32)]);

struct Picture {
    tiles: i32,
    laid: Laid,
    /// The palette entries that are a letter's own dots: not the ground, nor an outline.
    ink: u16,
    lines: &'static [Line],
}

const PICTURES: [Picture; 8] = [
    // The story.
    Picture {
        tiles: 0xeefe,
        laid: Laid::Screen(0xe8f0),
        ink: 0x3800,
        lines: &[
            (59, &[
                ('W', 23, 10), ('c', 138, 6), ('e', 47, 6), ('h', 34, 6), ('i', 41, 2), ('l', 44, 2), ('o', 167, 6), ('p', 97, 6),
                ('r', 111, 5), ('s', 219, 4), ('t', 61, 5),
            ]),
            (75, &[('a', 58, 7), ('m', 47, 10), ('n', 201, 6), ('u', 114, 6), ('w', 143, 9), ('y', 239, 6), ('.', 253, 2), ('\'', 87, 2)]),
            (91, &[('d', 79, 6)]),
            (107, &[('g', 118, 6)]),
        ],
    },
    // The title.
    Picture {
        tiles: 0x137f0,
        laid: Laid::Screen(0x1348e),
        ink: 0x2480,
        lines: &[(183, &[(',', 224, 2)]), (231, &[('G', 64, 7), ('b', 167, 6), ('v', 117, 6)])],
    },
    // The options.
    Picture {
        tiles: 0x796fe,
        laid: Laid::Screen(0x794ce),
        ink: 0x0f80,
        lines: &[
            (82, &[('C', 218, 7), ('D', 192, 7), ('F', 203, 6), ('I', 200, 2), ('L', 233, 6), ('T', 239, 8), ('U', 226, 6), ('Y', 247, 6)]),
            (98, &[('A', 213, 6), ('E', 207, 6), ('M', 220, 8), ('R', 200, 6), ('S', 229, 7)]),
            (114, &[('N', 208, 7), ('O', 200, 7)]),
            (194, &[('B', 192, 7)]),
            (210, &[('J', 192, 6)]),
        ],
    },
    // The third difficulty.
    Picture { tiles: 0x7b6f2, laid: Laid::Strip(1), ink: 0xfffe, lines: &[(16, &[('H', 81, 7)])] },
    // What the title asks for.
    Picture { tiles: 0xe68e, laid: Laid::Strip(0), ink: 0xfffe, lines: &[(15, &[('P', 6, 6)])] },
    // The choice after the last dream.
    Picture { tiles: 0x17970, laid: Laid::Strip(0), ink: 0xfffe, lines: &[(15, &[('Q', 6, 7)])] },
    // The status display.
    Picture { tiles: 0x1fd0a, laid: Laid::Strip(0), ink: 0x8800, lines: &[(13, &[('0', 129, 6), ('1', 137, 6)])] },
    Picture {
        tiles: 0x200ba,
        laid: Laid::Strip(0),
        ink: 0x8800,
        lines: &[(13, &[
            ('2', 1, 6), ('3', 9, 6), ('4', 17, 6), ('5', 25, 6), ('6', 33, 6), ('7', 41, 6), ('8', 49, 6), ('9', 57, 6),
        ])],
    },
];

/// After these the next letter follows without a gap: they are drawn with their own. After all others it is one dot.
const OWN_GAP: &str = "EFLSTaet";
/// Most of the game's words stand eight dots apart, of which one is the gap of the letter before.
const SPACE: u8 = 7;
/// Dots of a letter over its foot, and under it.
const OVER: i32 = 10;
const UNDER: i32 = 3;

/// What no picture has.
#[cfg(test)]
pub const LACKS: &str = "fjkqxzKVXZ";

/// The title's colours, and which of them are the face and the shade of its letters.
const PALETTE: i32 = 0x1345a;
const FACE: usize = 13;
const SHADE: usize = 10;

/// What `sum` gives for the known letters. Other pictures in these places are no alphabet.
const SUM: u64 = 0xcba1_4479_6b79_2911;

pub const STYLE: &str = "
.look .fa { color: var(--gs-text); }
.look .fa, .look .fa * { font-size: var(--gs-head); line-height: 0.8; }
.look .fa-top { background: var(--gs-back); border-bottom: 2px solid var(--gs-shade); }
.look .fa-count { gap: 0.2em; }
.look .fa-note { border-color: var(--gs-shade); border-radius: 0; }
.look .fa-note.won { background: var(--gs-text); border-color: var(--gs-text); }
.look .fa-want { color: var(--gs-text); }
.look .fa-want.enough { color: #5dff8a; }
.look .fa-button { color: var(--gs-text); background: var(--gs-back); border-color: var(--gs-shade); border-radius: 0; }
.look .fa-button.on { color: var(--gs-back); background: var(--gs-text); border-color: var(--gs-text); }
.look .fa .fa-mark { font-family: plain; font-size: calc(var(--mm) * 5.2); line-height: 1.45em; }
.look .fa.rules { padding: 0; }
.look .fa-head { color: var(--gs-shade); }
.look .kit, .look .kit * { font-family: plain; }
.themed .pp-nav .pp-name, .themed .pp-list button { font-size: var(--gs-head); line-height: 0.8; border: 2px solid var(--gs-shade); frame: none; }
.themed .pp-nav .pp-title { font-size: var(--gs-head); line-height: 0.8; }
.themed .pp-nav .pp-action, .themed .pp-list button.back { font-family: plain; font-size: calc(var(--mm) * 4.2); line-height: 1.2; }
.themed .pp-list button.on { font-size: var(--gs-head); color: var(--gs-back); background: var(--gs-text); border-color: var(--gs-text); frame: none; }
";

/// None for a cartridge that does not have these letters: the pages stay as they are in Standard.
pub fn read(rom: &[u8]) -> Option<Look> {
    if !same_code(rom) {
        return None;
    }
    let mut letters = letters(rom)?;
    letters.sort_by_key(|(letter, ..)| *letter);
    if sum(&letters) != SUM {
        return None;
    }
    letters.push((' ', [0; 16], SPACE));
    let mut palette = std::array::from_fn(|i| colour(rom.u16(PALETTE + 2 * i as i32) as u16));
    let (text, back, shade) = (palette[FACE], palette[0], palette[SHADE]);
    if contrast(text, back) < 4.5 || contrast(shade, back) < 4.5 {
        return None;
    }
    palette[0] = [0; 4];
    Some(Look {
        text,
        back,
        palette,
        // None of these screens has a border.
        frame: vec![0; 24 * 24],
        accents: vec![("shade".into(), shade)],
        letters: Vec::new(),
        wide: letters,
        tall: true,
        slant: [0; 8],
    })
}

type Letters = Vec<(char, [u16; 16], u8)>;

/// The letters as they stand in the pictures. Their feet are three rows above the end of a letter's sixteen, for the
/// tails of g, p and y.
fn letters(rom: &[u8]) -> Option<Letters> {
    let mut all = Vec::new();
    for picture in &PICTURES {
        let mut tiles = unpacked(rom, picture.tiles);
        // An entry can name any of the chip's tiles.
        tiles.resize(0x800 * 32, 0);
        let map = match picture.laid {
            Laid::Screen(at) => Some(unpack(rom, at)),
            Laid::Strip(_) => None,
        };
        let entry = |x: i32, y: i32| match picture.laid {
            Laid::Screen(_) => map.as_ref()?.get((y / 8 * 40 + x / 8) as usize).copied(),
            Laid::Strip(first) => (0..16).contains(&y).then_some((first + x / 8 * 2 + y / 8) as u16),
        };
        let lit = |x: i32, y: i32| {
            entry(x, y).is_some_and(|entry| picture.ink >> tile(&tiles, entry)[(y % 8 * 8 + x % 8) as usize] & 1 == 1)
        };
        for &(foot, line) in picture.lines {
            for &(letter, left, width) in line {
                let mut rows = [0u16; 16];
                for (row, y) in rows[(16 - OVER - UNDER) as usize..].iter_mut().zip(foot - OVER..) {
                    for x in (0..width).filter(|x| lit(left + x, y)) {
                        *row |= 0x8000 >> x;
                    }
                }
                if rows == [0; 16] {
                    return None;
                }
                all.push((letter, rows, width as u8 + u8::from(!OWN_GAP.contains(letter))));
            }
        }
    }
    Some(all)
}

/// FNV-1a over the rows, to know the letters by without having them here.
fn sum(letters: &Letters) -> u64 {
    letters.iter().flat_map(|(_, rows, _)| rows).flat_map(|row| row.to_be_bytes()).fold(0xcbf2_9ce4_8422_2325, |sum, byte| {
        (sum ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_letter_and_figure_has_a_place_or_is_known_to_be_missing() {
        let has: String = PICTURES.iter().flat_map(|p| p.lines).flat_map(|line| line.1).map(|letter| letter.0).collect();
        for c in ('A'..='Z').chain('a'..='z').chain('0'..='9').chain(".,'".chars()) {
            assert_eq!(has.matches(c).count(), usize::from(!LACKS.contains(c)), "{c}");
        }
    }

    #[test]
    fn a_letter_is_cut_from_a_picture_with_its_foot_three_rows_up_and_other_pictures_are_no_letters() {
        // Made up: each picture is one packed tile of ink, which the strips have as their first. The rest is empty.
        let mut rom = vec![0u8; 0x80000];
        for (at, code) in [(0xa9fe, 0x4e560000u32), (0x45c4, 0x4e56fffc), (0x86d4, 0x33fc0001), (0xb946, 0x00ff244c)] {
            rom[at..at + 4].copy_from_slice(&code.to_be_bytes());
        }
        assert!(letters(&rom).is_none());
        for picture in &PICTURES {
            let ink = 15 - picture.ink.leading_zeros() as u8;
            let at = picture.tiles as usize;
            // Forty tiles, each four runs of fifteen and one of four.
            for n in 0..40 {
                rom[at + 6 * n..at + 6 * n + 6].copy_from_slice(&[3, 0xf0 | ink, 0xf0 | ink, 0xf0 | ink, 0xf0 | ink, 0x40 | ink]);
            }
        }
        let all = letters(&rom).unwrap();
        let of = |c| all.iter().find(|l| l.0 == c).unwrap();
        // Lit from ten rows over the foot down to the end of its two tiles.
        assert_eq!(of('P').1, std::array::from_fn(|y| if (3..14).contains(&y) { 0xfc00 } else { 0 }));
        assert_eq!((of('P').2, of('T').2), (7, 8));
        assert!(read(&rom).is_none());
    }
}
