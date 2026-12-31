// SPDX-License-Identifier: GPL-3.0-only
//! The stone letters of the stage cards. The game unpacks them into video memory, so they are read from the running
//! console while a card says that the player is to get ready. The figures of the score lie as tiles in the cartridge.

use mdengine::renderer::{word, PLANE_CELLS};
use mdengine::vdp::Vdp;
use mdpages::console::{colour, tile};
use mdpages::ui::{contrast, Look};

/// The first tile of `A`. Each letter has four, stored down its columns, and the alphabet follows in order.
const FIRST: usize = 0x794;
/// Where `0` of the score's figures lies in the cartridge. Stored like a letter, and `1` to `9` follow.
const FIGURES: usize = 0x0f8a00;
/// The words of the card stand in palette line one, above the sprites.
const ENTRY: u16 = 0xa000;
/// Where the words stand in plane A, in cells.
const ROW: usize = 21;
const WORDS: [(usize, &str); 2] = [(10, "GET"), (18, "READY")];
/// The brightest colour of the letters' face.
const TEXT: usize = 16 + 4;

pub(crate) const STYLE: &str = "
.look .cr2 { color: var(--gs-text); background: var(--gs-back); }
.look .cr2 button { font-weight: normal; color: var(--gs-text); background: var(--gs-back); border-color: var(--gs-text); border-radius: 0; }
";

fn card_shows(v: &Vdp) -> bool {
    if v.reg[1] & 0x40 == 0 {
        return false;
    }
    let plane = usize::from(v.reg[2] & 0x38) << 10;
    let wide = PLANE_CELLS[usize::from(v.reg[16] & 3)] as usize;
    let cell = |x: usize, y: usize| word(v, (plane + 2 * (y * wide + x)) as i32);
    WORDS.iter().all(|&(from, text)| {
        text.bytes().enumerate().all(|(n, letter)| {
            let first = ENTRY | (FIRST + 4 * usize::from(letter - b'A')) as u16;
            (0..4).all(|part| cell(from + 2 * n + part / 2, ROW + part % 2) == i32::from(first) + part as i32)
        })
    })
}

/// The face and its lights; the two darkest shades are the outline. None for anything that is not such a letter.
fn glyph(vram: &[u8], first: usize) -> Option<[u16; 16]> {
    let mut rows = [0u16; 16];
    for part in 0..4 {
        for (i, pixel) in tile(vram, (first + part) as u16).into_iter().enumerate() {
            match pixel {
                4..=6 => rows[part % 2 * 8 + i / 8] |= 0x8000 >> (part / 2 * 8 + i % 8),
                0 | 7 | 8 => (),
                _ => return None,
            }
        }
    }
    (rows != [0; 16]).then_some(rows)
}

/// All ten figures, or none: each must have dots and differ from the others.
fn figures(rom: &[u8]) -> Option<Vec<[u16; 16]>> {
    let mut all = Vec::new();
    for n in 0..10 {
        let rows = glyph(rom.get(FIGURES + 128 * n..FIGURES + 128 * (n + 1))?, 0)?;
        if all.contains(&rows) {
            return None;
        }
        all.push(rows);
    }
    Some(all)
}

/// The look while the card is up; none at any other time, and none when the colours are too faint to read.
/// `rom` is the known cartridge; the caller checks that.
pub fn card(v: &Vdp, rom: &[u8]) -> Option<Look> {
    if !card_shows(v) {
        return None;
    }
    let text = colour(v.cram[TEXT]);
    let back = colour(v.cram[usize::from(v.reg[7] & 63)]);
    if contrast(text, back) < 4.5 {
        return None;
    }
    // The card has no figures and no signs: the app's letters stand in for signs.
    let mut wide = vec![(' ', [0; 16], 16)];
    for (n, letter) in ('A'..='Z').enumerate() {
        let rows = glyph(&v.vram, FIRST + 4 * n)?;
        wide.push((letter, rows, 16));
        wide.push((letter.to_ascii_lowercase(), rows, 16));
    }
    for (figure, rows) in ('0'..='9').zip(figures(rom).into_iter().flatten()) {
        wide.push((figure, rows, 16));
    }
    Some(Look {
        text,
        back,
        palette: [[0; 4]; 16],
        frame: vec![0; 24 * 24],
        accents: Vec::new(),
        letters: Vec::new(),
        wide,
        tall: true,
        slant: [0; 8],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(v: &mut Vdp, at: usize, word: u16) {
        v.vram[at..at + 2].copy_from_slice(&word.to_be_bytes());
    }

    fn console() -> Vdp {
        let mut v = Vdp::new(false);
        v.reg[1] = 0x40;
        v.reg[2] = 0x30;
        v.reg[7] = 0;
        v.reg[16] = 1;
        v.cram[0] = 0;
        v.cram[TEXT] = 0x0eee;
        // One dot of the face at the top left of each letter, and one of the outline beside it.
        for n in 0..26 {
            v.vram[(FIRST + 4 * n) * 32] = 0x48;
        }
        for (from, text) in WORDS {
            for (n, letter) in text.bytes().enumerate() {
                let first = ENTRY | (FIRST + 4 * usize::from(letter - b'A')) as u16;
                for part in 0..4 {
                    let at = 0xc000 + 2 * ((ROW + part % 2) * 64 + from + 2 * n + part / 2);
                    put(&mut v, at, first + part as u16);
                }
            }
        }
        v
    }

    #[test]
    fn the_letters_are_read_while_the_card_is_up() {
        let mut v = console();
        let look = card(&v, &[]).unwrap();
        assert_eq!(look.wide.len(), 1 + 2 * 26);
        assert_eq!(look.wide[1].1[0], 0x8000);
        assert_eq!(look.text, colour(0x0eee));
        // Faded out, then a colour that no letter has, then another picture.
        v.cram[TEXT] = 0x0222;
        assert!(card(&v, &[]).is_none());
        v = console();
        v.vram[FIRST * 32] = 0x41;
        assert!(card(&v, &[]).is_none());
        v = console();
        put(&mut v, 0xc000 + 2 * (ROW * 64 + 10), 0);
        assert!(card(&v, &[]).is_none());
    }

    #[test]
    fn the_figures_come_from_the_cartridge_all_or_none() {
        let v = console();
        let mut rom = vec![0u8; FIGURES + 1280];
        // A dot of the face in another place for each figure.
        for n in 0..10 {
            rom[FIGURES + 128 * n + n] = 0x40;
        }
        let look = card(&v, &rom).unwrap();
        assert_eq!(look.wide.len(), 1 + 2 * 26 + 10);
        assert_eq!((look.wide[53].0, look.wide[62].0), ('0', '9'));
        // Two alike: no figures, the letters stay.
        rom[FIGURES + 128] = 0x40;
        rom[FIGURES + 129] = 0;
        assert_eq!(card(&v, &rom).unwrap().wide.len(), 53);
    }
}
