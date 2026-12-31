// SPDX-License-Identifier: GPL-3.0-only
//! What a member's figures would be with another thing worn, and the thing a shop's list points at.

use super::ram::{self, record};
use super::rom::{self, capital, item_at, letter, small, Item};
use super::sheets::member_name;
use crate::pages::tables::{find, EFFECTS, KINDS, STATS};
use mdpages::beside::{Helper, Note, Rect};
use mdpages::{say, Bytes};

#[derive(Clone, Debug, PartialEq)]
pub struct Change {
    pub stat: &'static str,
    pub now: i32,
    pub after: i32,
    pub difference: i32,
}
say::fields!(Change { stat, now, after, difference });

/// What the other hand would give, where that is not the same.
#[derive(Clone, Debug, PartialEq)]
pub struct Hand {
    pub slot: &'static str,
    pub replaces: Vec<String>,
    pub changes: Vec<Change>,
}
say::fields!(Hand { slot, replaces, changes });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Compared {
    pub name: String,
    pub can_use: bool,
    pub equipped: bool,
    pub slot: &'static str,
    /// What is taken off for it.
    pub replaces: Vec<String>,
    pub changes: Vec<Change>,
    /// For a weapon of one hand: the left hand, when the fields above (the right) do not hold for it too.
    pub other: Option<Hand>,
    /// Nobody gains more by it.
    pub best: bool,
}
say::fields!(Compared { name, can_use, equipped, slot, replaces, changes, other, best });

/// A copy of a sword that is only carried, never worn.
pub const CARRIED: i32 = 0x8a;

/// A name in the game's own capitals; empty for one that is no name.
fn plain_name(rom: &[u8], id: i32) -> String {
    let name = rom[rom::ITEM_NAMES..].split(|&b| b == 0xfe).nth(id as usize - 1).filter(|n| n.len() <= 10).unwrap_or(&[]);
    name.iter().map(|&b| letter(b)).collect::<String>().trim().to_string()
}

/// Strength, mental, agility, dexterity, attack, defence and magic defence with these things worn.
pub fn figures(rom: &[u8], ram: &[u8], member: i32, worn: &[u8]) -> [i32; 7] {
    let base = record(member);
    let mut out = [0x18, 0x1b, 0x1e, 0x21, 0x18, 0x1e, 0x1b].map(|at| ram.u8(base + at));
    for &id in worn.iter().filter(|&&id| id > 0) {
        let bonus = item_at(rom, id.into()).bonuses;
        for i in 0..4 {
            out[i] = (out[i] + bonus[i]) & 255;
        }
        for (to, from, own) in [(4, 0, 4), (5, 2, 5), (6, 1, 6)] {
            out[to] += bonus[from] + bonus[own];
        }
    }
    out
}

/// What wearing a thing changes for a member. `next` is what is worn then, when the game has settled it;
/// with no thing at all, 0, it is what is left after one is taken off. Without `next` a weapon of one hand is
/// tried in both.
pub fn compare(rom: &[u8], ram: &[u8], member: i32, id: i32, next: Option<[u8; 4]>) -> Compared {
    let base = record(member);
    let worn: [u8; 4] = std::array::from_fn(|i| ram.u8(base + ram::WORN + i) as u8);
    let item = (id > 0).then(|| item_at(rom, id));
    let mut row = Compared {
        name: member_name(ram, member),
        can_use: item.as_ref().is_none_or(|i| i.wearers >> member & 1 != 0),
        equipped: id > 0 && worn.contains(&(id as u8)),
        ..Compared::default()
    };
    if !row.can_use {
        return row;
    }
    let kind = item.as_ref().map_or(0, |i| i.kind);
    let place = match kind {
        7 => 3,
        6 => 2,
        5 => 1,
        _ => 0,
    };
    let two = |id: u8| id > 0 && item_at(rom, id.into()).two_hands();
    // What is worn once the piece is in this place.
    let put_in = |place: usize| {
        let mut after = worn;
        after[place] = id as u8;
        if matches!(kind, 3 | 4) {
            after[1] = 0;
        } else if place == 1 && two(worn[0]) {
            after[0] = 0;
        }
        after
    };
    let outcome = |after: [u8; 4], place: usize| {
        let moved: Vec<usize> = (0..4).filter(|&i| after[i] != worn[i]).collect();
        let put = if id > 0 { moved.iter().copied().find(|&i| i32::from(after[i]) == id).unwrap_or(place) } else { moved.first().copied().unwrap_or(0) };
        let slot = if put < 2 && matches!(kind, 3 | 4) { "Both hands" } else { ["Right", "Left", "Head", "Body"][put] };
        let taken = std::iter::once(put).chain(moved.into_iter().filter(|&i| i != put)).filter(|&i| worn[i] > 0);
        let mut replaces: Vec<String> = taken.map(|i| plain_name(rom, worn[i].into())).collect();
        if replaces.is_empty() {
            replaces.push("Empty".into());
        }
        let (before, then) = (figures(rom, ram, member, &worn), figures(rom, ram, member, &after));
        let change = |i: usize| Change { stat: STATS[i], now: before[i], after: then[i], difference: then[i] - before[i] };
        let changes = (0..7).filter(|&i| before[i] != then[i]).map(change).collect();
        Hand { slot, replaces, changes }
    };
    let first = outcome(next.unwrap_or_else(|| put_in(place)), place);
    let left = (next.is_none() && item.as_ref().is_some_and(Item::one_hand)).then(|| outcome(put_in(1), 1));
    row.other = left.filter(|left| left.changes != first.changes);
    Compared { slot: first.slot, replaces: first.replaces, changes: first.changes, ..row }
}

