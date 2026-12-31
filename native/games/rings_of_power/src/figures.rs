// SPDX-License-Identifier: GPL-3.0-only
//! The game's own figures for spells, fights, shops and supplies, worked out as its routines do, from the tables of the
//! cartridge being played.
//!
//! Tables: names $CD430 (16 bytes each, the text from byte 1); kinds of thing $D66A0 (10 bytes each: the first of its
//! things at +8) and each thing's name and price at $D6768; six classes of twenty spells, 6 bytes each (`BOOKS`): harm in
//! the low 7 bits, reach in bits 8 to 10, bit 11 for one's own side; then the level less one with the kind of effect; then
//! the power. People $CECF0 (6 bytes: name, picture, class, level), where they stand $CF1AC (24 bytes) and the places'
//! doors $D1D00 (10 bytes). The layouts are after https://github.com/Dayset/RoPSegaMD16 (docs/logic.md), then checked.
//! Routines followed: harm $3B1EE, what may be cast $3C248, prices $2EA92.
//!
//! A person or a group is a record of 52 bytes from $FF02B4: kind +0 (1 a group, 4 a person), who +2, a group's members
//! +$14, a person's class and level +$18, health +$1C, power +$1E, their most +$20 and +$22, the spell in use +$25, guard
//! and strength in +$28, mood in +$2C, spells known +$2E. A group's foes are the group at its byte +$29.

use crate::land::near;
use crate::panels::{FOOD, GOLD, WATER, X, Y};
use shared::Bytes;

const CLASSES: [&str; 9] = ["Foe", "Sorcerer", "Knight", "Archer", "Necromancer", "Enchanter", "Conjurer", "Priest", "Priest"];
/// The spells of classes 1 to 6.
const BOOKS: [i32; 6] = [0xd6b6c, 0xd6bea, 0xd6c68, 0xd6ce6, 0xd6d64, 0xd6de2];
const PEOPLE: i32 = 0x2b4;
const SIZE: i32 = 0x34;
/// Records of people and groups.
const MOST: i32 = 56;
/// The end of the records, where the party's list begins: the numbers of its six people.
const PARTY: i32 = 0xe82;
/// The kind of the trade goods, food and water first.
const GOODS: i32 = 14;

fn at(id: i32) -> i32 {
    PEOPLE + id * SIZE
}

fn name_at(rom: &[u8], i: i32) -> String {
    let from = 0xcd431 + 16 * i;
    let letters = (from..from + 15).map(|a| rom.u8(a) as u8).take_while(|&b| b != 0);
    letters.map(char::from).collect::<String>().trim().to_string()
}

/// The line of the things' table for thing `n` of a kind: its name, then its price.
fn line_of(rom: &[u8], kind: i32, n: i32) -> i32 {
    0xd6768 + 4 * (rom.u16(0xd66a0 + 10 * kind + 8) + n)
}

fn thing(rom: &[u8], kind: i32, n: i32) -> String {
    name_at(rom, rom.u16(line_of(rom, kind, n)))
}

#[derive(Clone, Debug)]
pub struct Spell {
    name: String,
    what: String,
    /// Harm, or the health given back, before anybody's strength or guard counts; 0 for neither.
    base: i32,
    heals: bool,
    many: bool,
    /// The level it needs, less one.
    tier: i32,
    cost: i32,
    /// Guild towns that teach it.
    sold: Vec<&'static str>,
}

impl Spell {
    /// Does the same harm whoever casts it at whom: the huge blows and the rain on all foes.
    fn is_fixed(&self) -> bool {
        self.base == 70 || (self.base == 5 && self.many)
    }

    /// The power it takes in the caster's present mood.
    fn cost_in(&self, mood: i32) -> i32 {
        self.cost * (mood + 1) * 3
    }

    /// The harm of one hit with nobody's strength or guard counted.
    fn plain(&self) -> i32 {
        if self.is_fixed() { self.base } else { self.base / 3 + 1 }
    }
}

