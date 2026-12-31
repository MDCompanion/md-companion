// SPDX-License-Identifier: GPL-3.0-only
//! The game's own letters for the pages, from its disc: 8 by 16 dots, a bit each, 16 bytes a letter in the order of ASCII, as
//! $FF2490 looks them up for its windows. The windows' frame and colours are read from the console while one stands in its video
//! memory; until then the letters are white on black.

use mdengine::vdp::Vdp;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::Look;
use shared::pages::Sectors;

/// Where they lie in S128.BIN, the space first: two sectors of the disc, and the place in them.
const SECTOR: i32 = 0x64c;
const SPACE_AT: usize = 0x300;
const ROWS: usize = 16;

/// Where the look is laid out for the shared reader, in tiles of a video memory of its own: at each character's code.
const LETTERS: usize = 0x200;
const LOWER: usize = 0x80;
const TEXT: u8 = 1;
const BACK: u8 = 2;

const FACTS: StyleFacts = StyleFacts {
    lower_tile: Some(LOWER),
    text: TEXT,
    back: BACK,
    // No window: nine clear tiles.
    frame: Some([0; 9]),
    frame_line: Some(0),
    stand_ins: &[('’', '\'')],
    ..StyleFacts::new(LETTERS, b'z' as usize, letter)
};

fn letter(code: usize) -> Option<char> {
    let c = char::from(code as u8);
    (c.is_ascii_alphanumeric() || "!\"#%&'()*+,-./:?".contains(c)).then_some(c)
}

pub fn from_disc(disc: &Sectors) -> Option<Look> {
    let data = disc(SECTOR, 2)?;
    let letters = data.get(SPACE_AT..)?;
    let mut tiles = vec![0; 0x1_0000];
    for code in b' '..=b'z' {
        let rows = letters.get(usize::from(code - b' ') * ROWS..)?.get(..ROWS)?;
        if code == b' ' && rows != [0; ROWS] {
            return None;
        }
        for (half, eight) in rows.chunks_exact(8).enumerate() {
            let at = (LETTERS + usize::from(code) + half * LOWER) * 32;
            for (i, two) in tiles[at..at + 32].iter_mut().enumerate() {
                let ink = |x: usize| if eight[i / 4] >> (7 - x) & 1 == 1 { TEXT } else { BACK };
                *two = ink(i % 4 * 2) << 4 | ink(i % 4 * 2 + 1);
            }
        }
    }
    let mut colours = [0; 64];
    colours[usize::from(TEXT)] = 0xeee;
    let mut look = read_from(&FACTS, &Source { vram: &tiles, cram: &colours, reg: &[0; 24] })?;
    // The pages' rules name these two: white and black until a window has been read.
    look.accents = vec![("bronze".into(), look.text), ("red".into(), look.back)];
    Some(look)
}

/// The game's field window on the US disc: nine tiles side by side in video memory, row by row.
/// No letters are read here.
const FRAME: u16 = 1776;
const WINDOW: StyleFacts = StyleFacts {
    text: 7,
    back: 15,
    frame: Some([FRAME, FRAME + 1, FRAME + 2, FRAME + 3, FRAME + 4, FRAME + 5, FRAME + 6, FRAME + 7, FRAME + 8]),
    frame_line: Some(2),
    accents: &[("yellow", 2, 6), ("bronze", 2, 9), ("red", 2, 13)],
    ..StyleFacts::new(0, 0, letter)
};

/// Puts the frame and colours of the window on the disc's letters; all of them or none. True when something changed.
pub fn from_window(look: &mut Look, vdp: &Vdp) -> bool {
    dress(look, &vdp.vram[..], &vdp.cram, &vdp.reg[..])
}

fn dress(look: &mut Look, vram: &[u8], cram: &[u16; 64], reg: &[u8]) -> bool {
    // The window's colours on palette line 2, as they stand with a window open: not while the picture fades.
    if [6, 7, 9, 13, 15].map(|n| cram[32 + n]) != [0x4cc, 0xccc, 0x488, 0x004, 0x000] {
        return false;
    }
    let Some(w) = read_from(&WINDOW, &Source { vram, cram, reg }) else { return false };
    // Another scene has other tiles there. Every tile round the middle has the yellow or the bronze of the double frame, and the
    // middle is plain.
    let part = |n: usize| (0..64).map(move |i| (n / 3 * 8 + i / 8) * 24 + n % 3 * 8 + i % 8);
    let round = (0..9).filter(|&n| n != 4).all(|n| part(n).any(|at| matches!(w.frame[at], 6 | 9)));
    if !round || ![6, 9].iter().all(|c| w.frame.contains(c)) || !part(4).all(|at| w.frame[at] == w.frame[8 * 24 + 8]) {
        return false;
    }
    let new = Look { text: w.text, back: w.back, palette: w.palette, frame: w.frame, accents: w.accents, ..look.clone() };
    let changed = new != *look;
    *look = new;
    changed
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every letter but the space with a dot at the top left of its upper half and one at the top right of its lower half.
    fn letters_disc() -> Vec<u8> {
        let mut data = vec![0; 4096];
        for at in (SPACE_AT + ROWS..SPACE_AT + 0x5b * ROWS).step_by(ROWS) {
            (data[at], data[at + 8]) = (0x80, 1);
        }
        data
    }

    #[test]
    fn letters_come_from_their_places() {
        assert!(from_disc(&|_, _| None).is_none());
        let data = letters_disc();
        let look = from_disc(&|first, count| (first == SECTOR && count == 2).then(|| data.clone())).unwrap();
        let a = look.letters.iter().find(|l| l.0 == 'a').unwrap().1;
        assert_eq!((look.tall, a[0], a[1], a[8]), (true, 0x80, 0, 1));
    }

    #[test]
    fn a_window_gives_its_frame_and_colours() {
        let mut look = from_disc(&|_, _| Some(letters_disc())).unwrap();
        assert_eq!(look.accents[0].1, look.text);
        let mut vram = vec![0; 0x1_0000];
        // Every tile round a black middle in yellow and bronze.
        vram[usize::from(FRAME) * 32..][..9 * 32].fill(0x69);
        vram[usize::from(FRAME + 4) * 32..][..32].fill(0xff);
        let (reg, mut cram) = ([0; 24], [0; 64]);
        let plain = look.clone();
        assert!(!dress(&mut look, &vram, &cram, &reg) && look == plain);
        for (n, word) in [(6, 0x4cc), (7, 0xccc), (9, 0x488), (13, 0x004)] {
            cram[32 + n] = word;
        }
        assert!(!dress(&mut look, &[0; 0x1_0000], &cram, &reg) && look == plain);
        assert!(dress(&mut look, &vram, &cram, &reg));
        assert!(look.frame != plain.frame && look.letters == plain.letters);
        assert!(!dress(&mut look, &vram, &cram, &reg));
    }
}
