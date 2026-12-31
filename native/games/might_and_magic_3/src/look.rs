// SPDX-License-Identifier: GPL-3.0-only
//! Where the game's font and window frame are in video memory, where they stay throughout play:
//! - letters from tile $575 on, after the blank $574: marks, the digits 1 to 9, capitals from $584, small letters from
//!   $5A4. The font has no zero; the game writes a capital O. Colour 1 with a shadow in colour 7 on the window's tan,
//!   colour 14 of the third palette line. White on that tan is too faint without the shadow, so the pages stand on the
//!   dark purple of the game's stone frame, colour 6 of the same line;
//! - the window: corners $0CD, $0D0, $0D5 and $0D7, edges $0CE, $0D1, $0D2 and $0D6, filled with the blank letter.

use mdpages::gamestyle::StyleFacts;
use mdpages::ui::Look;

/// The character of each tile, from the first tile on; a space stands for a tile without a character here.
const LETTERS: &str = "!'\",.-123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ()←→+ abcdefghijklmnopqrstuvwxyz/?=:;%";

pub const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 6,
    shadows: &[7, 14],
    fill: Some(14),
    frame: Some([0x0cd, 0x0ce, 0x0d0, 0x0d1, 0x574, 0x0d2, 0x0d5, 0x0d6, 0x0d7]),
    frame_line: Some(2),
    accents: &[("tan", 2, 14), ("lilac", 2, 4), ("green", 2, 8), ("red", 2, 9), ("gold", 2, 11), ("black", 2, 7)],
    still_lines: &[2],
    stand_ins: &[('0', 'O')],
    accept: stone,
    ..StyleFacts::new(0x574, 0x4f, |code| LETTERS.chars().nth(code - 1).filter(|c| *c != ' '))
};

/// True for the dark purple of the game's stone frame, false while the title or the ending has other colours there.
fn stone(look: &Look) -> bool {
    let [r, g, b, _] = look.back;
    b > r && r > g
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn letters_stand_at_their_codes() {
        let of = |code: usize| (FACTS.letter)(code);
        assert_eq!([of(0x01), of(0x07), of(0x0f), of(0x10), of(0x29)], [Some('!'), Some('1'), Some('9'), Some('A'), Some('Z')]);
        assert_eq!([of(0x2f), of(0x30), of(0x49), of(0x4f)], [None, Some('a'), Some('z'), Some('%')]);
    }
}
