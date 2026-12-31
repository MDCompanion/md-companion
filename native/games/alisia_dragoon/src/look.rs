// SPDX-License-Identifier: GPL-3.0-only
//! The capitals of the menu that START opens: white on black, a tile a letter. The game unpacks them into video memory,
//! so they are read from the player's console while the menu's two words stand; the dots are never stored in the source.

use mdengine::vdp::Vdp;
use mdpages::console::colour;
use mdpages::gamestyle::{read, StyleFacts};
use mdpages::ui::{contrast, Look};

/// The tile before `A`; the alphabet follows in order.
const BEFORE_A: u16 = 0x500;
/// The menu's two words, and where the cartridge's code writes their cells in video memory.
const WORDS: [(usize, &str); 2] = [(0xcc24, "START"), (0xcca4, "OPTIONS")];
/// The letters' one colour in its palette line.
const INK: u8 = 15;
/// The palette line of the chosen word; the other word is in line 0, in grey.
const CHOSEN: usize = 3;
const WHITE: u16 = 0x0eee;

fn letter(code: usize) -> Option<char> {
    matches!(code, 1..=26).then(|| (b'@' + code as u8) as char)
}

/// Both words in their cells, one of them chosen.
fn menu_stands(v: &Vdp) -> bool {
    let lines = WORDS.map(|(at, word)| {
        let cell = |i: usize| u16::from_be_bytes([v.vram[at + 2 * i], v.vram[at + 2 * i + 1]]);
        let line = cell(0) >> 13 & 3;
        let whole = word.bytes().enumerate().all(|(i, c)| {
            // Priority aside: the letter's tile, not mirrored, the whole word in one palette line.
            cell(i) & 0x7fff == line << 13 | (BEFORE_A + u16::from(c - b'@'))
        });
        whole.then_some(usize::from(line))
    });
    matches!(lines, [Some(CHOSEN), Some(0)] | [Some(0), Some(CHOSEN)])
}

/// The first question, a few words of memory: the display is on, the letters have reached their white (a fade has not)
/// and the two words stand.
fn stands(v: &Vdp) -> bool {
    v.reg[1] & 0x40 != 0 && v.cram[CHOSEN * 16 + usize::from(INK)] == WHITE && menu_stands(v)
}

/// Asked after every frame until the capitals are read, so that a menu passed at once is not missed. The alphabet of a
/// menu that was refused is read again only every tenth frame, in case its tiles come after its words.
pub fn watch(v: &Vdp, frame: u64, refused: &mut bool) -> Option<Look> {
    if !stands(v) {
        *refused = false;
        return None;
    }
    if *refused && frame % 10 != 0 {
        return None;
    }
    let look = menu(v);
    *refused = look.is_none();
    look
}

/// The look while the menu is up; none at any other time or for other art in these places. The caller checks the
/// cartridge.
pub fn menu(v: &Vdp) -> Option<Look> {
    if !stands(v) {
        return None;
    }
    let facts = StyleFacts {
        text: INK,
        back: 0,
        capitals: true,
        frame: Some([0; 9]),
        frame_line: Some(CHOSEN),
        ..StyleFacts::new(usize::from(BEFORE_A), 26, letter)
    };
    // `read` refuses a letter without dots or with any other colour than the ink.
    let mut look = read(&facts, v)?;
    // The game has no window round these words, and behind them stands the backdrop.
    look.frame.fill(0);
    look.back = colour(v.cram[usize::from(v.reg[7] & 63)]);
    let capitals: Vec<_> = look.letters.iter().filter(|l| l.0.is_ascii_uppercase()).collect();
    let differ = capitals.iter().enumerate().all(|(i, a)| capitals[..i].iter().all(|b| a.1 != b.1));
    (differ && contrast(look.text, look.back) >= 4.5).then_some(look)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn console() -> Box<Vdp> {
        let mut v = Box::new(Vdp::new(false));
        v.reg[1] = 0x40;
        v.cram[CHOSEN * 16 + 15] = WHITE;
        // Two dots of the ink in another row or place for each letter.
        for n in 0..26 {
            v.vram[(usize::from(BEFORE_A) + 1 + n) * 32 + n] = 0xff;
        }
        for ((at, word), line) in WORDS.into_iter().zip([CHOSEN as u16, 0]) {
            for (i, c) in word.bytes().enumerate() {
                let cell = line << 13 | (BEFORE_A + u16::from(c - b'@'));
                v.vram[at + 2 * i..at + 2 * i + 2].copy_from_slice(&cell.to_be_bytes());
            }
        }
        v
    }

    #[test]
    fn made_up_menu_gives_capitals_and_other_screens_none() {
        let look = menu(&console()).expect("the menu");
        let rows = |c: char| look.letters.iter().find(|l| l.0 == c).map(|l| l.1);
        assert_eq!((look.letters.len(), rows('a'), rows('0')), (52, rows('A'), None));
        assert_eq!(look.text, colour(WHITE));
        // Fading, a cell elsewhere, other art in a letter's tile, two letters alike.
        let mut v = console();
        v.cram[CHOSEN * 16 + 15] = 0x0888;
        assert!(menu(&v).is_none(), "fading");
        let mut v = console();
        v.vram[WORDS[1].0 + 1] = 0;
        assert!(menu(&v).is_none(), "no word");
        let mut v = console();
        v.vram[usize::from(BEFORE_A + 1) * 32] = 0x44;
        assert!(menu(&v).is_none(), "other art");
        let mut v = console();
        v.vram[usize::from(BEFORE_A + 2) * 32 + 1] = 0;
        v.vram[usize::from(BEFORE_A + 2) * 32] = 0xff;
        assert!(menu(&v).is_none(), "two alike");
    }

    #[test]
    fn a_menu_of_one_frame_is_caught_and_a_refused_one_is_read_again_later() {
        let none = Box::new(Vdp::new(false));
        let mut refused = false;
        assert!(watch(&none, 1, &mut refused).is_none() && !refused);
        assert!(watch(&console(), 2, &mut refused).is_some(), "the menu's first frame");
        let mut bad = console();
        bad.vram[usize::from(BEFORE_A + 1) * 32] = 0x44;
        assert!(watch(&bad, 3, &mut refused).is_none() && refused);
        // Good art that comes under the same standing menu is taken at the tenth frame.
        assert!(watch(&console(), 4, &mut refused).is_none());
        assert!(watch(&console(), 10, &mut refused).is_some(), "tiles after the words");
        assert!(watch(&none, 11, &mut refused).is_none() && !refused);
    }
}