/// What a kind of effect does, in a few words: as seen in a fight, or as the routine reads.
fn effect(code: i32, own: bool, reach: i32) -> String {
    let far = |words: &str| if reach > 0 { format!("{words}, reach {reach}") } else { words.to_string() };
    let words = match code {
        0x1c | 0x96 if own => "Heals all near",
        ..=0x18 | 0x200 | 0x201 | 0x39..=0x3b => return far("One foe"),
        0x19 => "Along the ground",
        0x1a..=0x1c => return far("Blows"),
        0x20 => "Beast strikes",
        0x75 => "Helpers strike",
        0x74 => "Calls helpers",
        0x8c | 0x8d => "Every foe",
        0x8e | 0x91 => "Huge blow",
        0x95..=0x97 => "Rain on all foes",
        0x800 => "Heals a friend",
        0x858 => "Pushes a foe back",
        0x859 => "Throws a foe",
        0x85a => "Friend unharmed",
        0x85b => "Ends a shield",
        0x865 => "Foe misses turns",
        0x866 => "Friend hits more",
        0x86a => "Friend guarded",
        0x869 => "Attack and guard",
        0x86b => "Frees a friend",
        0x873 => "An illusion",
        0x87c => "Wakes the dead",
        0x87d => "Cuts top health",
        0x87e => "Weakens a foe",
        0x87f => "Lifts top health",
        _ => "One foe",
    };
    words.into()
}
/// Kinds of effect that take no health.
const HARMLESS: [i32; 13] = [0x74, 0x859, 0x85a, 0x85b, 0x865, 0x866, 0x869, 0x86a, 0x86b, 0x873, 0x87c, 0x87e, 0x87f];

fn spell(rom: &[u8], book: i32, n: i32) -> Spell {
    let a = BOOKS[book as usize - 1] + 6 * n;
    let (w, second) = (rom.u16(a), rom.u16(a + 2));
    let (code, own) = (second >> 4, w & 0x800 != 0);
    let base = match code {
        0x8e | 0x91 => 70,
        0x97 => 5,
        _ if HARMLESS.contains(&code) => 0,
        _ => w & 127,
    };
    Spell {
        name: thing(rom, book, n),
        what: effect(code, own, w >> 8 & 7),
        base,
        heals: own && [0x800, 0x1c, 0x96].contains(&code),
        many: [0x1a, 0x1b, 0x1c, 0x95, 0x96, 0x97].contains(&code),
        tier: second & 15,
        cost: rom.u16(a + 4),
        sold: vec![],
    }
}

/// The spells of the cartridge being played.
pub struct Tables {
    /// Of classes 1 to 6.
    books: [Vec<Spell>; 6],
}

impl Tables {
    /// None where the tables are not at their places.
    pub fn read(rom: &[u8]) -> Option<Tables> {
        if rom.len() < 0x100000 || thing(rom, GOODS, 0) != "Food" || name_at(rom, rom.u16(0xcecf0 + 6)).is_empty() {
            return None;
        }
        let mut books: [Vec<Spell>; 6] = std::array::from_fn(|i| (0..20).map(|n| spell(rom, i as i32 + 1, n)).collect());
        for a in (0xcf1ac..=0xd1d00 - 24).step_by(24) {
            let kind = rom.u8(0xcecf0 + 6 * rom.u16(a) + 4);
            let (first, count) = (rom.u8(a + 14) as usize, rom.u8(a + 15) as usize);
            let door = 0xd1d00 + 10 * (rom.u16(a + 20) & 0x3ff);
            if !(1..=6).contains(&kind) || first >= 20 || count == 0 {
                continue;
            }
            let town = near(rom.u16(door), rom.u16(door + 2), false);
            for s in books[kind as usize - 1].iter_mut().skip(first).take(count) {
                if !town.is_empty() && !s.sold.contains(&town) {
                    s.sold.push(town);
                }
            }
        }
        Some(Tables { books })
    }

    /// The spells of a class; none for a foe or a priest.
    fn book(&self, kind: i32) -> &[Spell] {
        self.books.get(kind.wrapping_sub(1) as usize).map_or(&[], |b| b)
    }
}

/// This shop teaches nearly every spell, at twice the price: another town is named where there is one.
const SELLS_ALL: &str = "Magic B Us";

fn kind_of(ram: &[u8], a: i32) -> i32 {
    ram.u16(a + 0x18) & 15
}

/// Less one, as the game keeps it.
fn level_of(ram: &[u8], a: i32) -> i32 {
    ram.u16(a + 0x18) >> 4 & 15
}

fn mood_of(ram: &[u8], a: i32) -> i32 {
    ram.u16(a + 0x2c) >> 8 & 3
}

