// SPDX-License-Identifier: GPL-3.0-only
//! The members with what they wear, what a piece would change, and what that means in a battle.
//!
//! - A bag ($FFDE80, 32 bytes a member) is a count of bytes and up to 15 item words: bit 15 worn, the low four bits where.
//!   The equip page ($976E) takes off what is in the same place; a one-handed piece also what is held in both hands, a
//!   two-handed one all that is held.
//! - A blow ($CBBA) does (strength + 30) x weapon / (the enemy's defence + 30) and up to a quarter more, once for each weapon
//!   held; a shot does its own attack. An enemy's blow ($CC1E) does its attack x (attack + 30) / (defence + 30).

use mdpages::beside::Note;
use super::cart::*;
use super::party::called;
use crate::ram::*;
use mdpages::ui::thousands;
use shared::comparetable::{CompareCell, CompareRow};
use shared::Bytes;

const BAGS: i32 = 0xde80;
const BAG_BYTES: i32 = 0x20;
/// Bytes of a full bag.
const FULL: i32 = 0x1e;

#[derive(Clone, Debug)]
pub struct Worn {
    pub piece: Piece,
    pub place: i32,
    /// Its number in the bag.
    pub index: Option<usize>,
}

pub struct Member {
    pub index: i32,
    /// The record.
    pub at: i32,
    pub name: String,
    pub who: i32,
    pub damage: i32,
    pub defence: i32,
    pub speed: i32,
    pub bag: Vec<i32>,
    pub worn: Vec<Worn>,
}

impl Member {
    pub fn casts(&self) -> bool {
        self.who & CASTERS != 0
    }

    pub fn tp(&self, ram: &[u8]) -> i32 {
        if self.casts() { ram.u16(self.at + TP) } else { 0 }
    }
}

pub fn bag_is_full(ram: &[u8], member: i32) -> bool {
    ram.u16(BAGS + member * BAG_BYTES) >= FULL
}

/// By their records, which is the order of the shops' and pages' lists. `counting`: the member whose figures the equip page
/// counts up or down now, and where the figures to come are; the record is then between the two.
pub fn members(rom: &[u8], ram: &[u8], cart: &Cart, counting: Option<(i32, i32)>) -> Vec<Member> {
    let member = |index: i32| {
        let at = LEADER + index * RECORD_BYTES;
        let bag_at = BAGS + index * BAG_BYTES;
        let bytes = Some(ram.u16(bag_at)).filter(|b| *b <= FULL && b & 1 == 0).unwrap_or(0);
        let bag: Vec<i32> = (0..bytes / 2).map(|i| ram.u16(bag_at + 2 + i * 2)).collect();
        let worn = bag.iter().enumerate().filter(|(_, word)| *word & 0x8000 != 0);
        let to_come = counting.filter(|(who, _)| *who == index).map(|(_, at)| at);
        Member {
            index,
            at,
            name: called(ram, at, cart.japanese, cart.look.as_ref(), index + 1),
            who: ram.u8(at + WHO),
            damage: ram.u16(to_come.unwrap_or(at + ATTACK)),
            defence: ram.u16(to_come.map_or(at + DEFENCE, |at| at + 2)),
            speed: ram.u8(to_come.map_or(at + SPEED, |at| at + 4)),
            worn: worn.map(|(i, word)| Worn { piece: cart.piece(rom, *word), place: word & 15, index: Some(i) }).collect(),
            bag,
        }
    };
    (0..party_size(ram)).map(member).collect()
}

/// The weapons that a set of worn pieces strikes with.
pub fn weapons(worn: &[Worn]) -> Vec<&Piece> {
    let held = |w: &&Worn| matches!(w.place, RIGHT | LEFT | BOTH) && w.piece.reach != 0;
    worn.iter().filter(held).map(|w| &w.piece).collect()
}

#[derive(Clone)]
pub struct Figures {
    pub damage: i32,
    pub defence: i32,
    pub speed: i32,
    held: Vec<Piece>,
}

impl Figures {
    pub fn all(&self) -> [i32; 3] {
        [self.damage, self.defence, self.speed]
    }

    /// The weapons' own figures together: what a blow's harm grows with.
    fn power(&self) -> i32 {
        self.held.iter().map(|p| p.attack).sum()
    }
}

pub const FIGURES: [&str; 3] = ["Damage", "Defence", "Speed"];

pub struct Change {
    pub member: String,
    /// The member can wear it.
    pub can: bool,
    /// Wears this very kind of piece where it would go.
    pub same: bool,
    pub off: Vec<Piece>,
    pub before: Figures,
    pub after: Figures,
}

