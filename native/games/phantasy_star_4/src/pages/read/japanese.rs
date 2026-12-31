// SPDX-License-Identifier: GPL-3.0-only
//! The Japanese copies. Their tables stand elsewhere, so their pages show only who is there and how they fare.
//! Their window font holds kana where the US font holds the Latin alphabet (code 1 is the hiragana A, not "A"): the
//! order below was read from the font's tiles and checked on every name in the cartridge's own list.

use super::battle::{Foe, PLACE_X};
use super::hits::{foe_at, FIGHTERS, FIGHTER_BYTES, FOES, PARTY};
use super::{card, ram, Card};
use mdpages::{say, Bytes};

const HIRAGANA: &str = "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんゃゅょ";
const KATAKANA: &str = "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフホマミムメモヤユヨラリルレロワンァィェォッャュョ";
/// One HE for both alphabets, as they look the same.
const HE: u8 = 0x1d;
/// The sound marks, which stand before the letter they belong to.
const VOICED: u8 = 0xf0;
const HALF_VOICED: u8 = 0xf1;
/// The members' usual names in our own spelling, by member number.
const USUAL_NAMES: [&str; 11] = ["Chaz", "Alys", "Hahn", "Rune", "Gryz", "Rika", "Demi", "Wren", "Raja", "Kyra", "Seth"];

/// By the product code in the header, which no Tweak changes. Steam's file has it too.
pub fn is_japanese(rom: &[u8]) -> bool {
    rom.get(0x180..0x189) == Some(b"GM G-5524".as_slice())
}

pub fn usual_name(id: i32) -> String {
    USUAL_NAMES.get(id as usize).map_or_else(|| id.to_string(), |name| name.to_string())
}

fn sign(code: u8) -> Option<char> {
    let of = |all: &str, from: u8| all.chars().nth(usize::from(code - from));
    match code {
        0 => Some(' '),
        0x01..=0x31 => of(HIRAGANA, 0x01),
        0x32..=0x65 => of(KATAKANA, 0x32),
        0x76 => Some('・'),
        // Narrow tiles for the end of one member's name.
        0x7b => Some('ォ'),
        0x7d => Some('ン'),
        0x7e => Some('っ'),
        0x9c..=0xa3 => Some((b'2' + code - 0x9c) as char),
        0xb0 => Some('ー'),
        _ => None,
    }
}

/// A letter with its sound mark; None for one that takes none.
fn sounded(letter: char, half: bool) -> Option<char> {
    // Hiragana and katakana lie in the same order, $60 apart, a letter's voiced form behind it.
    let code = letter as u32;
    let shift = if code >= 0x30a0 { 0x60 } else { 0 };
    let voiced = match (code - shift, half) {
        (0x3046, false) => 0x3094,
        (n @ 0x304b..=0x3061, false) if n % 2 == 1 => n + 1,
        (n @ (0x3064 | 0x3066 | 0x3068), false) => n + 1,
        (n @ 0x306f..=0x307b, half) if n % 3 == 0x306f % 3 => n + 1 + u32::from(half),
        _ => return None,
    };
    char::from_u32(voiced + shift)
}

/// A name in the Japanese codes (without its end mark); None when it is empty or any of it is not a known sign.
pub fn kana_name(codes: &[u8]) -> Option<String> {
    let mut out = String::new();
    let mut mark = None;
    for &code in codes {
        match code {
            VOICED | HALF_VOICED => {
                if mark.replace(code == HALF_VOICED).is_some() {
                    return None;
                }
            }
            // One narrow tile with two letters.
            0x7c if mark.is_none() => out.push_str("ーレ"),
            _ => {
                // The shared HE takes the alphabet of the letter before it, katakana at the start of a name.
                let letter = match code {
                    HE if out.ends_with(|c: char| ('ぁ'..='ゖ').contains(&c)) => 'へ',
                    HE => 'ヘ',
                    _ => sign(code)?,
                };
                out.push(match mark.take() {
                    Some(half) => sounded(letter, half)?,
                    None => letter,
                });
            }
        }
    }
    let name = out.trim();
    (mark.is_none() && !name.is_empty()).then(|| name.to_string())
}

/// What the pages of a Japanese copy show.
#[derive(Clone, Debug, PartialEq)]
pub struct Japanese {
    /// Each with their level.
    pub party: Vec<(i32, Card)>,
    /// Those still in a battle, from the left. An empty name is one that could not be read.
    pub foes: Vec<Foe>,
}
say::fields!(Japanese { party, foes });

fn member(ram: &[u8], id: i32) -> (i32, Card) {
    let base = ram::record(id);
    let codes = ram[base..][..7].split(|&b| b == 0xfe).next().unwrap_or(&[]);
    let name = kana_name(codes).unwrap_or_else(|| usual_name(id));
    (ram.u16(base + ram::LEVEL), card(ram, id, name))
}

