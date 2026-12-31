// SPDX-License-Identifier: GPL-3.0-only
//! The thing under the cursor of a shop's list, what it changes for each member, and the prices of the Clone Lab
//! (`Win_StoreInventory`, `SetCharEquipment`, `CheckIfDoublePrice` and $ADBE, $AC42 of jon13doe/SEGA_ps2_disasm).

use mdpages::say;
use super::arts::{CURSOR, WINDOW, WINDOW_KIND, WINDOW_OPENS};
use crate::pages::tables::{ITEM_KINDS, TOOL_EFFECTS, WORN_SLOTS};
use crate::ram::*;
use shared::Bytes;

/// 16 bytes for each thing: ten letters, the price, the kind, who can wear it (a bit for each member), attack, defence.
pub const ITEMS: i32 = 0x12d68;
const PRICE: i32 = 10;
const KIND: i32 = 12;
const WEARERS: i32 = 13;
const ADDS_ATTACK: i32 = 14;
const ADDS_DEFENCE: i32 = 15;
/// Six things for each shop.
const STOCK: i32 = 0x1160e;
const SHOPS: i32 = 22;
/// The agility each pair of shoes adds.
const FOOTWEAR: i32 = 0xae1c;
const SHOES: core::ops::RangeInclusive<i32> = 0x3f..=0x46;
/// The kind of shop, and the shop.
const SHOP_KIND: i32 = 0xf760;
const SHOP: i32 = 0xf766;
const MAGIC_CAP: i32 = 0x29;
const TWO_HANDED: i32 = 3;
/// Tools, by number.
const MONOMATE: i32 = 0x11;
const DIMATE: i32 = 0x12;
const TRIMATE: i32 = 0x13;
const ANTIDOTE: i32 = 0x14;
const STAR_MIST: i32 = 0x15;
const MOON_DEW: i32 = 0x16;

#[derive(Clone, Debug, PartialEq)]
pub struct Change {
    pub stat: &'static str,
    pub now: i32,
    pub after: i32,
    pub difference: i32,
}
say::fields!(Change { stat, now, after, difference });

/// One place where the thing can be worn.
#[derive(Clone, Debug, PartialEq)]
pub struct Way {
    pub slot: &'static str,
    pub replaces: Vec<String>,
    pub changes: Vec<Change>,
}
say::fields!(Way { slot, replaces, changes });

#[derive(Clone, Debug, PartialEq)]
pub struct Buyer {
    pub name: String,
    pub can_use: bool,
    pub inventory_full: bool,
    pub options: Vec<Way>,
}
say::fields!(Buyer { name, can_use, inventory_full, options });

#[derive(Clone, Debug, PartialEq)]
pub struct Shop {
    pub id: i32,
    pub name: String,
    pub kind: &'static str,
    pub price: i32,
    pub meseta: i32,
    pub affordable: bool,
    pub members: Vec<Buyer>,
}
say::fields!(Shop { id, name, kind, price, meseta, affordable, members });

#[derive(Clone, Debug, PartialEq)]
pub struct Patient {
    pub name: String,
    pub hp: i32,
    pub max: i32,
    pub result: String,
    pub good: bool,
    pub bag: i32,
}
say::fields!(Patient { name, hp, max, result, good, bag });

#[derive(Clone, Debug, PartialEq)]
pub struct Tool {
    pub name: String,
    pub effect: String,
    pub price: i32,
    pub meseta: i32,
    pub held: usize,
    pub members: Vec<Patient>,
}
say::fields!(Tool { name, effect, price, meseta, held, members });

#[derive(Clone, Debug, PartialEq)]
pub struct Fallen {
    pub name: String,
    pub level: i32,
    pub hp: i32,
    pub max: i32,
    /// 0 for one who stands.
    pub cost: i32,
}
say::fields!(Fallen { name, level, hp, max, cost });

#[derive(Clone, Debug, PartialEq)]
pub struct Clones {
    pub meseta: i32,
    pub total: i32,
    pub members: Vec<Fallen>,
}
say::fields!(Clones { meseta, total, members });

