// SPDX-License-Identifier: GPL-3.0-only
//! What the pages need of the cartridge, found once through the addresses in its own code: the Japanese copy has the same
//! routines and records in other places.

use crate::japanese::{is_japanese, name, shown};
use crate::pages::tables::{CHEST_LIST, ROOTS};
use mdpages::ui::Look;
use shared::Bytes;
use std::collections::{HashMap, VecDeque};

pub struct Cart {
    pub japanese: bool,
    /// The things' records, their names, and the techniques.
    items: i32,
    names: i32,
    pub techniques: i32,
    /// The text of a chest just opened, and where work RAM holds its two names, who and what.
    pub chest_text: i32,
    pub who: i32,
    pub what: i32,
    /// The routine of the cross that deals out techniques.
    pub cross: u32,
    /// The enemies' records: of the front row and of the back row.
    pub foes: Option<[i32; 2]>,
    /// What each generation starts with.
    pub starts: Option<i32>,
    /// Every scene's world.
    pub worlds: HashMap<i32, i32>,
    /// Each chest's place and contents, six bytes each.
    pub chests: Option<i32>,
    /// The look worn now: it says which names can be written.
    pub look: Option<Look>,
}

/// The techniques' own English names, by number.
const TECHNIQUES: [&str; 16] =
    ["Foi", "Zan", "Gra", "Tsu", "Res", "Gires", "Rever", "Anti", "Ner", "Rimit", "Shiza", "Deban", "Fanbi", "Forsa", "Nasak", "Shu"];

/// Where bytes like "43F9 ???????? 0246" are.
fn find(rom: &[u8], like: &str) -> Option<i32> {
    let digits: String = like.split(' ').collect();
    let byte = |i: usize| u8::from_str_radix(&digits[i..i + 2], 16).ok();
    let like: Vec<Option<u8>> = (0..digits.len()).step_by(2).map(byte).collect();
    let fits = |at: &[u8]| at.iter().zip(&like).all(|(is, want)| want.is_none_or(|w| w == *is));
    rom.windows(like.len()).position(fits).map(|at| at as i32)
}

impl Cart {
    /// None for a copy whose code is another.
    pub fn find(rom: &[u8]) -> Option<Cart> {
        if rom.len() < 0xc0000 {
            return None;
        }
        let japanese = is_japanese(rom);
        let place = |us: i32, japan: i32| if japanese { japan } else { us };
        let table = |code: i32, at: i32| {
            let to = rom.address(at + 2);
            (rom.u16(at) == code && (0x20000..=rom.len() as i32 - 0xad0).contains(&to)).then_some(to)
        };
        let items = table(0x45f9, place(0x9810, 0x97a8))?;
        let names = table(0x41f9, place(0xa9d6, 0xa99e))?;
        let techniques = table(0x41f9, place(0xc90e, 0xc974))?;
        let (message, cross) = (place(0x18098, 0x17f14), place(0xbde0, 0xbe16));
        if rom.u16(message) != 0x31fc || rom.u16(cross) != 0x297c {
            return None;
        }
        let operand = |like: &str, at: i32| find(rom, like).map(|code| rom.address(code + at));
        let front = operand("43F9 ???????? 0246 00FF DC46 3A06 E94E", 2);
        let back = operand("43F9 ???????? 0246 00FF DC46 DC46", 2);
        Some(Cart {
            japanese,
            items,
            names,
            techniques,
            chest_text: rom.u16(message + 2),
            who: rom.u16(message - 0x28),
            what: rom.u16(message - 2),
            cross: rom.u32(cross + 2),
            foes: front.zip(back).map(|(front, back)| [front, back]),
            starts: operand("41F8 C080 43F9 ????????", 6),
            worlds: worlds(rom, operand("3038 D022 41F9 ???????? D0C0 D0D0 3218 6B?? 4EB9 ???????? 42", 6), operand("41F9 ???????? 43F8 BF00 3038 D022", 2)),
            chests: rom.windows(CHEST_LIST.len()).position(|w| w == CHEST_LIST).map(|at| at as i32),
            look: None,
        })
    }

    pub fn technique(&self, rom: &[u8], index: i32) -> String {
        let number = || format!("No. {}", index + 1);
        let ours = || TECHNIQUES.get(index as usize).map_or_else(number, |n| n.to_string());
        shown(name(rom, self.techniques + index * 16, 8, self.japanese), self.look.as_ref(), ours, number)
    }