fn health_of(ram: &[u8], a: i32) -> i32 {
    ram.u16(a + 0x1c)
}

fn power_of(ram: &[u8], a: i32) -> i32 {
    ram.u16(a + 0x1e)
}

fn knows(ram: &[u8], a: i32, n: i32) -> bool {
    n == 0 || ram.u8(a + 0x2e + (n >> 3)) >> (n & 7) & 1 != 0
}

/// What one hit of `base` takes from the record at `to`, struck by the one at `from`.
fn hit(ram: &[u8], from: i32, to: i32, base: i32) -> i32 {
    match kind_of(ram, from) {
        7 | 8 => return 2 * (level_of(ram, from) + 1),
        9 => return level_of(ram, from) + 1,
        _ => {}
    }
    let strength = ram.u16(from + 0x28) >> 6 & 31;
    let guard = ram.u16(to + 0x28) >> 11;
    let mood = |a| base * mood_of(ram, a) >> 4;
    let n = base + (base * strength >> 5) - (base * guard >> 5) + mood(from) - mood(to);
    (n / 3 + 1).max(0)
}

fn name_of(rom: &[u8], ram: &[u8], a: i32) -> String {
    let who = ram.u16(a + 2);
    let own = name_at(rom, rom.u16(0xcecf0 + 6 * who));
    if who < 202 && !["", "Nobody", "Man", "Woman"].contains(&&*own) {
        return own;
    }
    CLASSES.get(kind_of(ram, a) as usize).unwrap_or(&CLASSES[0]).to_string()
}

/// The party's people: place in the party (0 to 5) and record.
fn party(ram: &[u8]) -> impl Iterator<Item = (i32, i32)> + '_ {
    let ids = (0..6).map(|slot| (slot, ram.u16(PARTY + 2 * slot)));
    ids.filter(|p| p.1 != 0 && p.1 < MOST).map(|(slot, id)| (slot, at(id)))
}

#[derive(Clone, Debug, PartialEq)]
pub struct Caster {
    pub slot: i32,
    pub name: String,
    pub kind: &'static str,
    pub level: i32,
    pub mood: &'static str,
}
say::fields!(Caster { slot, name, kind, level, mood });

fn caster(rom: &[u8], ram: &[u8], (slot, a): (i32, i32)) -> Caster {
    Caster {
        slot,
        name: name_of(rom, ram, a),
        kind: CLASSES.get(kind_of(ram, a) as usize).unwrap_or(&""),
        level: level_of(ram, a) + 1,
        mood: ["Wary", "Hold", "Advance", "Berserk"][mood_of(ram, a) as usize],
    }
}

pub fn casters(rom: &[u8], ram: &[u8]) -> Vec<Caster> {
    party(ram).map(|p| caster(rom, ram, p)).collect()
}

#[derive(Clone, Debug, PartialEq)]
pub struct SpellRow {
    pub name: String,
    pub what: String,
    /// Harm a hit ("17"), "5 each" for many, "+25" for a cure, nothing for neither.
    pub harm: String,
    pub cost: i32,
    pub level: i32,
    pub known: bool,
    /// Can be cast this moment; else `why` not.
    pub now: bool,
    pub why: String,
    /// Power left once the cost is paid in the present mood; -1 for a spell that cannot be paid for now, or costs none.
    pub left: i32,
    pub sold: &'static str,
}
say::fields!(SpellRow { name, what, harm, cost, level, known, now, why, sold });

