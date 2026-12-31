// SPDX-License-Identifier: GPL-3.0-only
//! What the game's tables make of a choice outside a battle: a promotion, a shop's shelf, a chest, a way out. Each sum
//! follows the game's own routine, named as in the disassembly.

use crate::ground::{CHAPTER, TOWN_WIDTH};
use crate::tables::ITEM_COUNT;
use crate::units::{Member, FORCE, MEMBERS, RECORD};
use shared::Bytes;

/// The records a new game starts from, 40 bytes a member; the four curves of growth; how much each member grows.
const START: i32 = 0x25154;
const CURVES: i32 = 0x26bf6;
const GROWTHS: i32 = 0x26c1a;
const PROMOTED_GROWTHS: i32 = 0x26cce;
/// Bytes: the level each member was promoted at, 0 before.
const PROMOTED_AT: i32 = 0xa16a;
/// Promotion is for the first fourteen classes, from this level; who waits stops at the other.
pub const PROMOTES_FROM: i32 = 10;
pub const PROMOTES_TO: i32 = 20;
const LAST_BASE_CLASS: i32 = 13;
/// Where attack, defence, agility, hit points and magic points are in a record.
const FIGURES: [i32; 5] = [12, 13, 14, 19, 22];

const SHELVES: i32 = 0x16f62;
const SHOPS: i32 = 24;
/// Byte: the shop last entered. Words: its list on screen, the page of six and the place on it that are marked.
const SHOP: i32 = 0xf000;
const LIST: i32 = 0xa8c0;
const LIST_LENGTH: i32 = 0xa93e;
const LIST_PAGE: i32 = 0xa940;
const LIST_PLACE: i32 = 0xa942;
/// The list of members a shop offers a purchase to: who is on it (bit 6 marks who can use the thing), how many, and the
/// place the hand is on. SF1DISASM names them; ROM $EE9A reads the buyer so.
const MEMBER_LIST: i32 = 0xcb84;
const MEMBER_LENGTH: i32 = 0xcb82;
const MEMBER_PLACE: i32 = 0xc1c4;

const TOWN_CHESTS: i32 = 0x139c6;
const FIELD_CHESTS: i32 = 0x1d68e;
const EXITS: i32 = 0x1002c;
const TOWN_COINS: [i32; 4] = [50, 70, 100, 200];
const FIELD_COINS: [i32; 9] = [50, 10, 20, 30, 40, 50, 60, 50, 60];

/// CalculateGrowthPercent: how much of a growth is reached at a level.
fn grown(rom: &[u8], growth: i32, level: i32) -> i32 {
    let mut percent = 100;
    if level <= 20 {
        let mut at = CURVES + rom.u16(CURVES + (growth >> 5 & 6));
        let (mut from, mut reached) = (1, 0);
        while level > rom.u8(at) {
            (from, reached) = (rom.u8(at), rom.u8(at + 1));
            at += 2;
        }
        percent = (level - from) * (rom.u8(at + 1) - reached) / (rom.u8(at) - from).max(1) + reached;
    }
    percent * (growth & 0x3f) / 100
}

/// Promote and CalculateInitialStatValue: the figures a promotion at `level` gives, whatever the member's are now.
fn promoted_at(rom: &[u8], id: i32, level: i32) -> [i32; 5] {
    [0, 1, 2, 3, 4].map(|i| {
        let start = rom.u8(START + id * RECORD + FIGURES[i as usize]);
        (start + grown(rom, rom.u8(GROWTHS + id * 6 + i), level)) * 85 / 100
    })
}

/// Figures are with the gear worn, in the order of `GROWS`.
#[derive(Clone, Debug, PartialEq)]
pub struct Promotion {
    pub id: i32,
    pub level: i32,
    /// The level it is reckoned at: the member's own, 10 at the least.
    pub at: i32,
    /// The priest will do it now.
    pub ready: bool,
    pub to_class: i32,
    pub now: [i32; 5],
    pub after: [i32; 5],
    /// The same promotion kept for level 20.
    pub waited: [i32; 5],
    /// About where each road stands at level 20 of the new class.
    pub later: [i32; 5],
    pub waited_later: [i32; 5],
}
say::fields!(Promotion { id, level, at, ready, to_class, now, after, waited, later, waited_later });

