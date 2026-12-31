// SPDX-License-Identifier: GPL-3.0-only
//! The four characters, read from work RAM: four records $96 bytes apart from $FF912C, checked against the game's own
//! inventory screen, with the places the public Action Replay list names (gamegenie.53lu.com) as the start. In a record:
//! +$00 the class in the low three bits (1 to 7 in the order of the game's own list), +$02 the name (ASCII, ended by 0),
//! +$1E what the two hands hold, +$20 and +$22 the place (words; pixels outdoors), +$26 the level in the low four bits,
//! +$27 hit points, +$28 the most hit points, +$2A gold (word), +$2C the bag, +$34 the spells prepared, +$52 to +$57 the
//! six attributes, +$58 experience (long).
//!
//! In a first-person dungeon the leader's place is also at $FFDC5E (x) and $FFDC60 (y), 8 to a square with 3 added, y
//! growing southwards, and the facing is the word $FFDC62: 0 north, 1 east, 2 south, 3 west.

use shared::Bytes;

pub const PARTY: i32 = 0x912c;
pub const RECORD_BYTES: i32 = 0x96;
pub const MEMBERS: i32 = 4;
pub const CLASS: i32 = 0x00;
pub const NAME: i32 = 0x02;
pub const LEVEL: i32 = 0x26;
pub const HP: i32 = 0x27;
pub const HP_MAX: i32 = 0x28;
const GOLD: i32 = 0x2a;
const ATTRIBUTES: i32 = 0x52;
const EXPERIENCE: i32 = 0x58;
pub const DUNGEON_X: i32 = 0xdc5e;
pub const DUNGEON_Y: i32 = 0xdc60;
pub const DUNGEON_FACING: i32 = 0xdc62;

/// By number, in the order of the game's own list.
pub const CLASSES: [&str; 8] = ["", "Cleric", "Fighter", "Magic-User", "Thief", "Dwarf", "Elf", "Halfling"];

#[derive(Clone, Debug, PartialEq)]
pub struct MemberView {
    pub(crate) slot: usize,
    pub name: String,
    pub job: &'static str,
    pub level: i32,
    pub hp: i32,
    pub hp_max: i32,
    /// Strength, intelligence, wisdom, dexterity, constitution, charisma.
    pub attributes: Vec<i32>,
    pub experience: u32,
    pub gold: i32,
}
say::fields!(MemberView { name, job, level, hp, hp_max, attributes, experience, gold });

/// One of the party as the journal follows them.
#[derive(Clone, Debug, PartialEq)]
pub struct Followed {
    pub name: String,
    pub level: i32,
    pub down: bool,
}

/// Who has risen to a level, and who has fallen.
#[derive(Default)]
pub struct News {
    pub level: Vec<(String, i32)>,
    pub fell: Vec<String>,
}

/// What changed between two looks at the party. The game moves its records about, so members are known by name; those who
/// share a name are taken from the highest level down.
pub fn party_news(before: &[Followed], after: &[Followed]) -> News {
    let mut out = News::default();
    for (i, Followed { name, .. }) in after.iter().enumerate() {
        if after[..i].iter().any(|m| m.name == *name) {
            continue;
        }
        let levels = |party: &[Followed]| {
            let mut levels: Vec<i32> = party.iter().filter(|m| m.name == *name).map(|m| m.level).collect();
            levels.sort_by(|a, b| b.cmp(a));
            levels
        };
        let down = |party: &[Followed]| party.iter().filter(|m| m.name == *name && m.down).count();
        let then = levels(before);
        for (i, level) in levels(after).into_iter().enumerate() {
            if then.get(i).is_some_and(|&then| level > then) {
                out.level.push((name.clone(), level));
            }
        }
        if !then.is_empty() {
            out.fell.extend((down(before)..down(after)).map(|_| name.clone()));
        }
    }
    out
}

/// The party. A record with no name or no class is left out.
pub fn party_view(ram: &[u8]) -> Vec<MemberView> {
    (0..MEMBERS).filter_map(|i| member(ram, i)).collect()
}

fn member(ram: &[u8], slot: i32) -> Option<MemberView> {
    let base = PARTY + slot * RECORD_BYTES;
    let job = CLASSES[ram.u8(base + CLASS) as usize & 7];
    let letters: Vec<u8> = (0..16).map(|k| ram.u8(base + NAME + k) as u8).take_while(|&b| b != 0).collect();
    let readable = letters.iter().all(|b| (32..=126).contains(b));
    let name = String::from_utf8(letters).ok().filter(|_| readable)?.trim().to_string();
    let hp_max = ram.u8(base + HP_MAX);
    if name.is_empty() || job.is_empty() || hp_max == 0 {
        return None;
    }
    Some(MemberView {
        slot: slot as usize,
        name,
        job,
        level: ram.u8(base + LEVEL) & 15,
        hp: ram.u8(base + HP),
        hp_max,
        attributes: (0..6).map(|i| ram.u8(base + ATTRIBUTES + i)).collect(),
        experience: ram.u32(base + EXPERIENCE),
        gold: ram.u16(base + GOLD),
    })
}
