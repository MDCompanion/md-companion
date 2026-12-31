// SPDX-License-Identifier: GPL-3.0-only
//! The look of the game's own corner of the screen, from the video chip: the figures of its date box and the white and grey
//! frame of its figure's icon. The letters come from `alphabet`.

use mdpages::console::{colour, tile};
use mdpages::ui::Look;

/// The tile of the figure 0; 1 to 9, `/` and `:` follow.
pub const FIGURES: u16 = 0x57d;
/// The icon's second tile down its left side.
const EDGE: u16 = 0x56f;
/// The palette line of the date box and the icon.
const LINE: usize = 3;
const WHITE: u16 = 0x0eee;
/// The ground inside the icon.
const BRIGHT: u16 = 0x00ea;

/// Which dots of each figure are dark, a bit each, the highest on the left.
pub type Figures = [[u8; 8]; 12];

#[derive(Clone, PartialEq, Debug)]
pub struct Art {
    pub look: Look,
    pub figures: Figures,
    /// The colour of the figures.
    pub ink: [u8; 4],
}

/// None unless every figure and the icon's frame are there as the game draws them.
pub fn read(vram: &[u8], cram: &[u16; 64]) -> Option<Art> {
    if vram.len() < 0x10000 {
        return None;
    }
    let line = &cram[LINE * 16..][..16];
    let word = |i: u8| line[usize::from(i)] & 0xeee;

    // Two colours in all of the figures' tiles: the box's white and a dark one.
    let tiles: [[u8; 64]; 12] = std::array::from_fn(|n| tile(vram, FIGURES + n as u16));
    let mut used: Vec<u8> = tiles.concat();
    used.sort_unstable();
    used.dedup();
    let &[a, b] = &used[..] else { return None };
    let (ground, ink) = if word(a) == WHITE { (a, b) } else { (b, a) };
    // No part of the dark colour above half.
    if a == 0 || word(ground) != WHITE || word(ink) & 0x888 != 0 {
        return None;
    }
    let figures: Figures = std::array::from_fn(|n| {
        std::array::from_fn(|y| (0..8).fold(0, |row, x| row | u8::from(tiles[n][y * 8 + x] == ink) << (7 - x)))
    });
    if (0..12).any(|n| figures[n] == [0; 8] || figures[..n].contains(&figures[n])) {
        return None;
    }

    // One row across the icon's left side, from outside to the bright ground, turned into a square frame.
    let across: [u8; 8] = tile(vram, EDGE)[..8].try_into().ok()?;
    if word(across[7]) != BRIGHT || !across.iter().any(|&i| word(i) == WHITE) {
        return None;
    }
    let frame = (0..24 * 24)
        .map(|at| {
            let (x, y) = (at % 24, at / 24);
            let deep = x.min(y).min(23 - x).min(23 - y);
            across.get(deep).copied().filter(|&i| word(i) != BRIGHT).unwrap_or(0)
        })
        .collect();
    let palette = std::array::from_fn(|i| if i == 0 { [0; 4] } else { colour(line[i]) });
    let teal = across.iter().map(|&i| word(i)).find(|&w| w != (w & 0xe) * 0x111).unwrap_or(BRIGHT);
    let look = Look {
        text: colour(WHITE),
        // The black round the game's picture.
        back: colour(0),
        palette,
        frame,
        accents: vec![("green".into(), colour(BRIGHT)), ("teal".into(), colour(teal))],
        // `Companion::wear` adds them.
        letters: Vec::new(),
        wide: Vec::new(),
        tall: false,
        slant: [0; 8],
    };
    Some(Art { look, figures, ink: colour(line[usize::from(ink)]) })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn made() -> (Vec<u8>, [u16; 64]) {
        let mut vram = vec![0; 0x10000];
        // Made-up figures: white tiles, each with a dark pair of dots in a row or column of its own.
        for n in 0..12 {
            let at = (usize::from(FIGURES) + n) * 32;
            vram[at..at + 32].fill(0x22);
            vram[at + n * 2] = 0x11;
        }
        // Grey, two of white, teal, black, and then the ground.
        vram[usize::from(EDGE) * 32..][..4].copy_from_slice(&[0x12, 0x23, 0x54, 0x44]);
        let mut cram = [0; 64];
        cram[48..54].copy_from_slice(&[0, 0x222, 0xeee, 0x684, 0x0ea, 0]);
        (vram, cram)
    }

    #[test]
    fn the_figures_and_the_frame_come_from_the_video_chip() {
        let (vram, cram) = made();
        let art = read(&vram, &cram).unwrap();
        assert_eq!((art.figures[0][0], art.figures[1][0]), (0xc0, 0x0c));
        assert_eq!(art.look.frame[12 * 24..][..6], [1, 2, 2, 3, 5, 0]);
        assert!(art.look.letters.is_empty());
    }

    #[test]
    fn a_part_that_is_missing_or_faded_gives_no_look() {
        let (vram, cram) = made();
        let mut third = vram.clone();
        third[usize::from(FIGURES) * 32 + 31] = 0x23;
        assert!(read(&third, &cram).is_none());
        let mut faded = cram;
        faded[50] = 0x888;
        assert!(read(&vram, &faded).is_none());
        let mut bare = vram.clone();
        bare[usize::from(EDGE) * 32..][..4].fill(0);
        assert!(read(&bare, &cram).is_none());
    }

    #[test]
    fn letters_that_come_later_reach_the_look_that_is_worn() {
        let (vram, cram) = made();
        let mut pages = crate::Companion::default();
        pages.wear(None);
        assert!(pages.2.is_none());
        pages.wear(read(&vram, &cram));
        assert!(pages.2.as_ref().unwrap().look.letters.is_empty());
        pages.3.whole = Some(vec![('A', [1; 16]), ('a', [2; 16])]);
        // The date box is out of the picture now.
        pages.0.changed = false;
        pages.wear(None);
        assert!(pages.0.changed);
        assert_eq!(pages.2.as_ref().unwrap().look.letters, [('A', [1; 16]), ('a', [2; 16])]);
        // The next reading brings them too, and nothing is new.
        pages.0.changed = false;
        pages.wear(read(&vram, &cram));
        assert!(!pages.0.changed);
    }
}