/// Every member still in a first class, those ready first.
pub fn promotions(rom: &[u8], ram: &[u8], members: &[Member]) -> Vec<Promotion> {
    let base = |m: &&Member| m.class_id <= LAST_BASE_CLASS && ram.u8(PROMOTED_AT + m.id) == 0 && m.id < 27;
    let promotion = |m: &Member| {
        let own = FORCE + m.id * RECORD;
        let gear = [m.attack - ram.u8(own + 12), m.defence - ram.u8(own + 13), m.agility - ram.u8(own + 14), 0, 0];
        let growth = [0, 1, 2, 3, 4].map(|i| rom.u8(PROMOTED_GROWTHS + m.id * 6 + i) & 0x3f);
        let add = |a: [i32; 5], b: [i32; 5]| [0, 1, 2, 3, 4].map(|i| a[i] + b[i]);
        let at = m.level.max(PROMOTES_FROM);
        let after = add(promoted_at(rom, m.id, at), gear);
        let waited = add(promoted_at(rom, m.id, PROMOTES_TO), gear);
        Promotion {
            id: m.id,
            level: m.level,
            at,
            ready: m.level >= PROMOTES_FROM && m.hp > 0,
            to_class: m.class_id + 16,
            now: [m.attack, m.defence, m.agility, m.max_hp, m.max_mp],
            after,
            waited,
            later: add(after, growth),
            waited_later: add(waited, growth),
        }
    };
    let mut all: Vec<Promotion> = members.iter().filter(base).map(promotion).collect();
    all.sort_by_key(|p| (!p.ready, -p.level, p.id));
    all
}

/// The open shop: what it sells, and the item its list marks.
#[derive(Clone, Debug, PartialEq)]
pub struct Shop {
    pub stock: Vec<i32>,
    pub marked: Option<i32>,
    /// The member the hand is on while the game asks who gets a purchase.
    pub buyer: Option<i32>,
}
say::fields!(Shop { stock, marked, buyer });

/// `listed`: the game's own list is on screen.
pub fn shop(rom: &[u8], ram: &[u8], listed: bool) -> Shop {
    let known = |n: &i32| *n < ITEM_COUNT;
    if listed {
        let length = ram.u16(LIST_LENGTH).min(62);
        let marked = ram.u16(LIST + (ram.u16(LIST_PAGE) * 6 + ram.u16(LIST_PLACE)) * 2);
        let stock = (0..length).map(|i| ram.u16(LIST + i * 2)).filter(known).collect();
        return Shop { stock, marked: Some(marked).filter(known), buyer: None };
    }
    let mut stock = Vec::new();
    let shop = ram.u8(SHOP);
    if shop < SHOPS {
        let first = SHELVES + SHOPS * 2 + rom.u16(SHELVES + shop * 2) + 1;
        for item in (first..first + 24).map(|at| rom.u8(at)).take_while(|&item| item != 0xff) {
            if !stock.contains(&item) {
                stock.push(item);
            }
        }
    }
    Shop { stock, marked: None, buyer: None }
}

/// The game asks who gets a purchase: whom the hand is on, and the thing its closed list still marks. The list's memory
/// serves other screens too, so a mark this shop does not sell is left out.
pub fn buying(ram: &[u8], shop: &mut Shop) {
    let marked = ram.u16(LIST + (ram.u16(LIST_PAGE) * 6 + ram.u16(LIST_PLACE)) * 2);
    shop.marked = Some(marked).filter(|item| shop.stock.contains(item));
    let place = ram.u16(MEMBER_PLACE);
    shop.buyer = (place < ram.u16(MEMBER_LENGTH).min(MEMBERS)).then(|| ram.u8(MEMBER_LIST + place) & 0x3f);
}

