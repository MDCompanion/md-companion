// SPDX-License-Identifier: GPL-3.0-only
//! What the second screen knows of a round: Ristar, the round's ground and everything placed in it, the bonus stages,
//! their treasures, and a guardian's strength. All of it from work RAM.
//!
//! Read from the US/Europe cartridge's own code. A placed thing: kind times four, flags, picture, x, y, then eight bytes
//! of its own (what is in it), 26 bytes in all; $C200 keeps four bytes of state for each, $FFFF once it is taken.

use crate::map::FRONT;
use say::Say;
use shared::{Bytes, View};
use std::sync::Arc;

const MODE: i32 = 0xea00;
const STEP: i32 = 0xea02;
const ROUND: i32 = 0xe57d;
const PLACED: i32 = 0x9002;
const PLACED_BYTES: i32 = 26;
const STATE: i32 = 0xc200;
const PLAYER: i32 = 0xc000;
const HEALTH: i32 = 0xc038;
const LIVES: i32 = 0xe578;
const SCORE: i32 = 0xe574;
const NEXT_LIFE: i32 = 0xe570;
/// 2: the hardest level of play.
const LEVEL: i32 = 0xfe02;
const CONTINUES: i32 = 0xfe3b;
/// A byte for each round: bit 0, the treasure of its bonus stage.
const TREASURES: i32 = 0xfe16;
/// A byte for the first two rounds of each planet: a bit for each hidden find.
const FINDS: i32 = 0xfe2c;
/// 0: A and C jump, B grabs; 1: the other way round.
const BUTTONS: i32 = 0xfe01;
/// Seconds and hundredths, two words each: the best time in each bonus stage.
const BEST: i32 = 0xfecc;
/// Not zero once a bonus stage has been entered in this round: its handle is gone.
const BONUS_USED: i32 = 0xe5bd;
const SECONDS: i32 = 0xe62c;
const FIGHT: i32 = 0xe5b8;
const OBJECTS: i32 = 0xc600;
const OBJECT_BYTES: i32 = 80;
const OBJECT_COUNT: i32 = 83;
/// Round 6-2 is made of rooms with numbers of their own, from here to the first of the twelve bonus stages.
const ROOMS_6_2: i32 = 21;
pub(crate) const ROUND_6_2: i32 = 16;
const BONUS: i32 = 0x28;
const SLIDE_ROUND: i32 = 12;
const SLIDE: i32 = 0xff2e;
/// The chunks' numbers, 64 to a row and eight rows.
pub const PLAN: i32 = 0xa400;
pub const ACROSS: i32 = 64;
pub const DOWN: i32 = 8;
/// A chunk of the ground: 256 pixels a side.
pub const CHUNK: i32 = 256;

const PLANETS: [&str; 7] = ["Flora", "Undertow", "Scorch", "Sonata", "Freon", "Automaton", "Castle Greedy"];

/// 0 to 11: a bonus stage or the round it belongs to, two to a planet.
fn round_of_bonus(n: i32) -> i32 {
    (n >> 1) * 3 + (n & 1)
}

pub(crate) fn bonus_for(round: i32) -> Option<i32> {
    (0..12).find(|&n| round_of_bonus(n) == round)
}

pub fn bonus_name(n: i32) -> String {
    let round = round_of_bonus(n);
    format!("{}-{}", round / 3 + 1, round % 3 + 1)
}

#[derive(Clone)]
pub struct Place {
    pub key: String,
    /// From 0: 1-1, 1-2, 1-3, 2-1.
    pub round: i32,
    /// The bonus stage Ristar is in.
    pub bonus: Option<i32>,
    pub title: String,
}
say::fields!(Place { key, round, bonus, title });