/// Marks who gains most in attack and defence.
pub fn mark_best(members: &mut [Compared]) {
    let sum = |changes: &[Change]| changes.iter().filter(|c| matches!(c.stat, "ATK" | "DEF" | "MDF")).map(|c| c.difference).sum::<i32>();
    // With a choice of hand, the better one counts.
    let gain = |m: &Compared| m.other.as_ref().map_or(sum(&m.changes), |other| sum(&m.changes).max(sum(&other.changes)));
    let best = members.iter().map(gain).max().unwrap_or(0);
    for m in members {
        m.best = best > 0 && gain(m) == best;
    }
}

/// What gear does beside its figures.
pub fn traits(item: &Item) -> String {
    let mut parts: Vec<String> = Vec::new();
    parts.extend(item.hits_all().then(|| "Hits all enemies".into()));
    if item.kind <= 4 && item.element > 1 && !rom::element(item.element).is_empty() {
        parts.push(format!("{} element", capital(rom::element(item.element))));
    }
    parts.extend(item.two_hands().then(|| "Takes both hands".into()));
    if item.works.effect != 0 {
        parts.push(format!("Used in battle: {}", small(&item.works.words(false))));
    }
    parts.join(". ")
}

/// The thing a shop's list points at.
#[derive(Clone, Debug, PartialEq)]
pub struct Shop {
    pub id: i32,
    pub name: String,
    pub kind: &'static str,
    pub price: i32,
    pub meseta: u32,
    pub affordable: bool,
    /// How many are in the bag, and how many are worn.
    pub carried: usize,
    pub worn: usize,
    pub selling: bool,
    pub effect: &'static str,
    pub traits: Option<String>,
    pub members: Vec<Compared>,
    /// For the small box beside the list, while the player buys something that one of them can equip.
    pub helper: Option<Helper>,
}
say::fields!(Shop { id, name, kind, price, meseta, affordable, carried, worn, selling, effect, traits, members });

/// The cursor of a shop's list: whether the player is selling, and the row. None while no list is open.
fn cursor(ram: &[u8]) -> Option<(bool, usize)> {
    let open = ram::mode(ram) == ram::MODE_MAP && ram::routine(ram) == ram::SHOP;
    if !open || ram.u32(0xec94) != 0x69448 || ram.u8(0xec9b) & 1 == 0 {
        return None;
    }
    let (window, row) = (ram.u16(0xec90), ram.u8(0xeca0));
    let found = match ram.u8(0xec9f) {
        0 => window >= 7 && row < 13 - window && row < ram.u16(0xe3f4),
        1 => {
            let (page, last) = (ram.u16(0xe3e2), ram.u16(0xe3e6));
            let rows = if page == last { ram.u16(0xe3e4) + 1 } else { 8 };
            page <= last && last < 5 && rows <= 8 && row < rows && window == 21 + 8 * page - rows
        }
        _ => false,
    };
    found.then_some((ram.u8(0xec9f) == 1, row as usize))
}

/// The purse, who can equip it, and the talk.
const WINDOWS: [Rect; 3] = [Rect::new(16, 16, 104, 24), Rect::new(32, 56, 72, 96), Rect::new(24, 160, 272, 48)];

