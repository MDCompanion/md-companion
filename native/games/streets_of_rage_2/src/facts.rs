// SPDX-License-Identifier: GPL-3.0-only
//! The fighters' moves and what the street holds, for the second screen. The harm of each move is what it took from a foe
//! in the running game; the tables it comes from ($4940, $D558) are the same in both releases.

use shared::streetpages::{name, Beside};
use shared::Bytes;
use std::ops::RangeInclusive;

/// What the game is doing. The top bit is set once a scene has begun.
pub fn scene(ram: &[u8]) -> i32 {
    ram.u16(0xfc02) & 0x7fff
}
pub const CHOICE: i32 = 0x18;
pub const STREET: i32 = 0x14;

/// The players' objects, and where the foes and the things on the ground begin.
pub const PLAYERS: [i32; 2] = [0xef00, 0xf000];
const FOES: i32 = 0xf100;
const FOE_SIZE: i32 = 0x100;
const THINGS: i32 = 0xf700;
const THING_SIZE: i32 = 0x80;
pub(crate) const COUNT: i32 = 6;
const CAMERA: i32 = 0xfc22;
/// One full bar of strength; a foe may have more bars behind it.
pub(crate) const BAR: i32 = 104;
/// What a special takes from the fighter's own strength.
pub const PRICE: i32 = 8;

/// The moves in the order of the page, which is that of `Fighter::harm`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Id {
    Blow,
    Row,
    Charge,
    Dash,
    Back,
    Special,
    Forward,
    Jump,
    JumpForward,
    JumpDown,
    Knee,
    Hold,
    Throw,
    Behind,
}

pub struct Move {
    pub id: Id,
    pub name: &'static str,
    pub press: &'static str,
}

const fn made(id: Id, name: &'static str, press: &'static str) -> Move {
    Move { id, name, press }
}

// Both players read the same column. Only Player 1 can have the one-button shortcuts.
pub static MOVES: [Move; 14] = [
    made(Id::Blow, "One blow", "Attack"),
    made(Id::Row, "Four in a row", "Repeat Attack"),
    made(Id::Charge, "Charged blow", "Hold Attack, let go"),
    made(Id::Dash, "Dash blow", "Fwd twice, Attack"),
    made(Id::Back, "Hit behind you", "Attack + Jump"),
    made(Id::Special, "Special", "Special alone"),
    made(Id::Forward, "Forward special", "Forward + Special"),
    made(Id::Jump, "Jump straight up", "Jump, then Attack"),
    made(Id::JumpForward, "Jump forward", "Fwd + Jump, Attack"),
    made(Id::JumpDown, "Jump, strike down", "Jump, Down + Attack"),
    made(Id::Knee, "Held: strike", "Forward + Attack"),
    made(Id::Hold, "Held: slam", "Attack"),
    made(Id::Throw, "Held: throw back", "Back + Attack"),
    made(Id::Behind, "From behind: slam", "Jump over, Attack"),
];

pub struct Fighter {
    pub name: &'static str,
    /// Steps in a second, in the picture's pixels.
    pub walk: i32,
    /// How high a jump goes.
    pub jump: i32,
    /// How far the first blow reaches.
    pub reach: i32,
    pub harm: [i32; 14],
}

/// By the number the game gives them.
pub static FIGHTERS: [Fighter; 4] = [
    Fighter { name: "Max", walk: 60, jump: 48, reach: 56, harm: [8, 40, 24, 16, 24, 24, 46, 32, 12, 16, 10, 80, 34, 62] },
    Fighter { name: "Axel", walk: 75, jump: 48, reach: 64, harm: [6, 30, 36, 48, 20, 16, 74, 10, 8, 12, 8, 22, 24, 28] },
    Fighter { name: "Blaze", walk: 90, jump: 53, reach: 56, harm: [4, 30, 24, 40, 8, 24, 44, 24, 8, 12, 8, 32, 28, 32] },
    Fighter { name: "Skate", walk: 97, jump: 53, reach: 38, harm: [4, 28, 12, 40, 24, 16, 64, 24, 16, 24, 6, 6, 40, 48] },
];

pub fn fighter_of(ram: &[u8], base: i32) -> usize {
    (ram.u16(base + 0x0c) >> 1 & 3) as usize
}

