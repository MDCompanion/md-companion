// SPDX-License-Identifier: GPL-3.0-only
//! The part of a stage the hunter is in: how large it is, its cells, the ways out, and what its candles and walls hold;
//! and all that the pages show.
//!
//! The game keeps the part's layout in work RAM: a byte for each block of 4 by 4 cells at $FF7000, in pages of 128 (8
//! across in a part that goes sideways, 16 across in one that climbs), and the blocks' cells at $FF5000, 32 bytes each
//! ($AD2A, $AE3E).

use crate::arms::{arms, choosing, guardians, objects, Arms, Guardian, DIFFICULTY};
use crate::sprites::has_sprite_layout;
use crate::status::{enemy_meter, status, Status};
use crate::wideview::{LIMITS, MINUS_X, ROOM, STATUS_LINES};
use shared::{Bytes, View};
use widescreen::Machine;

const LAYOUT: i32 = 0x7000;
const LAYOUT_END: i32 = 0x7800;
const BLOCKS: i32 = 0x5000;
pub const CAMERA_Y: i32 = 0x9236;
/// Ways gone since the part's own zero: x, and minus y.
const GONE_X: i32 = 0x9220;
const GONE_Y: i32 = 0x9234;
/// High byte not 0: the front plane moves on its own; low byte not 0: the part climbs.
const MOVES: i32 = 0x9262;
const PLAYER: i32 = 0xb300;
/// Which way in was taken, and the list of them in the cartridge: 44 bytes each, the part second, the place of its
/// camera's limits at +8.
const WAY_IN: i32 = 0xfb2a;
const WAYS_IN: i32 = 0x9418;
const LIMIT_LIST: i32 = 0xa250;

/// The part on the map, in pixels of its own layout: what the camera can show, less the status display.
#[derive(Clone, Debug, PartialEq)]
pub struct Part {
    pub room: i32,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub climbs: bool,
}

/// None for a part that has no map: it turns or folds on its own (3-5, 3-7 and 6-4).
pub fn part(ram: &[u8], rom: &[u8]) -> Option<Part> {
    if ram.u8(MOVES) & 0x80 != 0 {
        return None;
    }
    let room = ram.u8(ROOM);
    // A guardian's fight narrows the camera's limits; the way in still has those of the whole part.
    let way = WAYS_IN + ram.u16(WAY_IN) * 44;
    let whole = rom.u8(way + 1) == room && way + 44 < rom.len() as i32;
    let (from, at) = if whole { (rom, LIMIT_LIST + rom.u16(way + 8)) } else { (ram, LIMITS) };
    let [right, left, top, bottom] = [0, 2, 4, 6].map(|n| from.s16(at + n));
    let (x, end) = (-left, -right);
    if x < 0 || end < x || end > 3776 || top < 0 || bottom < top || bottom > 2600 {
        return None;
    }
    let (width, height) = (end - x + 320, bottom - top + 224 - STATUS_LINES);
    Some(Part { room, x, y: top + STATUS_LINES, width, height, climbs: ram.u8(MOVES + 1) != 0 })
}

