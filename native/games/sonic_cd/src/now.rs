// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read anew from work RAM after every frame. Nothing is remembered from one frame to the next, so a
//! rewind, a loaded state or a new game cannot leave a figure of the play before.

use shared::Bytes;

/// Where the console goes at every blanking. Each part of the game sets its own, so it tells which one runs.
const RUNS: i32 = 0xfd08;
const AN_ACT: u32 = 0x20_0112;
const TIME_WARP: u32 = 0xff_2170;
const SPECIAL_STAGE: u32 = 0xff_2a36;

const TIME_ATTACK: i32 = 0x0f01;
/// A bit for each zone that ended with its Good Future.
const GOOD_ZONES: i32 = 0x0f1a;
/// A bit for each Time Stone.
const STONES: i32 = 0x0f20;
const ZONE: i32 = 0x1506;
const ACT: i32 = 0x1507;
const LIVES: i32 = 0x1508;
const RINGS: i32 = 0x1512;
const MINUTES: i32 = 0x1515;
const SECONDS: i32 = 0x1516;
/// Past, Present or Future; the highest bit is set on the way to it.
const ERA: i32 = 0x152e;
const GOOD_FUTURE: i32 = 0x156a;
const PROJECTOR: i32 = 0x156d;
/// Set by the giant ring, cleared when its special stage is over.
const RING_ENTERED: i32 = 0x156e;
const DEMO: i32 = 0x1580;
/// Bits for acts 1 and 2 of this zone, set when they end with the teleporter broken.
const ACTS_DONE: i32 = 0x1590;
const STARTED: i32 = 0x1957;
/// 2: he can be steered, 4: he was hit, more: he is lost.
const SONIC_DOES: i32 = 0xd024;
/// -1 after a Past sign, 1 after a Future sign.
const SIGN: i32 = 0xf784;
/// Frames at high speed since the sign was touched.
const HELD: i32 = 0xf786;

/// Before so many frames a slower Sonic only starts again; after them he loses the sign.
const KEEPS: i32 = 0x5a;
/// After so many the jump begins.
const JUMPS: i32 = 0xd2;
pub const ALL_STONES: i32 = 0x7f;
/// The rings that open the giant ring at the end of acts 1 and 2.
pub const GATE: i32 = 50;

pub static ZONES: [&str; 7] =
    ["Palmtree Panic", "Collision Chaos", "Tidal Tempest", "Quartz Quadrant", "Wacky Workbench", "Stardust Speedway", "Metallic Madness"];

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Era {
    Past,
    Present,
    GoodFuture,
    BadFuture,
}

impl Era {
    fn of(number: i32, good: bool) -> Option<Era> {
        match (number, good) {
            (0, _) => Some(Era::Past),
            (1, _) => Some(Era::Present),
            (2, true) => Some(Era::GoodFuture),
            (2, false) => Some(Era::BadFuture),
            _ => None,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Era::Past => "Past",
            Era::Present => "Present",
            Era::GoodFuture => "Good Future",
            Era::BadFuture => "Bad Future",
        }
    }

