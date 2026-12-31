// SPDX-License-Identifier: GPL-3.0-only
//! The game's own letters, one tile each with the tile's number the character's code, and the double frame of its
//! status boxes. Both are unpacked into video memory before the title and stay there in play.

use mdengine::vdp::Vdp;
use mdpages::console::tile;
use mdpages::gamestyle::{read, StyleFacts};
use mdpages::ui::{contrast, Look};

/// The frame, row by row; `$064` is its blank middle.
const FRAME: [u16; 9] = [0x65, 0x66, 0x67, 0x68, 0x64, 0x69, 0x6a, 0x6b, 0x6c];
const SPACE: u16 = 0x20;

// $27 sits too low to be sure of as an apostrophe, and $3E is a ball, not a sign.
fn character(code: usize) -> Option<char> {
    match code {
        0x27 | 0x3e => None,
        0x40 => Some('©'),
        0x21..=0x5a => Some(code as u8 as char),
        _ => None,
    }
}

const FACTS: StyleFacts = StyleFacts {
    text: 7,
    back: 0,
    shadows: &[1],
    capitals: true,
    frame: Some(FRAME),
    frame_line: Some(0),
    accents: &[("mark", 0, 6)],
    ..StyleFacts::new(0, 0x5a, character)
};

/// Whether the tiles round the font are laid out as the game has them: two blanks, and a frame whose opposite parts are
/// each other's mirrors.
fn in_place(v: &Vdp) -> bool {
    const ACROSS: u16 = 0x800;
    const DOWN: u16 = 0x1000;
    let dots = |entry| tile(&v.vram, entry);
    let [top_left, top, top_right, left, middle, right, bottom_left, bottom, bottom_right] = FRAME;
    let mirrors = [
        (top_left, top_right | ACROSS),
        (top_left, bottom_left | DOWN),
        (top_left, bottom_right | ACROSS | DOWN),
        (top, bottom | DOWN),
        (left, right | ACROSS),
    ];
    [SPACE, middle].iter().all(|&n| dots(n) == [0; 64])
        && [top_left, top, left].iter().all(|&n| dots(n) != [0; 64])
        && mirrors.iter().all(|&(a, b)| dots(a) == dots(b))
}

/// None until the display is on with the letters' own colours (not in a fade) and the tiles are in place.
pub fn look(v: &Vdp) -> Option<Look> {
    if v.reg[1] & 0x40 == 0 || [v.cram[0], v.cram[1], v.cram[7]] != [0, 0, 0x0eee] || !in_place(v) {
        return None;
    }
    read(&FACTS, v).filter(|l| contrast(l.text, l.back) >= 4.5)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(v: &mut Vdp, n: u16, dot: impl Fn(usize, usize) -> u8) {
        for y in 0..8 {
            for x in 0..4 {
                v.vram[usize::from(n) * 32 + y * 4 + x] = dot(2 * x, y) << 4 | dot(2 * x + 1, y);
            }
        }
    }

    #[test]
    fn letters_and_frame_from_made_up_tiles() {
        let mut v = Box::new(Vdp::new(false));
        v.reg[1] = 0x40;
        v.cram[7] = 0x0eee;
        for n in 0x21..=0x5a {
            put(&mut v, n, |x, y| if x == y { 7 } else { 0 });
        }
        let corner = |x: usize, y: usize| u8::from(x == 1 || y == 2) * 5;
        put(&mut v, 0x65, corner);
        put(&mut v, 0x67, |x, y| corner(7 - x, y));
        put(&mut v, 0x6a, |x, y| corner(x, 7 - y));
        put(&mut v, 0x6c, |x, y| corner(7 - x, 7 - y));
        put(&mut v, 0x66, |_, y| u8::from(y == 2) * 6);
        put(&mut v, 0x6b, |_, y| u8::from(y == 5) * 6);
        put(&mut v, 0x68, |x, _| u8::from(x == 2) * 6);
        put(&mut v, 0x69, |x, _| u8::from(x == 5) * 6);

        let found = look(&v).expect("a look");
        let has = |c| found.letters.iter().any(|l| l.0 == c);
        assert!(has('A') && has('a') && has('0') && has('©'));
        assert!(!has('\'') && !has('>'));

        v.cram[7] = 0x0666;
        assert!(look(&v).is_none(), "faded");
        v.cram[7] = 0x0eee;
        put(&mut v, 0x69, |_, _| 6);
        assert!(look(&v).is_none(), "other art where the frame was");
    }
}
