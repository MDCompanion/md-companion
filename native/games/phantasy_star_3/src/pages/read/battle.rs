// SPDX-License-Identifier: GPL-3.0-only
//! The battle under way in figures, before a command is given: what each member's blow would take from each kind of enemy
//! and theirs from each member, what the enemies cast and withstand, and what each technique on the open list would do.
//!
//! - An enemy's record is 30 bytes in the front row's table and 36 in the back row's: +$0A hit points, +$0C its technique,
//!   four times the number, +$0E at what strength, +$0F how often (cast when a random byte is no higher, $10238), +$10
//!   attack, +$12 defence, +$1C a bit for each technique it withstands.
//! - Blows as in `gear`, with the battle's own additions at member +$6C (Fanbi) and +$6E (Shu).
//! - A technique's harm ($10E10) is 5, 3, 2 or 3 times its strength and up to half as much again, whatever the defence; a
//!   quarter of that on an enemy whose bit 0 to 3 is set. Bits 10, 11 and 13 stop Shiza, Deban and Forsa. The enemies' own
//!   ($11116) take the same from a member.
//! - An enemy object's byte +1: bit 0 its blows are stopped, bit 1 its techniques.
//! - Running works when a random byte is under $D2E9 + $D2EA ($E8D4), and never while the first is 0.

use super::cart::Cart;
use super::gear::{members, weapons, Member};
use super::party::foes;
use super::techniques::{strength, work, GROUPS};
use crate::japanese::{name, shown};
use crate::ram::*;
use mdpages::say;
use shared::Bytes;

/// Whose command is picked, by number; the row in the list, and its four techniques.
const PICKS: i32 = 0xd29a;
const ROW: i32 = 0xd29c;
const FOUR: i32 = 0xd2a8;
const RUN: i32 = 0xd2e9;
const RUN_MORE: i32 = 0xd2ea;
/// Bit 7: the party surprised the enemies.
const SURPRISED: i32 = 0xd009;
/// The enemies' own techniques begin at this number: Foi, Zan, Gra, Tsu, Gires and Poison.
const THEIR_FIRST: i32 = 18;
/// The harm of the first four for each point of strength.
const HARMS: [i32; 4] = [5, 3, 2, 3];

/// A figure with its meaning: 1 enough to fell, -1 a danger, 2 withstood, 0 none of these.
#[derive(Clone, Debug, PartialEq)]
pub struct Hit {
    pub text: String,
    pub tone: i32,
}
say::fields!(Hit { text, tone });

#[derive(Clone, Debug, PartialEq)]
pub struct Kind {
    pub name: String,
    /// What each of them has left.
    pub hp: Vec<i32>,
    pub hp_max: i32,
    pub casts: String,
    pub shrugs: String,
}
say::fields!(Kind { name, hp, hp_max, casts, shrugs });

#[derive(Clone, Debug, PartialEq)]
pub struct Fighter {
    pub name: String,
    pub hp: i32,
    pub hp_max: i32,
    pub tp: i32,
    pub tp_max: i32,
    pub poisoned: bool,
    pub down: bool,
    /// The one a command is being picked for.
    pub on: bool,
    /// For each kind of enemy.
    pub deals: Vec<Hit>,
    pub takes: Vec<Hit>,
}
say::fields!(Fighter { name, hp, hp_max, tp, tp_max, poisoned, down, on, deals, takes });

#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub name: String,
    pub tp: i32,
    /// Whom it is for, or what it does when it has no figure for each.
    pub what: String,
    /// For each kind of enemy, or for each member.
    pub cells: Vec<Hit>,
    pub on: bool,
    /// Too few technique points.
    pub short: bool,
}
say::fields!(Line { name, tp, what, cells, on, short });

#[derive(Clone, Debug, PartialEq)]
pub struct List {
    pub who: String,
    pub tp: i32,
    pub group: &'static str,
    pub(crate) targets_party: bool,
    pub heads: Vec<String>,
    pub rows: Vec<Line>,
}
say::fields!(List { who, tp, group, heads, rows });