/// The spells of the one at this place in the party.
pub fn spell_rows(t: &Tables, ram: &[u8], slot: i32) -> Vec<SpellRow> {
    let Some((_, a)) = party(ram).find(|p| p.0 == slot) else { return vec![] };
    let power = power_of(ram, a);
    let row = |(s, n): (&Spell, i32)| {
        let cost = s.cost_in(mood_of(ram, a));
        let known = knows(ram, a, n);
        let level = n == 0 || s.tier <= level_of(ram, a);
        let now = known && level && (n == 0 || cost <= power);
        let harm = if s.heals { format!("+{}", s.base) } else { s.plain().to_string() };
        SpellRow {
            name: s.name.clone(),
            what: s.what.clone(),
            harm: if s.base == 0 { String::new() } else { harm + if s.many { " each" } else { "" } },
            cost,
            level: s.tier + 1,
            known,
            now,
            why: match (now, level, known) {
                (false, false, _) => format!("Level {}", s.tier + 1),
                (false, true, true) => format!("{} short", cost - power),
                _ => String::new(),
            },
            // The first spell can be cast without the power for it: then nothing is said.
            left: if now && cost > 0 && cost <= power { power - cost } else { -1 },
            sold: s.sold.iter().find(|town| **town != SELLS_ALL).or(s.sold.first()).unwrap_or(&""),
        }
    };
    t.book(kind_of(ram, a)).iter().zip(0..).map(row).collect()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Foe {
    pub id: i32,
    pub name: String,
    pub level: i32,
    pub health: i32,
    pub max_health: i32,
    pub power: i32,
    /// What the fighter's plain blow takes from them, and theirs from the fighter.
    pub blow: i32,
    pub theirs: i32,
    /// The combat master and his like: nothing harms them.
    pub safe: bool,
}
say::fields!(Foe { id, name, level, health, max_health, power, blow, theirs, safe });

#[derive(Clone, Debug, PartialEq)]
pub struct Fighter {
    pub slot: i32,
    pub name: String,
    pub kind: &'static str,
    pub level: i32,
    pub mood: &'static str,
    pub health: i32,
    pub max_health: i32,
    pub power: i32,
}
say::fields!(Fighter { slot, name, kind, level, mood, health, max_health, power });

#[derive(Clone, Debug, PartialEq)]
pub struct Best {
    pub name: String,
    pub harm: i32,
    pub many: bool,
    pub all: bool,
    pub cost: i32,
    pub casts: i32,
}
say::fields!(Best { name, harm, many, all, cost, casts });

#[derive(Clone, Debug, PartialEq)]
pub struct Fight {
    pub by: Fighter,
    pub foes: Vec<Foe>,
    /// The foe looked at, and the fighter's best spells against them.
    pub on: i32,
    pub best: Vec<Best>,
}
say::fields!(Fight { by, foes, on, best });

/// The record of the group fought against now.
pub fn foes_of(ram: &[u8]) -> Option<i32> {
    let leader = at(ram.u16(0x2b2));
    if ram.u16(0x10e) & 1 == 0 || leader + SIZE > PARTY {
        return None;
    }
    let group = ram.u8(leader + 0x29);
    (group < MOST && ram.u16(at(group)) & 15 == 1).then(|| at(group))
}

/// The fight as the one at place `slot` of the party sees it, or else the one whose turn it is; `wanted` is the foe looked at.
pub fn fight(t: &Tables, rom: &[u8], ram: &[u8], slot: Option<i32>, wanted: Option<i32>) -> Option<Fight> {
    let group = foes_of(ram)?;
    let mine: Vec<(i32, i32)> = party(ram).filter(|p| health_of(ram, p.1) > 0).collect();
    let acting = at(ram.u16(0xeaa));
    let picked = mine.iter().find(|p| Some(p.0) == slot).or_else(|| mine.iter().find(|p| p.1 == acting));
    let by = *picked.or(mine.first())?;
    let a = by.1;
    let book = t.book(kind_of(ram, a));
    let foe = |id: i32| {
        let f = at(id);
        if id == 0 || id >= MOST || ram.u16(f) & 15 != 4 || ram.u16(f + 0x2c) & 0x2000 != 0 {
            return None;
        }
        let spell = t.book(kind_of(ram, f)).get(ram.u8(f + 0x25) as usize % 20);
        Some(Foe {
            id,
            name: name_of(rom, ram, f),
            level: level_of(ram, f) + 1,
            health: health_of(ram, f).min(999),
            max_health: ram.u16(f + 0x20),
            power: power_of(ram, f),
            blow: hit(ram, a, f, book.first().map_or(0, |s| s.base)),
            theirs: hit(ram, f, a, spell.filter(|s| !s.heals).map_or(0, |s| s.base)),
            safe: ram.u16(f + 2) == 77 || ram.u16(group + 2) == 77,
        })
    };
    let foes: Vec<Foe> = (0..6).filter_map(|i| foe(ram.u16(group + 0x14 + 2 * i))).collect();
    let on = foes.iter().find(|f| Some(f.id) == wanted).or(foes.first())?;
    let power = power_of(ram, a);
    let mut best = vec![];
    for (s, n) in book.iter().zip(0..) {
        let cost = s.cost_in(mood_of(ram, a));
        let can = knows(ram, a, n) && (n == 0 || (cost <= power && s.tier <= level_of(ram, a)));
        if s.base == 0 || s.heals || !can {
            continue;
        }
        let harm = if s.base == 70 || (s.base == 5 && s.what.starts_with("Rain")) { s.base } else { hit(ram, a, at(on.id), s.base) };
        let casts = if harm > 0 { (on.health + harm - 1) / harm } else { 0 };
        best.push(Best { name: s.name.clone(), harm, many: s.many, all: s.what == "Every foe", cost, casts });
    }
    best.sort_by_key(|b| (-b.harm, b.cost));
    best.truncate(5);
    let Caster { slot, name, kind, level, mood } = caster(rom, ram, by);
    let by = Fighter { slot, name, kind, level, mood, health: health_of(ram, a), max_health: ram.u16(a + 0x20), power };
    Some(Fight { by, on: on.id, best, foes })
}

/// The town a merchant's prices go by (their record's word +$20), as the table at $1B298 counts them.
const TOWNS: [(i32, &str); 18] = [
    (2, "Mind"),
    (3, "Division"),
    (4, "Speed"),
    (5, "Blood"),
    (6, "Kaos"),
    (7, "Perfection"),
    (8, "Necropolis"),
    (10, "Cathedral"),
    (14, "Doggania"),
    (15, "Richi"),
    (17, "Thieves Haven"),
    (20, "Protectors"),
    (26, "Magicnia"),
    (27, "Shard"),
    (28, "Sparta"),
    (29, "Mesa"),
    (30, "Oxbridge"),
    (31, "Fenopolis"),
];
/// For each town two bytes: the good it sells at half the price, and the one it pays double for.
const TRADE: i32 = 0x1b298;

/// The merchant spoken with, by their record.
fn merchant(ram: &[u8]) -> Option<i32> {
    Some(ram.u16(0x2a0)).filter(|&who| who < MOST).map(at)
}

/// What that merchant asks for a thing. Selling brings half of it.
fn price(rom: &[u8], ram: &[u8], kind: i32, n: i32) -> i32 {
    let cap = |p: i32| p.clamp(2, 9000);
    let mut v = match rom.u16(line_of(rom, kind, n) + 2) {
        raw @ 101.. => (raw - 96) * 100,
        raw @ 21.. => (raw - 16) * 5,
        raw => raw,
    };
    let who = merchant(ram);
    let town = who.map_or(35, |a| ram.u16(a + 0x20));
    let liking = who.map_or(0, |a| ram.s16(a + 0x22) - 50);
    if who.is_some() && (town == 32 || ram.u16(0xe92) & 0x3ff == 367) {
        v *= 2;
    }
    v = cap((i64::from(v) - i64::from(liking) * i64::from(v) / 140) as i32);
    if kind == GOODS && rom.u8(TRADE + 2 * town) == n {
        v = cap(v / 2);
    }
    if kind == GOODS && rom.u8(TRADE + 1 + 2 * town) == n {
        v = cap(v * 2);
    }
    v
}

/// The towns that pay twice for a good.
fn wanted_in(rom: &[u8], n: i32) -> Vec<&'static str> {
    TOWNS.iter().filter(|(id, _)| rom.u8(TRADE + 1 + 2 * id) == n).map(|t| t.1).collect()
}

