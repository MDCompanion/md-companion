// SPDX-License-Identifier: GPL-3.0-only
//! The item, gear, element and spell names as the game itself shows them, in the language chosen in it, read from the
//! cartridge. Work RAM points at the chosen language's record, which leads to that language's own name and to its list
//! of item names.
//!
//! Every release keeps the same records in its own places. English, German, Spanish and French are ASCII with an accent
//! as a code of its own after its letter. Japanese and Korean use the game's own codes. A name with a code that is not
//! known here is left out, and the pages then give its number.

use shared::pages::writable;
use shared::Bytes;

/// In work RAM: the chosen language's record.
pub const LANGUAGE: i32 = 0xe710;
/// In the cartridge: the address of the list of up to six language records, and of the spell names.
const LANGUAGES_AT: i32 = 0x2802e;
const SPELLS_AT: i32 = 0x28032;
/// In a record: its own name, and its item names, a word for each, counted from the word itself.
const OWN_NAME: i32 = 4;
const ITEM_LIST: i32 = 12;
/// Items have the numbers 1 to this.
const ITEMS: i32 = 0x58;
/// The US and the European cartridge's names, for before a language is chosen: each item's in German, Spanish, French
/// and English, and 16 words to the spells, counted from the word itself.
const PLAIN_ITEMS: i32 = 0x57a4d;
const PLAIN_SPELLS: i32 = 0x163e5e;

const KANA: &str = "\
    あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわゐゑをん\
    ぁぃぅぇぉゃゅょっ\
    アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨ、。ラリルレロワヰヱヲン\
    ァィゥェォャュョッ\
";
/// The Japanese font's further characters that names use, by the code after $FF.
const KANJI: [(i32, char); 13] = [(0x23, '金'), (0x27, '赤'), (0x2b, '手'), (0x38, '黒'), (0x43, '青'), (0x44, '黄'), (0x45, '色'), (0x46, '緑'), (0x60, '水'), (0x61, '古'), (0x62, '文'), (0x63, '書'), (0x64, '字')];
/// The Korean font's syllables that names use, by their number in it.
const HANGUL: [(i32, char); 131] = [
    (0, '가'), (5, '갑'), (8, '강'), (11, '걀'), (14, '건'), (16, '검'), (21, '겟'), (28, '고'), (30, '곤'),
    (31, '골'), (33, '공'), (34, '과'), (41, '국'), (46, '금'), (48, '기'), (52, '깨'), (56, '꿀'), (60, '나'),
    (69, '너'), (76, '녹'), (92, '다'), (95, '달'), (96, '닭'), (99, '대'), (100, '더'), (102, '던'), (105, '도'),
    (107, '돈'), (109, '동'), (115, '두'), (119, '드'), (127, '딜'), (140, '락'), (144, '래'), (147, '러'), (151, '레'),
    (152, '렌'), (153, '렛'), (159, '로'), (161, '롱'), (163, '루'), (166, '르'), (170, '리'), (172, '린'), (173, '릴'),
    (175, '마'), (178, '말'), (183, '맨'), (184, '머'), (203, '문'), (204, '물'), (207, '미'), (210, '바'), (211, '박'),
    (213, '반'), (217, '방'), (220, '버'), (222, '벌'), (225, '벼'), (227, '병'), (228, '보'), (235, '분'), (236, '불'),
    (238, '브'), (239, '블'), (243, '빛'), (245, '빵'), (249, '사'), (252, '상'), (254, '색'), (256, '서'), (257, '석'),
    (261, '성'), (262, '세'), (264, '소'), (266, '손'), (268, '쇠'), (269, '수'), (275, '스'), (277, '슬'), (282, '신'),
    (293, '아'), (303, '약'), (305, '어'), (320, '열'), (326, '오'), (327, '옥'), (330, '옷'), (339, '운'), (343, '워'),
    (348, '위'), (350, '육'), (352, '은'), (357, '의'), (358, '이'), (366, '자'), (371, '잡'), (372, '장'), (375, '저'),
    (376, '적'), (389, '주'), (390, '죽'), (395, '즈'), (396, '지'), (397, '진'), (408, '쪽'), (409, '찌'), (414, '처'),
    (415, '철'), (416, '청'), (422, '치'), (425, '카'), (426, '캐'), (429, '크'), (431, '클'), (434, '타'), (436, '탄'),
    (437, '탈'), (439, '터'), (443, '토'), (446, '트'), (447, '틀'), (448, '파'), (449, '판'), (452, '펜'), (454, '포'),
    (458, '피'), (475, '화'), (478, '황'), (481, '효'), (485, '흑'),
];
/// What the codes $7B to $7F put on the letter before them, and the letters that carry it.
const ACCENTS: [(&str, &str); 5] = [
    ("AEIOUaeiou", "ÀÈÌÒÙàèìòù"),
    ("AEIOUYaeiouy", "ÄËÏÖÜŸäëïöüÿ"),
    ("AEIOUYaeiouy", "ÁÉÍÓÚÝáéíóúý"),
    ("AEIOUaeiou", "ÂÊÎÔÛâêîôû"),
    ("ANOano", "ÃÑÕãñõ"),
];
const VOICED: [(&str, &str); 2] = [
    (
        "かきくけこさしすせそたちつてとはひふへほウカキクケコサシスセソタチツテトハヒフヘホ",
        "がぎぐげござじずぜぞだぢづでどばびぶべぼヴガギグゲゴザジズゼゾダヂヅデドバビブベボ",
    ),
    ("はひふへほハヒフヘホ", "ぱぴぷぺぽパピプペポ"),
];

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Names {
    /// By the item's number; the first is empty.
    items: Vec<String>,
    /// By the mix of elements.
    spells: Vec<String>,
}