/// The round being played; none in the menus, the demonstration and on the card before a round.
pub fn place(ram: &[u8]) -> Option<Place> {
    let step = ram.u16(STEP);
    let number = ram.u8(ROUND);
    if ram.u16(MODE) != 0x0c || (step != 5 && step != 0x10) || number >= BONUS + 12 {
        return None;
    }
    let bonus = (number >= BONUS).then_some(number - BONUS);
    let round = bonus.map_or(if number >= ROOMS_6_2 { ROUND_6_2 } else { number }, round_of_bonus);
    // The slide that opens 5-1 is a map of its own.
    let slide = if number == SLIDE_ROUND && ram.u8(SLIDE) != 0 { " slide" } else { "" };
    let name = format!("{}-{}", round / 3 + 1, round % 3 + 1);
    let title = match bonus {
        Some(_) => format!("Bonus stage {name}"),
        None => format!("{} {name}", PLANETS[(round / 3) as usize]),
    };
    Some(Place { key: format!("round {number}{slide}"), round, bonus, title })
}

#[derive(Clone)]
pub struct Me {
    pub health: i32,
    pub lives: i32,
    pub score: u32,
    /// Points still wanted for the next life, where the game gives one.
    pub to_life: Option<u32>,
    pub continues: i32,
}
say::fields!(Me { health, lives, score, to_life, continues });

fn me(ram: &[u8]) -> Me {
    let lives = ram.u8(LIVES);
    let none = ram.u8(LEVEL) == 2 || ram.u8(0xfe04) & 0x40 != 0 || lives >= 99;
    Me {
        health: ram.u8(HEALTH).min(4),
        lives,
        score: ram.u32(SCORE),
        to_life: (!none).then(|| ram.u32(NEXT_LIFE).saturating_sub(ram.u32(SCORE))),
        continues: ram.u8(CONTINUES),
    }
}

/// What the cartridge says of one of the twelve bonus stages: the time to beat for a Continue and for 100000 points, and
/// the places the game shows before the stage begins, from the start to the treasure.
#[derive(Clone)]
pub struct Prize {
    pub life: i32,
    pub points: f64,
    pub tour: Vec<i32>,
}
say::fields!(Prize { life, points, tour });

/// None for a build that keeps them elsewhere.
fn prizes(rom: &[u8]) -> Option<Vec<Prize>> {
    const TIMES: i32 = 0x101fa;
    const TIMES_POINTS: i32 = 0x1022a;
    const TOUR: i32 = 0x1029c;
    if rom.u16(TIMES) != 8 || rom.u16(TIMES + 4) != 12 || rom.u16(TIMES_POINTS) != 3 {
        return None;
    }
    let prize = |n: i32| {
        let mut tour = Vec::new();
        let mut at = TOUR + rom.u16(TOUR + n * 2);
        while rom.u16(at) < 0x8000 && tour.len() < 24 {
            tour.extend([rom.u16(at), rom.u16(at + 2)]);
            at += 4;
        }
        let points = f64::from(rom.u16(TIMES_POINTS + n * 4)) + f64::from(rom.u8(TIMES_POINTS + n * 4 + 2)) / 100.0;
        Prize { life: rom.u16(TIMES + n * 4), points, tour }
    };
    Some((0..12).map(prize).collect())
}

#[derive(Clone)]
pub struct Treasures {
    pub had: Vec<bool>,
    /// The best time in seconds where the treasure is had.
    pub best: Vec<Option<f64>>,
    /// Hidden finds taken in this round, of six, where there are any.
    pub finds: Option<i32>,
}
say::fields!(Treasures { had, best, finds });

fn treasures(ram: &[u8], round: i32) -> Treasures {
    let had: Vec<bool> = (0..12).map(|n| ram.u8(TREASURES + round_of_bonus(n)) & 1 != 0).collect();
    let time = |n: i32| f64::from(ram.u16(BEST + n * 4)) + f64::from(ram.u8(BEST + n * 4 + 2)) / 100.0;
    let best = (0..).zip(&had).map(|(n, &yes)| yes.then(|| time(n))).collect();
    let bits = ram.u8(FINDS + round / 3 * 2 + round % 3) & 63;
    Treasures { had, best, finds: (round < 18 && round % 3 < 2).then_some(bits.count_ones() as i32) }
}