pub fn view(ram: &[u8]) -> Japanese {
    let mut party: Vec<(i32, Card)> =
        if ram::in_game(ram) { ram::party(ram).into_iter().map(|id| member(ram, id)).collect() } else { Vec::new() };
    // For some seconds after power-on no record is filled, and one name would stand on every card.
    if party.iter().any(|m| m.0 == 0) {
        party.clear();
    }
    let mut foes = Vec::new();
    let slots = if ram::in_battle(ram) { FOES } else { 0 };
    for n in 0..slots {
        let fighter = FIGHTERS + (PARTY + n) * FIGHTER_BYTES;
        let Some(at) = foe_at(ram, n).filter(|_| ram.u16(fighter) != 0) else { continue };
        let codes = ram[at..][..14].split(|&b| b >= 0xfe).next().unwrap_or(&[]);
        let name = kana_name(codes).unwrap_or_default();
        let foe = Foe { name, hp: ram.s16(at + ram::HP).max(0), hp_max: ram.u16(at + ram::HP_MAX), ..Foe::default() };
        foes.push((ram.s16(fighter + PLACE_X), foe));
    }
    foes.sort_by_key(|f| f.0);
    Japanese { party, foes: foes.into_iter().map(|f| f.1).collect() }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rom_of(code: &str) -> Vec<u8> {
        let mut rom = vec![0; 0x200];
        rom[0x180..][..code.len()].copy_from_slice(code.as_bytes());
        rom
    }

    #[test]
    fn names_are_read_as_kana() {
        let read = |codes: &[u8]| kana_name(codes);
        assert_eq!(read(&[0x01, 0x02, 0x2e]).unwrap(), "あいん");
        assert_eq!(read(&[0x32, 0x33, 0x5d]).unwrap(), "アイン");
        assert_eq!(read(&[0xf0, 0x37, 0xf1, 0x4b, 0xf0, 0x34]).unwrap(), "ガパヴ");
        assert_eq!(read(&[0x37, 0xb0, 0x62, 0x37, 0x63]).unwrap(), "カーッカャ");
        assert_eq!(read(&[0x1d, 0x32, 0xf0, 0x1d]).unwrap(), "ヘアベ");
        assert_eq!(read(&[0x01, 0x1d]).unwrap(), "あへ");
        assert_eq!(read(&[0x32, 0x76, 0x33, 0x9c, 0xa3]).unwrap(), "ア・イ29");
        assert_eq!(read(&[0x32, 0x7b, 0x7c, 0x7d]).unwrap(), "アォーレン");
        // An unknown sign, a mark with no letter or one that takes none, and an empty record.
        for codes in [&[0x32, 0xc3][..], &[0x32, 0xf0], &[0xf0, 0xf0, 0x37], &[0xf0, 0x32], &[0xf0, 0x7c], &[]] {
            assert_eq!(read(codes), None, "{codes:?}");
        }
    }

    #[test]
    fn a_copy_is_japanese_by_its_product_code() {
        assert!(is_japanese(&rom_of("GM G-5524 -00")));
        assert!(!is_japanese(&rom_of("GM MK-1307 -00")));
        assert!(!is_japanese(&[0; 16]));
    }

    #[test]
    fn the_party_and_the_enemies_of_a_battle() {
        let mut ram = vec![0u8; 0x10000];
        // In battle, with two members: the second's name cannot be read.
        ram[0xef01] = 16;
        ram[0xf40a..][..6].copy_from_slice(&[0, 2, 0xff, 0xff, 0xff, 0xff]);
        for (id, name) in [(0, [0x32, 0xf0, 0x37, 0xfe]), (2, [0xc3, 0x32, 0xfe, 0])] {
            let base = ram::record(id);
            ram[base..][..4].copy_from_slice(&name);
            ram[base + ram::LEVEL + 1] = 1;
        }
        // Two enemies, the second standing left of the first.
        for (n, place, name) in [(0, 200, [0x3b, 0xb0, 0xf0, 0x3b, 0xff]), (1, 100, [0xc3, 0xff, 0, 0, 0])] {
            let fighter = FIGHTERS + (PARTY + n) * FIGHTER_BYTES;
            let stats = 0x4200 + n * 0x80;
            ram[fighter + 1] = 1;
            ram[fighter + 6] = (stats >> 8) as u8;
            ram[fighter + 7] = stats as u8;
            ram[fighter + PLACE_X + 1] = place;
            ram[stats..][..5].copy_from_slice(&name);
        }
        let got = view(&ram);
        assert_eq!(got.party.iter().map(|m| m.1.name.as_str()).collect::<Vec<_>>(), ["アガ", "Hahn"]);
        assert_eq!(got.foes.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), ["", "コーゴ"]);
        // Before the records are filled there is no party to show.
        ram[ram::record(2) + ram::LEVEL + 1] = 0;
        assert!(view(&ram).party.is_empty());
    }
}
