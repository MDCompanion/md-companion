// SPDX-License-Identifier: GPL-3.0-only
//! The members of the Force and the units of a battle, as they stand in work RAM.

use crate::ground::{NOBODY, UNIT, UNITS};
use crate::tables::{Item, Stats, Tables};
use shared::Bytes;

/// Long: a bit for each member who has joined.
const JOINED: i32 = 0x9c8a;
/// 40 bytes a member, Max first, and the same for each foe.
pub const FORCE: i32 = 0x9c92;
pub const FOES: i32 = 0xc628;
pub const RECORD: i32 = 40;
pub const MEMBERS: i32 = 31;
/// Bit 7 of a combatant's number: a foe.
pub const FOE: i32 = 0x80;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Held {
    pub item: i32,
    pub equipped: bool,
}
say::fields!(Held { item, equipped });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spell {
    pub spell: i32,
    pub level: i32,
}
say::fields!(Spell { spell, level });

/// The figures are those of the status screen: the member's own with what the worn things add.
#[derive(Clone, Debug, PartialEq)]
pub struct Member {
    pub id: i32,
    pub name: String,
    pub class_id: i32,
    pub level: i32,
    pub attack: i32,
    pub defence: i32,
    pub agility: i32,
    pub r#move: i32,
    pub hp: i32,
    pub max_hp: i32,
    pub mp: i32,
    pub max_mp: i32,
    pub exp: i32,
    pub items: Vec<Held>,
    pub spells: Vec<Spell>,
}
say::fields!(Member { id, name, class_id, level, attack, defence, agility, r#move, hp, max_hp, mp, max_mp, exp, items, spells });

impl Member {
    pub fn stats(&self) -> Stats {
        [self.attack, self.defence, self.agility, self.r#move]
    }

    /// What wearing `item` would change against the thing of its kind worn now; None when this member cannot wear it.
    pub fn change(&self, item: &Item, tables: &Tables) -> Option<Stats> {
        let kind = |h: &&Held| h.equipped && tables.item(h.item).is_some_and(|i| i.kind == item.kind);
        let worn = self.items.iter().find(kind).and_then(|h| tables.item(h.item)).map_or([0; 4], |i| i.adds);
        item.worn_by(self.class_id).then(|| [0, 1, 2, 3].map(|i| item.adds[i] - worn[i]))
    }
}

pub fn joined(ram: &[u8]) -> u32 {
    ram.u32(JOINED)
}

/// Spells of a record: up to four bytes, the level above the number.
pub fn spells(ram: &[u8], record: i32) -> Vec<Spell> {
    let bytes = (0..4).map(|i| ram.u8(record + 30 + i)).filter(|&b| b != NOBODY);
    bytes.map(|b| Spell { spell: b & 0x3f, level: (b >> 6) + 1 }).collect()
}

/// Everybody who has joined.
pub fn members(ram: &[u8], tables: &Tables) -> Vec<Member> {
    let member = |id: i32| {
        let at = FORCE + id * RECORD;
        let name = (0..10).map(|i| ram.u8(at + i)).take_while(|c| (0x20..0x7f).contains(c)).map(|c| c as u8 as char).collect();
        let held = (0..4).map(|i| ram.u8(at + 26 + i)).filter(|&b| b != NOBODY);
        let items: Vec<Held> = held.map(|b| Held { item: b & 0x7f, equipped: b & 0x80 != 0 }).collect();
        let worn = items.iter().filter(|h| h.equipped).filter_map(|h| tables.item(h.item));
        let mut stats = [0, 1, 2, 3].map(|i| ram.u8(at + 12 + i));
        worn.for_each(|item| (0..4).for_each(|i| stats[i] += item.adds[i]));
        let [attack, defence, agility, r#move] = stats;
        Member {
            id,
            name,
            class_id: ram.u8(at + 10),
            level: ram.u8(at + 11),
            attack,
            defence,
            agility,
            r#move,
            hp: ram.u16(at + 20),
            max_hp: ram.u16(at + 18),
            mp: ram.u8(at + 23),
            max_mp: ram.u8(at + 22),
            exp: ram.u8(at + 17),
            items,
            spells: spells(ram, at),
        }
    };
    (0..MEMBERS).filter(|id| joined(ram) >> id & 1 != 0).map(member).collect()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Combatant {
    /// Its place in the game's table, as the order of turns names it.
    pub slot: i32,
    /// Its number among the Force or among the foes.
    pub entity: i32,
    pub enemy: bool,
    pub x: i32,
    pub y: i32,
    pub attack: i32,
    pub defence: i32,
    pub agility: i32,
    pub r#move: i32,
    pub class_id: i32,
    pub hp: i32,
    pub max_hp: i32,
    pub mp: i32,
    pub max_mp: i32,
    pub level: i32,
    /// Chance in a hundred of a blow twice as hard.
    pub critical: i32,
    /// Bits: poisoned 1, asleep 2, confused $30, silenced $C0, quick $300, slow $C00, boosted $3000, shielded $C000.
    pub status: i32,
}
say::fields!(Combatant { slot, entity, enemy, x, y, attack, defence, agility, r#move, class_id, hp, max_hp, mp, max_mp, level, critical, status });

impl Combatant {
    pub fn record(&self) -> i32 {
        (if self.enemy { FOES } else { FORCE }) + self.entity * RECORD
    }
}

/// A town keeps the leader off the board, and the march keeps units in reserve beyond its edge.
pub fn combatants(ram: &[u8]) -> Vec<Combatant> {
    let combatant = |slot: i32| {
        let at = UNITS + slot * UNIT;
        let [who, x, y, attack, defence, agility, r#move, critical] = std::array::from_fn(|i| ram.u8(at + i as i32));
        let enemy = who & FOE != 0;
        let record = (if enemy { FOES } else { FORCE }) + (who & 0x7f) * RECORD;
        (who != NOBODY && x != NOBODY).then(|| Combatant {
            slot,
            entity: who & 0x7f,
            enemy,
            x,
            y,
            attack,
            defence,
            agility,
            r#move,
            class_id: ram.u8(record + 10),
            hp: ram.u16(record + 20),
            max_hp: ram.u16(record + 18),
            mp: ram.u8(record + 23),
            max_mp: ram.u8(record + 22),
            level: ram.u8(record + 11),
            critical,
            status: ram.u16(record + 24),
        })
    };
    (0..32).filter_map(combatant).collect()
}