#[derive(Clone, Debug, PartialEq)]
pub struct Fight {
    pub foes: Vec<Kind>,
    pub fighters: Vec<Fighter>,
    pub run: String,
    pub list: Option<List>,
}
say::fields!(Fight { foes, fighters, run, list });

/// All enemies of one record.
struct Foe {
    at: i32,
    left: Vec<i32>,
    /// The most that one of them has left.
    hp: i32,
    attack: i32,
    defence: i32,
    bits: i32,
    named: i32,
    /// The bits of byte +1 that all of them have.
    stopped: i32,
}

impl Foe {
    fn withstands(&self, index: i32) -> bool {
        self.bits >> index & 1 != 0
    }
}

/// A figure and what chance can add to it.
#[derive(Clone, Copy)]
struct Range(i32, i32);

impl Range {
    /// Up to `share` of 256 more.
    fn of(low: i32, share: i32) -> Range {
        Range(low, low + low * share / 256)
    }

    fn words(self) -> String {
        if self.0 == self.1 { self.0.to_string() } else { format!("{}-{}", self.0, self.1) }
    }

    /// What it means to an enemy.
    fn against(self, foe: &Foe) -> Hit {
        hit(self.words(), i32::from(foe.hp != 0 && self.0 >= foe.hp))
    }
}

fn hit(text: impl Into<String>, tone: i32) -> Hit {
    Hit { text: text.into(), tone }
}

fn nothing() -> Hit {
    hit("-", 2)
}

/// A chance out of 256 in plain words: "1 in 5", the shortest that is no more than an eighth out.
fn odds(chance: i32) -> String {
    let p = f64::from(chance) / 256.0;
    if p > 0.95 {
        return "always".into();
    }
    let fits = |of: i32| {
        let n = (p * f64::from(of)).round() as i32;
        let out = (f64::from(n) / f64::from(of) - p).abs();
        ((1..of).contains(&n) && out <= 0.12 * p.min(1.0 - p) + 0.002).then(|| format!("{n} in {of}"))
    };
    (2..=10).find_map(fits).unwrap_or_else(|| format!("{} in 20", (p * 20.0).round().max(1.0)))
}

/// To be asked only in a battle.
pub fn fight(rom: &[u8], ram: &[u8], cart: &Cart) -> Option<Fight> {
    let party = members(rom, ram, cart, None);
    let all = kinds(rom, ram, cart.foes?);
    if party.is_empty() || all.is_empty() {
        return None;
    }
    let step = ram.u16(WINDOW);
    let picks = ram.u8(PICKS);
    // Whose turn, which command, its target, a thing, whom to guard.
    let picking = (0x2c..=0x148).contains(&step);
    let shown: Vec<Kind> = all.iter().map(|f| kind(rom, cart, f)).collect();
    let fighter = |m: &Member| {
        let hp = ram.u16(m.at + HP);
        let down = hp == 0;
        let takes = |foe: &Foe| match foe {
            _ if down || foe.hp == 0 => nothing(),
            _ if foe.stopped & 1 != 0 => hit("stopped", 2),
            _ => taken(ram, m, foe, hp),
        };
        Fighter {
            name: m.name.clone(),
            hp,
            hp_max: ram.u16(m.at + HP_MOST),
            tp: m.tp(ram),
            tp_max: if m.casts() { ram.u16(m.at + TP_MOST) } else { 0 },
            poisoned: ram.u8(m.at + STATE) & POISONED != 0,
            down,
            on: picking && picks == m.index,
            deals: all.iter().map(|foe| if down { nothing() } else { dealt(ram, m, foe) }).collect(),
            takes: all.iter().map(takes).collect(),
        }
    };
    let caster = party.get(picks as usize).filter(|m| (0xc8..=0xd8).contains(&step) && m.casts());
    Some(Fight {
        fighters: party.iter().map(fighter).collect(),
        run: running(ram, 0),
        list: caster.map(|m| list(rom, ram, cart, &party, m, &shown, &all)),
        foes: shown,
    })
}

