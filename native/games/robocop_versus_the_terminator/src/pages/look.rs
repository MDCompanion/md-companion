// SPDX-License-Identifier: GPL-3.0-only
//! The letters of the game's mission text, read from the American cartridge: one tile a character, stored as it is shown,
//! the tile of a character being its code less `$20`. Capitals, figures and signs; no window frame. Their colours are
//! taken from the console while the game's text is on a plane.

use crate::memory::known_code;
use mdpages::console::colour;
use mdpages::gamestyle::{self, Source, StyleFacts};
use mdpages::ui::{contrast, Colour, Look};
use mdpages::{Console, Kept};

/// The tile of the space.
const FONT: usize = 0x10299c;
/// Stands for a colour not yet read: the chip has no white this bright.
const UNREAD: Colour = [255; 4];
/// So many letters side by side are text.
const RUN: usize = 4;

/// The character of a code. Two slots hold the sign of the code before them; a few hold pictures and are left out.
fn letter(code: usize) -> Option<char> {
    match code {
        2 => Some('!'),
        3 => Some('"'),
        4 | 5 | 7..=31 | 33..=58 => Some(char::from(code as u8 + 32)),
        _ => None,
    }
}

/// None unless every character's tile holds a shape in colours 0 and 1 and the code is the known one. White on black
/// until the game has shown its text.
pub fn read(rom: &[u8]) -> Option<Look> {
    if rom.len() != 0x200000 || rom.get(0x180..0x18a)? != b"GM T-70166" || !known_code(rom) {
        return None;
    }
    let tiles = rom.get(FONT..FONT + 59 * 32)?;
    let shape = |tile: &[u8]| tile.iter().any(|&two| two != 0) && tile.iter().all(|&two| two & 0xee == 0);
    if !tiles.chunks(32).enumerate().all(|(code, tile)| letter(code).is_none() || shape(tile)) {
        return None;
    }
    let facts = StyleFacts {
        text: 1,
        back: 0,
        capitals: true,
        frame: Some([0; 9]),
        frame_line: Some(0),
        ..StyleFacts::new(0, 58, letter)
    };
    let mut vram = vec![0; 0x10000];
    vram[..tiles.len()].copy_from_slice(tiles);
    let mut cram = [0; 64];
    cram[1] = 0x0eee;
    let mut look = gamestyle::read_from(&facts, &Source { vram: &vram, cram: &cram, reg: &[0; 24] })?;
    (look.text, look.palette[1]) = (UNREAD, UNREAD);
    look.accents = vec![("title".to_string(), UNREAD)];
    Some(look)
}

/// The colours of the last time, unless the game had not shown its text then.
pub fn recall(look: &mut Look, kept: &Kept) {
    let Some(last) = kept.get("look").and_then(Look::read) else { return };
    if last.text == UNREAD || contrast(last.text, last.back) < 4.5 {
        return;
    }
    (look.text, look.back, look.palette) = (last.text, last.back, last.palette);
    for (name, held) in &mut look.accents {
        if let Some((_, c)) = last.accents.iter().find(|a| a.0 == *name) {
            *held = *c;
        }
    }
}

/// Takes the green of the orders (palette line 1) and the white of the title (line 3), each colour 1, while the game's
/// text is on a plane.
pub fn ink(c: &Console, look: &mut Look) {
    if c.vdp.reg[1] & 0x40 != 0 {
        take(&c.vdp.vram[..], &c.vdp.reg[..], &c.vdp.cram, c.rom, look);
    }
}