impl Change {
    /// Pieces off, by a test, and one on.
    pub fn new(m: &Member, off: impl Fn(&Worn) -> bool, on: Option<Worn>, can: bool) -> Change {
        let (gone, mut next): (Vec<Worn>, Vec<Worn>) = m.worn.iter().cloned().partition(off);
        let sum = |of: fn(&Piece) -> i32| on.as_ref().map_or(0, |w| of(&w.piece)) - gone.iter().map(|w| of(&w.piece)).sum::<i32>();
        let held = |worn: &[Worn]| weapons(worn).into_iter().cloned().collect();
        let after = [m.damage + sum(|p| p.attack), m.defence + sum(|p| p.defence), (m.speed + sum(|p| p.speed)) & 255];
        let same = on.as_ref().is_some_and(|on| gone.iter().any(|w| w.piece.id == on.piece.id));
        next.extend(on);
        Change {
            member: m.name.clone(),
            can,
            same,
            off: gone.into_iter().map(|w| w.piece).collect(),
            before: Figures { damage: m.damage, defence: m.defence, speed: m.speed, held: held(&m.worn) },
            after: Figures { damage: after[0], defence: after[1], speed: after[2], held: held(&next) },
        }
    }

    /// The member puts the piece on, in the hand given or in the one it would best go to.
    pub fn wearing(m: &Member, piece: &Piece, hand: Option<i32>) -> Change {
        let Some(place) = piece.place.filter(|_| piece.users & m.who != 0) else { return Change::new(m, |_| false, None, false) };
        let place = if place == RIGHT { hand.unwrap_or_else(|| hand_for(m, piece)) } else { place };
        // The calls to $991E for each kind.
        let off = move |w: &Worn| match place {
            BOTH => matches!(w.place, RIGHT | LEFT | BOTH),
            RIGHT | LEFT => w.place == place || w.place == BOTH,
            _ => w.place == place,
        };
        Change::new(m, off, Some(Worn { piece: piece.clone(), place, index: None }), true)
    }

    /// How much harder an enemy is hit, all weapons together. None where the enemy decides, shots against blows, or where
    /// there is no weapon.
    fn blows(&self) -> Option<f64> {
        let shots = self.after.held.first()?.shot;
        let alike = !self.before.held.is_empty() && self.before.held.iter().chain(&self.after.held).all(|p| p.shot == shots);
        (alike && self.before.power() != 0).then(|| f64::from(self.after.power()) / f64::from(self.before.power()))
    }

    /// The figures that change, in a few words.
    pub fn brief(&self) -> (String, Vec<Note>) {
        let changed = FIGURES.iter().zip(self.after.all()).zip(self.before.all()).map(|((label, after), before)| (label, after - before));
        let note = |(label, by): (&&str, i32)| Note { text: format!("{label} {}", by.abs()), dir: by.signum(), arrow: true };
        let worn = || vec![Note { text: "worn".into(), dir: 0, arrow: false }];
        let notes: Vec<Note> = if self.same { worn() } else { changed.filter(|(_, by)| *by != 0).map(note).collect() };
        (self.member.clone(), if notes.is_empty() { vec![Note { text: "same".into(), dir: 0, arrow: false }] } else { notes })
    }

    /// The answer to "is this better for me?" in one line, with 1 for good news, -1 for bad.
    pub fn verdict(&self) -> (String, i32) {
        let who = &self.member;
        let mut parts: Vec<(String, i32)> = Vec::new();
        let (before, after) = (&self.before, &self.after);
        match (before.held.is_empty(), after.held.is_empty(), self.blows()) {
            (true, false, _) => parts.push((format!("Gives {who} a weapon"), 1)),
            (false, true, _) => parts.push((format!("Leaves {who} without a weapon"), -1)),
            (true, true, _) => {}
            (_, _, None) if after.held.iter().any(|p| p.shot) => parts.push(("Its shots ignore the enemy's defence".into(), 1)),
            (_, _, None) => parts.push(("The enemy's defence counts now".into(), -1)),
            (_, _, Some(times)) if times >= 1.95 => {
                let words = if times < 2.05 { "Hits twice as hard".into() } else { format!("Hits {} times as hard", (times * 10.0).round() / 10.0) };
                parts.push((words, 1));
            }
            (_, _, Some(times)) if times > 1.0 => parts.push((format!("Hits {} harder", percent(times)), 1)),
            (_, _, Some(times)) if times < 1.0 => parts.push((format!("Hits {} less hard", percent(times)), -1)),
            _ => {}
        }
        let hurt = f64::from(before.defence + 30) / f64::from(after.defence + 30);
        if hurt != 1.0 {
            let less = hurt < 1.0;
            parts.push((format!("hurt {} {} by blows", percent(hurt), if less { "less" } else { "more" }), if less { 1 } else { -1 }));
        }
        if parts.is_empty() && after.speed != before.speed {
            let sooner = after.speed > before.speed;
            parts.push(if sooner { ("acts a little sooner".into(), 1) } else { ("acts a little later".into(), -1) });
        }
        if parts.is_empty() {
            return (if self.same { format!("{who} wears one already") } else { format!("No difference for {who}") }, 0);
        }
        let (good, bad) = (parts.iter().any(|p| p.1 > 0), parts.iter().any(|p| p.1 < 0));
        let words: Vec<String> = parts.into_iter().map(|p| p.0).collect();
        (capital(&words.join(", ")), i32::from(good) - i32::from(bad))
    }