pub fn item_name(rom: &[u8], id: i32) -> String {
    if id == 0 {
        return "Empty".into();
    }
    let mut name = String::new();
    for i in 0..10 {
        name.push(match rom.u8(ITEMS + id * 16 + i) as u8 {
            0xc4 => break,
            c @ 11..=36 => (b'A' + c - 11) as char,
            c @ 37..=62 => (b'a' + c - 37) as char,
            c @ 1..=10 => (b'0' + c - 1) as char,
            0x46 => '-',
            0 => ' ',
            _ => return String::new(),
        });
    }
    name.trim().into()
}

/// The cartridge has the tables where this file reads them.
pub fn reads(rom: &[u8]) -> bool {
    rom.len() == 0xc0000 && rom.address(0xf962) == ITEMS && rom.address(0x105c8) == STOCK && rom.address(0xad7e) == FOOTWEAR
}

/// A shop's list or the counter is on the screen.
fn in_shop(ram: &[u8]) -> bool {
    ram.u8(MODE) & 0x1c == 0x10
}

fn under_cursor(rom: &[u8], ram: &[u8]) -> Option<i32> {
    let list = in_shop(ram) && ram.u16(WINDOW_OPENS) == 0 && ram.u16(WINDOW) == 0x28 && ram.u16(WINDOW_KIND) == 2;
    let (row, shop) = (ram.u8(CURSOR), ram.u16(SHOP));
    let id = rom.u8(STOCK + 6 * shop + row);
    (list && shop < SHOPS && row < 6 && (1..=0x7f).contains(&id)).then_some(id)
}

/// Dezolis asks double of a leader in the Magic Cap.
fn price(rom: &[u8], ram: &[u8], id: i32) -> i32 {
    let double = ram.u16(PLANET) != 0 && ram.u8(RECORDS + WORN) == MAGIC_CAP;
    rom.u16(ITEMS + id * 16 + PRICE) * if double { 2 } else { 1 }
}

/// What the five things worn add to attack, defence and agility. A two-handed weapon stands in both hands, and the game
/// adds it twice.
fn adds(rom: &[u8], worn: [i32; 5]) -> [i32; 3] {
    let sum = |of: i32| worn.iter().filter(|&&id| id != 0).map(|id| rom.u8(ITEMS + id * 16 + of)).sum();
    let feet = worn[4];
    [sum(ADDS_ATTACK), sum(ADDS_DEFENCE), if SHOES.contains(&feet) { rom.u8(FOOTWEAR + feet - SHOES.start()) } else { 0 }]
}

/// The figures as the game would draw them with `id` in the slots `to`.
fn way(rom: &[u8], ram: &[u8], at: i32, worn: [i32; 5], id: i32, to: &[usize]) -> Way {
    let mut next = worn;
    let mut replaces = Vec::new();
    for &slot in to {
        let old = next[slot];
        if old != 0 {
            replaces.push(item_name(rom, old));
            // One two-handed weapon leaves both hands, even when replacing just one hand.
            if matches!(slot, 1 | 2) && rom.u8(ITEMS + old * 16 + KIND) & 7 == TWO_HANDED {
                next[1] = 0;
                next[2] = 0;
            }
        }
        next[slot] = id;
    }
    let (before, after) = (adds(rom, worn), adds(rom, next));
    let now = [ATTACK, DEFENCE, AGILITY].map(|of| ram.u16(at + of));
    let change = |i: usize| {
        let after = (now[i] - before[i] + after[i]) & 0xffff;
        Change { stat: ["Attack", "Defence", "Agility"][i], now: now[i], after, difference: after - now[i] }
    };
    Way {
        slot: if to.len() == 2 { "Both hands" } else { WORN_SLOTS[to[0]] },
        replaces: if replaces.is_empty() { vec!["Empty".into()] } else { replaces },
        changes: (0..3).map(change).collect(),
    }
}

