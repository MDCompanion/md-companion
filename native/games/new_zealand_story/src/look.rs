// SPDX-License-Identifier: GPL-3.0-only
//! The letters of the title screen: a tile a letter, its number the character's code, white with a dark shadow. They are
//! read from a console that shows the title; the dots are never stored. The border is the brick wall round a maze, read
//! from the player's console in a round.

use mdengine::vdp::Vdp;
use mdpages::console::{colour, tile};
use mdpages::gamestyle::{read, StyleFacts};
use mdpages::ui::{contrast, Colour, Look};

/// Plane A at $C000, 128 cells wide: "TAITO" stands on row 21 from column 6.
const LANDMARK: usize = 0xc000 + 2 * (21 * 128 + 6);
const WHITE: u16 = 0x0eee;

// $28 and $29 hold the brackets the other way round, so they are left to the app.
fn character(code: usize) -> Option<char> {
    match code as u8 {
        0x28 | 0x29 => None,
        0x40 => Some('©'),
        c @ (b'!'..=b'?' | b'A'..=b'Z') => Some(c as char),
        _ => None,
    }
}

const FACTS: StyleFacts = StyleFacts {
    text: 15,
    back: 0,
    shadows: &[3],
    capitals: true,
    frame: Some([0; 9]),
    frame_line: Some(0),
    ..StyleFacts::new(0, b'Z' as usize, character)
};

pub fn title(v: &Vdp) -> Option<Look> {
    // A fade has not yet reached the letters' white.
    if v.reg[1] & 0x40 == 0 || v.cram[15] != WHITE {
        return None;
    }
    // Other screens use these tiles for art.
    let cell = |i: usize| u16::from_be_bytes([v.vram[LANDMARK + 2 * i], v.vram[LANDMARK + 2 * i + 1]]);
    if !b"TAITO".iter().enumerate().all(|(i, &c)| cell(i) == u16::from(c)) {
        return None;
    }
    let mut look = read(&FACTS, v)?;
    // The game has no window round its words.
    look.frame.fill(0);
    let whole = look.letters.iter().all(|(_, rows)| rows.iter().any(|&row| row != 0));
    (whole && contrast(look.text, look.back) >= 4.5).then_some(look)
}

/// The wall's tiles as a frame: the four inner corners and the four edges, each with its light line facing the page.
const WALL: [u16; 9] = [0x3cd, 0x3ca, 0x3cc, 0x3c4, 0, 0x3c0, 0x3c1, 0x3c2, 0x3c3];

/// The frame and the colours 4 to 8 it uses; its light line is colour 15, the letters' white.
pub type Wall = (Vec<u8>, [Colour; 5]);

pub fn wall(v: &Vdp) -> Option<Wall> {
    // The wall is in palette line 3; a fade has not yet reached its white.
    if v.reg[1] & 0x40 == 0 || v.reg[4] != 7 || v.cram[63] != WHITE {
        return None;
    }
    // The maze's left edge stands in the first two columns of plane B at $E000.
    let cell = |i: usize| u16::from_be_bytes([v.vram[0xe000 + 2 * i], v.vram[0xe001 + 2 * i]]);
    if (0..32).filter(|row| cell(row * 128) == 0x63c0 && cell(row * 128 + 1) == 0x63c4).count() < 24 {
        return None;
    }
    let mut frame = vec![0; 24 * 24];
    for (part, &number) in WALL.iter().enumerate().filter(|p| *p.1 != 0) {
        for (i, dot) in tile(&v.vram[..], number).into_iter().enumerate() {
            frame[(part / 3 * 8 + i / 8) * 24 + part % 3 * 8 + i % 8] = dot;
        }
    }
    // Brick, light line and clear only, the line where the wall has it on each of the four edges.
    let at = |x: usize, y: usize| frame[y * 24 + x];
    let lines = (8..16).all(|i| {
        [at(i, 6), at(i, 17), at(6, i), at(17, i)] == [15; 4] && [at(i, 7), at(i, 16), at(7, i), at(16, i)] == [0; 4]
    });
    let known = frame.iter().all(|&dot| matches!(dot, 0 | 4..=8 | 15));
    (lines && known).then(|| (frame, std::array::from_fn(|i| colour(v.cram[52 + i]))))
}

