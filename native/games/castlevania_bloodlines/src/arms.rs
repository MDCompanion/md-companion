// SPDX-License-Identifier: GPL-3.0-only
//! The hunter's weapon and special item, what the one on the way would change, and the strength of the guardians.
//!
//! A guardian takes half from a thrown thing where its routine is $331B2 or $3311A, and all of it from the others.

use crate::buttons::HUNTER;
use crate::facts::{Throw, HUNTERS, SPECIALS};
use crate::status::decimal;
use crate::wideview::ROOM;
use shared::comparetable::{CompareCell, CompareRow, CompareTable};
use shared::Bytes;

/// The weapon's strength, 0 to 3.
const STRENGTH: i32 = 0x90de;
/// The special item carried: 1 to 3, or 7 and 8 for what a burning weapon makes of it; and the last of the three.
const SPECIAL: i32 = 0x9c1f;
const LAST: i32 = 0x90d9;
const JEWELS: i32 = 0xfb0e;
pub const DIFFICULTY: i32 = 0xfb12;
/// Ordinary candles still to break after the next before one holds a crest.
const CANDLES: i32 = 0xa026;
/// The most a guardian of most kinds had at the start of the fight.
const GUARDIAN_MOST: i32 = 0x984e;
/// What the program does: its step, of which 6 is the choice of a hunter, and the part of it.
const STEP: i32 = 0x9002;
const PART: i32 = 0x9004;
const CHOICE: i32 = 6;

/// Of `SPECIALS`; its jewels a burning weapon has to find.
pub const FLAME: i32 = 3;
const FLAME_JEWELS: i32 = 8;

/// The special carried, by `SPECIALS`, or -1.
fn carried(ram: &[u8]) -> i32 {
    match ram.u8(SPECIAL) {
        n @ 1..=3 => n - 1,
        n @ 4..=6 => n - 4,
        7 | 8 => FLAME,
        _ => -1,
    }
}

/// The page sees the running cartridge. Only suppress finite counts when the whole Tweak is in effect.
pub fn keeps_jewels(rom: &[u8]) -> bool {
    crate::game::TWEAKS.iter().flat_map(|t| t.choices).any(|choice| {
        let patch = &choice.patch;
        if patch.id != "infinite-jewels" || patch.edits.is_empty() {
            return false;
        }
        patch.edits.iter().all(|edit| {
            let shared::facts::Edit { at, put, .. } = *edit else { return false };
            rom.get(at as usize..).is_some_and(|bytes| bytes.starts_with(put))
        })
    })
}

/// The records of the two pools with things that lie, stand and fly about.
pub fn objects(ram: &[u8]) -> impl Iterator<Item = i32> + '_ {
    let pools = [(0xb480..0xe880), (0xe880..0xed00)];
    pools.into_iter().flat_map(|pool| pool.step_by(0x80)).filter(|&at| ram.u16(at) != 0)
}

fn kind(ram: &[u8], at: i32) -> i32 {
    ram.u16(at + 0x16)
}

fn sub(ram: &[u8], at: i32) -> i32 {
    ram.u16(at + 0x52)
}

/// The special lying on the way now, by `SPECIALS`, or -1: from a candle ($0A to $0C) or lost by a foe ($17 to $19).
fn lying(ram: &[u8]) -> i32 {
    let special = |&at: &i32| kind(ram, at) == 1 && matches!(sub(ram, at), 0x0a..=0x0c | 0x17..=0x19);
    objects(ram).find(special).map_or(-1, |at| (ram.u16(at + 0x64) & 0x7fff).min(2))
}

/// All by `SPECIALS`, or -1.
#[derive(Clone, Debug, PartialEq)]
pub struct Change {
    pub lies: i32,
    /// What is carried once it is picked up, and what is lost for it.
    pub after: i32,
    pub lost: i32,
}
say::fields!(Change { lies, after, lost });