/// Armour and weapons.
pub fn shop(rom: &[u8], ram: &[u8]) -> Option<Shop> {
    if !matches!(ram.u16(SHOP_KIND), 5 | 6) || !reads(rom) {
        return None;
    }
    let id = under_cursor(rom, ram)?;
    let (kind, name) = (rom.u8(ITEMS + id * 16 + KIND) & 7, item_name(rom, id));
    if !(1..=5).contains(&kind) || name.is_empty() {
        return None;
    }
    let (price, meseta) = (price(rom, ram, id), ram.u32(MESETA) as i32);
    let to: &[&[usize]] = match kind {
        2 => &[&[1], &[2]],
        TWO_HANDED => &[&[1, 2]],
        1 => &[&[0]],
        4 => &[&[3]],
        _ => &[&[4]],
    };
    let buyer = |at: i32| {
        let name = member_name(ram, at);
        let can_use = rom.u8(ITEMS + id * 16 + WEARERS) >> ((at - RECORDS) / RECORD_BYTES) & 1 != 0;
        let worn = std::array::from_fn(|i| ram.u8(at + WORN + i as i32) & 0x7f);
        let options = to.iter().filter(|_| can_use).map(|to| way(rom, ram, at, worn, id, to)).collect();
        (!name.is_empty()).then_some(Buyer { name, can_use, inventory_full: ram.u8(at + CARRIED) >= 16, options })
    };
    Some(Shop {
        id,
        name,
        kind: if kind == 2 && ram.u16(SHOP_KIND) == 6 { "Hand armour" } else { ITEM_KINDS[kind as usize] },
        price,
        meseta,
        affordable: price <= meseta,
        members: members(ram).into_iter().map(buyer).collect::<Option<_>>()?,
    })
}

/// Cures and pipes: what the one under the cursor would do for each member now ($9FC0 on; $9FFE and $A00A hold amounts).
pub fn tool(rom: &[u8], ram: &[u8]) -> Option<Tool> {
    if ram.u16(SHOP_KIND) != 7 || !reads(rom) {
        return None;
    }
    let id = under_cursor(rom, ram).filter(|id| (0x0e..=MOON_DEW).contains(id))?;
    let heals = match id {
        MONOMATE => rom.u16(0x9ffe),
        DIMATE => rom.u16(0xa00a),
        TRIMATE | STAR_MIST => 9999,
        _ => 0,
    };
    let members = members(ram);
    let held = members.iter().map(|at| (0..16).filter(|i| ram.u8(at + BAG + i) & 0x7f == id).count()).sum();
    let patient = |&at: &i32| {
        let (hp, max) = (ram.u16(at + HP), ram.u16(at + HP_MOST));
        let gain = heals.min(max - hp);
        let (result, good) = match id {
            ANTIDOTE if ram.u8(at + STATUS) & POISONED != 0 => ("Cures poison".into(), true),
            ANTIDOTE => ("No poison".into(), false),
            MOON_DEW if hp == 0 => (format!("Revives, {max} HP"), true),
            MOON_DEW => ("Alive".into(), false),
            _ if heals == 0 => (String::new(), false),
            _ if hp == 0 => ("Fallen".into(), false),
            _ if gain == 0 => ("Full".into(), false),
            _ => (format!("+{gain} HP"), true),
        };
        Patient { name: member_name(ram, at), hp, max, result, good, bag: ram.u8(at + CARRIED) }
    };
    Some(Tool {
        name: item_name(rom, id),
        effect: TOOL_EFFECTS.get(id).map_or_else(|| format!("Gives one member up to {heals} HP."), |e| e.to_string()),
        price: price(rom, ram, id),
        meseta: ram.u32(MESETA) as i32,
        held,
        members: members.iter().map(patient).collect(),
    })
}

/// The Clone Lab: so much for each level of a fallen member ($B768), who comes back with full hit points ($B73C).
pub fn clones(rom: &[u8], ram: &[u8]) -> Option<Clones> {
    if !in_shop(ram) || ram.u16(SHOP_KIND) != 3 || !reads(rom) || rom.u16(0xb76a) != 0xc0fc {
        return None;
    }
    let each = rom.u16(0xb76c);
    let fallen = |at: i32| {
        let (hp, level) = (ram.u16(at + HP), ram.u16(at + LEVEL));
        Fallen { name: member_name(ram, at), level, hp, max: ram.u16(at + HP_MOST), cost: if hp == 0 { level * each } else { 0 } }
    };
    let members: Vec<Fallen> = members(ram).into_iter().map(fallen).collect();
    Some(Clones { meseta: ram.u32(MESETA) as i32, total: members.iter().map(|m| m.cost).sum(), members })
}