/// What a chest or a hidden spot holds, and what a mark is: the names the old records use.
#[derive(Clone)]
pub struct Mark {
    pub x: i32,
    pub y: i32,
    /// "end", "handle", "chest", "bonus", "find" or "treasure".
    pub kind: &'static str,
    /// "life", "points", "star", "all", "statue" or "maybe".
    pub holds: Option<&'static str>,
    /// Points in a chest of them.
    pub points: Option<i32>,
}
say::fields!(Mark { x, y, kind, holds, points });

impl Mark {
    /// What gives something away: shown once asked for.
    pub fn secret(&self) -> bool {
        self.kind == "bonus" || self.kind == "find"
    }
}

fn marks(ram: &[u8]) -> Vec<Mark> {
    let mut out = Vec::new();
    for n in 0..200 {
        let at = PLACED + n * PLACED_BYTES;
        if ram.u16(at) == 0 {
            break;
        }
        let taken = ram.u16(STATE + n * 4) == 0xffff;
        let (kind, holds) = match ram.u16(at) & 0x7ffc {
            0x154 => ("end", None),
            0x100 => ("handle", None),
            0x658 => ("treasure", None),
            0x64c if ram.u8(BONUS_USED) == 0 => ("bonus", None),
            0xb4 if !taken => {
                let holds = match ram.u8(at + 3) {
                    1 => "life",
                    2 => "points",
                    7 => "statue",
                    8 => "star",
                    9 => "all",
                    _ => continue,
                };
                ("chest", Some(holds))
            }
            0x3b0 if !taken => {
                // By the level of play: Normal, Hard and Super, whose spots mostly hold a foe ($500AE).
                let spots = match ram.u8(LEVEL) {
                    0 => ["points", "star", "life", "maybe", "all"],
                    1 => ["points", "star", "life", "maybe", "star"],
                    _ => ["maybe"; 5],
                };
                ("find", Some(spots.get(ram.u16(at + 8) as usize).copied().unwrap_or("maybe")))
            }
            _ => continue,
        };
        let points = (kind == "chest" && holds == Some("points")).then(|| ram.u8(at + 8) * 100);
        out.push(Mark { x: ram.u16(at + 4), y: ram.u16(at + 6), kind, holds, points });
    }
    out
}

#[derive(Clone)]
pub struct RoundMap {
    pub key: String,
    /// The round's part of the plan, in pixels.
    pub top: i32,
    pub width: i32,
    pub height: i32,
    pub marks: Vec<Mark>,
    pub x: i32,
    pub y: i32,
    pub view: View2,
}
say::fields!(RoundMap { key, top, width, height, marks, x, y, view });

#[derive(Clone, Copy)]
pub struct View2 {
    pub x: i32,
    pub y: i32,
}
say::fields!(View2 { x, y });

/// The first row of the plan that holds chunks, and the columns and rows to its last: 0, 1 and 1 where it is empty.
pub fn extent(ram: &[u8]) -> [i32; 3] {
    let (mut first, mut columns, mut rows) = (DOWN, 1, 1);
    for i in (0..ACROSS * DOWN).filter(|&i| ram.u8(PLAN + i) != 0) {
        columns = columns.max(i % ACROSS + 1);
        first = first.min(i / ACROSS);
        rows = i / ACROSS + 1;
    }
    [if first == DOWN { 0 } else { first }, columns, rows]
}

fn round_map(ram: &[u8], at: &Place) -> RoundMap {
    let [first, columns, rows] = extent(ram);
    RoundMap {
        key: at.key.clone(),
        top: first * CHUNK,
        width: columns * CHUNK,
        height: (rows - first) * CHUNK,
        marks: marks(ram),
        x: ram.s16(PLAYER + 0x20),
        y: ram.s16(PLAYER + 0x24),
        view: View2 { x: ram.s16(FRONT + 0x20), y: ram.s16(FRONT + 0x24) },
    }
}

#[derive(Clone)]
pub struct Guardian {
    pub name: &'static str,
    pub left: i32,
    pub all: i32,
    pub how: &'static str,
}
say::fields!(Guardian { name, left, all, how });