    /// Where the name of a thing is.
    pub fn name_of(&self, rom: &[u8], id: i32) -> i32 {
        self.names + rom.u16(self.items + id + 2)
    }

    /// The thing of an item word: 16 bytes at the word's middle two digits. +2 its name's place, +4 the price, +7 whom it
    /// hits (0: no weapon), +8 attack, +9 defence, +$A speed, +$B and +$C the technique it casts when used and at what
    /// strength, +$D who can wear it, by the bits of `ram::WHO`, +$E where it goes, +$F bit 4: a shot.
    pub fn piece(&self, rom: &[u8], word: i32) -> Piece {
        let id = word & 0xff0;
        let of = |n: i32| rom.u8(self.items + id + n);
        let (casts, strength) = (of(0x0b), of(0x0c));
        // It puts its own strength in the technique's place and gives the points back ($10CE2).
        let cast = (strength != 0 && casts < 0x24)
            .then(|| format!("Used in battle it casts {} at strength {strength}, for no TP.", self.technique(rom, casts >> 1)));
        Piece {
            id,
            name: shown(name(rom, self.name_of(rom, id), 16, self.japanese), self.look.as_ref(), || kind_and_number(of(0x0e), of(7), id), || "This".into()),
            price: rom.u16(self.items + id + 4),
            reach: of(7),
            attack: of(8),
            defence: of(9),
            speed: of(0x0a),
            casts,
            strength,
            cast,
            users: of(0x0d),
            place: match of(0x0e) {
                0x04 => Some(HEAD),
                0x08 => Some(RIGHT),
                0x0c => Some(BOTH),
                0x10 => Some(BODY),
                0x14 => Some(FEET),
                0x18 => Some(BUCKLE),
                _ => None,
            },
            shot: of(0x0f) & 0x10 != 0,
        }
    }
}

/// What a thing is, by where it goes and whether it hits, with its number.
fn kind_and_number(goes: i32, reach: i32, id: i32) -> String {
    let kind = match goes {
        _ if reach != 0 => "Weapon",
        0x04 => "Headgear",
        0x08 | 0x0c => "Shield",
        0x10 => "Armour",
        0x14 => "Boots",
        0x18 => "Buckle",
        _ => "Item",
    };
    format!("{kind} {}", id >> 4)
}

/// Where a thing is worn, as the low four bits of an item word have it.
pub const HEAD: i32 = 0x0;
pub const RIGHT: i32 = 0x2;
pub const LEFT: i32 = 0x4;
pub const BODY: i32 = 0x6;
pub const FEET: i32 = 0x8;
pub const BUCKLE: i32 = 0xa;
pub const BOTH: i32 = 0xc;

#[derive(Clone, Debug)]
pub struct Piece {
    pub id: i32,
    pub name: String,
    pub price: i32,
    pub reach: i32,
    pub attack: i32,
    pub defence: i32,
    pub speed: i32,
    pub casts: i32,
    pub strength: i32,
    /// The technique it casts, in words.
    pub cast: Option<String>,
    pub users: i32,
    /// None for a thing not worn.
    pub place: Option<i32>,
    pub shot: bool,
}

/// From each world's map through its doors, and through the numbers a scene has in other generations. A door is 16 bytes
/// of a scene's list: a place, the scene it leads to and what it is. The other numbers are four bytes each: generation,
/// event, number.
fn worlds(rom: &[u8], doors: Option<i32>, others: Option<i32>) -> HashMap<i32, i32> {
    let mut found = HashMap::new();
    let Some((doors, others)) = doors.zip(others) else { return found };
    let mut next: VecDeque<(i32, i32)> = ROOTS.iter().copied().zip(0..).collect();
    while let Some((scene, world)) = next.pop_front() {
        if scene & 1 != 0 || scene > 0x382 || found.contains_key(&scene) {
            continue;
        }
        found.insert(scene, world);
        let list = |table: i32| table + scene + rom.s16(table + scene);
        let own = (0..24).map(|n| list(others) + n * 4).take_while(|&at| rom.u8(at) < 0x80);
        own.for_each(|at| next.push_front((rom.u16(at + 2), world)));
        let count = (rom.s16(list(doors)) + 1).clamp(0, 24);
        next.extend((0..count).map(|n| (rom.u16(list(doors) + 2 + n * 16 + 4), world)));
    }
    found
}