impl Names {
    /// Empty where it is not known.
    pub fn item(&self, id: i32) -> &str {
        self.items.get(id as usize).map_or("", |name| name)
    }

    pub fn spell(&self, mix: i32) -> &str {
        self.spells.get(mix as usize).map_or("", |name| name)
    }

    /// In English, as the US and the European cartridge have them.
    pub fn plain(rom: &[u8]) -> Names {
        let mut at = PLAIN_ITEMS;
        let mut next = || {
            let text = plain_text(rom, at)?;
            at += text.len() as i32 + 1;
            Some(text)
        };
        let mut english = || (0..4).map(|_| next()).last().flatten().filter(|text| printable(text));
        let mut items = vec![String::new()];
        for _ in 0..ITEMS {
            let Some(name) = english() else {
                items.truncate(1);
                break;
            };
            items.push(titled(&name));
        }
        let spell = |n: i32| {
            let at = PLAIN_SPELLS + n * 2;
            plain_text(rom, at + rom.s16(at)).filter(|text| printable(text)).map(|text| titled(&text))
        };
        Names { items, spells: (0..16).map(spell).collect::<Option<_>>().unwrap_or_default() }
    }

    /// In the language chosen in the game; None before it has one.
    pub fn shown(rom: &[u8], ram: &[u8]) -> Option<Names> {
        let record = ram.address(LANGUAGE);
        let list = rom.address(LANGUAGES_AT);
        let inside = |at: i32| (0x200..=rom.len() as i32 - 24).contains(&at);
        if !inside(list) || !inside(record) || !(0..6).any(|i| rom.address(list + i * 4) == record) {
            return None;
        }
        let japanese = game_text(rom, rom.address(record + OWN_NAME), false) == "JAPANESE";
        let pick = |from: i32, i: i32, own: bool| {
            let at = from + i * 2;
            titled(&game_text(rom, at + rom.s16(at), own))
        };
        let names = rom.address(record + ITEM_LIST);
        // Numbers that the game has no name for hold a dot, dashes or zeros.
        let item_of = |names, id, own| Some(pick(names, id, own)).filter(|name| !name.chars().all(|c| ".0ー-".contains(c)));
        // No font here writes kana, kanji or Hangul. The same number is the same thing in every language, so the
        // cartridge's own English list serves where it has one.
        let records = (0..6).map(|i| rom.address(list + i * 4)).filter(|&r| inside(r));
        let english = records.filter(|&r| game_text(rom, rom.address(r + OWN_NAME), false) == "ENGLISH").map(|r| rom.address(r + ITEM_LIST)).next();
        let item = |id| {
            let other = || english.and_then(|names| item_of(names, id, false));
            item_of(names, id, japanese).map_or_else(String::new, |name| readable(name, id, other))
        };
        let spells = rom.address(SPELLS_AT);
        Some(Names {
            items: std::iter::once(String::new()).chain((1..=ITEMS).map(item)).collect(),
            spells: (0..16).map(|i| Some(pick(spells, i, false)).filter(|name| writable(name, None)).unwrap_or_default()).collect(),
        })
    }
}