fn helper(rom: &[u8], ram: &[u8], row: i32, members: &[Compared]) -> Option<Helper> {
    let note = |c: &Change| Note { text: format!("{} {}", c.stat, c.difference.abs()), dir: c.difference.signum(), arrow: true };
    let word = |text: &str| vec![Note { text: text.into(), dir: 0, arrow: false }];
    let notes = |changes: &[Change], none: &str| if changes.is_empty() { word(none) } else { changes.iter().map(note).collect() };
    // One line a member, or one for each hand where they differ.
    let line = |m: &Compared| match &m.other {
        None => vec![(m.name.clone(), notes(&m.changes, if m.equipped { "worn" } else { "same" }))],
        Some(other) => [("right", &m.changes), ("left", &other.changes)]
            .map(|(hand, changes)| (m.name.clone(), [word(hand), notes(changes, "same")].concat()))
            .into(),
    };
    let lines: Vec<_> = members.iter().filter(|m| m.can_use).flat_map(line).collect();
    // A window in the game's table: its size inside the frame, then its corner, in tiles.
    let [width, height, x, y] = std::array::from_fn(|n| rom.u8(0x69448 + 8 * ram.u16(0xec90) as usize + n));
    let list = Rect::new(8 * x, 8 * y, 8 * (width + 2), 8 * (height + 2));
    let clear = std::iter::once(list).chain(WINDOWS).collect();
    (!lines.is_empty()).then(|| Helper { row: Rect::new(8 * (x + 1), 8 * (y + 1 + 2 * row), 8 * width, 8), clear, lines })
}

/// Whether a shop's list can be read with this cartridge.
pub fn shop_fits(rom: &[u8]) -> bool {
    rom.u16(0x18c) == 0x3030 && rom::tables_fit(rom)
}

pub fn shop(rom: &[u8], ram: &[u8]) -> Option<Shop> {
    let (selling, row) = cursor(ram)?;
    if !shop_fits(rom) {
        return None;
    }
    let (list, length) = (ram.address(0xe3f0), ram.u16(0xe3f4) as usize);
    if !selling && (list < 0x681a4 || list + length > 0x682a2 || length > 6 || rom.u8(list + length) != 255) {
        return None;
    }
    let id = if selling { ram.u8(ram::BAG + 8 * ram.u8(0xe3e3) as usize + row) } else { rom.u8(list + row) };
    if !(1..=rom::ITEM_COUNT).contains(&id) {
        return None;
    }
    let item = item_at(rom, id);
    let price = if selling { item.price / 2 } else { item.price };
    let name = plain_name(rom, id);
    if name.is_empty() || !selling && price != ram.u16(0xe3f8) {
        return None;
    }
    let party = ram::party(ram);
    let gear = item.is_gear() && id != CARRIED;
    let mut members: Vec<Compared> = Vec::new();
    for &member in party.iter().filter(|_| gear) {
        let row = compare(rom, ram, member, id, None);
        members.push(if selling { Compared { replaces: Vec::new(), changes: Vec::new(), slot: "", other: None, ..row } } else { row });
    }
    mark_best(&mut members);
    let helper = helper(rom, ram, row as i32, &members).filter(|_| !selling);
    let is_it = |b: &&u8| i32::from(**b) == id;
    let meseta = ram.u32(ram::MESETA);
    Some(Shop {
        id,
        name,
        kind: if gear { KINDS[item.kind as usize] } else { "Item" },
        price,
        meseta,
        affordable: price as u32 <= meseta,
        carried: ram::bag(ram).iter().filter(is_it).count(),
        worn: party.iter().map(|&m| ram[record(m) + ram::WORN..][..4].iter().filter(is_it).count()).sum(),
        selling,
        effect: if selling {
            if item.kind == 9 || price == 0 { "Cannot sell" } else { "Lose one from the bag" }
        } else if gear {
            ""
        } else {
            find(EFFECTS, id).unwrap_or("")
        },
        traits: Some(traits(&item)).filter(|t| gear && !t.is_empty()),
        members,
        helper,
    })
}

#[cfg(test)]
mod tests {
    use super::super::camp::camp;
    use super::*;

    // Made-up things: knife A, sword B, shield C, two-handed D, claw E, shield F, and G with the carried copy's number.
    const A: i32 = 1;
    const B: i32 = 2;
    const C: i32 = 3;
    const D: i32 = 4;
    const E: i32 = 5;
    const F: i32 = 6;