/// An attack's own object stands in the same table: only a record of the two tables is an enemy.
fn kinds(rom: &[u8], ram: &[u8], [front, back]: [i32; 2]) -> Vec<Foe> {
    let mut all: Vec<Foe> = Vec::new();
    for (object, hp) in foes(ram) {
        let at = ram.address(object + ENEMY_DATA);
        let record = if (front..back).contains(&at) { (at - front) % 30 } else { (at - back) % 36 };
        if at < front || at + 36 > rom.len() as i32 || record != 0 {
            continue;
        }
        let n = all.iter().position(|f| f.at == at).unwrap_or_else(|| {
            let [attack, defence, bits] = [0x10, 0x12, 0x1c].map(|of| rom.u16(at + of));
            all.push(Foe { at, left: Vec::new(), hp: 0, attack, defence, bits, named: ram.address(object + ENEMY_NAME), stopped: 3 });
            all.len() - 1
        });
        let foe = &mut all[n];
        foe.left.push(hp);
        foe.hp = foe.hp.max(hp);
        if hp != 0 {
            foe.stopped &= ram.u8(object + 1);
        }
    }
    all
}

fn kind(rom: &[u8], cart: &Cart, foe: &Foe) -> Kind {
    let names = |of: &[i32]| of.iter().filter(|&&i| foe.withstands(i)).map(|&i| cart.technique(rom, i)).collect::<Vec<_>>().join(" ");
    let shrugs = [("Resists", names(&[0, 1, 2, 3])), ("Immune to", names(&[10, 11, 13]))];
    let shrugs: Vec<String> = shrugs.into_iter().filter(|(_, names)| !names.is_empty()).map(|(what, names)| format!("{what} {names}")).collect();
    Kind {
        name: shown(name(rom, foe.named, 12, cart.japanese), cart.look.as_ref(), || "Enemy".into(), || "Enemy".into()),
        hp: foe.left.clone(),
        hp_max: rom.u16(foe.at + 0x0a).max(foe.hp),
        casts: casts(rom, cart, foe),
        shrugs: shrugs.join(". "),
    }
}

/// What it casts, how often and what that does; empty for nothing.
fn casts(rom: &[u8], cart: &Cart, foe: &Foe) -> String {
    let (index, often) = (rom.u16(foe.at + 0x0c) >> 2, rom.u8(foe.at + 0x0f));
    let own = index - THEIR_FIRST;
    if often == 0 || !(0..=5).contains(&own) {
        return String::new();
    }
    let name = cart.technique(rom, index);
    if foe.stopped & 2 != 0 {
        return format!("{name} is stopped");
    }
    let strength = rom.u8(foe.at + 0x0e);
    // Whom it reaches: 2 one member, 4 all of them.
    let all = rom.u8(cart.techniques + index * 16 + 9) == 4;
    let does = match own {
        0..=3 => format!(": {}{}", Range::of(HARMS[own as usize] * strength, 127).words(), if all { " to all" } else { "" }),
        4 => format!(": heals {}", 2 * strength),
        _ => String::new(),
    };
    format!("{name} {}{does}", odds(often + 1))
}

/// One round of the member's blows, all weapons at one enemy.
fn dealt(ram: &[u8], m: &Member, foe: &Foe) -> Hit {
    let held = weapons(&m.worn);
    if held.is_empty() || foe.hp == 0 {
        return nothing();
    }
    let more = ram.u16(m.at + 0x6c);
    let own = m.damage - ram.u16(m.at + WEAPON) + 30;
    let one = |attack: i32, shot: bool| {
        let attack = attack + more;
        if shot { Range::of(attack, 31) } else { Range::of((own * attack).div_euclid(foe.defence + 30), 63) }
    };
    let all = held.iter().map(|w| one(w.attack, w.shot)).fold(Range(0, 0), |a, b| Range(a.0 + b.0, a.1 + b.1));
    all.against(foe)
}