/// `name` where it can be written; else its English name, else what the number is.
fn readable(name: String, id: i32, english: impl FnOnce() -> Option<String>) -> String {
    if writable(&name, None) {
        return name;
    }
    english().filter(|name| !name.is_empty() && writable(name, None)).unwrap_or_else(|| match id {
        1..=4 => ["Air", "Fire", "Earth", "Water"][id as usize - 1].into(),
        0x40..=0x47 => format!("Sword {}", id - 0x3f),
        0x48..=0x4f => format!("Armour {}", id - 0x47),
        0x50..=0x57 => format!("Gloves {}", id - 0x4f),
        _ => format!("Item {id}"),
    })
}

/// "BLUE POTION" as "Blue Potion", "L. CRUSADER" as "L. Crusader".
fn titled(raw: &str) -> String {
    let mut begins = true;
    let mut out = String::new();
    for c in raw.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase().chars() {
        if begins {
            out.extend(c.to_uppercase());
        } else {
            out.push(c);
        }
        begins = matches!(c, ' ' | '.' | '-');
    }
    out
}

fn printable(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|c| (0x20..0x7f).contains(&c))
}

/// Up to the closing zero; None when there is none near.
fn plain_text(rom: &[u8], at: i32) -> Option<String> {
    let bytes = rom.get(usize::try_from(at).ok()?..)?;
    let long = bytes.iter().take(33).position(|&c| c == 0)?;
    Some(bytes[..long].iter().map(|&c| c.min(0x7f) as char).collect())
}

/// The text up to its closing zero, or nothing when it holds a code not known here.
fn game_text(rom: &[u8], at: i32, japanese: bool) -> String {
    let mut out = String::new();
    let mut p = at;
    let find = |list: &[(i32, char)], code: i32| list.iter().find(|(n, _)| *n == code).map(|(_, c)| *c);
    while p > 0 && (p as usize) < rom.len() && out.chars().count() < 40 {
        let c = rom.u8(p);
        p += 1;
        let letter = match c {
            0 => return out.trim().into(),
            0xff if japanese => {
                p += 1;
                find(&KANJI, rom.u8(p - 1))
            }
            0xfd if !japanese => {
                p += 2;
                find(&HANGUL, (rom.u8(p - 2) - 0x20) * 128 + rom.u8(p - 1) - 0x20)
            }
            0x7b..=0x7f => {
                let marks: &[(&str, &str)] = if japanese { &VOICED } else { &ACCENTS };
                let mark = if japanese { c - 0x7c } else { c - 0x7b };
                marks.get(mark as usize).and_then(|(plain, with)| {
                    let last = out.pop()?;
                    plain.chars().zip(with.chars()).find(|(c, _)| *c == last).map(|(_, with)| with)
                })
            }
            0x2d if japanese => Some('ー'),
            0x20..=0x7a => Some(c as u8 as char),
            0x80.. if japanese => KANA.chars().nth(c as usize - 0x80),
            _ => None,
        };
        match letter {
            Some(letter) => out.push(letter),
            None => return String::new(),
        }
    }
    String::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_no_font_writes_gives_way_to_english_or_the_things_kind() {
        let read = |name: &str, id, english: Option<&str>| readable(name.into(), id, || english.map(String::from));
        assert_eq!([read("Épée", 0x40, None), read("けん", 0x41, Some("Short Sword")), read("검", 0x42, None)], ["Épée", "Short Sword", "Sword 3"]);
        assert_eq!([read("火", 2, None), read("くすり", 0x3f, None)], ["Fire", "Item 63"]);
    }

    #[test]
    fn names_are_written_with_capitals_and_accents() {
        assert_eq!([titled("BLUE  POTION "), titled("L. CRUSADER"), titled("KEY-CHAIN")], ["Blue Potion", "L. Crusader", "Key-Chain"]);
        assert_eq!(game_text(b"\0EPE\x7dE\0", 1, false), "EPÉE");
        assert_eq!(game_text(b"\0\xa5\x7c\xa5\x7b\0", 1, true), "");
        assert_eq!(game_text(b"\0\x99\x7d\x23\x2d\0", 1, true), "ぱ#ー");
        assert_eq!(game_text(b"\0\xfd\x20\x25!\0", 1, false), "갑!");
    }
}
