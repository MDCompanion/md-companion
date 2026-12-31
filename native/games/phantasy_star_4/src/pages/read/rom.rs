// SPDX-License-Identifier: GPL-3.0-only
//! The cartridge's own tables: names, items, techniques, levels and portraits. Addresses are those of the US release.

use crate::pages::tables::{ELEMENTS, WHO};
use mdpages::console::colour;
use mdpages::ui::Colour;
use mdpages::{unpack, Bytes};

const ITEMS: usize = 0x2a8e28;
const ITEM_BYTES: usize = 22;
pub const ITEM_NAMES: usize = 0x2aafb4;
const TECHS: usize = 0x2a9be8;
const SKILLS: usize = 0x2a9d28;
const TECH_NAMES: usize = 0x2ab622;
const SKILL_NAMES: usize = 0x2ab702;
const COMBO_NEEDS: usize = 0x28549c;
const COMBOS: usize = 0x285424;
const LEVELS: usize = 0x4074;
const PORTRAITS: usize = 0x6a4b0;
pub const WINDOW_COLOURS: usize = 0x9f2fc;

pub const ITEM_COUNT: i32 = 160;
pub const TECH_COUNT: i32 = 40;
pub const SKILL_COUNT: i32 = 54;
const COMBO_COUNT: usize = 14;
/// Marks a skill among techniques.
pub const IS_SKILL: i32 = 0x80;

/// Whether the tables are where they are looked for.
pub fn tables_fit(rom: &[u8]) -> bool {
    rom.len() == crate::ROM_SIZE
        && rom.address(0x650ea) == ITEM_NAMES
        && rom.address(0x65140) == ITEMS
        && rom.u32(TECHS) == 0x01031118
        && rom.u32(SKILLS) == 0x01851150
        && rom.u32(COMBO_NEEDS) == 0x028287ff
        && rom.u32(PORTRAITS) == 0
}

/// A letter of the game's windows.
pub fn letter(code: u8) -> char {
    match code {
        1..=26 => (code + 64) as char,
        57..=82 => (code + 40) as char,
        27..=36 => (code + 21) as char,
        0x31 => '-',
        0x53 => '.',
        0x54 => '\'',
        _ => ' ',
    }
}

/// A name up to its end, at most so many letters.
pub fn name(bytes: &[u8], ends: &[u8], most: usize) -> String {
    let all: String = bytes.iter().take(most).take_while(|b| !ends.contains(b)).map(|&b| letter(b)).collect();
    all.trim().to_string()
}

/// The first letter of each word large, the others small.
pub fn titled(name: &str) -> String {
    let mut first = true;
    let letter = |c: char| {
        let out = if first { c.to_ascii_uppercase() } else { c.to_ascii_lowercase() };
        first = matches!(c, ' ' | '-' | '.');
        out
    };
    name.chars().map(letter).collect()
}

fn name_at(rom: &[u8], table: usize, n: i32) -> String {
    let mut names = rom[table..].split(|&b| b == 0xfe);
    titled(&name(names.nth(n as usize - 1).unwrap_or(&[]), &[], 12))
}

pub fn item_name(rom: &[u8], id: i32) -> String {
    name_at(rom, ITEM_NAMES, id)
}

pub fn tech_name(rom: &[u8], id: i32) -> String {
    name_at(rom, TECH_NAMES, id)
}

pub fn skill_name(rom: &[u8], id: i32) -> String {
    name_at(rom, SKILL_NAMES, id)
}

/// What a technique, a skill, a combination or a thing does.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ability {
    pub effect: i32,
    /// Technique points; for a skill the figure its strength comes from.
    pub cost: i32,
    pub target: i32,
    /// 1 in battle, 2 in the menu, 3 both.
    pub place: i32,
    pub power: i32,
    /// The figure of the other that works against it.
    pub against: i32,
    pub element: i32,
}

fn ability_at(rom: &[u8], at: usize) -> Ability {
    let [effect, cost, reach, power, against, element] = [0, 1, 2, 3, 4, 5].map(|i| rom.u8(at + i));
    Ability { effect, cost, target: reach & 15, place: reach >> 4, power, against, element }
}

pub fn tech_at(rom: &[u8], id: i32) -> Ability {
    ability_at(rom, TECHS + (id as usize - 1) * 8)
}

pub fn skill_at(rom: &[u8], id: i32) -> Ability {
    ability_at(rom, SKILLS + (id as usize - 1) * 8)
}