/// The wall of a look that has one.
pub fn wall_of(look: &Look) -> Option<Wall> {
    look.frame.iter().any(|&dot| dot != 0).then(|| (look.frame.clone(), std::array::from_fn(|i| look.palette[4 + i])))
}

pub fn walled(look: &Look, wall: Option<&Wall>) -> Look {
    let mut look = look.clone();
    if let Some((frame, bricks)) = wall {
        look.frame.clone_from(frame);
        // The letters use colours 0, 3 and 15, so the bricks' colours go into 4 to 8, where the tiles already point.
        look.palette[4..9].copy_from_slice(bricks);
    }
    look
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn made_up_title_gives_letters_and_other_screens_none() {
        let mut v = Box::new(Vdp::new(false));
        v.reg[1] = 0x40;
        v.cram[15] = WHITE;
        // One white dot and one shadow dot in every letter's tile.
        for code in 0x21..=0x5a {
            v.vram[code * 32] = 0xf3;
        }
        assert!(title(&v).is_none(), "no landmark");
        for (i, &c) in b"TAITO".iter().enumerate() {
            v.vram[LANDMARK + 2 * i + 1] = c;
        }
        let look = title(&v).expect("the title");
        let rows = |c: char| look.letters.iter().find(|l| l.0 == c).map(|l| l.1[0]);
        assert_eq!((rows('A'), rows('a'), rows('?'), rows('(')), (Some(0x80), Some(0x80), Some(0x80), None));
        v.cram[15] = 0x0888;
        assert!(title(&v).is_none(), "fading");
    }

    #[test]
    fn made_up_wall_gives_a_frame_and_other_art_none() {
        let mut v = Box::new(Vdp::new(false));
        (v.reg[1], v.reg[4], v.cram[63], v.cram[52]) = (0x40, 7, WHITE, 0x000e);
        // Brick all over, then each edge's light line and the clear dots beyond it.
        for number in WALL.into_iter().filter(|&n| n != 0) {
            v.vram[usize::from(number) * 32..][..32].fill(0x44);
        }
        for i in 0..4 {
            v.vram[0x3ca * 32 + 24 + i] = 0xff;
            v.vram[0x3ca * 32 + 28 + i] = 0;
            v.vram[0x3c2 * 32 + i] = 0;
            v.vram[0x3c2 * 32 + 4 + i] = 0xff;
        }
        for row in 0..8 {
            v.vram[0x3c4 * 32 + row * 4 + 3] = 0xf0;
            v.vram[0x3c0 * 32 + row * 4] = 0x0f;
        }
        assert!(wall(&v).is_none(), "no maze");
        for row in 0..32 {
            v.vram[0xe000 + row * 256..][..4].copy_from_slice(&[0x63, 0xc0, 0x63, 0xc4]);
        }
        let found = wall(&v).expect("the wall");
        assert_eq!((found.0[6 * 24 + 8], found.0[12 * 24 + 12], found.1[0]), (15, 0, colour(0x000e)));
        let plain = Look {
            text: [255; 4],
            back: [0, 0, 0, 255],
            palette: [[0; 4]; 16],
            frame: vec![0; 24 * 24],
            accents: Vec::new(),
            letters: Vec::new(),
            wide: Vec::new(),
            tall: false,
            slant: [0; 8],
        };
        assert!(wall_of(&plain).is_none());
        assert_eq!(wall_of(&walled(&plain, Some(&found))), Some(found));
        v.vram[0x3c4 * 32 + 3] = 0x44;
        assert!(wall(&v).is_none(), "no light line");
    }
}
