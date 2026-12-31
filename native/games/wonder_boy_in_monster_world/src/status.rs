// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show of Shion: health, gold, gear, pack and the shop, from work RAM and the cartridge's tables.
//! Addresses from the decompilation matthewkris/wbmw-decomp (port/hud.c, status.c, message.c, player.c; addresses only),
//! each confirmed with buttons on the US/Europe file.
//!
//! Work RAM is given as the US/Europe build has it (`builds::western_ram`).
//!
//! Things are numbered as the game numbers them: $00 to $1F the swords, armour, shields and boots (eight of each, best
//! first), $20 to $25 the magic, $28 to $3B the items.

use crate::builds::Build;
use crate::story::{self, OWNED, USES_FULL, WORN};
use shared::serde_json::{self, json, Value};
use shared::Bytes;
use std::collections::BTreeMap;

pub const KINDS: [&str; 4] = ["Sword", "Armour", "Shield", "Boots"];
const MAGIC: usize = 6;
pub const THINGS: usize = 0x41;
const GOLD: i32 = 0x962c;
const USES_LEFT: usize = 0x95b8;
/// The things $29 and $2A, and the level of the potion carried.
const BOTTLES: [usize; 2] = [0x959c, 0x959d];
const POTION: usize = 0x959e;
/// The house or shop last entered, kept after leaving, and the towns whose prices are 5/6.
const HOUSE: usize = 0x9965;
const CHEAPER: usize = 0x8a8b;
/// Bit 7: the message window is open.
const MESSAGE: usize = 0x8ca4;
/// The thing a shopkeeper offers, and its price.
const OFFER_THING: usize = 0x8cae;
const OFFER_PRICE: i32 = 0x8cb2;
/// Bit 7 while the attract demonstration runs.
pub const DEMONSTRATION: usize = 0x8a50;

/// The Japanese font: codes $80 to $BF are hiragana, $C0 to $FF katakana.
const KANA: &str = concat!(
    "　。「」、・をぁぃぅぇぉゃゅょっーあいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわん゛゜",
    "      ヲァィゥェォャュョッ゛アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン",
);

/// The letter with its sound mark: $FE puts the two strokes on it, $FF the circle.
fn marked(letter: char, mark: u8) -> char {
    let step = match mark {
        0xfe if letter == 'ウ' => return 'ヴ',
        0xfe => 1,
        0xff => 2,
        _ => return letter,
    };
    char::from_u32(letter as u32 + step).unwrap_or(letter)
}

/// The name of a thing: a directory long per table, a signed word per thing from the table's start, then characters,
/// ending with 0 (the routine at $1ED0, table 1). None when the bytes are not a name.
fn rom_name(build: &Build, rom: &[u8], thing: usize) -> Option<String> {
    let table = rom.u32(rom.u32(build.names[1]) as i32 + 4) as i32;
    if table <= 0 || table as usize + 0x100 > rom.len() {
        return None;
    }
    let mut at = (table + rom.s16(table + thing as i32 * 2)) as usize;
    let mut name = String::new();
    let mut mark = 0;
    for _ in 0..24 {
        let mut code = *rom.get(at)?;
        at += 1;
        if code == 0 {
            return (!name.is_empty() && mark == 0).then_some(name);
        }
        if code >= 0xfe {
            if build.kana {
                mark = code;
                continue;
            }
            code = *rom.get(at)?;
            at += 1;
        }
        let letter = match code {
            0x80.. if build.kana => KANA.chars().nth(usize::from(code - 0x80))?,
            0x20..=0x5a if build.kana => char::from(code),
            0x20..=0x7e if !build.kana => char::from(code),
            _ => return None,
        };
        name.push(marked(letter, mark));
        mark = 0;
    }
    None
}