    pub fn style(self) -> &'static str {
        match self {
            Era::Past => "past",
            Era::Present => "present",
            Era::GoodFuture => "good",
            Era::BadFuture => "bad",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Hold {
    /// The sign was touched, and he is too slow.
    Waits,
    /// Tenths of a second to go, and whether losing speed now also loses the sign.
    Runs { left: i32, risky: bool },
    Jumps,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sign {
    pub to_past: bool,
    pub leads_to: Era,
    pub hold: Hold,
}

/// What stands between this zone and its Good Future.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Zone {
    /// All seven Time Stones are held.
    Stones,
    /// Act 1, with its teleporter broken or not.
    First(bool),
    /// Act 2 after a good act 1.
    Second(bool),
    /// Act 2 after an act 1 that ended with its teleporter whole.
    Missed(bool),
    /// Act 3, which follows from the two before.
    Last(bool),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Playing {
    pub act: usize,
    pub era: Era,
    pub time_attack: bool,
    pub sign: Option<Sign>,
    pub future: Zone,
    pub broken: bool,
    /// None in a zone without one.
    pub projector: Option<bool>,
    pub rings: i32,
    pub lives: i32,
    pub clock: [i32; 2],
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum What {
    Act(Playing),
    /// The scene between two eras.
    Warp(Era),
    /// Its zone and act are already those that follow.
    SpecialStage,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Now {
    pub what: What,
    pub zone: usize,
    pub act: usize,
    /// Bits.
    pub good_zones: i32,
    pub stones: i32,
}

impl Now {
    /// Giant rings still ahead: one at the end of acts 1 and 2 of each zone. The game has moved on to the next act before a
    /// special stage begins.
    pub fn chances(&self) -> i32 {
        2 - self.act as i32 + 2 * (6 - self.zone as i32)
    }

    /// A zone behind the player was left without its Good Future.
    pub fn zone_missed(&self) -> bool {
        (0..self.zone).any(|zone| self.good_zones >> zone & 1 == 0)
    }

    pub fn all_stones(&self) -> bool {
        self.stones == ALL_STONES
    }
}

/// None outside the play: the title, a demo, a film, the time in which the disc is read.
/// `rate` is the console's frames per second.
pub fn read(ram: &[u8], rate: i32) -> Option<Now> {
    if ram.len() < 0x10000 {
        return None;
    }
    let (zone, act) = (ram.u8(ZONE) as usize, ram.u8(ACT) as usize);
    if zone > 6 || act > 2 {
        return None;
    }
    let good = ram.u8(GOOD_FUTURE) != 0;
    let era = Era::of(ram.u8(ERA) & 0x7f, good)?;
    let (stones, good_zones) = (ram.u8(STONES) & ALL_STONES, ram.u8(GOOD_ZONES) & ALL_STONES);
    let what = match ram.u32(RUNS) {
        AN_ACT if ram.u8(STARTED) == 1 && ram.u16(DEMO) == 0 => What::Act(playing(ram, rate, zone, act, era, stones == ALL_STONES)),
        TIME_WARP if ram.u8(ERA) & 0x80 != 0 => What::Warp(era),
        // The title also leads to special stages, which belong to no play.
        SPECIAL_STAGE if ram.u8(RING_ENTERED) != 0 => What::SpecialStage,
        _ => return None,
    };
    Some(Now { what, zone, act, good_zones, stones })
}

fn playing(ram: &[u8], rate: i32, zone: usize, act: usize, era: Era, all_stones: bool) -> Playing {
    let good = ram.u8(GOOD_FUTURE) != 0;
    let time_attack = ram.u8(TIME_ATTACK) != 0;
    let first = ram.u8(ACTS_DONE) & 1 != 0;
    let future = match act {
        _ if all_stones && !time_attack => Zone::Stones,
        0 => Zone::First(good),
        1 if first => Zone::Second(good),
        1 => Zone::Missed(good),
        _ => Zone::Last(good),
    };
    Playing {
        act,
        era,
        time_attack,
        sign: sign(ram, rate, good),
        future,
        broken: good,
        // The disc has none in acts 3 and in the last zone.
        projector: (act < 2 && zone < 6).then(|| ram.u8(PROJECTOR) != 0),
        rings: ram.u16(RINGS),
        lives: ram.u8(LIVES),
        clock: [ram.u8(MINUTES), ram.u8(SECONDS)],
    }
}

fn sign(ram: &[u8], rate: i32, good: bool) -> Option<Sign> {
    let way = ram.u8(SIGN) as i8 as i32;
    if way == 0 || !(2..=4).contains(&ram.u8(SONIC_DOES)) {
        return None;
    }
    let held = ram.u16(HELD);
    // Once the jump begins, the era is already the one to come.
    let jumps = held >= JUMPS || ram.u8(ERA) & 0x80 != 0;
    let era = ram.u8(ERA) & 0x7f;
    let leads_to = Era::of(if ram.u8(ERA) & 0x80 != 0 { era } else { (era + way).clamp(0, 2) }, good)?;
    let hold = match held {
        _ if jumps => Hold::Jumps,
        0 => Hold::Waits,
        _ => Hold::Runs { left: ((JUMPS - held) * 10 + rate - 1) / rate.max(1), risky: held >= KEEPS },
    };
    Some(Sign { to_past: way < 0, leads_to, hold })
}

/// Tenths of a second that a sign asks for in all.
pub fn whole(rate: i32) -> i32 {
    JUMPS * 10 / rate.max(1)
}
