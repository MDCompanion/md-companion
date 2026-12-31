// SPDX-License-Identifier: GPL-3.0-only
//! The game's look: the capitals of the menu before a game, in their bright green on black. They stand in video memory
//! on that menu only, so they are read there once and then kept. They have no figures.

use mdpages::gamestyle::{self, Source, StyleFacts};
use mdpages::ui::Look;

/// The tile before the letter A.
const FONT: usize = 639;
/// The capitals, then the full stop, the exclamation mark and the apostrophe.
const LAST: usize = 29;
/// The palette line of the chosen row, and in it the letters' green, the same green again (a few dots, as in the
/// apostrophe) and the black of their holes.
const LINE: usize = 2;
const FACE: u8 = 4;
const ALSO_FACE: [u8; 1] = [6];
const HOLES: [u8; 2] = [5, 8];

const FACTS: StyleFacts = StyleFacts {
    text: FACE,
    back: 0,
    edges: &ALSO_FACE,
    shadows: &HOLES,
    // The menu draws no window.
    frame: Some([(FONT + LAST) as u16; 9]),
    frame_line: Some(LINE),
    capitals: true,
    accept: |look| look.text == [0, 238, 0, 255] && look.back == [0, 0, 0, 255],
    ..StyleFacts::new(FONT, LAST, |code| match code {
        1..=26 => char::from_u32(0x40 + code as u32),
        27 => Some('.'),
        28 => Some('!'),
        29 => Some('\''),
        _ => None,
    })
};

/// The look from the video memory. None unless every letter and mark is there, in the letters' colours alone, and the
/// palette line has its full green.
pub fn live(vdp: &Source) -> Option<Look> {
    for code in 1..=LAST {
        // The shared reader checks letters only; the marks must be whole too.
        let tile = vdp.vram.get((FONT + code) * 32..)?.get(..32)?;
        let dots = || tile.iter().flat_map(|&two| [two >> 4, two & 15]);
        if !dots().all(|d| d == 0 || d == FACE || ALSO_FACE.contains(&d) || HOLES.contains(&d)) || !dots().any(|d| d == FACE) {
            return None;
        }
    }
    let mut look = gamestyle::read_from(&FACTS, vdp).filter(|l| (FACTS.accept)(l))?;
    // There is no window, whatever that tile holds.
    look.frame.fill(0);
    Some(look)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_look_comes_only_from_the_whole_capitals() {
        let mut vram = vec![0; 0x10000];
        // The tile before the letter A belongs to the picture.
        vram[FONT * 32..][..32].fill(0x19);
        for code in 1..=LAST {
            // Letters with holes in the two blacks.
            vram[(FONT + code) * 32..][..4].copy_from_slice(&[0x45, 0x80, 0x84, 0x48]);
        }
        // The apostrophe has a few dots in the second green.
        vram[(FONT + LAST) * 32 + 4] = 0x60;
        let mut cram = [0; 64];
        for index in [FACE, ALSO_FACE[0]] {
            cram[LINE * 16 + usize::from(index)] = 0x00e0;
        }
        let at = |vram: &[u8], cram: &[u16; 64]| live(&Source { vram, cram, reg: &[0; 24] });
        let look = at(&vram, &cram).unwrap();
        assert!(!look.letters.iter().any(|l| l.0.is_ascii_digit()));
        let rows = |letter| look.letters.iter().find(|l| l.0 == letter).unwrap().1;
        assert_eq!((rows('a')[..2].to_vec(), rows('\'')[1]), (vec![0x86, 0], 0x80));
        for code in [1, 27] {
            let mut cut = vram.clone();
            cut[(FONT + code) * 32..][..32].fill(0);
            assert!(at(&cut, &cram).is_none());
        }
        let mut dim = cram;
        dim[LINE * 16 + usize::from(FACE)] = 0x0060;
        assert!(at(&vram, &dim).is_none());
    }
}