    /// Each thing: its number, kind, attack and defence.
    fn rom() -> Vec<u8> {
        let mut rom = vec![0; 0x2b0000];
        let things = [(A, 1, 2, 0), (B, 1, 5, 0), (C, 5, 0, 4), (D, 3, 10, 0), (E, 2, 4, 0), (F, 5, 0, 6), (CARRIED, 1, 3, 0)];
        for (id, kind, attack, defence) in things {
            let at = 0x2a8e28 + (id as usize - 1) * 22;
            rom[at + 9] = 1;
            rom[at + 10] = kind;
            rom[at + 15] = attack;
            rom[at + 16] = defence;
        }
        for (i, b) in [1, 0xfe, 2, 0xfe, 3, 0xfe, 4, 0xfe, 5, 0xfe, 6, 0xfe].into_iter().enumerate() {
            rom[rom::ITEM_NAMES + i] = b;
        }
        rom
    }

    /// The first member, wearing these in the right and left hand.
    fn wearing(right: i32, left: i32) -> Vec<u8> {
        let mut ram = vec![0; 0x10000];
        ram[record(0) + ram::WORN] = right as u8;
        ram[record(0) + ram::WORN + 1] = left as u8;
        ram
    }

    /// Attack and defence gained.
    fn gains(changes: &[Change]) -> (i32, i32) {
        let of = |stat| changes.iter().find(|c| c.stat == stat).map_or(0, |c| c.difference);
        (of("ATK"), of("DEF"))
    }

    #[test]
    fn a_weapon_of_one_hand_is_tried_in_both() {
        let rom = rom();
        let claw = |right, left| compare(&rom, &wearing(right, left), 0, E, None);
        for (right, left, first, second) in [(A, B, (2, 0), (-1, 0)), (B, A, (-1, 0), (2, 0)), (A, C, (2, 0), (4, -4))] {
            let row = claw(right, left);
            let other = row.other.as_ref().expect("the hands differ");
            assert_eq!((row.slot, gains(&row.changes), other.slot, gains(&other.changes)), ("Right", first, "Left", second));
        }
        assert_eq!(claw(A, C).other.unwrap().replaces, ["C"]);
        // The same in either hand: one answer, also where the two-handed weapon comes off whichever takes it.
        for (right, left, gain) in [(A, A, (2, 0)), (D, 0, (-6, 0))] {
            let row = claw(right, left);
            assert_eq!((gains(&row.changes), row.other), (gain, None));
        }
    }

    #[test]
    fn shields_and_two_handed_pieces_have_one_answer() {
        let rom = rom();
        for (id, slot, gain) in [(F, "Left", (0, 2)), (D, "Both hands", (5, -4))] {
            let row = compare(&rom, &wearing(B, C), 0, id, None);
            assert_eq!((row.slot, gains(&row.changes), row.other), (slot, gain, None));
        }
    }

    #[test]
    fn the_box_has_a_line_for_each_hand_only_where_they_differ() {
        let rom = rom();
        let lines = |right, left| {
            let row = compare(&rom, &wearing(right, left), 0, E, None);
            helper(&rom, &wearing(right, left), 0, &[row]).unwrap().lines
        };
        let hands: Vec<String> = lines(A, B).iter().map(|l| l.1[0].text.clone()).collect();
        assert_eq!(hands, ["right", "left"]);
        assert_eq!(lines(A, A).len(), 1);
    }

    #[test]
    fn the_copy_that_is_only_carried_is_compared_with_nothing() {
        let rom = rom();
        let mut ram = wearing(A, 0);
        // A party of the first member alone: 255 ends it.
        ram[0xf40b] = 0xff;
        ram[0xef00..0xef02].copy_from_slice(&(ram::MODE_MAP as u16).to_be_bytes());
        ram[0xec20..0xec22].copy_from_slice(&(ram::MENU as u16).to_be_bytes());
        ram[0xec94..0xec98].copy_from_slice(&0x689c0u32.to_be_bytes());
        (ram[0xec9b], ram[0xec91]) = (1, 7);
        for (id, members) in [(CARRIED, false), (B, true)] {
            ram[ram::BAG] = id as u8;
            assert_eq!(!camp(&rom, &ram, false).unwrap().members.is_empty(), members);
        }
    }
}
