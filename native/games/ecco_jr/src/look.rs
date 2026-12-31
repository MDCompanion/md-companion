// SPDX-License-Identifier: GPL-3.0-only
//! The game's look: the capitals of the words that say what a level asks, their blue and the dark blue of the sea. The
//! font stands in video memory on that screen only, so it is read there once and then kept.

use mdpages::gamestyle::{self, Source, StyleFacts};
use mdpages::ui::Look;

/// The tile of code 0, the space. Codes are those of ASCII less $20.
const FONT: usize = 0x780;
const LAST: usize = 58;
/// The palette line of the writing, and in it the letters' faces, their outline and the sea's dark blue.
const LINE: usize = 1;
const FACE: u8 = 8;
const OUTLINE: u8 = 12;
const SEA: u8 = 13;

const FACTS: StyleFacts = StyleFacts {
    text: FACE,
    back: SEA,
    // Clear and the outline.
    shadows: &[0, OUTLINE],
    // The game draws no window: nine times the space.
    frame: Some([FONT as u16; 9]),
    frame_line: Some(LINE),
    accents: &[("border", LINE, 9), ("deep", LINE, 14)],
    capitals: true,
    accept: |look| look.text == [68, 136, 238, 255] && look.back == [0, 0, 68, 255],
    ..StyleFacts::new(FONT, LAST, |code| match code {
        1 | 2 | 7..=26 | 31 | 33..=58 => char::from_u32(0x20 + code as u32),
        _ => None,
    })
};

/// The look from the video memory. None unless every letter and mark is there whole, in the writing's two colours, and
/// the palette line has its blue on the sea's.
pub fn live(vdp: &Source) -> Option<Look> {
    for code in (1..=LAST).filter(|&code| (FACTS.letter)(code).is_some()) {
        // The shared reader checks letters and digits only; the marks must be whole too.
        let tile = vdp.vram.get((FONT + code) * 32..)?.get(..32)?;
        let dots = || tile.iter().flat_map(|&two| [two >> 4, two & 15]);
        if !dots().all(|d| [0, FACE, OUTLINE].contains(&d)) || !dots().any(|d| d == FACE) {
            return None;
        }
    }
    let mut look = gamestyle::read_from(&FACTS, vdp).filter(|l| (FACTS.accept)(l))?;
    // There is no window, whatever the space's tile holds.
    look.frame.fill(0);
    Some(look)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_look_comes_only_from_the_whole_writing() {
        let mut vram = vec![0; 0x10000];
        for code in (1..=LAST).filter(|&code| (FACTS.letter)(code).is_some()) {
            vram[(FONT + code) * 32] = 0x8c;
        }
        let mut cram = [0; 64];
        (cram[16 + 8], cram[16 + 13]) = (0x0e84, 0x0400);
        let at = |vram: &[u8], cram: &[u16; 64]| live(&Source { vram, cram, reg: &[0; 24] });
        let look = at(&vram, &cram).unwrap();
        assert_eq!(look.letters.iter().find(|l| l.0 == 'a').unwrap().1[..1], [0x80]);
        for code in [b'A', b'!'] {
            let mut cut = vram.clone();
            cut[(FONT + usize::from(code - b' ')) * 32] = 0;
            assert!(at(&cut, &cram).is_none());
        }
        let mut faded = cram;
        faded[16 + 8] = 0x0642;
        assert!(at(&vram, &faded).is_none());
    }
}
