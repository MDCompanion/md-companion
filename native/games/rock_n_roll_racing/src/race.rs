// SPDX-License-Identifier: GPL-3.0-only
//! The race as the game keeps it: the four cars on the track, their places, laps and armour, the player's charges and
//! what lies about; and the season around it: points, races left and what each place brings.

use crate::memory::*;
use crate::shop::shop_of;
use crate::track::{things, Thing, TILES_ACROSS, TILES_DOWN};
use shared::comparetable::CompareTable;
use shared::{Bytes, View};

/// Four bytes each, a word of them the whole pixels: across (in pairs of pixels) and down, on the ground.
const X: i32 = 0xc224;
const Y: i32 = 0xc23c;
/// A byte for each car.
const HEIGHT: i32 = 0xcd46;
const LAPS_LEFT: i32 = 0xd1b0;
const PLACE: i32 = 0xcf1a;
/// The order over the line, 8 while still driving.
const FINISH: i32 = 0xd1bc;
const ARMOUR: i32 = 0xd19e;
const ARMOUR_LEVEL: i32 = 0xd0d2;
/// Counts down to the green light.
const LIGHTS: i32 = 0xcec0;
const LAPS: i32 = 0x0440;
const MOST_LAPS: i32 = 9;

/// By the game's number for a colour; the last three are the rivals' own.
const PAINTS: [&str; 9] = ["#4a7bff", "#ff6fd0", "#6b6b78", "#ffd21f", "#ff3b30", "#35d04a", "#ff9a3c", "#e4e4ea", "#a04bff"];

#[derive(Clone, Debug, PartialEq)]
pub struct Racer {
    pub name: &'static str,
    /// Drives under a player's hands.
    pub human: bool,
    pub place: i32,
    pub finished: bool,
    pub laps_left: i32,
    pub armour: i32,
    pub full: i32,
    pub paint: &'static str,
    /// Where it stands in the track's picture.
    pub x: i32,
    pub y: i32,
}
say::fields!(Racer { name, human, place, finished, laps_left, armour, full, paint, x, y });

#[derive(Clone, Debug, PartialEq)]
pub struct Arms {
    pub name: &'static str,
    pub left: i32,
    pub each: i32,
}
say::fields!(Arms { name, left, each });

/// A piece of the track's picture.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Piece {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}
say::fields!(Piece { x, y, w, h });

#[derive(Clone, Debug, PartialEq)]
pub struct Race {
    pub key: String,
    /// The part of the picture with road in it.
    pub road: Piece,
    pub laps: i32,
    /// Lights still red: the places mean nothing yet.
    pub waiting: bool,
    pub racers: Vec<Racer>,
    /// One list for each player.
    pub arms: Vec<Vec<Arms>>,
    pub things: Vec<Thing>,
}
say::fields!(Race { key, road, laps, waiting, racers, arms, things });

/// The track is eight by eight pieces of 16 bytes from the start of work RAM, this one empty ground.
const PIECES: i32 = 8;
const EMPTY: i32 = 0x17;
/// A piece is a flat diamond in the picture, 384 across and 96 down; this is the top of the first.
const TOP_X: i32 = 1523;
const TOP_Y: i32 = 48;

fn road_box(ram: &[u8]) -> Piece {
    let (mut left, mut right, mut top, mut bottom) = (i32::MAX, 0, i32::MAX, 0);
    for i in 0..PIECES * PIECES {
        if ram.u8(i * 16) == EMPTY {
            continue;
        }
        let (across, down) = (i % PIECES - (i >> 3), i % PIECES + (i >> 3));
        left = left.min(across - 1);
        right = right.max(across + 1);
        top = top.min(down);
        bottom = bottom.max(down + 2);
    }
    let (w, h) = (TILES_ACROSS * 8, TILES_DOWN * 8);
    if right <= left {
        return Piece { x: 0, y: 0, w, h };
    }
    let x = (TOP_X + left * 192 - 16).max(0);
    // Hills stand above the ground, and the walls hang below it.
    let y = (TOP_Y + top * 48 - 56).max(0);
    Piece { x, y, w: w.min(TOP_X + right * 192 + 16) - x, h: h.min(TOP_Y + bottom * 48 + 56) - y }
}

/// Which track is up.
pub fn track_key(ram: &[u8]) -> String {
    format!("track-{}", ram.u8(TRACK))
}

pub fn in_race(ram: &[u8]) -> bool {
    let laps = ram.u8(LAPS);
    RACE_SCREENS.contains(&screen(ram)) && ram.u16(DEMO) == 0 && ram.u8(PLAYERS) != 0 && laps > 0 && laps <= MOST_LAPS
}

