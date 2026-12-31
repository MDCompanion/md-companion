// SPDX-License-Identifier: GPL-3.0-only
//! The capitals of a story talk, its window and their colours, a tile a letter. They are read from the player's console
//! while a talk stands; the dots are never stored in the source.
//!
//! One talk was read. It places the letters in order on both sides of `O`, `P` and `Q`, which have two tiles between
//! them: the shapes in video memory must be those of an `O` and a `P`.

use mdengine::vdp::Vdp;
use mdpages::console::colour;
use mdpages::gamestyle::{read, StyleFacts};
use mdpages::ui::{contrast, Look};

/// The tile before `A`.
const BEFORE_A: u16 = 0x0a;
/// The window's top left corner; its top, side and fill follow, and the other sides are these mirrored.
const CORNER: u16 = 0x30;
const TOP: u16 = 0x31;
const SIDE: u16 = 0x32;
const FILL: u16 = 0x35;
/// Words of the talk that was read; any of them in its tiles tells the alphabet is in its place.
const WORDS: [&str; 7] = ["THIS", "MUST", "WHERE", "CAN", "USE", "NEW", "MAGIC"];
/// The letters' colours in their palette line: the upper, middle and lower dots, the shadow and the ground.
const INK: [u8; 3] = [1, 8, 2];
const SHADOW: u8 = 0xe;
const GROUND: u8 = 0xf;

fn letter(code: usize) -> Option<char> {
    let c = match code {
        1..=16 => b'@' + code as u8,
        // No `Q`.
        17..=24 => b'A' + code as u8,
        27 => b'!',
        _ => return None,
    };
    Some(c as char)
}

fn tile_of(c: u8) -> u16 {
    (1..=24).find(|&code| letter(code) == Some(c as char)).map_or(0, |code| BEFORE_A + code as u16)
}

/// The window's corner and one of the words as cells of plane A, in the first palette line and not mirrored.
fn talk_stands(v: &Vdp) -> bool {
    let plane = usize::from(v.reg[2] & 0x38) << 10;
    let cells: Vec<u16> =
        (0..64 * 32).map(|i| u16::from_be_bytes([v.vram[(plane + 2 * i) & 0xffff], v.vram[(plane + 2 * i + 1) & 0xffff]]) & 0x7fff).collect();
    cells.contains(&CORNER)
        && WORDS.iter().any(|word| cells.windows(word.len()).any(|at| word.bytes().zip(at).all(|(c, &cell)| cell == tile_of(c))))
}

/// Whether the dots of the two tiles between `N` and `R` are an `O` and a `P`: a `P` is open at the lower right, where an
/// `O` and a `Q` are not. A row's high bit is its left dot.
fn shaped(c: char, r: &[u8; 16]) -> bool {
    const RIGHT: u8 = 0x06;
    match c {
        'O' => r[1] & RIGHT != 0 && r[5] & RIGHT != 0,
        'P' => r[1] & RIGHT != 0 && r[5] & RIGHT == 0 && r[6] & RIGHT == 0,
        _ => true,
    }
}

/// The look while a talk is up; none at any other time or for other art in these places. The caller checks the
/// cartridge and that the colours are not fading.
pub fn talk(v: &Vdp) -> Option<Look> {
    if v.reg[1] & 0x40 == 0 || !talk_stands(v) {
        return None;
    }
    let (flipped, upended) = (0x800, 0x1000);
    let facts = StyleFacts {
        text: INK[0],
        edges: &[INK[1], INK[2]],
        back: GROUND,
        shadows: &[SHADOW],
        capitals: true,
        frame: Some([
            CORNER,
            TOP,
            CORNER | flipped,
            SIDE,
            FILL,
            SIDE | flipped,
            CORNER | upended,
            TOP | upended,
            CORNER | upended | flipped,
        ]),
        frame_line: Some(0),
        accents: &[("warm", 0, 2)],
        ..StyleFacts::new(usize::from(BEFORE_A), 27, letter)
    };
    // `read` refuses a letter without dots or with a colour that is not one of these.
    let look = read(&facts, v)?;
    if !look.letters.iter().all(|l| shaped(l.0, &l.1)) {
        return None;
    }
    let own: Vec<_> = look.letters.iter().filter(|l| !l.0.is_ascii_lowercase()).collect();
    let differ = own.iter().enumerate().all(|(i, a)| own[..i].iter().all(|b| a.1 != b.1));
    // The warm colour marks a heading.
    let warm = colour(v.cram[2]);
    (differ && contrast(look.text, look.back) >= 4.5 && contrast(warm, look.back) >= 4.5).then_some(look)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Made-up drawings: an `O` and a `P`, and a row of its own for every other.
    fn rows(code: usize) -> [u8; 8] {
        match letter(code) {
            Some('O') => [0x3c, 0x66, 0x66, 0x66, 0x66, 0x66, 0x3c, 0],
            Some('P') => [0x7c, 0x66, 0x66, 0x7c, 0x60, 0x60, 0x60, 0],
            _ => [0x81, code as u8, 0, 0, 0, 0, 0, 0],
        }
    }

    fn draw(v: &mut Vdp, code: usize, rows: [u8; 8]) {
        for (y, row) in rows.into_iter().enumerate() {
            for x in 0..8 {
                // The three inks by height, on the ground.
                let c = if row & 0x80 >> x != 0 { INK[y / 3] } else { GROUND };
                let at = (usize::from(BEFORE_A) + code) * 32 + y * 4 + x / 2;
                let shift = if x % 2 == 0 { 4 } else { 0 };
                v.vram[at] = v.vram[at] & !(15 << shift) | c << shift;
            }
        }
    }

    fn cell(v: &mut Vdp, at: usize, tile: u16) {
        v.vram[0xc000 + 2 * at..0xc000 + 2 * at + 2].copy_from_slice(&(0x8000 | tile).to_be_bytes());
    }

    fn console() -> Box<Vdp> {
        let mut v = Box::new(Vdp::new(false));
        v.reg[1] = 0x40;
        v.reg[2] = 0x30;
        v.cram[1] = 0x0eee;
        v.cram[2] = 0x028e;
        v.cram[8] = 0x08ae;
        v.cram[usize::from(GROUND)] = 0x0222;
        for code in 1..=27 {
            draw(&mut v, code, rows(code));
        }
        // The sign, the last tile of the set.
        draw(&mut v, 27, [0x18, 0x10, 0, 0x18, 0, 0, 0x18, 0]);
        cell(&mut v, 0, CORNER);
        for (i, c) in "THIS".bytes().enumerate() {
            cell(&mut v, 65 + i, tile_of(c));
        }
        v
    }

    #[test]
    fn made_up_talk_gives_capitals_and_other_art_none() {
        let look = talk(&console()).expect("the talk");
        let has = |c: char| look.letters.iter().any(|l| l.0 == c);
        assert!(has('o') && has('P') && has('R') && has('!') && !has('Q') && !has('Z') && !has('0'));
        assert!(has('K') && has('v'));
        assert_eq!(look.text, colour(0x0eee));
        assert_eq!((tile_of(b'R'), tile_of(b'Y')), (0x1b, 0x22));
        let mut v = console();
        cell(&mut v, 65, 0);
        assert!(talk(&v).is_none(), "no word");
        let mut v = console();
        draw(&mut v, 15, rows(16));
        assert!(talk(&v).is_none(), "not an O");
        let mut v = console();
        draw(&mut v, 2, rows(3));
        assert!(talk(&v).is_none(), "two alike");
    }
}
