// SPDX-License-Identifier: GPL-3.0-only
//! The letters and colours of the game's top window, read from the video chip while a fight shows it: white labels and yellow
//! figures, both with a dark shadow. The pages' black ground is the app's choice.

use mdpages::gamestyle::{self, Source, StyleFacts};
use mdpages::ui::Look;

/// The figures start at tile $190 and the capitals at tile $1A1, so a tile is $160 more than its ASCII number.
const FONT: usize = 0x160;
/// The palette line of the window.
const LINE: usize = 3;
/// Places in that line. The figures and the alphabet are drawn in the yellow, the names in the white.
const WHITE: u8 = 5;
const YELLOW: u8 = 15;

const FACTS: StyleFacts = StyleFacts {
    text: WHITE,
    back: 0,
    edges: &[YELLOW, 2, 3],
    shadows: &[4],
    // No window: the frame is cleared below.
    frame: Some([0; 9]),
    frame_line: Some(LINE),
    accents: &[("figure", LINE, YELLOW as usize)],
    capitals: true,
    accept: |look| look.text == [238, 238, 238, 255] && look.accents[0].1 == [238, 238, 0, 255],
    ..StyleFacts::new(FONT, b'Z' as usize, |code| {
        let c = code as u8 as char;
        (c.is_ascii_digit() || c.is_ascii_uppercase()).then_some(c)
    })
};

/// None unless every figure and capital is whole, has only the colours above, and the line has the game's white and yellow.
pub fn live(vdp: &Source) -> Option<Look> {
    let mut look = gamestyle::read_from(&FACTS, vdp).filter(|l| (FACTS.accept)(l))?;
    look.frame.fill(0);
    look.back = [0, 0, 0, 255];
    Some(look)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_look_is_taken_only_when_whole_and_in_its_colours() {
        let mut vram = vec![0; 0x10000];
        for code in (b'0'..=b'9').chain(b'A'..=b'Z') {
            vram[(FONT + usize::from(code)) * 32] = 0xf4;
        }
        let mut cram = [0; 64];
        (cram[48 + 5], cram[48 + 15]) = (0x0eee, 0x00ee);
        let at = |vram: &[u8], cram: &[u16; 64]| live(&Source { vram, cram, reg: &[0; 24] });
        assert!(at(&vram, &cram).is_some());
        let a = (FONT + usize::from(b'A')) * 32;
        // A letter missing, then one with a colour that is not the writing's.
        for byte in [0, 0xf9] {
            let mut bad = vram.clone();
            bad[a] = byte;
            assert!(at(&bad, &cram).is_none());
        }
        cram[48 + 15] = 0x0088;
        assert!(at(&vram, &cram).is_none());
    }
}