pub fn race_of(rom: &[u8], ram: &[u8]) -> Option<Race> {
    if !in_race(ram) || !known_layout(rom) {
        return None;
    }
    let human = players(ram);
    let planet = season_of(ram).planet;
    let racers = (0..4)
        .map(|p| {
            let mine = p < human;
            let finished = ram.u8(FINISH + p) < 4;
            let armour = ram.u8(ARMOUR + p);
            Racer {
                name: if !mine {
                    let rival = if p == human { planet } else { 5 + p - human };
                    RIVAL_NAMES.get(rival as usize).copied().unwrap_or("")
                } else if human == 1 {
                    "You"
                } else {
                    let second = ["Player 1", "Player 2"][p as usize];
                    HERO_NAMES.get(ram.u8(HERO + p) as usize).copied().unwrap_or(second)
                },
                human: mine,
                place: if finished { ram.u8(FINISH + p) } else { ram.u8(PLACE + p) & 3 } + 1,
                finished,
                laps_left: ram.u8(LAPS_LEFT + p).min(MOST_LAPS),
                armour: if armour > 12 { 0 } else { armour },
                full: 6 + 2 * (ram.u8(ARMOUR_LEVEL + p) & 3),
                paint: PAINTS.get(ram.u8(PAINT + p) as usize).copied().unwrap_or("#e4e4ea"),
                x: ram.s16(X + p * 4) * 2 + 480,
                y: ram.s16(Y + p * 4) - ram.u8(HEIGHT + p) + 356,
            }
        })
        .collect();
    let arms = (0..human)
        .map(|p| {
            weapons_of(rom, car_of(ram, p).kind)
                .into_iter()
                .map(|w| Arms { name: w.short, left: left(ram, w, p), each: bought(ram, w, p) * w.each })
                .collect()
        })
        .collect();
    Some(Race {
        key: track_key(ram),
        road: road_box(ram),
        laps: ram.u8(LAPS),
        waiting: ram.u8(LIGHTS) != 0,
        racers,
        arms,
        things: things(ram),
    })
}

#[derive(Clone, Debug, PartialEq)]
pub struct Player {
    pub name: &'static str,
    pub have: i32,
    pub money: i64,
    pub car: &'static str,
}
say::fields!(Player { name, have, money, car });

/// What one place brings.
#[derive(Clone, Debug, PartialEq)]
pub struct Prize {
    pub money: i64,
    pub points: i32,
}
say::fields!(Prize { money, points });

#[derive(Clone, Debug, PartialEq)]
pub struct Season {
    pub planet: i32,
    pub division: &'static str,
    pub run: i32,
    pub races: i32,
    pub need: i32,
    pub players: Vec<Player>,
    /// First to fourth.
    pub places: Vec<Prize>,
}
say::fields!(Season { planet, division, run, races, need, players, places });

pub fn season_view(rom: &[u8], ram: &[u8]) -> Option<Season> {
    if screen(ram) != GARAGE || ram.u8(VERSUS) != 0 || !known_layout(rom) {
        return None;
    }
    let season = season_of(ram);
    let players = (0..season.players)
        .map(|p| Player {
            name: HERO_NAMES.get(ram.u8(HERO + p) as usize).copied().unwrap_or(["Player 1", "Player 2"][p as usize]),
            have: ram.u8(SCORE + p) * 100,
            money: money(ram, p),
            car: CARS.get(ram.u8(CAR + p) as usize).copied().unwrap_or("No car"),
        })
        .collect();
    let places = (0..4)
        .map(|place| Prize {
            money: if place < 3 { prize(rom, season.planet, place) } else { 0 },
            points: PLACE_POINTS.get(place as usize).copied().unwrap_or(0),
        })
        .collect();
    Some(Season {
        planet: season.planet,
        division: if season.division != 0 { "B" } else { "A" },
        run: ram.u8(RACES_RUN),
        races: races(rom, season),
        need: need(rom, season),
        players,
        places,
    })
}

/// What the points still ask for, in one sentence, and whether that is good news.
pub fn outlook(have: i32, need: i32, races_left: i32) -> (String, bool) {
    let gap = need - have;
    if gap <= 0 {
        return ("You can go on now, or race on for money.".into(), true);
    }
    let wins = (gap + PLACE_POINTS[0] - 1) / PLACE_POINTS[0];
    if wins > races_left {
        return ("Not enough races left. The season starts again after the last one.".into(), false);
    }
    let words = if races_left * PLACE_POINTS[2] >= gap {
        "Third place in every race left is enough.".into()
    } else if races_left * PLACE_POINTS[1] >= gap {
        let so = if wins == 1 { "is 1 win".into() } else { format!("are {wins} wins") };
        format!("Second place in every race left is enough. So {so}.")
    } else {
        let enough = if wins == 1 { "win is" } else { "wins are" };
        let left = if races_left == 1 { "race" } else { "races" };
        format!("{wins} {enough} enough, of {races_left} {left} left.")
    };
    (words, true)
}


#[derive(Clone, Default)]
pub struct Seen {
    pub compare: Option<CompareTable>,
    pub race: Option<Race>,
    pub season: Option<Season>,
}
say::fields!(Seen { compare, race, season });

#[derive(Default)]
pub struct Reader {
    last: Seen,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        // Keep the race and season through transitions, but never keep a previous offer.
        if ram.u8(SCREEN + 1) != 0 {
            self.last = Seen { compare: shop_of(rom, ram), race: race_of(rom, ram), season: season_view(rom, ram) };
        } else {
            self.last.compare = None;
        }
        self.last.clone()
    }
}