pub fn combo_at(rom: &[u8], n: usize) -> Ability {
    ability_at(rom, COMBOS + n * 8)
}

pub struct Item {
    /// A bit for each member who can wear it.
    pub wearers: i32,
    /// 1 to 7 is gear: weapons of one hand (1, 2) and two (3, 4), shield, head, body. 8 is used up, 9 on is of the story.
    pub kind: i32,
    /// Strength, mental, agility, dexterity, attack, defence, magic defence.
    pub bonuses: [i32; 7],
    pub element: i32,
    pub price: i32,
    pub works: Ability,
}

impl Item {
    pub fn is_gear(&self) -> bool {
        (1..=7).contains(&self.kind)
    }

    /// A weapon that goes in either hand.
    pub fn one_hand(&self) -> bool {
        matches!(self.kind, 1 | 2)
    }

    pub fn two_hands(&self) -> bool {
        matches!(self.kind, 3 | 4)
    }

    pub fn hits_all(&self) -> bool {
        matches!(self.kind, 2 | 4)
    }
}

pub fn item_at(rom: &[u8], id: i32) -> Item {
    let at = ITEMS + (id as usize - 1) * ITEM_BYTES;
    Item {
        wearers: rom.u16(at + 8),
        kind: rom.u8(at + 10),
        bonuses: std::array::from_fn(|i| i32::from(rom.u8(at + 11 + i) as i8)),
        element: rom.u8(at + 18),
        price: rom.u16(at + 20),
        works: ability_at(rom, at),
    }
}

/// What a combination asks for: one of several ways, each a list of techniques and skills.
pub struct Need {
    pub ordered: bool,
    pub ways: Vec<Vec<i32>>,
}

pub fn combo_needs(rom: &[u8]) -> Vec<Need> {
    let mut at = COMBO_NEEDS;
    let need = |_| {
        let head = rom.u8(at);
        at += 1;
        let size = (head & 0x7f) as usize;
        let mut ways = Vec::new();
        while rom.u8(at) != 0xff && ways.len() < 64 {
            ways.push((at..at + size).map(|i| rom.u8(i)).collect());
            at += size;
        }
        at += 1;
        Need { ordered: head & 0x80 != 0, ways }
    };
    (0..COMBO_COUNT).map(need).collect()
}

/// Something learnt at a level; skills with `IS_SKILL`.
pub struct Lesson {
    pub level: i32,
    pub learns: i32,
}

/// From one level to the next the table has rows of 22 bytes; a member's first is of the level they come with.
fn level_row(rom: &[u8], member: i32, level: i32) -> Option<usize> {
    let head = LEVELS + member as usize * 6;
    let first = rom.u16(head);
    let row = rom.address(head + 2) + (level - first).max(0) as usize * 22;
    (level >= first && level < 99 && row + 22 <= rom.len()).then_some(row)
}

pub fn lessons(rom: &[u8], member: i32) -> Vec<Lesson> {
    let mut out = Vec::new();
    for level in rom.u16(LEVELS + member as usize * 6)..99 {
        let Some(row) = level_row(rom, member, level) else { break };
        let learns = [rom.u8(row + 12), rom.u8(row + 13)];
        out.extend((learns[0] > 0).then_some(Lesson { level: level + 1, learns: learns[0] }));
        out.extend((learns[1] > 0).then_some(Lesson { level: level + 1, learns: learns[1] | IS_SKILL }));
    }
    out
}

/// Experience still wanted for the next level; none at the last.
pub fn next_level(rom: &[u8], member: i32, level: i32, experience: u32) -> Option<i64> {
    let row = level_row(rom, member, level)?;
    Some((i64::from(rom.u32(row)) - i64::from(experience)).max(0))
}

/// Pixels along a portrait.
pub const FACE: usize = 48;

/// The colour numbers of a portrait, row by row.
pub fn portrait(rom: &[u8], member: i32) -> Option<Vec<u8>> {
    let from = rom.address(PORTRAITS + (member as usize + 1) * 4);
    let tiles = unpack::nemesis(rom, from, 36).filter(|t| t.len() == 36 * 32)?;
    let dot = |i: usize| {
        let (x, y) = (i % FACE, i / FACE);
        let tile = y / 8 * (FACE / 8) + x / 8;
        tiles[tile * 32 + y % 8 * 4 + x % 8 / 2] >> (if x % 2 == 0 { 4 } else { 0 }) & 15
    };
    Some((0..FACE * FACE).map(dot).collect())
}