/// The most a kind of foe takes with one blow of its own, and how far its longest one reaches, by the number of its kind.
/// Weapons in its hands and throws come on top. A kind that is not here is shown without.
fn blows(kind: i32) -> (i32, i32) {
    match kind {
        4 | 5 => (8, 44),
        6 | 17 | 25 => (16, 88),
        7 => (16, 64),
        8 => (32, 170),
        9 => (8, 58),
        10 => (16, 74),
        11 | 26 | 27 => (16, 56),
        12 => (24, 84),
        13 => (12, 88),
        15 => (12, 72),
        16 => (20, 50),
        18 => (16, 112),
        19 => (32, 84),
        22 => (8, 30),
        24 => (28, 52),
        _ => (0, 0),
    }
}

/// The kinds that end a stage or hold it up.
const GUARDIANS: [i32; 9] = [6, 7, 12, 17, 18, 19, 24, 25, 29];

pub struct Foe {
    /// Its place in the game's list.
    pub slot: usize,
    /// Tells one foe in that place from the next.
    pub who: String,
    pub name: String,
    pub left: i32,
    /// The most strength seen.
    pub full: i32,
    /// The strength it started with was not seen: it was already there when the watching began, or it is back after
    /// leaving the list.
    pub unseen: bool,
    pub guardian: bool,
    pub hit: i32,
    pub reach: i32,
}
say::fields!(Foe { slot, who, name, left, full, unseen, guardian, hit, reach });

/// The records of the foes that the game draws: its routine passes over one that is free, and one without bit 4 of $1E.
/// Measured on the American copy alone, and for figures, not for the things on the ground.
pub fn drawn(ram: &[u8]) -> Vec<i32> {
    let foes = (0..COUNT).map(|n| FOES + n * FOE_SIZE);
    foes.filter(|base| ram.u16(*base) != 0 && ram.u8(base + 0x1e) & 0x10 != 0).collect()
}

/// Whether a place in the foes' list holds a record, listed or not.
pub(crate) fn taken(ram: &[u8], slot: i32) -> bool {
    ram.u16(FOES + slot * FOE_SIZE) != 0
}

/// Where the console's own picture has a foe or a thing, from its left.
const ACROSS: RangeInclusive<i32> = -31..=351;

/// How far from the left of the console's own picture it stands.
fn place(ram: &[u8], base: i32) -> i32 {
    ram.s16(base + 0x20) + ram.s16(CAMERA)
}

/// Everybody on the screen who still stands, in the game's order.
pub fn foes(ram: &[u8], beside: &Beside) -> Vec<Foe> {
    let foe = |slot: i32| {
        let base = FOES + slot * FOE_SIZE;
        let (own, bars, kind) = (ram.s16(base + 0x80), ram.u16(base + 0x82), ram.u16(base + 0x0c) >> 1);
        let seen = beside.shows(place(ram, base), ACROSS, base);
        if ram.u16(base) == 0 || !(1..=BAR).contains(&own) || bars > 8 || kind < 4 || !seen {
            return None;
        }
        let name = name((0..8).map(|n| ram.u8(base + 0x78 + n) as u8 as char).collect())?;
        let (hit, reach) = blows(kind);
        Some(Foe {
            slot: slot as usize,
            who: format!("{kind} {name}"),
            left: own + bars * BAR,
            full: 0,
            unseen: false,
            guardian: GUARDIANS.contains(&kind) || bars > 0 || name == "Jet",
            name,
            hit,
            reach,
        })
    };
    (0..COUNT).filter_map(foe).collect()
}

#[derive(Clone, Debug)]
pub struct Weapon {
    pub name: &'static str,
    /// What a blow with it takes, for every fighter alike. 0: it is thrown.
    pub harm: i32,
    /// How often it may still fall to the ground and stay.
    pub falls: i32,
}
say::fields!(Weapon { name, harm, falls });