#[derive(Clone, Debug, PartialEq)]
pub struct ShopRow {
    pub name: String,
    pub price: i32,
    pub can: bool,
    pub on: bool,
}
say::fields!(ShopRow { name, price, can, on });

#[derive(Clone, Debug, PartialEq)]
pub struct Shop {
    pub rows: Vec<ShopRow>,
    pub pick: String,
    pub gold: i32,
    pub left: i32,
    /// Figures before and after: a label, now, then.
    pub lines: Vec<[String; 3]>,
    pub notes: Vec<String>,
}
say::fields!(Shop { rows, pick, gold, left, lines, notes });

/// Food and water a square, by the way of travelling (figures of the fan guide; the step routine agrees).
const CRAFT: [&str; 4] = [
    "At sea: 1 food and 1 water a square.",
    "Near the shore: 1 food, 1 water a square. On deep water: 5 food, 20 water.",
    "On roads: 1 food, 1 water a square. Elsewhere: 3 food, 1 water.",
    "Over anything: 40 food and 40 water a square.",
];

/// The list of things to buy that is open, with what the one under the hand gives.
pub fn shop(t: &Tables, rom: &[u8], ram: &[u8], pace: Option<Pace>) -> Option<Shop> {
    let menu = 0xccdb8 + ram.u16(0x1ea + 2 * ram.u8(0xa7f8));
    // The menu open says what it is by a letter in its heading: B for buying.
    if rom.u8(menu + 10) != i32::from(b'B') || merchant(ram).is_none() {
        return None;
    }
    let (kind, first, count) = (ram.u16(0x2a8), ram.u16(0x2aa), ram.u16(0x2ac));
    if !(1..=16).contains(&kind) || !(1..=33).contains(&count) {
        return None;
    }
    let (hand, gold) = (ram.u8(0xbb72), ram.u16(GOLD));
    let row = |i| {
        let price = price(rom, ram, kind, first + i);
        ShopRow { name: thing(rom, kind, first + i), price, can: price <= gold, on: i == hand }
    };
    let rows: Vec<ShopRow> = (0..count).map(row).collect();
    let under = if hand < count { hand } else { 0 };
    let (it, n) = (&rows[under as usize], first + under);
    let line = |label: &str, now: String, then: String| [label.to_string(), now, then];
    let (mut lines, mut notes) = (vec![], vec![]);
    match kind {
        GOODS if n < 2 => {
            let have = ram.u16(if n == 1 { WATER } else { FOOD });
            let then = (have + 100).min(30000);
            lines.push(line(&it.name, have.to_string(), then.to_string()));
            let takes = pace.map_or(0, |p| if n == 1 { p.water } else { p.food });
            if takes != 0 {
                lines.push(line("Lasts", lasts(have, takes), lasts(then, takes)));
            }
        }
        GOODS => {
            let have = ram.u8(0xc34a + n);
            lines.push(line("You hold", have.to_string(), (have + 1).to_string()));
            notes.push(format!("Sells here for {}.", it.price / 2));
            let towns = wanted_in(rom, n);
            if !towns.is_empty() {
                notes.push(format!("Twice the price in {}.", towns.join(" and ")));
            }
        }
        15 => notes.push(CRAFT.get(n as usize).unwrap_or(&"").to_string()),
        16 => {
            let sum = |o: i32| party(ram).filter(|p| health_of(ram, p.1) > 0).map(|p| ram.u16(p.1 + o)).sum::<i32>().to_string();
            match n {
                2 => lines.push(line("Party health", sum(0x1c), sum(0x20))),
                3 => lines.push(line("Party power", sum(0x1e), sum(0x22))),
                4 => notes.push("Wakes the dead.".into()),
                _ => {}
            }
        }
        1..=6 => notes = lesson(t, rom, ram, kind, n)?,
        _ => {}
    }
    Some(Shop { pick: it.name.clone(), gold, left: gold - it.price, lines, notes, rows })
}