/// The colours of the windows, in which portraits are drawn.
pub fn window_colours(rom: &[u8]) -> [Colour; 16] {
    std::array::from_fn(|i| colour(rom.u16(WINDOW_COLOURS + i * 2) as u16))
}

/// Stands for the element of the weapon in hand.
pub const WEAPONS_OWN: i32 = 16;

pub fn capital(words: &str) -> String {
    let mut rest = words.chars();
    rest.next().map_or(String::new(), |first| first.to_uppercase().chain(rest).collect())
}

pub fn small(words: &str) -> String {
    let mut rest = words.chars();
    rest.next().map_or(String::new(), |first| first.to_lowercase().chain(rest).collect())
}

pub fn element(n: i32) -> &'static str {
    ELEMENTS.get(n as usize).copied().unwrap_or("")
}

impl Ability {
    pub fn is_damage(&self) -> bool {
        self.effect == 1
    }

    pub fn is_healing(&self) -> bool {
        self.effect == 18
    }

    pub fn on_foes(&self) -> bool {
        matches!(self.target, 1 | 2)
    }

    /// What it does, in our own words. `androids`: one is in the party, whom healing passes by.
    pub fn words(&self, androids: bool) -> String {
        let who = WHO.get(self.target as usize).copied().unwrap_or("").to_string();
        let who = if androids && matches!(self.target, 4 | 5) { who + " but androids" } else { who };
        let to = if who.is_empty() { String::new() } else { format!(", {who}") };
        match self.effect {
            1 if self.element == WEAPONS_OWN => format!("Weapon damage{to}"),
            1 => format!("{} damage{to}", capital(element(self.element))),
            2 => match self.element {
                10 => format!("May destroy {}", who.replace("enem", "living enem")),
                12 => format!("May destroy {}", who.replace("enemy", "machine").replace("enemies", "machines")),
                _ => format!("May destroy {who}"),
            },
            3 => format!("Lowers attack{to}"),
            4 => format!("Lowers defence{to}"),
            6 => format!("Slows{to}"),
            7 => format!("May stop {who} from acting"),
            8 => format!("May seal techniques{to}"),
            9 => format!("Raises attack{to}"),
            10 => format!("Raises defence{to}"),
            11 => format!("Raises magic defence{to}"),
            12 => format!("Raises speed{to}"),
            13 => format!("Guards against {}{to}", ELEMENTS.get((self.power - 6) as usize).unwrap_or(&"an element")),
            14 => format!("Wakes sleepers{to}"),
            15 => format!("Restores TP{to}"),
            18 => format!("Heals{to}"),
            19 => format!("Cures poison{to}"),
            20 => format!("Cures paralysis{to}"),
            21 => format!("Revives{to}"),
            22 => format!("Revives with full HP{to}"),
            23 => format!("Revives and heals{to}"),
            25 => "Back to a town you have visited".into(),
            26 => "Straight out of the dungeon".into(),
            38 => format!("Raises aim{to}"),
            39 => format!("Undoes raised and lowered figures{to}"),
            _ => String::new(),
        }
    }

    /// The same with about how much it heals in the hands of someone of this strength.
    pub fn words_for(&self, strength: i32, androids: bool) -> String {
        let words = self.words(androids);
        if !self.is_healing() || self.power == 0 {
            return words;
        }
        words.replacen("Heals", &format!("Heals about {} HP", healing(strength, self.power, false).middle), 1)
    }
}

/// The least, the usual and the most of a result that varies by chance.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Amount {
    pub low: i32,
    pub middle: i32,
    pub high: i32,
}

pub fn damage(attack: i32, power: i32, weakness: i32, defence: i32) -> Amount {
    let of = |roll: i32| (((((roll + 8) * attack) >> 6) + attack + 2 * power) * weakness / 4 - defence).clamp(1, 999);
    Amount { low: of(0), middle: of(56), high: of(112) }
}

/// `menu`: used from the menu, where the result varies less.
pub fn healing(mental: i32, power: i32, menu: bool) -> Amount {
    let of = |roll: i32| 999.min((((roll + 8) * mental) >> 6) + mental + 2 * power) / 2;
    if menu {
        Amount { low: of(8), middle: of(56), high: of(104) }
    } else {
        Amount { low: of(0), middle: of(56), high: of(112) }
    }
}