/// Text is a run of letters' cells of one palette line on plane A or B, each tile as the cartridge has it. The clearest
/// reading is kept: a fade gives a weaker one.
fn take(vram: &[u8], reg: &[u8], cram: &[u16; 64], rom: &[u8], look: &mut Look) {
    let side = |bits: u8| [32, 64, 32, 128][usize::from(bits & 3)];
    let (wide, high): (usize, usize) = (side(reg[16]), side(reg[16] >> 4));
    let mut shown = [false; 4];
    for base in [usize::from(reg[2] & 0x38) << 10, usize::from(reg[4] & 7) << 13] {
        for y in 0..high {
            let (mut run, mut last) = (0, 0);
            for x in 0..wide {
                let at = (base + 2 * (y * wide + x)) & 0xfffe;
                let entry = u16::from_be_bytes([vram[at], vram[at + 1]]);
                let (tile, line) = (usize::from(entry & 0x7ff), usize::from(entry >> 13 & 3));
                let letter = (0x21..=0x3a).contains(&tile)
                    && entry & 0x1800 == 0
                    && rom.get(FONT + tile * 32..).and_then(|r| r.get(..32)) == vram.get(tile * 32..tile * 32 + 32);
                run = match letter {
                    true if line == last => run + 1,
                    true => 1,
                    false => 0,
                };
                last = line;
                shown[line] |= run >= RUN;
            }
        }
    }
    let back = look.back;
    let clearer = |line: usize, held: Colour| {
        let new = colour(cram[line * 16 + 1]);
        let ratio = contrast(new, back);
        (shown[line] && ratio >= 4.5 && (held == UNREAD || ratio > contrast(held, back))).then_some(new)
    };
    if let Some(green) = clearer(1, look.text) {
        (look.text, look.palette[1]) = (green, green);
    }
    if let Some(title) = look.accents.first_mut() {
        if let Some(white) = clearer(3, title.1) {
            title.1 = white;
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    /// A made-up cartridge: the known code's words and a bar in the tile of every character.
    fn made_up() -> Vec<u8> {
        let mut rom = vec![0; 0x200000];
        rom[0x180..0x18a].copy_from_slice(b"GM T-70166");
        for (at, words) in [
            (0x17f814, [0x4240u16, 0x4a39, 0x00ff, 0xf09d]),
            (0x17d68c, [0x1039, 0x00ff, 0xf08f, 0]),
            (0x17fa00, [0x1a39, 0x00ff, 0xf1ac, 0]),
            (0x1882ba, [0x4a39, 0x00ff, 0xf1a9, 0]),
        ] {
            for (i, word) in words.into_iter().enumerate().filter(|w| w.1 != 0) {
                rom[at + 2 * i..][..2].copy_from_slice(&word.to_be_bytes());
            }
        }
        for code in 1..59 {
            rom[FONT + code * 32 + 4] = 0x11;
        }
        rom
    }

    #[test]
    fn letters_come_from_the_known_cartridge_only() {
        let mut rom = made_up();
        let look = read(&rom).expect("a look");
        for c in ['A', 'z', '0', '!', '\'', '-', '>', '/'] {
            assert!(look.letters.iter().any(|l| l.0 == c), "{c}");
        }
        assert_eq!((look.text, look.back), (UNREAD, colour(0)));
        // A run of letters on plane A in line 1 gives the text its colour; a fade does not weaken it.
        let (mut vram, mut reg, mut cram, mut look) = (vec![0; 0x10000], [0; 24], [0; 64], look);
        reg[2] = 0x30;
        for (x, tile) in (0x21..0x25).enumerate() {
            vram[tile * 32..][..32].copy_from_slice(&rom[FONT + tile * 32..][..32]);
            vram[0xc000 + 2 * x..][..2].copy_from_slice(&(0x2000 | tile as u16).to_be_bytes());
        }
        for word in [0x00e0, 0x0080] {
            cram[17] = word;
            take(&vram, &reg, &cram, &rom, &mut look);
        }
        assert_eq!((look.text, look.accents[0].1), (colour(0x00e0), UNREAD));
        let mut blank = rom.clone();
        blank[FONT + 2 * 32..][..32].fill(0);
        assert!(read(&blank).is_none(), "a sign without a shape");
        rom[0x189] = b'7';
        assert!(read(&rom).is_none());
    }

    #[test]
    fn the_colours_of_the_last_time_come_back() {
        let fresh = read(&made_up()).expect("a look");
        let (mut kept, mut look) = (Kept::default(), fresh.clone());
        // Kept before the game showed its text: nothing to take.
        kept.set("look", &gamestyle::write(&fresh));
        recall(&mut look, &kept);
        assert_eq!(look, fresh);
        let mut last = fresh.clone();
        (last.text, last.palette[1], last.accents[0].1) = (colour(0x00e0), colour(0x00e0), colour(0x0eee));
        last.letters.clear();
        kept.set("look", &gamestyle::write(&last));
        recall(&mut look, &kept);
        assert_eq!((look.text, look.palette[1], look.accents[0].1), (colour(0x00e0), colour(0x00e0), colour(0x0eee)));
        assert_eq!(look.letters, fresh.letters);
    }
}
