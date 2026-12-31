// SPDX-License-Identifier: GPL-3.0-only
//! The capitals and figures that lie in the video memory in flight, with the colours of the score and ship display. All or
//! nothing. The pages' black ground is the app's choice.

use mdpages::console::tile;
use mdpages::gamestyle::{self, Source, StyleFacts};
use mdpages::ui::Look;

/// The figures start at tile 35, the capitals at tile 45 and ! is tile 71: codes 1 to 37 from tile 34.
const FONT: usize = 34;
const GLYPHS: usize = 37;
const FIRST_CAPITAL: usize = 11;
/// The palette line of the display, its white, and the colours the pages take from it: place and console word.
const LINE: usize = 3;
const WHITE: (usize, u16) = (1, 0x0eee);
const ACCENTS: [(&str, usize, u16); 4] = [("green", 2, 0x08a8), ("cream", 3, 0x0cee), ("red", 4, 0x044c), ("blue", 6, 0x0eea)];

const FACTS: StyleFacts = StyleFacts {
    back: 0,
    // No window: the frame is cleared below.
    frame: Some([0; 9]),
    frame_line: Some(LINE),
    accents: &[("green", LINE, 2), ("cream", LINE, 3), ("red", LINE, 4), ("blue", LINE, 6)],
    capitals: true,
    ..StyleFacts::new(FONT, GLYPHS, |code| match code {
        1..=10 => char::from_u32('0' as u32 + code as u32 - 1),
        11..=36 => char::from_u32('A' as u32 + code as u32 - 11),
        37 => Some('!'),
        _ => None,
    })
};

/// None unless the display has its colours and every glyph is whole: drawn in one colour, the same for all, on a clear
/// ground, and no two capitals alike.
pub fn live(vdp: &Source) -> Option<Look> {
    let mut own = ACCENTS.iter().map(|&(_, at, word)| (at, word)).chain([WHITE]);
    if own.any(|(at, word)| vdp.cram[LINE * 16 + at] != word) {
        return None;
    }
    let glyphs = vdp.vram.get((FONT + 1) * 32..(FONT + 1 + GLYPHS) * 32)?;
    let ink = glyphs.iter().flat_map(|&two| [two >> 4, two & 15]).find(|&dot| dot != 0)?;
    let dots: Vec<[u8; 64]> = (1..=GLYPHS).map(|code| tile(vdp.vram, (FONT + code) as u16)).collect();
    let whole = |glyph: &[u8; 64]| {
        glyph.iter().all(|&dot| dot == 0 || dot == ink) && glyph.contains(&ink) && glyph.contains(&0)
    };
    let capitals = &dots[FIRST_CAPITAL - 1..FIRST_CAPITAL + 25];
    if !dots.iter().all(whole) || (1..capitals.len()).any(|n| capitals[..n].contains(&capitals[n])) {
        return None;
    }
    let mut look = gamestyle::read_from(&StyleFacts { text: ink, ..FACTS }, vdp)?;
    // The letters are written in the display's white, whatever their place in the tiles.
    look.text = [238, 238, 238, 255];
    look.back = [0, 0, 0, 255];
    look.palette = [[0; 4]; 16];
    look.palette[usize::from(ink)] = look.text;
    look.frame.fill(0);
    Some(look)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_look_is_taken_only_when_whole_and_in_its_colours() {
        let mut vram = vec![0; 0x10000];
        // Every glyph its own pattern in colour 3.
        for code in 1..=GLYPHS {
            let at = (FONT + code) * 32;
            vram[at] = 0x30;
            for bit in 0..6 {
                vram[at + 4 + bit] = if code >> bit & 1 == 1 { 0x33 } else { 0 };
            }
        }
        let mut cram = [0; 64];
        for (_, at, word) in ACCENTS {
            cram[LINE * 16 + at] = word;
        }
        cram[LINE * 16 + WHITE.0] = WHITE.1;
        let at = |vram: &[u8], cram: &[u16; 64]| live(&Source { vram, cram, reg: &[0; 24] });
        let look = at(&vram, &cram).unwrap();
        assert_eq!(look.text, [238, 238, 238, 255]);
        assert!(['0', '9', 'A', 'z', '!'].iter().all(|c| look.letters.iter().any(|l| l.0 == *c)));
        // A letter missing, one with a second colour, and one that is another's copy.
        let a = (FONT + FIRST_CAPITAL) * 32;
        let mut bad = vram.clone();
        bad[a..a + 32].fill(0);
        assert!(at(&bad, &cram).is_none());
        let mut bad = vram.clone();
        bad[a + 1] = 0x50;
        assert!(at(&bad, &cram).is_none());
        let mut bad = vram.clone();
        bad.copy_within(a + 32..a + 64, a);
        assert!(at(&bad, &cram).is_none());
        cram[LINE * 16 + 2] = 0x0444;
        assert!(at(&vram, &cram).is_none());
    }
}