/// What picking it up does ($1827C): with a burning weapon, the same special again and eight jewels it becomes the Flame.
fn change(strength: i32, jewels: i32, now: i32, last: i32, lies: i32) -> Option<Change> {
    if lies < 0 {
        return None;
    }
    let flame = strength == 3 && now != FLAME && last == lies && jewels >= FLAME_JEWELS;
    let after = if flame { FLAME } else { lies };
    Some(Change { lies, after, lost: if now >= 0 && now != after { now } else { -1 } })
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Arms {
    /// By `HUNTERS`.
    pub hunter: i32,
    pub strength: i32,
    pub jewels: i32,
    pub special: i32,
    pub change: Option<Change>,
    /// Ordinary candles up to the one with a crest, that one counted; 0 with a burning weapon.
    pub crest: i32,
}
say::fields!(Arms { hunter, strength, jewels, special, change, crest });

pub fn arms(ram: &[u8]) -> Arms {
    let strength = ram.u16(STRENGTH).min(3);
    let jewels = decimal(ram.u8(JEWELS));
    let special = carried(ram);
    Arms {
        hunter: (ram.u16(HUNTER) == 1) as i32,
        strength,
        jewels,
        special,
        change: change(strength, jewels, special, ram.u8(LAST), lying(ram)),
        crest: if strength == 3 { 0 } else { ram.s16(CANDLES) + 1 },
    }
}

/// The hunter under the frame while one is to be chosen.
pub fn choosing(ram: &[u8]) -> Option<i32> {
    let choice = ram.u16(STEP) == CHOICE && (6..=10).contains(&ram.u16(PART));
    choice.then(|| (ram.u16(HUNTER) == 1) as i32)
}

#[derive(Clone, Debug, PartialEq)]
pub struct Guardian {
    /// Of `BEATEN`.
    pub id: String,
    pub name: &'static str,
    pub left: i32,
    pub all: i32,
    /// Blows of the weapon in hand and throws of the special carried that it still stands; 0 where not known.
    pub blows: i32,
    pub throws: i32,
    pub strong_throws: i32,
    /// Hits left in Bartley's current set of spheres, zero when the count is unavailable.
    pub hits_to_damage: i32,
}
say::fields!(Guardian { id, name, left, all, blows, throws, strong_throws, hits_to_damage });

struct Foe {
    /// Which part of it holds the strength.
    sub: i32,
    name: &'static str,
    /// Thrown things do half.
    half: bool,
    /// Its strength and the most of it.
    read: fn(ram: &[u8], at: i32) -> (i32, i32),
}

impl Default for Foe {
    /// The usual places are $54 of its own record and the shared word.
    fn default() -> Self {
        Foe { sub: 0, name: "", half: false, read: |ram, at| (ram.u16(at + 0x54), ram.u16(GUARDIAN_MOST)) }
    }
}

const FACES: i32 = 0x1d;
const COUNTESS: i32 = 0x81;
/// What one hit takes from the two faces, whatever strikes, by difficulty.
static FACES_HIT: [i32; 4] = [6, 4, 4, 4];
/// The rooms of Death's cards where the giant guard is a ghost, and where every hit on these two counts double.
const GHOST_ROOM: i32 = 0x3c;
const DOUBLE: [(i32, i32); 2] = [(0x6d, 0x3f), (0x4b, 0x40)];

fn foe(ram: &[u8], at: i32) -> Option<Foe> {
    let usual = Foe::default();
    let foe = match kind(ram, at) {
        0x31 => Foe { sub: 9, name: "Hellhound", ..usual },
        0x0c => Foe { sub: 1, name: "Armoured knight", ..usual },
        0x60 => Foe { name: "Water magician", read: |ram, at| (ram.u16(at + 0x54), ram.u16(at + 0x5c)), ..usual },
        0x76 => Foe { name: if ram.u8(ROOM) == GHOST_ROOM { "Ghost knight" } else { "Giant guard" }, ..usual },
        0x26 => Foe {
            sub: 8,
            name: "Stone golem",
            half: true,
            read: |ram, at| (ram.u16(at + 0x54), if ram.u8(ROOM) == 0x3e { 25 } else { 50 }),
        },
        0x13 => Foe { sub: 2, name: "Bone dragon", ..usual },
        // Three rounds of 24.
        0x6d => Foe {
            name: "Gargoyle",
            half: true,
            read: |ram, at| (((2 - ram.u8(at + 0x61)) & 3) * 24 + ram.u16(at + 0x54), 72),
            ..usual
        },
        0x4b => Foe { name: "Gear machine", half: true, read: |ram, at| (ram.u16(at + 0x54), 192), ..usual },
        FACES => Foe { name: "Two faces", read: |ram, at| (ram.u16(at + 0x54), 40), ..usual },
        0x53 => Foe { name: "Moth", half: true, ..usual },
        0x57 => Foe { sub: 6, name: "Death", half: true, ..usual },
        0x8d => Foe { name: "Medusa", half: true, read: |ram, at| (ram.u16(at + 0x54), 256), ..usual },
        COUNTESS => Foe { sub: 5, name: "Elizabeth Bartley", read: |ram, at| (ram.u16(at + 0x5c), 40), ..usual },
        0x58 => Foe { name: "Dracula", half: true, ..usual },
        _ => return None,
    };
    let part = sub(ram, at);
    (part == foe.sub || kind(ram, at) == COUNTESS && part == 0).then_some(foe)
}

/// Hits of `harm` until it falls: it still stands at 0.
fn until(left: i32, harm: i32) -> i32 {
    if harm > 0 { left / harm + 1 } else { 0 }
}

/// The US game loads the sphere count less one at $2DD40. Only the hit that takes it below
/// zero costs Bartley strength ($2E17E), using that hit's damage saved before scaling at $2DD82.
fn bartley_hits(rom: &[u8], ram: &[u8], at: i32) -> i32 {
    let set = ram.u16(at + 0x7a);
    if rom.get(0x183..0x18d) != Some(b"T-95076-00".as_slice())
        || rom.u16(0x18e) != 0xb7bd
        || ram.u8(ROOM) != 0x34
        || sub(ram, at) != 0
        || !matches!(ram.u16(at + 0x4e), 8 | 9)
        || !(1..=4).contains(&set)
    {
        return 0;
    }
    // The timer runs before the hit is accepted. Hide the count during recovery or a pending hit.
    let time = ram.u32(at + 0x72) as i32;
    let tick = ram.u32(at + 0x76) as i32;
    if tick <= 0 || time < tick || ram.u8(at + 0x15) != 1 || ram.u16(at + 0x3c) != 0 {
        return 0;
    }
    let hits = ram.u8(at + 0x6c) + 1;
    let table = 0x2dd10;
    let initial = rom.u8(table + rom.u16(table + set * 2) + 0x0b);
    if (4..=6).contains(&initial) && hits <= initial { hits } else { 0 }
}

pub fn guardians(rom: &[u8], ram: &[u8]) -> Vec<Guardian> {
    let own = arms(ram);
    let room = ram.u8(ROOM);
    let guardian = |at: i32| {
        let foe = foe(ram, at)?;
        let kind = kind(ram, at);
        let (left, all) = (foe.read)(ram, at);
        let hits_to_damage = if kind == COUNTESS { bartley_hits(rom, ram, at) } else { 0 };
        // Bartley can still take hits at exactly zero. Her defeat is marked by a negative word.
        if left > all || (left == 0 && hits_to_damage == 0) {
            return None;
        }
        let times = if DOUBLE.contains(&(kind, room)) { 2 } else { 1 };
        let thrown = |t: &Throw| {
            let harm = t.harm * times;
            if own.jewels >= t.cost { until(left, if foe.half { harm / 2 } else { harm }) } else { 0 }
        };
        let special = SPECIALS.get(own.special as usize);
        let blow = HUNTERS[own.hunter as usize].harm[own.strength as usize] * times;
        let (blows, throws, strong_throws) = match kind {
            FACES => {
                let hit = FACES_HIT[ram.u16(DIFFICULTY) as usize & 3];
                ((left + hit - 1) / hit, 0, 0)
            }
            // A fresh set can start on timeout, so there is no total for the fight.
            COUNTESS => (0, 0, 0),
            _ => {
                let strong = special.and_then(|s| s.strong.as_ref());
                (until(left, blow), special.map_or(0, |s| thrown(&s.plain)), strong.map_or(0, thrown))
            }
        };
        let ghost = if foe.name == "Ghost knight" { "b" } else { "" };
        Some(Guardian { id: format!("{kind:x}{ghost}"), name: foe.name, left, all, blows, throws, strong_throws, hits_to_damage })
    };
    objects(ram).filter_map(guardian).collect()
}

fn cell(after: impl ToString) -> CompareCell {
    CompareCell { after: after.to_string(), ..CompareCell::default() }
}

fn figures(of: &[i32]) -> String {
    of.iter().map(i32::to_string).collect::<Vec<_>>().join(" ")
}

/// The hunters beside each other, the one chosen or played named first under the table.
pub fn hunter_table(hunter: i32) -> CompareTable {
    let row = |label: &str, of: fn(&crate::facts::Figures) -> String| CompareRow {
        label: label.into(),
        cells: HUNTERS.iter().map(|h| cell(of(h))).collect(),
        ..CompareRow::default()
    };
    let (own, other) = (&HUNTERS[hunter as usize], &HUNTERS[1 - hunter as usize]);
    CompareTable {
        title: "Weapon at strength 1 2 3 4".into(),
        layout: "many",
        heads: ["John", "Eric"].map(String::from).into(),
        rows: vec![
            row("Harm", |h| figures(&h.harm)),
            row("Reach", |h| figures(&h.reach)),
            row("Upwards", |h| h.up.map_or("In a jump".into(), figures)),
            row("Walk", |h| h.walk.into()),
            row("Jump", |h| h.jump.to_string()),
        ],
        verdict: format!("{}, {}", own.name, own.weapon.to_lowercase()),
        notes: vec![own.only.into(), other.only.into()],
        ..CompareTable::default()
    }
}

/// Every special beside the others: harm, cost, throws left; and what the one lying there would change.
pub fn weapon_table(a: &Arms, secrets: bool, keeps_jewels: bool) -> CompareTable {
    let own = &HUNTERS[a.hunter as usize];
    let strength = a.strength as usize;
    let mut rows = Vec::new();
    for (n, s) in (0..).zip(SPECIALS) {
        let on = n == a.special;
        let after = a.change.as_ref().is_some_and(|c| c.after == n);
        let line = |label: String, t: &Throw| {
            let mut cells = vec![cell(t.harm), cell(t.cost)];
            if !keeps_jewels {
                let when = if on { "Now " } else if after { "After " } else { "" };
                cells.push(cell(format!("{when}{}", a.jewels / t.cost)));
            }
            CompareRow { label, cells, on: Some(on), ..CompareRow::default() }
        };
        match (&s.strong, s.plain.does) {
            (Some(strong), _) => {
                rows.push(line(s.name.into(), &s.plain));
                rows.push(line(format!("Strong: {}", strong.does.unwrap_or("")), strong));
            }
            (None, does) => rows.push(line(format!("{}: {}", s.name, does.unwrap_or("")), &s.plain)),
        }
    }
    let special = |n: i32| &SPECIALS[n as usize];
    let carried = SPECIALS.get(a.special as usize).map_or("None", |s| s.name);
    // What lies there matters now; the way to the flame can wait.
    let note = match &a.change {
        Some(c) if c.after == a.special => "You carry it already.".into(),
        Some(c) if c.lost >= 0 => {
            let lost = special(c.lost);
            format!("You lose {}. Regular throw damage goes from {} to {}.",
                lost.name, lost.plain.harm, special(c.after).plain.harm)
        }
        Some(c) => format!("Regular throw damage is {}.", special(c.after).plain.harm),
        None if secrets && a.crest != 0 => {
            format!("A crest is in candle {} from now. Candles with specials do not count.", a.crest)
        }
        None if secrets => "Your weapon is at its strongest.".into(),
        None if a.special == FLAME => "Under 8 jewels the flame goes out.".into(),
        None => "Flame: weapon at 4, 8 jewels, take your special again.".into(),
    };
    let next = match own.harm.get(strength + 1) {
        Some(harm) => format!("Next: {harm}, reach {}.", own.reach[strength + 1]),
        None => "A hit makes it weaker.".into(),
    };
    CompareTable {
        title: format!("{} {} of 4", own.weapon, a.strength + 1),
        sub: format!("Damage {}, reach {}. {next}", own.harm[strength], own.reach[strength]),
        price: if keeps_jewels { format!("Jewels {} (no cost)", a.jewels) } else { format!("Jewels {}", a.jewels) },
        layout: "many",
        heads: if keeps_jewels {
            ["Damage", "Usual cost"].map(String::from).into()
        } else {
            ["Damage", "Cost", "Throws"].map(String::from).into()
        },
        rows,
        // Narrow layouts can omit notes. Keep both sides of the choice in the verdict.
        verdict: match &a.change {
            Some(c) if c.after != c.lies => format!("Now: {carried}. After taking {}: Flame", special(c.lies).name),
            Some(c) => format!("Now: {carried}. After pickup: {}", special(c.after).name),
            None if a.special < 0 => "No special carried".into(),
            None => format!("You carry: {}", special(a.special).name),
        },
        notes: vec![note],
        ..CompareTable::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_same_special_again_becomes_the_flame() {
        let c = |strength, jewels, now, last, lies| change(strength, jewels, now, last, lies).map(|c| (c.after, c.lost));
        assert_eq!(c(3, 8, 1, 1, 1), Some((FLAME, 1)));
        assert_eq!(c(3, 7, 1, 1, 1), Some((1, -1)));
        assert_eq!(c(2, 20, 0, 0, 2), Some((2, 0)));
        assert_eq!(c(2, 20, 0, 0, -1), None);
    }

    #[test]
    fn a_guardian_still_stands_at_nothing() {
        assert_eq!([until(24, 6), until(25, 6), until(5, 6)], [5, 5, 1]);
    }
}
