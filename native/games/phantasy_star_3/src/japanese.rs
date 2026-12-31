// SPDX-License-Identifier: GPL-3.0-only
//! The letters of names. The US copy keeps them in ASCII, the Japanese in codes of its own, which are the font's tile
//! numbers too: read from those tiles and checked on the cartridge's own names.

use mdpages::ui::Look;
use shared::pages::writable;
use shared::Bytes;

const HIRAGANA: &str = "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんぁぃぅぇぉゃゅょっ";
const KATAKANA: &str = "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲンァィゥェォャュョッ";
/// The sound marks, which stand before the letter they belong to.
const VOICED: u8 = 0xf4;
const HALF_VOICED: u8 = 0xf0;
/// Ends a name.
const END: u8 = 0xfc;

/// By the product code in the header, which no Tweak changes.
pub fn is_japanese(rom: &[u8]) -> bool {
    rom.get(0x180..0x187) == Some(b"GM 5503".as_slice())
}

fn sign(code: u8) -> Option<char> {
    let of = |all: &str, from: u8| all.chars().nth(usize::from(code - from));
    match code {
        0x01..=0x0a => Some((b'0' + code - 1) as char),
        0x10 => Some('ー'),
        0x13 => Some('・'),
        0x1f => Some(' '),
        0x30..=0x66 => of(HIRAGANA, 0x30),
        0x67..=0x9d => of(KATAKANA, 0x67),
        0xa0..=0xb9 => Some((b'A' + code - 0xa0) as char),
        _ => None,
    }
}

/// A letter with its sound mark; one that takes none stays as it is.
pub fn sounded(letter: char, half: bool) -> char {
    // Hiragana and katakana lie in the same order, $60 apart, a letter's voiced form behind it.
    let code = letter as u32;
    let shift = if code >= 0x30a0 { 0x60 } else { 0 };
    let voiced = match (code - shift.min(code), half) {
        (0x3046, false) => 0x3094,
        (n @ 0x304b..=0x3061, false) if n % 2 == 1 => n + 1,
        (n @ (0x3064 | 0x3066 | 0x3068), false) => n + 1,
        (n @ 0x306f..=0x307b, half) if n % 3 == 0x306f % 3 => n + 1 + u32::from(half),
        _ => return letter,
    };
    char::from_u32(voiced + shift).unwrap_or(letter)
}

/// None when a code is not a letter.
fn kana(codes: &[u8]) -> Option<String> {
    let mut out = String::new();
    let mut mark = None;
    for &code in codes {
        if code == VOICED || code == HALF_VOICED {
            mark = Some(code == HALF_VOICED);
            continue;
        }
        let letter = sign(code)?;
        out.push(mark.take().map_or(letter, |half| sounded(letter, half)));
    }
    mark.is_none().then(|| out.trim().to_string())
}

/// A name of at most `most` letters; empty when there is none.
pub fn name(from: &[u8], at: i32, most: usize, japanese: bool) -> String {
    let codes: Vec<u8> = (0..most as i32).map(|i| from.u8(at + i) as u8).take_while(|&c| c != END).collect();
    if japanese {
        return kana(&codes).unwrap_or_default();
    }
    let letters = codes.iter().map(|&c| if (0x20..0x7f).contains(&c) { c as char } else { ' ' });
    letters.collect::<String>().trim().to_string()
}

/// The name where there is one and the worn font writes it; else `ours`, or `empty` where the game has none.
pub fn shown(own: String, look: Option<&Look>, ours: impl FnOnce() -> String, empty: impl FnOnce() -> String) -> String {
    if own.is_empty() {
        empty()
    } else if writable(&own, look) {
        own
    } else {
        ours()
    }
}

/// The letter at a tile of the Japanese font. Its long mark and its dot serve as the pages' hyphen and full stop.
pub fn letter(tile: usize) -> Option<char> {
    match tile {
        0x01..=0x0a | 0x30..=0x9d | 0xa0..=0xb9 => sign(tile as u8),
        0x10 => Some('-'),
        0x13 => Some('.'),
        0x14 => Some(','),
        0x15 => Some('?'),
        0x16 => Some('!'),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_the_font_cannot_write_gives_way_to_ours() {
        let read = |name: &str| shown(name.into(), None, || "Member 2".into(), || "2".into());
        assert_eq!([read("RHYS"), read("ミュー"), read("")], ["RHYS", "Member 2", "2"]);
    }

    #[test]
    fn sound_marks_join_their_letters() {
        assert_eq!(kana(&[0xf4, 0x35, 0xf0, 0x80, 0xf4, 0x67]).unwrap(), "がパア");
        assert_eq!(kana(&[0xa0, 0x1f, 0x01]).unwrap(), "A 0");
        assert_eq!(kana(&[0x20]), None);
        assert_eq!([sounded('つ', false), sounded('ヘ', true), sounded('ウ', false), sounded('っ', false)], ['づ', 'ペ', 'ヴ', 'っ']);
        assert_eq!(HIRAGANA.chars().count(), 55);
        assert_eq!(KATAKANA.chars().count(), 55);
    }
}
