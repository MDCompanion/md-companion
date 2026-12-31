// SPDX-License-Identifier: GPL-3.0-only
//! What the page says of the race and the challenge, from work RAM. The part of the game that is on is told by where its
//! main routine will come back to, the first word on the stack: the challenge ($09E6 to $0F8A), two players ($0598) or
//! one player against another ($07BA).

use crate::track::*;
use shared::{Bytes, View};

const COMES_BACK: i32 = 0xfff8;
/// The race: 0 the qualifying race, 1 to 24, 25 the last.
const RACE: i32 = 0x8080;
pub const LAST_RACE: i32 = 25;
/// The cars' numbers in the order of the race.
const ORDER: i32 = 0x8386;
/// In a car's record: laps to go, how far it has come, its driver; points in a head-to-head race.
const LAPS_LEFT: i32 = 0x8c;
const WAY_COME: i32 = 0x90;
const DRIVER: i32 = 0xb6;
/// Bit zero is set when the computer steers the car.
const CONTROL: i32 = 0xcb;
const POINTS: i32 = 0xae;
const LIVES: i32 = 0xa6c6;
/// For each of the eleven drivers: -1 in the race, -2 out, 0 not met yet.
const DRIVERS: i32 = 0x8368;
/// Races come through since a rival last went (a third one sends a rival out, $0C1A), wins since the last bonus race (a
/// third one brings one, $0D60), bonus races so far.
const SINCE_OUT: i32 = 0x80d2;
const WINS: i32 = 0x80d4;
const BONUS_RACES: i32 = 0x80d8;
const EACH: i32 = 3;
/// After this race no rival goes any more: the next third race is the 24th, which is left out ($0C10).
const LAST_OUT: i32 = 21;
const LAPS: i32 = 3;
/// The races' names in the cartridge, 29 letters each with a zero, from race 1.
const NAMES: i32 = 0xa402;
const NAME: i32 = 29;

/// In the order the game numbers them ($A125).
const DRIVER_NAMES: [&str; 11] =
    ["Cherry", "Chen", "Spider", "Walter", "Dwayne", "Joel", "Bonnie", "Mike", "Emilio", "Jethro", "Anne"];

#[derive(Clone, Debug, PartialEq)]
pub struct Car {
    /// The car's number: 0 the player's.
    pub car: i32,
    /// 0 orange, 1 green, 2 red, 3 blue.
    pub colour: i32,
    pub name: &'static str,
    pub x: i32,
    pub y: i32,
    /// Head to head only.
    pub points: i32,
}
say::fields!(Car { car, colour, name, x, y, points });

#[derive(Clone, Debug, PartialEq)]
pub struct Driver {
    pub name: &'static str,
    /// "you", "racing", "waiting" or "out".
    pub standing: &'static str,
}
say::fields!(Driver { name, standing });

#[derive(Clone, Debug, PartialEq)]
pub struct Status {
    /// "challenge", "bonus" or "pair".
    pub kind: &'static str,
    /// A race is on; between races only the challenge's state is shown.
    pub racing: bool,
    pub race: i32,
    /// The race's own name.
    pub name: String,
    /// Laps to go.
    pub laps: i32,
    /// The first first; empty between races.
    pub cars: Vec<Car>,
    pub lives: i32,
    /// Wins still wanted for the next bonus race; None when there is none to come.
    pub wins: Option<i32>,
    /// Races to come through until the next rival is out; None when none goes any more.
    pub races: Option<i32>,
    /// The eleven drivers; empty before the rivals are chosen.
    pub drivers: Vec<Driver>,
}
say::fields!(Status { kind, racing, race, name, laps, cars, lives, wins, races, drivers });

/// "RACE 5 OATMEAL IN OVER-DRIVE" as "Oatmeal In Over-Drive"; the game's own spelling.
fn race_name(rom: &[u8], race: i32) -> String {
    if !(1..=LAST_RACE).contains(&race) {
        return String::new();
    }
    let at = (NAMES + (race - 1) * NAME) as usize;
    let Some(bytes) = rom.get(at..at + NAME as usize - 1) else { return String::new() };
    let text = String::from_utf8_lossy(bytes);
    let text = text.trim();
    if text.is_empty() || !text.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || " '!-".contains(c)) {
        return String::new();
    }
    let rest = text.strip_prefix("RACE ").map(|r| r.trim_start_matches(|c: char| c.is_ascii_digit()));
    let text = rest.filter(|r| r.starts_with(' ')).map_or(text, str::trim_start);
    let mut start = true;
    text.chars()
        .map(|c| {
            let c = if start { c } else { c.to_ascii_lowercase() };
            start = c == ' ' || c == '-';
            c
        })
        .collect()
}

fn driver_name(number: i32) -> &'static str {
    DRIVER_NAMES.get(number as usize).copied().unwrap_or("")
}

fn in_challenge(back: u32) -> bool {
    back > 0x9e6 && back < 0xf8a
}

/// Between page samples, show a place only while the standings still match the race.
pub(crate) fn qualifying_place(game: &Status, ram: &[u8]) -> Option<usize> {
    if game.kind != "challenge" || game.race != 0 || !game.racing || game.cars.len() != 4 {
        return None;
    }
    if !in_challenge(ram.u32(COMES_BACK))
        || ram.u16(PLAYERS) != 1
        || ram.u16(RACE) != 0
        || ram.u16(CAR_COUNT) != 4
        || ram.u16(STEPS) == 0
    {
        return None;
    }
    let mut seen = [false; 4];
    for (i, car) in game.cars.iter().enumerate() {
        let slot = seen.get_mut(car.car as usize)?;
        let player = ram.u8(CARS + car.car * CAR + CONTROL) & 1 == 0;
        if *slot || car.car != ram.u16(ORDER + 2 * i as i32) || player != (car.car == 0) {
            return None;
        }
        *slot = true;
    }
    game.cars.iter().position(|c| c.car == 0).map(|i| i + 1)
}