pub enum What {
    Weapon(Weapon),
    Thing(&'static str),
}

impl say::Say for What {
    fn say(&self, at: &str, out: &mut String) {
        match self {
            What::Weapon(weapon) => weapon.say(at, out),
            What::Thing(words) => words.say(at, out),
        }
    }
}

/// Often behind the scenery, so it is a secret.
const LIFE: &str = "One more life";

fn weapon_at(ram: &[u8], base: i32) -> Option<Weapon> {
    let (name, harm) = match ram.u16(base + 0x0c) {
        0x3c => ("Knife", 16),
        0x3e => ("Pipe", 24),
        0x42 => ("Sword", 38),
        0x44 => ("Kunai", 16),
        0x46 => ("Grenade", 0),
        _ => return None,
    };
    Some(Weapon { name, harm, falls: ram.s16(base + 0x72).max(0) })
}

/// The weapon in a player's hands.
pub fn in_hand(ram: &[u8], player: i32) -> Option<Weapon> {
    let thing = ram.u16(player + 0x36);
    let known = (0..COUNT).any(|n| THINGS + n * THING_SIZE == thing);
    if ram.u8(player + 0x32) & 1 != 0 && known { weapon_at(ram, thing) } else { None }
}

pub struct Find {
    /// Which third of the screen it lies in: some lie behind the scenery.
    pub r#where: &'static str,
    pub what: What,
}
say::fields!(Find { r#where, what });

impl Find {
    pub fn is_life(&self) -> bool {
        matches!(self.what, What::Thing(LIFE))
    }
}

/// What lies in the console's own picture to be picked up. Whether the game draws a thing at a side is not known.
pub fn on_ground(ram: &[u8]) -> Vec<Find> {
    let find = |n: i32| {
        let base = THINGS + n * THING_SIZE;
        // Bit 7 of $49: it can be touched. Bit 0 of $32: somebody has it.
        if ram.u16(base) == 0 || ram.u8(base + 0x49) & 0x80 == 0 || ram.u8(base + 0x32) & 1 != 0 {
            return None;
        }
        let x = Some(place(ram, base)).filter(|x| ACROSS.contains(x))?;
        let what = match ram.u16(base + 0x0c) {
            0x8c => What::Thing("1000 points"),
            0x8e => What::Thing("5000 points"),
            0x90 => What::Thing(LIFE),
            0x92 => What::Thing("Food: 32 strength"),
            0x94 => What::Thing("Food: all strength"),
            _ => What::Weapon(weapon_at(ram, base)?),
        };
        let r#where = if x < 107 { "left" } else if x < 214 { "middle" } else { "right" };
        Some(Find { r#where, what })
    };
    (0..COUNT).filter_map(find).collect()
}

/// Points missing to the next life, or none once the game gives no more.
pub fn to_next_life(ram: &[u8], player: i32) -> Option<i32> {
    // Six decimal digits, four bits each.
    let points = |at: i32| format!("{:x}", ram.u32(at) >> 8).parse::<i32>().unwrap_or(0);
    // The low two bits say nothing; 0 above them ends the game's list of lives.
    (ram.u8(player + 0xb3) & 0xfc != 0).then(|| (points(player + 0xb0) - points(player + 0x96)).max(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_foe_at_a_side_is_listed_where_it_is_drawn_and_a_thing_never() {
        let mut ram = vec![0; 0x10000];
        let mut put = |at: i32, value: u16| ram[at as usize..][..2].copy_from_slice(&value.to_be_bytes());
        // One foe, "A", of kind 4, and a knife that can be touched.
        put(FOES, 1);
        put(FOES + 0x0c, 8);
        put(FOES + 0x80, 10);
        for (i, pair) in (0..).zip([*b"A ", *b"  ", *b"  ", *b"  "]) {
            put(FOES + 0x78 + i * 2, u16::from_be_bytes(pair));
        }
        put(THINGS, 1);
        put(THINGS + 0x0c, 0x3c);
        put(THINGS + 0x48, 0x80);
        // Their place, and whether the foe is listed with black sides, with sides of 80, and with 40 at the left alone.
        let places = [
            (-112, [false, false, false]),
            (-111, [false, true, false]),
            (-71, [false, true, true]),
            (-32, [false, true, true]),
            (-31, [true, true, true]),
            (351, [true, true, true]),
            (352, [false, true, false]),
            (431, [false, true, false]),
            (432, [false, false, false]),
        ];
        for (x, listed) in places {
            for base in [FOES, THINGS] {
                ram[(base + 0x20) as usize..][..2].copy_from_slice(&(x as i16).to_be_bytes());
            }
            for draws in [true, false] {
                for base in [FOES, THINGS] {
                    ram[(base + 0x1e) as usize] = if draws { 0x10 } else { 0 };
                }
                let figures = drawn(&ram);
                assert_eq!(figures, if draws { vec![FOES] } else { vec![] });
                assert_eq!(!on_ground(&ram).is_empty(), listed[0], "the thing at {x}");
                let seen = [[0, 0], [80, 80], [40, 0]].map(|sides| {
                    let beside = Beside { sides, figures: figures.clone() };
                    !foes(&ram, &beside).is_empty()
                });
                // One that the game holds back is listed in the console's picture alone, as ever.
                assert_eq!(seen, if draws { listed } else { [listed[0]; 3] }, "at {x}");
            }
        }
    }
}