/// One blow of the enemy's.
fn taken(ram: &[u8], m: &Member, foe: &Foe, hp: i32) -> Hit {
    let guard = m.defence + ram.u16(m.at + 0x6e) + 30;
    let range = Range::of(foe.attack * (foe.attack + 30) / guard, 63);
    hit(range.words(), if range.1 >= hp { -1 } else { 0 })
}

/// `more`: what a technique would add to the chance.
fn running(ram: &[u8], more: i32) -> String {
    let surprised = ram.u8(SURPRISED) & 0x80 != 0;
    if ram.u8(RUN) == 0 {
        // The game refuses before it asks whom it surprised.
        return if surprised { "Running fails this turn" } else { "No running from this one" }.into();
    }
    let chance = ram.u8(RUN) + ram.u8(RUN_MORE) + more;
    if surprised || chance > 243 { "Running works now".into() } else { format!("Running works {}", odds(chance)) }
}

fn list(rom: &[u8], ram: &[u8], cart: &Cart, party: &[Member], m: &Member, shown: &[Kind], foes: &[Foe]) -> List {
    let group = ram.u16(FOUR) >> 3 & 3;
    let (row, tp) = (ram.u16(ROW), m.tp(ram));
    let line = |i: i32| {
        let index = group * 4 + i;
        let known = strength(ram, m.index, index);
        let does = work(index, known);
        let cost = rom.u8(cart.techniques + index * 16 + 0x0a);
        let (what, cells) = match index {
            _ if known == 0 => ("not known".into(), Vec::new()),
            0..=3 => (does.what.into(), foes.iter().map(|foe| harm(foe, index, does.size)).collect()),
            4..=7 => (does.what.into(), party.iter().map(|m| helped(ram, m, index, does.size)).collect()),
            9 => (format!("then: {}", running(ram, 3 * known).to_lowercase()), Vec::new()),
            // For an enemy, and some withstand them.
            10 | 11 | 13 => {
                let cell = |foe: &Foe| match foe {
                    _ if foe.hp == 0 => nothing(),
                    _ if foe.withstands(index) => hit("never", 2),
                    _ => hit(odds(does.size), 0),
                };
                (does.what.into(), foes.iter().map(cell).collect())
            }
            14 => (format!("the caster falls, all others heal: {}", odds(does.size)), Vec::new()),
            _ => (format!("{} {}", does.does, does.what), Vec::new()),
        };
        Line { name: cart.technique(rom, index), tp: cost, what, cells, on: row == i, short: cost > tp }
    };
    let targets_party = group == 1;
    let heads = if targets_party { party.iter().map(|m| m.name.clone()).collect() } else { shown.iter().map(|k| k.name.clone()).collect() };
    List { who: m.name.clone(), tp, group: GROUPS[group as usize], targets_party, heads, rows: (0..4).map(line).collect() }
}

/// One of the first four on an enemy.
fn harm(foe: &Foe, index: i32, size: i32) -> Hit {
    let full = Range::of(size, 127);
    if foe.hp == 0 {
        return nothing();
    }
    if !foe.withstands(index) {
        return full.against(foe);
    }
    let hit = Range((full.0 >> 2).max(1), (full.1 >> 2).max(1)).against(foe);
    if hit.tone != 0 { hit } else { Hit { tone: 2, ..hit } }
}

/// One of the healing four on a member.
fn helped(ram: &[u8], m: &Member, index: i32, size: i32) -> Hit {
    let state = ram.u8(m.at + STATE);
    let (hp, most) = (ram.u16(m.at + HP), ram.u16(m.at + HP_MOST));
    let fallen = state & DOWN != 0 || hp == 0;
    let sick = state & POISONED != 0;
    match index {
        6 if fallen => hit(odds(size), 1),
        7 if sick && !fallen => hit(odds(size), 1),
        6 | 7 => nothing(),
        _ if fallen || sick => nothing(),
        _ if hp >= most => hit("full", 2),
        _ => hit(format!("to {}", most.min(hp + size)), 1),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chances_in_words() {
        assert_eq!([256, 128, 51, 26, 5, 230].map(odds), ["always", "1 in 2", "1 in 5", "1 in 9", "1 in 20", "8 in 9"]);
    }
}
