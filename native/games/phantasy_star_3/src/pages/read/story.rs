// SPDX-License-Identifier: GPL-3.0-only
//! The family through the generations, and the seven worlds.
//!
//! - At a wedding the game writes new records ($3240) for the child and the two companions who join later, from a table of
//!   three offsets a generation: character bits, HP, TP, attack, defence, speed, six letters, luck, skill, two offsets, the
//!   bag's length and its things, and 32 bytes of techniques. Mieu's and Wren's records and bags stay but for the story's
//!   own things ($32CE), and so does the money.
//! - The question whom to marry is up in the scenes of `ASKED` while `WINDOW` is $0C, with the bride at $D28D (0 or 4).
//! - A way out of a world opens with a byte of the chests' flags ($278A). Nothing in the game ever sets $5F, which the
//!   doors that never open ask for.

use super::cart::Cart;
use super::techniques::{strength_at, GROUPS};
use crate::pages::tables::*;
use crate::ram::*;
use mdpages::say;
use shared::Bytes;

#[derive(Clone, Debug, PartialEq)]
pub struct Hero {
    pub hero: &'static str,
    /// Empty for not yet.
    pub bride: &'static str,
}
say::fields!(Hero { hero, bride });

/// One of two marriages.
#[derive(Clone, Debug, PartialEq)]
pub struct Side {
    pub bride: &'static str,
    pub child: &'static str,
    /// Both sides have the same lines.
    pub figures: Vec<(&'static str, String)>,
    pub story: &'static str,
    /// The grandchildren, or how it ends.
    pub after: String,
}
say::fields!(Side { bride, child, figures, story, after });

#[derive(Clone, Debug, PartialEq)]
pub struct Choice {
    /// The game asks now.
    pub asked: bool,
    /// The side under the game's cursor, else -1.
    pub on: i32,
    pub sides: Vec<Side>,
}
say::fields!(Choice { asked, on, sides });

#[derive(Clone, Debug, PartialEq)]
pub struct Family {
    pub line: Vec<Hero>,
    /// The generation.
    pub now: i32,
    /// None in the last.
    pub choice: Option<Choice>,
    /// The last generation's.
    pub ending: &'static str,
}
say::fields!(Family { line, now, choice, ending });

/// Set when a game was begun.
const BEGUN: i32 = 0;

/// None before a game is loaded.
pub fn family(rom: &[u8], ram: &[u8], cart: &Cart) -> Option<Family> {
    let now = ram.u16(GENERATION);
    if now > 6 || !event(ram, BEGUN) {
        return None;
    }
    let hero = |n: i32| HEROES[n as usize];
    let bride = |of: i32, child: i32| WEDDINGS.get(of).and_then(|w| w.iter().find(|w| w.2 == child)).map_or("", |w| w.0);
    let parent = match now {
        0 => None,
        1 | 2 => Some(0),
        3 | 4 => Some(1),
        _ => Some(2),
    };
    let mut line = Vec::new();
    if let Some(parent) = parent {
        if parent > 0 {
            line.push(Hero { hero: hero(0), bride: bride(0, parent) });
        }
        line.push(Hero { hero: hero(parent), bride: bride(parent, now) });
    }
    let weddings = WEDDINGS.get(now);
    let married = weddings.and_then(|w| w.iter().find(|w| event(ram, w.1))).map_or("", |w| w.0);
    line.push(Hero { hero: hero(now), bride: married });
    let ending = |child: i32| ENDINGS.get(child).copied().unwrap_or("");
    let Some(weddings) = weddings else { return Some(Family { line, now, choice: None, ending: ending(now) }) };
    // Ayn is asked over the scene of his menu: the menu's own step is set there, the question's is 0.
    let ayn = || ram.u16(0xd282) == 0 && event(ram, 0x34) && !no_window(ram);
    let asked = ASKED.get(now) == Some(&ram.u16(SCENE)) && (now != 1 || ayn());
    let side = |&(name, _, child): &(&'static str, i32, i32)| {
        let life = LIVES.get(child);
        let mut figures = starts(rom, cart, child);
        figures.push(("Joined by", life.map_or("", |l| l.joins).into()));
        let after = match WEDDINGS.get(child) {
            Some(next) => format!("Later {}.", next.map(|w| hero(w.2)).join(" or ")),
            None => ending(child).into(),
        };
        Side { bride: name, child: hero(child), figures, story: life.map_or("", |l| l.story), after }
    };
    let on = if asked && ram.u16(WINDOW) == 0x0c { ram.u8(0xd28d) >> 2 } else { -1 };
    Some(Family { line, now, choice: Some(Choice { asked, on, sides: weddings.iter().map(side).collect() }), ending: "" })
}

/// The first figures of a generation's hero, gear and all: the game adds each thing's.
fn starts(rom: &[u8], cart: &Cart, generation: i32) -> Vec<(&'static str, String)> {
    let Some(table) = cart.starts else { return Vec::new() };
    let row = table + generation * 6;
    let at = row + rom.s16(row);
    let bag = rom.u16(at + 18);
    let mut sums = [3, 4, 5].map(|of| rom.u8(at + of));
    for i in (0..bag.min(0x1e)).step_by(2) {
        let piece = cart.piece(rom, rom.u16(at + 20 + i));
        sums = [sums[0] + piece.attack, sums[1] + piece.defence, sums[2] + piece.speed];
    }
    let first = |i: i32| (GROUPS[i as usize], at + 20 + bag + i * 8);
    let known = (0..4).map(first).filter(|(_, at)| rom.u8(*at) != 0);
    let techniques: Vec<String> = known.map(|(name, at)| format!("{name} {}", strength_at(rom, at))).collect();
    let none = techniques.is_empty();
    vec![
        ("HP", rom.u8(at + 1).to_string()),
        ("TP", if none { "0".into() } else { rom.u8(at + 2).to_string() }),
        ("Damage", sums[0].to_string()),
        ("Defence", sums[1].to_string()),
        ("Speed", (sums[2] & 255).to_string()),
        ("Techniques", if none { "none".into() } else { techniques.join(", ") }),
    ]
}

#[derive(Clone, Debug, PartialEq)]
pub struct Tunnel {
    pub a: i32,
    pub b: i32,
    pub open: bool,
    /// How a shut one opens; empty when nothing opens it.
    pub what: &'static str,
}
say::fields!(Tunnel { a, b, open, what });

#[derive(Clone, Debug, PartialEq)]
pub struct Chests {
    pub world: i32,
    pub place: &'static str,
    pub of: usize,
    /// What is in those still shut.
    pub left: Vec<String>,
}
say::fields!(Chests { world, place, of, left });

#[derive(Clone, Debug, PartialEq)]
pub struct Worlds {
    /// The world the party is in, by its number in `WORLDS`, or -1.
    pub here: i32,
    pub tunnels: Vec<Tunnel>,
    /// Laya's Pendant is found: her palaces lead to the neighbouring worlds.
    pub palaces: bool,
    /// Wren can fly.
    pub air: bool,
    pub chests: Vec<Chests>,
}
say::fields!(Worlds { here, tunnels, palaces, air, chests });

/// The bridges to this world are missing for Rhys and Ayn.
const ELYSIUM: i32 = 5;

/// `here`: the world the party was last known to be in.
pub fn worlds(rom: &[u8], ram: &[u8], cart: &Cart, here: i32) -> Option<Worlds> {
    if !event(ram, BEGUN) {
        return None;
    }
    let generation = ram.u16(GENERATION);
    let tunnel = |&(a, b, flag, what): &(i32, i32, i32, &'static str)| {
        let open = match flag {
            0 => b != ELYSIUM || generation >= 2,
            _ => flag > 0 && opened(ram, flag),
        };
        // Name the source only on a route where the party can find it.
        let what = match (flag, generation) {
            (0x03, 0) => "Lyle's chest in the Island Cave holds the Sapphire.",
            (0x5c, 1) => "Thea wears the Twins' Ruby.",
            (0x5c, 2) => "Ryan wears the Twins' Ruby.",
            (0x56, 1) => "Lyle's chest in Wren's cave holds the Dragon's Tear.",
            (0x5d, 2 | 3 | 4 | 6) => "Laya wears the Mystery Star when she joins.",
            _ => what,
        };
        Tunnel { a, b, open, what }
    };
    let inside = |list: i32, n: i32| {
        let word = rom.u16(list + n * 6 + 4);
        if word & 0x8000 != 0 { format!("{} meseta", word & 0x7fff) } else { cart.piece(rom, word).name }
    };
    let place = |list: i32, &(world, place, numbers): &(i32, &'static str, &'static [i32])| {
        let left = numbers.iter().filter(|&&n| !opened(ram, n)).map(|&n| inside(list, n)).collect();
        Chests { world, place, of: numbers.len(), left }
    };
    Some(Worlds {
        here,
        tunnels: TUNNELS.iter().map(tunnel).collect(),
        palaces: opened(ram, PENDANT),
        air: opened(ram, AERO),
        chests: cart.chests.map_or(Vec::new(), |list| CHESTS.iter().map(|c| place(list, c)).collect()),
    })
}