/// By kind of object: the name, the blows it takes and how it is beaten. The blows left stand at +$36 of the object, one
/// off for each that counts.
const GUARDIANS: [(i32, &str, i32, &str); 8] = [
    (0x510, "Riho", 3, "He rides on the elder’s back. Grab up at him from below until he is off it. Keep clear of what he drops."),
    (0x5b8, "Ohsat", 5, "He rams at you. Grab him at the opening after a charge. When he strikes a wall, stones fall. Each time he goes down, water runs out."),
    (0x90, "Adahan", 6, "Grab him as he comes down to land. The ground opens and you fall together: strike him before his claws reach you."),
    (0x550, "Awaueck", 8, "Grab him while he sits and sings. Keep clear of his notes, his dives and what falls from the ceiling."),
    (0x408, "Itamor", 5, "The small one brings a hot dish. Take it and throw it into Itamor’s open mouth. His breath freezes you. Weakened, he can be knocked back."),
    (0x590, "Uranim", 40, "Stay close and grab him again and again: close by, his shots miss you. Later a claw comes: make it strike him."),
    (0x5d8, "Inonis", 5, ""),
    (0x570, "Greedy", 10, ""),
];

/// The guardian under way: the game sets a mark of its own when the fight begins.
fn guardian(ram: &[u8]) -> Option<Guardian> {
    if ram.u8(FIGHT) != 1 {
        return None;
    }
    (0..OBJECT_COUNT).find_map(|n| {
        let at = OBJECTS + n * OBJECT_BYTES;
        let kind = ram.u16(at) & 0x7ffc;
        let &(_, name, all, how) = GUARDIANS.iter().find(|g| g.0 == kind)?;
        let left = ram.u8(at + 0x36);
        (left <= all).then_some(Guardian { name, left, all, how })
    })
}

#[derive(Clone, Default)]
pub struct Seen {
    pub place: Option<Place>,
    pub me: Option<Me>,
    pub map: Option<RoundMap>,
    pub treasures: Option<Treasures>,
    pub guardian: Option<Guardian>,
    pub prizes: Arc<Vec<Prize>>,
    /// Time left in a bonus stage, in whole seconds; none before its clock runs.
    pub time: Option<i32>,
    pub swapped: bool,
}

/// Ristar is `self` in the records that are compared.
impl Say for Seen {
    fn say(&self, at: &str, out: &mut String) {
        let prizes: Option<&Vec<Prize>> = Some(&*self.prizes).filter(|p| !p.is_empty());
        let all: [(&str, &dyn Say); 8] = [
            ("place", &self.place),
            ("self", &self.me),
            ("map", &self.map),
            ("treasures", &self.treasures),
            ("guardian", &self.guardian),
            ("prizes", &prizes),
            ("time", &self.time),
            ("swapped", &self.swapped),
        ];
        say::named(all.map(|(name, value)| (name.to_string(), value)).into(), at, out);
    }
}

#[derive(Default)]
pub struct Reader {
    /// None until the cartridge was looked at.
    prizes: Option<Arc<Vec<Prize>>>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let prizes = self.prizes.get_or_insert_with(|| Arc::new(prizes(rom).unwrap_or_default())).clone();
        let at = place(ram);
        Seen {
            me: at.as_ref().map(|_| me(ram)),
            map: at.as_ref().map(|at| round_map(ram, at)),
            treasures: at.as_ref().map(|at| treasures(ram, at.round)),
            guardian: at.as_ref().and_then(|_| guardian(ram)),
            time: at.as_ref().and_then(|at| at.bonus).map(|_| ram.u16(SECONDS)).filter(|left| (1..=60).contains(left)),
            swapped: ram.u8(BUTTONS) == 1,
            prizes,
            place: at,
        }
    }
}

#[test]
fn a_round_leads_to_its_own_bonus_stage() {
    assert_eq!(bonus_for(ROUND_6_2), Some(11));
    assert_eq!(bonus_for(17), None);
}