pub fn status(ram: &[u8], rom: &[u8]) -> Option<Status> {
    let back = ram.u32(COMES_BACK);
    let challenge = in_challenge(back);
    let pair = if back > 0x598 && back < 0x782 {
        2
    } else if back > 0x7ba && back < 0x9e6 {
        1
    } else {
        0
    };
    let racing = ram.u8(RACING) != 0 && ram.u16(STEPS) > 0 && ram.u16(VEHICLE) <= BONUS_VEHICLE && ram.u16(TRACK) < 4;
    if !challenge && !(pair != 0 && racing && ram.u16(PLAYERS) == 2) {
        return None;
    }
    let race = ram.u16(RACE);
    if race > LAST_RACE {
        return None;
    }
    let bonus = challenge && racing && ram.u16(VEHICLE) == BONUS_VEHICLE;
    let count = ram.u16(CAR_COUNT).min(4);
    let mut order: Vec<i32> = (0..4).map(|i| if pair != 0 { i } else { ram.u16(ORDER + i * 2) }).collect();
    // The game keeps no order of two; it compares how far they have come ($1BBE).
    if pair != 0 && ram.u16(CARS + CAR + WAY_COME) > ram.u16(CARS + WAY_COME) {
        order.reverse();
    }
    let cars = order
        .into_iter()
        .filter(|&car| racing && car < count)
        .map(|car| {
            let at = CARS + car * CAR;
            // The rivals of the qualifying race have no names.
            let name = if car == 0 && pair != 2 {
                "You"
            } else if challenge && race == 0 {
                ""
            } else {
                driver_name(ram.u16(at + DRIVER))
            };
            let colour = if pair != 0 {
                2 + car
            } else if bonus {
                2
            } else {
                car
            };
            Car { car, colour, name, x: ram.s16(at + CAR_X), y: ram.s16(at + CAR_Y), points: ram.u16(at + POINTS) }
        })
        .collect();
    let you = ram.u16(CARS + DRIVER);
    let drivers = if challenge && race > 0 {
        (0..)
            .zip(DRIVER_NAMES)
            .map(|(i, name)| {
                let standing = match ram.s16(DRIVERS + i * 2) {
                    _ if i == you => "you",
                    -1 => "racing",
                    -2 => "out",
                    _ => "waiting",
                };
                Driver { name, standing }
            })
            .collect()
    } else {
        Vec::new()
    };
    Some(Status {
        kind: if pair != 0 {
            "pair"
        } else if bonus {
            "bonus"
        } else {
            "challenge"
        },
        racing,
        race,
        name: if challenge { race_name(rom, race) } else { String::new() },
        // The line is crossed once at the start: the game counts from 4.
        laps: ram.u16(CARS + LAPS_LEFT).min(LAPS),
        cars,
        lives: ram.u16(LIVES),
        wins: (ram.u16(BONUS_RACES) < EACH).then(|| (EACH - ram.u16(WINS)).max(1)),
        races: (race > 0 && race <= LAST_OUT).then(|| (EACH - ram.u16(SINCE_OUT)).max(1)),
        drivers,
    })
}

/// An arrow of the way round: its place on the track's picture and which way it points, in radians.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Arrow {
    pub x: i32,
    pub y: i32,
    pub turn: f64,
}
say::fields!(Arrow { x, y, turn });
/// Blocks from one arrow to the next.
const APART: usize = 4;

/// The way round as arrows, the first at the line where a lap begins.
fn arrows(road: &Road) -> Vec<Arrow> {
    let way = &road.way;
    let n = way.len();
    let mut found = Vec::new();
    for i in (0..n).step_by(APART) {
        // From the block before to the block after, where neither lies across a jump or a gap.
        let (from, to) = (way[(i + n - 1) % n], way[(i + 1) % n]);
        if (i > 0 && n - i < APART / 2) || (to.x - from.x).abs().max((to.y - from.y).abs()) > BLOCK * 2 || to == from {
            continue;
        }
        let turn = f64::from(to.y - from.y).atan2(f64::from(to.x - from.x));
        found.push(Arrow { x: way[i].x - road.x, y: way[i].y - road.y, turn });
    }
    found
}

#[derive(Clone, Default)]
pub struct Seen {
    pub game: Option<Status>,
    /// The track's picture's corner in the world.
    pub at: Option<Place>,
    pub arrows: Vec<Arrow>,
}
say::fields!(Seen { game, at, arrows });

#[derive(Default)]
pub struct Reader {
    known: Option<bool>,
    /// The track whose road was last read, and what it gave.
    key: i32,
    road: Option<(Place, Vec<Arrow>)>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let known = *self.known.get_or_insert_with(|| known_cartridge(rom));
        let game = if known { status(ram, rom) } else { None };
        if !game.as_ref().is_some_and(|g| g.racing) {
            return Seen { game, ..Seen::default() };
        }
        let key = ram.u16(VEHICLE) * 256 + ram.u16(TRACK);
        if key != self.key || self.road.is_none() {
            self.key = key;
            self.road = road(rom, ram).map(|road| (Place { x: road.x, y: road.y }, arrows(&road)));
        }
        let (at, arrows) = self.road.clone().map_or((None, Vec::new()), |(at, arrows)| (Some(at), arrows));
        Seen { game, at, arrows }
    }
}