/// What a guild's spell does, and whether the one of yours who could learn it can use it.
fn lesson(t: &Tables, rom: &[u8], ram: &[u8], kind: i32, n: i32) -> Option<Vec<String>> {
    let s = t.book(kind).get(n as usize)?;
    let harm = match (s.base, s.heals) {
        (0, _) => String::new(),
        (base, true) => format!(". Gives back {base}"),
        _ => format!(". Takes {}", s.plain()),
    };
    let each = if s.base != 0 && s.many { " each time" } else { "" };
    let mut notes = vec![format!("{}{harm}{each}.", s.what)];
    let Some((_, a)) = party(ram).find(|p| kind_of(ram, p.1) == kind) else {
        let an = if kind == 5 || kind == 3 { "an" } else { "a" };
        notes.push(format!("None of yours is {an} {}.", CLASSES[kind as usize]));
        return Some(notes);
    };
    let who = name_of(rom, ram, a);
    notes.push(format!("It uses {} power.", s.cost_in(mood_of(ram, a))));
    let level = level_of(ram, a);
    notes.push(if knows(ram, a, n) {
        format!("{who} knows it already.")
    } else if s.tier <= level {
        format!("{who} can cast it at once.")
    } else {
        format!("{who} needs level {} and has level {}.", s.tier + 1, level + 1)
    });
    Some(notes)
}