    /// The sums behind the verdict, for a reader who holds it against the table: Damage has the member's own strength in
    /// it, which a blow does not grow with, and a blow taken goes by defence plus 30.
    pub fn sums(&self) -> String {
        let (was, now) = (self.before.power(), self.after.power());
        let mut parts = Vec::new();
        if was != now {
            if self.blows().is_some() {
                parts.push(format!("A {} grows with the weapon: {was} to {now}.", if self.after.held[0].shot { "shot" } else { "blow" }));
            }
            parts.push(format!("Damage adds {}'s own {}.", self.member, self.before.damage - was));
        }
        if self.before.defence != self.after.defence {
            parts.push(format!("A blow taken goes by defence plus 30: {} to {}.", self.before.defence + 30, self.after.defence + 30));
        }
        parts.join(" ")
    }

    pub fn rows(&self) -> Vec<CompareRow> {
        let (before, after) = (&self.before, &self.after);
        let figures = FIGURES.iter().zip(before.all().into_iter().zip(after.all()));
        let mut rows: Vec<CompareRow> = figures.map(|(label, (now, after))| row(label, vec![cell(now, after)])).collect();
        if !before.held.is_empty() || !after.held.is_empty() {
            let (now, next) = (reach(&before.held), reach(&after.held));
            rows.insert(0, row("Weapon", vec![cell(before.power(), after.power())]));
            rows.push(row("Hits", vec![CompareCell { now: now.0.into(), after: next.0.into(), dir: (next.1 - now.1).signum(), plain: None }]));
        }
        rows
    }
}

/// The hand for a one-handed piece until the game asks: a free one; else the hand with the weaker piece of the same kind,
/// weapon or shield; else the one with the weaker piece.
fn hand_for(m: &Member, piece: &Piece) -> i32 {
    let held = |place: i32| m.worn.iter().find(|w| w.place == place).map(|w| &w.piece);
    let Some(right) = held(RIGHT).filter(|_| held(BOTH).is_none()) else { return RIGHT };
    let Some(left) = held(LEFT) else { return LEFT };
    let alike = |p: &Piece| (p.reach != 0) == (piece.reach != 0);
    let weaker = left.attack + left.defence < right.attack + right.defence;
    let to_left = if alike(right) != alike(left) { alike(left) } else { weaker };
    if to_left { LEFT } else { RIGHT }
}

/// The widest reach among the weapons, nearest first (the jump at $107BE and its masks).
fn reach(held: &[Piece]) -> (&'static str, i32) {
    let of = |p: &Piece| match p.reach {
        0x08 => ("One in front", 1),
        0x0a => ("Any one", 2),
        0x0c => ("A whole row", 3),
        0x0e => ("A whole side", 3),
        0x10 => ("Every enemy", 4),
        _ => ("No weapon", 0),
    };
    held.iter().map(of).fold(("No weapon", 0), |best, one| if one.1 > best.1 { one } else { best })
}

pub fn row(label: &str, cells: Vec<CompareCell>) -> CompareRow {
    CompareRow { label: label.into(), cells, ..CompareRow::default() }
}

pub fn cell(now: i32, after: i32) -> CompareCell {
    CompareCell { now: thousands(now), after: thousands(after), dir: (after - now).signum(), plain: None }
}

/// "14%" for a share above or below one; never "0%".
pub fn percent(share: f64) -> String {
    format!("{}%", ((share - 1.0).abs() * 100.0 + 1e-6).round().max(1.0))
}

pub fn capital(words: &str) -> String {
    let mut letters = words.chars();
    letters.next().map_or(String::new(), |first| first.to_uppercase().chain(letters).collect())
}

/// "Rhys, Mieu and Wren"
pub fn list(names: &[String]) -> String {
    match names.split_last() {
        Some((last, rest)) if !rest.is_empty() => format!("{} and {last}", rest.join(", ")),
        _ => names.concat(),
    }
}