/// The names of all things the pages show, from the cartridge, with plain ones where it fails. None for a cartridge whose
/// names do not read.
pub fn thing_names(build: &Build, rom: &[u8]) -> Option<Vec<String>> {
    rom_name(build, rom, 0x03)?;
    rom_name(build, rom, 0x2b)?;
    Some((0..THINGS).map(|thing| rom_name(build, rom, thing).unwrap_or_else(|| plain(thing))).collect())
}

/// What stands for a name that cannot be read or written.
pub fn plain(thing: usize) -> String {
    match thing {
        0..0x20 => format!("{} {}", KINDS[thing >> 3], 8 - (thing & 7)),
        0x20..0x26 => format!("Magic {}", thing - 0x1f),
        _ => format!("Item {thing:X}"),
    }
}

/// The cartridge's price of a thing ($1D92: $60 to $65 are $20 to $25's).
pub fn price(build: &Build, rom: &[u8], thing: usize) -> i32 {
    let thing = if (0x60..0x66).contains(&thing) { thing - 0x40 } else { thing };
    rom.u32(build.prices + thing as i32 * 4) as i32
}

/// In the cheaper towns a price times 5, divided by 6 ($203A).
pub fn cheaper_price(price: i32) -> i32 {
    price * 5 / 6 & 0xffff
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Stats {
    pub ap: i32,
    pub dp: i32,
    pub sp: i32,
}
say::fields!(Stats { ap, dp, sp });

/// Attack, defence and speed from the things worn, as the status screen works them out ($76E8): per kind a byte from the
/// cartridge's table, the sword's high nibble attack and its low nibble speed, the others' high nibble speed and low
/// nibble defence. A spear (swords 4 to 7) takes both hands, so the shield's defence is left out. In the small form every
/// kind counts as its eighth thing, but not in the Japanese build.
pub fn stats_of(build: &Build, rom: &[u8], worn: [u8; 4], small: bool) -> Stats {
    let mut stats = Stats::default();
    let small = small && build.small_gear;
    let two_hands = !small && (4..0x80).contains(&worn[0]);
    for kind in 0..4 {
        let thing = if small { 7 } else { worn[kind] };
        if thing & 0x80 != 0 {
            continue;
        }
        let row = build.stats + rom.s16(build.stats + kind as i32 * 2);
        let byte = rom.u8(row + i32::from(thing));
        let (high, low) = (byte >> 4, byte & 15);
        if kind == 0 {
            stats.ap += high;
            stats.sp += low;
        } else {
            stats.sp += high;
            if !(kind == 2 && two_hands) {
                stats.dp += low;
            }
        }
    }
    stats
}

pub fn worn(ram: &[u8]) -> [u8; 4] {
    std::array::from_fn(|kind| ram[WORN + kind])
}

pub fn owns(ram: &[u8], thing: usize) -> bool {
    ram[OWNED + (thing >> 3)] >> (thing & 7) & 1 != 0
}

#[derive(Clone, Debug, PartialEq)]
pub struct Slot {
    pub kind: &'static str,
    /// The names of the things of this kind owned, best first.
    pub owned: Vec<String>,
    pub worn: Option<String>,
}
say::fields!(Slot { kind, owned, worn });

#[derive(Clone, Debug, PartialEq)]
pub struct Magic {
    pub name: String,
    pub left: i32,
    pub full: i32,
}
say::fields!(Magic { name, left, full });

#[derive(Clone, Debug, PartialEq)]
pub struct Item {
    pub name: String,
    pub count: i32,
}
say::fields!(Item { name, count });

/// The totals if a thing were worn instead, and now.
#[derive(Clone, Debug, PartialEq)]
pub struct Change {
    pub now: Stats,
    pub then: Stats,
    pub owned: bool,
}
say::fields!(Change { now, then, owned });

#[derive(Clone, Debug, PartialEq)]
pub struct Offer {
    pub name: String,
    pub price: i32,
    pub afford: bool,
    pub change: Option<Change>,
}
say::fields!(Offer { name, price, afford, change });

#[derive(Clone, Debug, PartialEq)]
pub struct Seen {
    pub name: String,
    pub price: i32,
    pub afford: bool,
}
say::fields!(Seen { name, price, afford });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Shop {
    pub inside: bool,
    pub house: i32,
    pub cheaper: bool,
    /// What the shopkeeper offers now, while the talk is open.
    pub offer: Option<Offer>,
    /// What has been offered in this shop so far.
    pub seen: Vec<Seen>,
}
say::fields!(Shop { inside, house, cheaper, offer, seen });

#[derive(Clone, Debug, PartialEq)]
pub struct Visited {
    pub area: i32,
    pub rooms: Vec<i32>,
}
say::fields!(Visited { area, rooms });

/// What is kept between plays: the rooms visited and what each shop offered.
#[derive(Clone, Default)]
pub struct Records {
    pub visited: BTreeMap<i32, Vec<i32>>,
    pub shops: BTreeMap<i32, Vec<i32>>,
    pub changed: bool,
}

/// A map of number lists from a record; what is damaged is left out.
pub fn read_lists(value: &Value, most: i64) -> BTreeMap<String, Vec<i32>> {
    let numbers = |list: &Value| {
        let numbers = list.as_array().into_iter().flatten().filter_map(Value::as_i64);
        numbers.filter(|n| (0..most).contains(n)).map(|n| n as i32).collect()
    };
    value.as_object().into_iter().flatten().map(|(key, list)| (key.clone(), numbers(list))).collect()
}

impl Records {
    pub fn read(words: &str) -> Records {
        let value: Value = serde_json::from_str(words).unwrap_or_default();
        let by_number = |name: &str| read_lists(&value[name], 256).into_iter().filter_map(|(k, v)| Some((k.parse().ok()?, v))).collect();
        Records { visited: by_number("visited"), shops: by_number("shops"), changed: false }
    }

    pub fn write(&self) -> String {
        json!({ "visited": self.visited, "shops": self.shops }).to_string()
    }

    /// Adds a thing a shop offers.
    pub fn offered(&mut self, house: i32, thing: usize) {
        let list = self.shops.entry(house).or_default();
        if !list.contains(&(thing as i32)) {
            list.push(thing as i32);
            self.changed = true;
        }
    }

    fn entered(&mut self, area: i32, room: i32) {
        let rooms = self.visited.entry(area).or_default();
        if !rooms.contains(&room) {
            rooms.push(room);
            rooms.sort_unstable();
            self.changed = true;
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Status {
    /// Quarters of a heart.
    pub health: i32,
    pub largest: i32,
    pub gold: i32,
    pub goal: Option<&'static str>,
    pub stats: Stats,
    pub slots: Vec<Slot>,
    pub magic: Vec<Magic>,
    /// The A+left and A+right slots.
    pub quick: Vec<Option<String>>,
    pub items: Vec<Item>,
    pub shop: Shop,
    pub area: i32,
    pub room: i32,
    pub visited: Vec<Visited>,
}

/// Quarters of a heart in a health word: the high byte hearts, the top two bits of the low byte quarters.
fn quarters(word: i32) -> i32 {
    (word >> 8) * 4 + ((word & 0xff) >> 6)
}

/// A game is being played: not the title, not the demonstration.
pub fn in_game(ram: &[u8]) -> bool {
    let largest = ram.u16(story::LARGEST as i32);
    ram[DEMONSTRATION] & 0x80 == 0 && (0x100..=0x1000).contains(&largest) && largest & 0xff == 0
}

/// Reads Shion's state, noting in `records` the room and what a shopkeeper offers.
pub fn read(build: &Build, rom: &[u8], ram: &[u8], names: &[String], records: &mut Records) -> Status {
    let gold = ram.u32(GOLD) as i32;
    let worn = worn(ram);
    let slots = (0..4).map(|kind| {
        let owned = (0..8).filter(|i| owns(ram, kind * 8 + i)).map(|i| names[kind * 8 + i].clone()).collect();
        let on = (worn[kind] & 0x80 == 0).then(|| names[kind * 8 + usize::from(worn[kind] & 7)].clone());
        Slot { kind: KINDS[kind], owned, worn: on }
    });
    let magic = (0..MAGIC).filter_map(|k| {
        let (full, left) = (i32::from(ram[USES_FULL + k]), i32::from(ram[USES_LEFT + k]));
        (full != 0 || left != 0).then(|| Magic { name: names[0x20 + k].clone(), left, full })
    });
    let quick = [0, 1].map(|i| {
        let thing = match usize::from(ram[story::SLOTS + i]) {
            12 => Some(0x28),
            v @ 0..MAGIC => Some(0x20 + v),
            v @ 8..12 => Some(0x2b + v - 8),
            _ => None,
        };
        thing.map(|t| names[t].clone())
    });
    let potion = usize::from(ram[POTION]);
    let carried = [(0x28, ram[story::OCARINA]), (0x29, ram[BOTTLES[0]]), (0x2a, ram[BOTTLES[1]])]
        .into_iter()
        .chain((potion < 4).then_some((0x2b + potion, 1)))
        .chain((0..12).map(|i| (0x30 + i, ram[story::ITEMS + i])));
    let items = carried.filter(|&(_, n)| n > 0 && n < 0x80).map(|(t, n)| Item { name: names[t].clone(), count: i32::from(n) });

    let (area, room) = (i32::from(ram[story::AREA]), i32::from(ram[story::ROOM]));
    records.entered(area, room);

    // An offer is believed only while the talk is open and its price is the cartridge's, so that a figure left from an
    // earlier talk is never shown.
    let inside = ram[story::PLACE] & 0x10 != 0;
    let house = i32::from(ram[HOUSE]);
    let cheaper = ram[CHEAPER] != 0;
    let small = ram[story::FORM] & 0x10 != 0;
    let stats = stats_of(build, rom, worn, small);
    let mut offer = None;
    if inside && ram[MESSAGE] & 0x80 != 0 && ram[story::PLACE] & 0x08 != 0 {
        let thing = usize::from(ram[OFFER_THING]);
        let thing = if (0x60..0x66).contains(&thing) { thing - 0x40 } else { thing };
        let asked = ram.u32(OFFER_PRICE) as i32;
        let full = (thing < THINGS).then(|| price(build, rom, thing));
        if asked > 0 && full.is_some_and(|full| asked == full || asked == cheaper_price(full)) {
            let change = (thing < 0x20).then(|| {
                let mut tried = worn;
                tried[thing >> 3] = (thing & 7) as u8;
                Change { now: stats, then: stats_of(build, rom, tried, false), owned: owns(ram, thing) }
            });
            offer = Some(Offer { name: names[thing].clone(), price: asked, afford: gold >= asked, change });
            records.offered(house, thing);
        }
    }
    let seen = records.shops.get(&house).filter(|_| inside).into_iter().flatten().filter_map(|&thing| {
        let name = names.get(thing as usize)?.clone();
        let full = price(build, rom, thing as usize);
        let price = if cheaper { cheaper_price(full) } else { full };
        Some(Seen { name, price, afford: gold >= price })
    });
    let seen = seen.collect();

    Status {
        health: quarters(ram.u16(story::HEALTH as i32)),
        largest: quarters(ram.u16(story::LARGEST as i32)),
        gold,
        goal: story::route_goal(build, rom, ram),
        stats,
        slots: slots.collect(),
        magic: magic.collect(),
        quick: quick.into(),
        items: items.collect(),
        shop: Shop { inside, house, cheaper, offer, seen },
        area,
        room,
        visited: records.visited.iter().map(|(&area, rooms)| Visited { area, rooms: rooms.clone() }).collect(),
    }
}