#[derive(Clone, Debug, PartialEq)]
pub struct Good {
    pub name: String,
    pub n: i32,
    pub towns: String,
}
say::fields!(Good { name, n, towns });

/// Trade goods held, and the towns that pay twice for each.
pub fn goods(rom: &[u8], ram: &[u8]) -> Vec<Good> {
    let held = (2..25).map(|n| (n, ram.u8(0xc34a + n))).filter(|g| g.1 > 0);
    held.map(|(n, count)| Good { name: thing(rom, GOODS, n), n: count, towns: wanted_in(rom, n).join(", ") }).collect()
}

/// What an hour of travelling takes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pace {
    pub food: i32,
    pub water: i32,
}
say::fields!(Pace { food, water });

/// Measures how fast food and water go: what fell over the last hours of walking, by the game's clock ($FF0E16, 2400 a day).
#[derive(Default)]
pub struct Supplies {
    /// Food, water, clock, column and row.
    last: Option<[i32; 5]>,
    food: f64,
    water: f64,
    time: f64,
}

impl Supplies {
    pub fn look(&mut self, ram: &[u8]) -> Option<Pace> {
        let now = [FOOD, WATER, 0xe16, X, Y].map(|a| ram.u16(a));
        let was = *self.last.get_or_insert(now);
        let time = (now[2] - was[2] + 2400) % 2400;
        let (food, water) = (was[0] - now[0], was[1] - now[1]);
        let far = (now[3] - was[3]).abs().max((now[4] - was[4]).abs());
        if time > 60 || food < 0 || water < 0 || far > 40 {
            self.last = Some(now);
        } else if time != 0 {
            self.last = Some(now);
            if food != 0 || water != 0 {
                self.food += f64::from(food);
                self.water += f64::from(water);
                self.time += f64::from(time);
                if self.time > 100.0 {
                    self.food /= 2.0;
                    self.water /= 2.0;
                    self.time /= 2.0;
                }
            }
        }
        let hour = |n: f64| (n / self.time * 100.0 + 0.5).floor() as i32;
        (self.time >= 5.0).then(|| Pace { food: hour(self.food), water: hour(self.water) })
    }
}

/// How long so much lasts at `takes` an hour, as a player says it.
pub fn lasts(have: i32, takes: i32) -> String {
    let count = |n: i32, one: &str| format!("{n} {one}{}", if n == 1 { "" } else { "s" });
    let hours = have / takes;
    match (hours / 24, hours % 24) {
        (0, 0) => "under an hour".into(),
        (0, hours) => count(hours, "hour"),
        (days, hours) if hours > 0 && days < 10 => format!("{} {}", count(days, "day"), count(hours, "hour")),
        (days, _) => count(days, "day"),
    }
}

/// The steps through the temple of Variation, as the cartridge's own scroll gives them: lines 507 to 510 of its text, whose
/// words are numbers in a list.
pub fn variation(rom: &[u8]) -> Vec<String> {
    let mut all = String::new();
    for line in (507..511).map(|i| 0xddbd8 + 10 * i) {
        let from = 0xe0a18 + rom.u32(line) as i32;
        for k in (0..rom.u16(line + 6).min(40)).step_by(2) {
            let word = (rom.u16(from + k) & 0x3fff) - 1;
            if word < 0 {
                continue;
            }
            let [a, b] = [0, 2].map(|o| 0xd6eba + rom.u16(0xdc0c2 + 2 * word + o));
            all.extend((a..b.min(a + 20)).map(|i| char::from(rom.u8(i) as u8)));
            all.push(' ');
        }
    }
    // Each step reads: a compass point or the like in capitals, then `is` and its answer in quotes.
    let mut steps = vec![];
    let mut rest = &*all;
    while let Some((before, after)) = rest.split_once(" is \"") {
        let start = before.rfind(|c: char| !c.is_ascii_uppercase()).map_or(0, |i| i + before[i..].chars().next().map_or(1, char::len_utf8));
        let word = &before[start..];
        rest = after;
        if let Some((answer, further)) = after.split_once('"').filter(|_| word.len() >= 5) {
            let answer = answer.split_whitespace().collect::<Vec<_>>().join(" ");
            steps.push(format!("{}{}: {answer}", &word[..1], word[1..].to_lowercase()));
            rest = further;
        }
    }
    steps
}