#[derive(Clone, Debug, PartialEq)]
pub struct Chest {
    pub x: i32,
    pub y: i32,
    /// An item, or else coins.
    pub item: Option<i32>,
    pub coins: i32,
    pub open: bool,
}
say::fields!(Chest { x, y, item, coins, open });

/// The chests of the town in memory: its chest blocks in reading order, and the chapter's list of what they hold.
pub fn town_chests(rom: &[u8], ram: &[u8]) -> Vec<Chest> {
    let (columns, rows, chapter) = (ram.u8(TOWN_WIDTH), ram.u8(TOWN_WIDTH + 1), ram.u8(CHAPTER));
    let mut out = Vec::new();
    if columns == 0 || columns * rows > 4096 || !(1..=8).contains(&chapter) {
        return out;
    }
    let list = rom.address(TOWN_CHESTS + (chapter - 1) * 4) + ram.u16(0xf8e0);
    let blocks = (0..columns * rows).map(|i| (i, ram.u16(0x52ea + i * 2) & 0x3ff)).filter(|(_, block)| *block <= 1);
    for (n, (i, block)) in (0..).zip(blocks) {
        let holds = rom.u8(list + n);
        if holds == 0x3f || holds == 0xff {
            continue;
        }
        let coins = holds & 0x80 != 0;
        out.push(Chest {
            x: i % columns,
            y: i / columns,
            item: (!coins).then_some(holds),
            coins: if coins { TOWN_COINS[holds as usize & 3] } else { 0 },
            open: block == 1,
        });
    }
    // More than a town ever holds: these words are not a town's blocks.
    if out.len() > 16 {
        out.clear();
    }
    out
}

/// The chests of the field, 32 to a chapter; the story bit of the same number says which are open.
pub fn field_chests(rom: &[u8], ram: &[u8]) -> Vec<Chest> {
    let chest = |i: i32| {
        let at = FIELD_CHESTS + (ram.u8(CHAPTER) - 1) * 128 + i * 4;
        let [region, x, y, holds] = [0, 1, 2, 3].map(|n| rom.u8(at + n));
        (region == ram.u8(CHAPTER + 1) && (x, y) != (0, 0) && holds != 0x3f).then(|| Chest {
            x,
            y,
            item: (holds < 0x40).then_some(holds),
            coins: FIELD_COINS.get((holds - 0x40) as usize).copied().unwrap_or(0),
            open: ram.u8(0x9c4e + (i >> 3)) >> (i & 7) & 1 != 0,
        })
    };
    (0..32).filter_map(chest).collect()
}

/// The squares where the leader walks off the field.
pub fn ways_out(rom: &[u8], ram: &[u8]) -> Vec<(i32, i32)> {
    let list = rom.address(rom.address(EXITS) + (ram.u8(CHAPTER) - 1) * 4);
    let all = (0..100).map(|i| list + i * 4).take_while(|&at| rom.u8(at) < 0x80);
    all.filter(|&at| rom.u8(at) == ram.u8(CHAPTER + 1)).map(|at| (rom.u8(at + 1), rom.u8(at + 2))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_hand_tells_the_buyer() {
        let mut ram = vec![0; 0x10000];
        let word = |ram: &mut [u8], at: i32, v: u16| ram[at as usize..][..2].copy_from_slice(&v.to_be_bytes());
        word(&mut ram, MEMBER_LENGTH, 3);
        word(&mut ram, MEMBER_PLACE, 1);
        ram[MEMBER_LIST as usize + 1] = 0x40 | 8;
        word(&mut ram, LIST + 2, 30);
        word(&mut ram, LIST_PLACE, 1);
        let mut shop = Shop { stock: vec![30], marked: None, buyer: None };
        buying(&ram, &mut shop);
        assert_eq!((shop.buyer, shop.marked), (Some(8), Some(30)));
        word(&mut ram, MEMBER_PLACE, 3);
        word(&mut ram, LIST + 2, 45);
        buying(&ram, &mut shop);
        assert_eq!((shop.buyer, shop.marked), (None, None));
    }
}