/// The front plane's cell at a place of the layout, as the game itself looks it up.
pub fn layout_cell(ram: &[u8], climbs: bool, x: i32, y: i32) -> i32 {
    let (bx, by) = (x >> 2, y >> 2);
    let block = if climbs {
        (by >> 3) * 128 + (by & 7) * 16 + (bx & 15)
    } else {
        (bx >> 3) * 128 + (by & 15) * 8 + (bx & 7)
    };
    if LAYOUT + block >= LAYOUT_END {
        return 0;
    }
    ram.u16(BLOCKS + ram.u8(LAYOUT + block) * 32 + (y & 3) * 8 + (x & 3) * 2)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Sign {
    Out,
    Stairs,
    John,
    Eric,
    Life,
    Meat,
    Jewels,
    Clears,
    NoHarm,
    Water,
    Axe,
    Boomerang,
}

impl Sign {
    /// In the key's order.
    pub const ALL: [Sign; 12] = {
        use Sign::*;
        [Life, Jewels, Out, Stairs, John, Eric, Meat, Clears, NoHarm, Water, Axe, Boomerang]
    };

    /// What stands on the map, and what the key says of it.
    pub fn words(self) -> (&'static str, &'static str) {
        match self {
            Sign::Out => (">", "Way out"),
            Sign::Stairs => ("S", "Stairs"),
            Sign::John => ("J", "John's way"),
            Sign::Eric => ("E", "Eric's way"),
            Sign::Life => ("1", "Life"),
            Sign::Meat => ("M", "Meat, half your health"),
            Sign::Jewels => ("20", "20 jewels"),
            Sign::Clears => ("C", "Clears the screen"),
            Sign::NoHarm => ("N", "No harm for 13 seconds"),
            Sign::Water => ("W", "Sacred water"),
            Sign::Axe => ("A", "Axe"),
            Sign::Boomerang => ("B", "Boomerang"),
        }
    }

    /// By the game's own number for an item ($175E0).
    fn of_item(item: i32) -> Option<Sign> {
        use Sign::*;
        [Meat, Clears, Life, NoHarm, Water, Axe, Boomerang, Jewels].get(usize::try_from(item - 6).ok()?).copied()
    }

    pub fn is_way(self) -> bool {
        matches!(self, Sign::Out | Sign::Stairs | Sign::John | Sign::Eric)
    }
}

impl say::Say for Sign {
    fn say(&self, at: &str, out: &mut String) {
        self.words().0.say(at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Mark {
    pub sign: Sign,
    pub x: i32,
    pub y: i32,
    /// In a wall that breaks, not in a candle.
    pub wall: Option<bool>,
}
say::fields!(Mark { sign, x, y, wall });

const CANDLE: i32 = 0x77;
/// The lists of the things of each part: 8 bytes each.
const LISTS: i32 = 0x4ba3c;
const LIST_END: i32 = 0x7fff;
/// A bit for each thing of the part's list that has been made, cleared again when it is left behind whole.
const MADE: i32 = 0x96a6;
const WALLS: i32 = 0x1748e;
const WALLS_OPEN: i32 = 0xa090;
const EXITS: i32 = 0x121ae;
const EXIT_LISTS: i32 = 0x12236;
/// The two parts with one way out for each hunter: the upper is Eric's, the lower John's.
const TWO_WAYS: [i32; 2] = [0x16, 0x2d];

fn ways(rom: &[u8], room: i32, out: &mut Vec<Mark>) {
    let exits = EXIT_LISTS + rom.u16(EXITS + room * 2);
    let last = rom.u16(exits);
    for at in (0..=last).filter(|_| last < 8).map(|i| exits + 2 + i * 12) {
        let (x, y) = (rom.u16(at) + (rom.u16(at + 4) >> 1), rom.u16(at + 2) + (rom.u8(at + 6) >> 1));
        // A way with no place is taken by itself, when a guardian has fallen.
        if (x, y) == (0, 0) {
            continue;
        }
        let sign = match (TWO_WAYS.contains(&room), rom.u8(at + 8)) {
            (true, _) if y < 256 => Sign::Eric,
            (true, _) => Sign::John,
            (false, 0) => Sign::Out,
            (false, _) => Sign::Stairs,
        };
        out.push(Mark { sign, x, y, wall: None });
    }
}

fn candles(ram: &[u8], rom: &[u8], p: &Part, out: &mut Vec<Mark>) {
    let zero_x = -ram.s16(MINUS_X) - ram.s16(GONE_X);
    let zero_y = ram.s16(CAMERA_Y) + ram.s16(GONE_Y);
    let list = LISTS + rom.u16(LISTS + p.room * 2);
    let there: Vec<i32> = objects(ram).map(|at| ram.u8(at + 0x4c)).collect();
    for n in 1..=100 {
        let at = list + (n - 1) * 8;
        let along = rom.s16(at);
        if along == LIST_END {
            break;
        }
        let Some(sign) = Sign::of_item(rom.u8(at + 3) >> 4).filter(|_| rom.u8(at + 2) == CANDLE) else { continue };
        let flags = rom.u8(at + 7);
        let made = ram.u8(MADE + (n >> 3)) >> (n & 7) & 1 != 0;
        if flags >> 3 & 3 > ram.u16(DIFFICULTY) || made && !there.contains(&n) {
            continue;
        }
        // Listed by where the picture's far edge meets it; with the top bit it comes in from behind.
        let behind = if p.climbs { 0x120 } else { 0x180 };
        let from = along - if flags & 0x80 != 0 { behind } else { 0 };
        let across = rom.s16(at + 4);
        let (x, y) = if p.climbs { (across, from) } else { (from, across) };
        out.push(Mark { sign, x: zero_x + x, y: zero_y + y, wall: None });
    }
}

fn walls(ram: &[u8], rom: &[u8], p: &Part, out: &mut Vec<Mark>) {
    let walls = WALLS + rom.u16(WALLS + ram.u16(0x90ec) * 2);
    let last = rom.u16(walls);
    for i in (0..=last).filter(|_| last < 8) {
        let at = walls + 2 + i * 8;
        let Some(sign) = Sign::of_item(rom.u8(at + 1)) else { continue };
        if rom.u8(at) != p.room || ram.u8(WALLS_OPEN + i) != 0 {
            continue;
        }
        // Its place is a cell of the front plane, a ring of 512 pixels; the word before it says how far along.
        let cell = rom.u16(at + 6) - 0xc000;
        let (ring_x, ring_y) = (((cell & 126) >> 1) * 8 + 8, (cell >> 7) * 8 + 8);
        let near = rom.u16(at + 4);
        let wrap = |ring: i32| ring + (near - ring + 256).div_euclid(512) * 512;
        let (x, y) = if p.climbs { (ring_x, wrap(ring_y)) } else { (wrap(ring_x), ring_y) };
        out.push(Mark { sign, x, y, wall: Some(true) });
    }
}

/// In pixels of the part's picture.
pub fn marks(ram: &[u8], rom: &[u8], p: &Part) -> Vec<Mark> {
    let mut all = Vec::new();
    ways(rom, p.room, &mut all);
    candles(ram, rom, p, &mut all);
    walls(ram, rom, p, &mut all);
    all.iter_mut().for_each(|m| (m.x, m.y) = (m.x - p.x, m.y - p.y));
    all.retain(|m| (-24..=p.width + 24).contains(&m.x) && (-40..=p.height + 40).contains(&m.y));
    all
}

/// In pixels of the part's picture: the hunter, and the corner of the console's own picture.
#[derive(Clone, Debug, PartialEq)]
pub struct Whereabouts {
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
}
say::fields!(Whereabouts { x, y, screen_x, screen_y });

pub struct Seen {
    pub part: Option<Part>,
    pub status: Status,
    pub at: Option<Whereabouts>,
    pub marks: Vec<Mark>,
    pub arms: Arms,
    pub guardians: Vec<Guardian>,
    /// The hunter under the frame at the choice, else the one in play.
    pub hunter: i32,
    pub choosing: bool,
    pub wants: Option<&'static str>,
}
say::fields!(Seen { status, at, marks, arms, guardians, hunter, choosing, wants });

/// Frames of play after the choice, and after a guardian, in which the map comes forward.
const TO_MAP: i64 = 300;

#[derive(Default)]
pub struct Reader {
    enemy: i32,
    /// A choice or a fight goes on.
    busy: bool,
    /// The frame the last of them ended.
    since: Option<i64>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Seen {
        let status = status(ram, self.enemy);
        let part = part(ram, rom).filter(|_| status.on && has_sprite_layout(rom));
        let guardians = if status.on { guardians(rom, ram) } else { Vec::new() };
        let choice = choosing(ram).filter(|_| !status.on);
        if choice.is_some() || !guardians.is_empty() {
            (self.busy, self.since) = (true, None);
        } else if self.busy && status.on {
            (self.busy, self.since) = (false, Some(frame as i64));
        }
        let wants = if choice.is_some() {
            Some("hunters")
        } else if !guardians.is_empty() {
            Some("status")
        } else {
            self.since.filter(|since| status.on && frame as i64 - since < TO_MAP).map(|_| "map")
        };
        let arms = arms(ram);
        let at = part.as_ref().map(|p| {
            let (x, y) = (-ram.s16(MINUS_X) - p.x, ram.s16(CAMERA_Y) - p.y);
            // Kept on the map: a hunter who has fallen out of the part lies far below it.
            Whereabouts {
                x: (x + ram.s16(PLAYER + 0x18)).clamp(0, p.width - 1),
                y: (y + ram.s16(PLAYER + 0x1c) - 20).clamp(0, p.height - 1),
                screen_x: x,
                screen_y: y,
            }
        });
        Seen {
            marks: part.as_ref().map_or(Vec::new(), |p| marks(ram, rom, p)),
            hunter: choice.unwrap_or(arms.hunter),
            choosing: choice.is_some(),
            part,
            status,
            at,
            arms,
            guardians,
            wants,
        }
    }

    fn after_frame(&mut self, m: &Machine) {
        // The window is there while a stage is played.
        if m.vdp.reg[18] == 4 {
            self.enemy = enemy_meter(&m.vdp.vram[..]);
        }
    }
}
