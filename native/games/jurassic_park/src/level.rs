// SPDX-License-Identifier: GPL-3.0-only
//! A level's two layers, and what the pages show of the game. The game unpacks both layers whole into work RAM: a map of
//! blocks, and the blocks, 4 x 4 of the chip's entries each. Its own routines that draw ahead of the camera ($5464 and
//! $5694) read them so.

use crate::memory::*;
use shared::{Bytes, View};

/// The two layers' records: the near one, plane A, and the far one, plane B.
const LAYERS: [i32; 2] = [0x080c, 0x0960];
const BLOCKS: i32 = 0x9c;
const MAP: i32 = 0xa0;
const COLUMNS: i32 = 0xa4;
const ROWS: i32 = 0xa6;
const BLOCK_WIDTH: i32 = 0xa8;
const PLANE: i32 = 0xac;
const TILES: i32 = 0xc2;
/// The scroll in sixteenths of a pixel: across counted down, down counted up.
const ACROSS: i32 = 0xd4;
const DOWN: i32 = 0xdc;
const MOST_BLOCKS: i32 = 0x800;

#[derive(Clone, Copy, Default)]
pub struct Layer {
    /// Size in cells of 8 pixels; 0 while there is none.
    pub width: i32,
    pub height: i32,
    /// The pixel shown at the top left of the console's picture.
    pub x: i32,
    pub y: i32,
    /// Where the plane is in video memory.
    pub plane: i32,
    blocks: i32,
    map: i32,
    columns: i32,
    first: i32,
}

impl Layer {
    pub fn read(ram: &[u8], layer: usize) -> Layer {
        let at = LAYERS[layer];
        let (blocks, map) = (ram.u32(at + BLOCKS), ram.u32(at + MAP));
        let (columns, rows) = (ram.u16(at + COLUMNS), ram.u16(at + ROWS));
        let fits = blocks >> 16 == 0xff
            && map >> 16 == 0xff
            && columns > 0
            && rows > 0
            && u64::from(map & 0xffff) + columns as u64 * rows as u64 * 2 <= 0x10000
            && ram.u32(at + BLOCK_WIDTH) == 0x0004_0004;
        Layer {
            width: if fits { columns * 4 } else { 0 },
            height: if fits { rows * 4 } else { 0 },
            x: (ram.u32(at + ACROSS) as i32).wrapping_neg() >> 4,
            y: ram.u32(at + DOWN) as i32 >> 4,
            plane: ram.u16(at + PLANE),
            blocks: (blocks & 0xffff) as i32,
            map: (map & 0xffff) as i32,
            columns,
            first: ram.u16(at + TILES),
        }
    }

    /// The chip's entry for a cell. The game lets a map go round at its ends.
    pub fn entry(&self, ram: &[u8], x: i32, y: i32) -> i32 {
        if self.width == 0 {
            return 0;
        }
        let (x, y) = (x.rem_euclid(self.width), y.rem_euclid(self.height));
        let block = ram.u16(self.map + ((y >> 2) * self.columns + (x >> 2)) * 2);
        // The block's own flips turn each cell and the order of the cells.
        let flips = block & 0x1800;
        let column = if flips & 0x800 != 0 { 3 - (x & 3) } else { x & 3 };
        let row = if flips & 0x1000 != 0 { 3 - (y & 3) } else { y & 3 };
        let at = self.blocks + (block & (MOST_BLOCKS - 1)) * 32 + row * 8 + column * 2;
        if at + 1 < ram.len() as i32 { (ram.u16(at) ^ flips) + self.first & 0xffff } else { 0 }
    }
}

/// The routine that makes a thing to pick up; its kind follows in the record, $0F00 and more.
const MAKES_SUPPLY: u32 = 0x3ecf6;
const KIND: i32 = 0x1c;
/// In the level's record: the grounds, by rooms of 128 pixels; and the mark of the ground that ends the level.
const GROUNDS: i32 = 0x46;
const WAY_OUT: i32 = 0x0200;
/// The last kind of supply.
const FIRST_AID: i32 = 9;

#[derive(Clone, Default)]
pub struct Spot {
    pub x: i32,
    pub y: i32,
}
say::fields!(Spot { x, y });

#[derive(Clone, Default)]
pub struct Supply {
    pub x: i32,
    pub y: i32,
    /// 0 fuel, 1 to 7 the weapons, 8 meat, 9 first aid.
    pub kind: i32,
}
say::fields!(Supply { x, y, kind });

#[derive(Clone, Default)]
pub struct Place {
    pub level: i32,
    pub name: &'static str,
    pub raptor: bool,
    /// All in pixels of the level.
    pub width: i32,
    pub height: i32,
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
    pub supplies: Vec<Supply>,
    pub ways: Vec<Spot>,
}
say::fields!(Place { level, name, raptor, width, height, x, y, screen_x, screen_y, supplies, ways });

/// The parts of the island, by level: what the game's own story calls them.
fn place_name(level: i32) -> &'static str {
    const PLACES: [&str; 8] = ["Jungle", "Power station", "Power station", "Power station", "River", "Pumping station", "Canyon", "Volcano"];
    match level {
        0..8 => PLACES[level as usize],
        0x0d..0x11 => ["Jungle", "Power station", "Pumping station", "Canyon"][(level - 0x0d) as usize],
        _ => "Visitor centre",
    }
}

fn supplies(ram: &[u8], width: i32, height: i32) -> Vec<Supply> {
    let found = placed(ram).filter_map(|at| {
        let kind = ram.u16(at + KIND);
        if ram.u32(at + MAKE) != MAKES_SUPPLY || kind >> 8 != 0x0f || kind & 0xff > FIRST_AID || !present(ram, at) {
            return None;
        }
        // The first level goes round from its last row to its first, and the game counts on.
        let (x, y) = (ram.u16(at + X), ram.u16(at + Y) % height);
        (x < width).then_some(Supply { x, y, kind: kind & 0xff })
    });
    found.collect()
}

/// The middle of each ground that ends the level, by the level's record.
pub fn ways_out(rom: &[u8], record: i32) -> Vec<Spot> {
    let grounds = rom.address(record + GROUNDS);
    let rooms = (rom.u16(grounds) * rom.u16(grounds + 2)).min(0x1000);
    let mut found: Vec<Spot> = Vec::new();
    for i in 0..rooms {
        // Ten bytes each: marks, then the corners in eighths of a pixel.
        let mut at = rom.address(grounds + 4 + i * 4);
        while at > 0x200 && at + 10 <= rom.len() as i32 && rom.u16(at) != 0 {
            if rom.u16(at) == WAY_OUT {
                let [x0, y0, x1, y1] = [2, 4, 6, 8].map(|o| rom.u16(at + o) >> 3);
                found.push(Spot { x: (x0 + x1) >> 1, y: (y0 + y1) >> 1 });
            }
            at += 10;
        }
    }
    // The canyon's is cut in three: near ones are one.
    let mut ways: Vec<Spot> = Vec::new();
    for spot in found {
        if !ways.iter().any(|w| (w.x - spot.x).abs() < 160 && (w.y - spot.y).abs() < 64) {
            ways.push(spot);
        }
    }
    ways
}

fn place(rom: &[u8], ram: &[u8]) -> Option<Place> {
    let near = Layer::read(ram, 0);
    if near.width == 0 {
        return None;
    }
    let (width, height) = (near.width * 8, near.height * 8);
    let level = ram.u8(LEVEL);
    Some(Place {
        level,
        name: place_name(level),
        raptor: ram.u8(RAPTOR) != 0,
        width,
        height,
        x: pixels(ram, THINGS + AT_X),
        y: pixels(ram, THINGS + AT_Y).rem_euclid(height),
        screen_x: ram.s16(CAMERA_X),
        screen_y: ram.s16(CAMERA_Y).rem_euclid(height),
        supplies: supplies(ram, width, height),
        ways: ways_out(rom, ram.address(RECORD)),
    })
}

/// A hit in strength; 0 does nothing; `STOPS` ends it at once, `STUNS` only stuns.
const STOPS: i32 = -1;
const STUNS: i32 = -2;
pub const STUN_GUN: i32 = 3;
/// What the stun gun takes for a full charge, and for half of one.
const FULL: i32 = 5;
const HALF: i32 = 3;

/// The weapons in the game's own order. It shows them as pictures only, so the names are ours.
pub const WEAPON_NAMES: [&str; 7] = ["Light darts", "Strong darts", "Stun gun", "Gas", "Flash", "Rockets", "Blast"];

pub struct Dinosaur {
    pub name: &'static str,
    /// The kind of thing it is in the game: the high byte of its first word.
    pub kind: i32,
    /// Strength at the start, as far as it has to come down.
    pub strength: i32,
    /// By weapon from 1: the stun gun with a full charge, then with half of one, and with a short press.
    hits: [i32; 9],
}

/// From each dinosaur's own routine in the cartridge.
pub const DINOSAURS: [Dinosaur; 7] = [
    // $22A58: 3 points for darts, gas and blasts, 50 for rockets, and a rocket takes 60.
    Dinosaur { name: "Raptor", kind: 2, strength: 3, hits: [1, 3, STOPS, 3, STUNS, STOPS, 3, STUNS, STUNS] },
    // $1C5D6C: anything will do.
    Dinosaur { name: "Compy", kind: 3, strength: 1, hits: [STOPS, STOPS, STOPS, STOPS, STUNS, STOPS, STOPS, STOPS, STOPS] },
    // $1C6C22 and $1C6BF0: points are added up, and from 2 on it sleeps, the longer the more there are.
    Dinosaur { name: "Spitter", kind: 4, strength: 2, hits: [1, 3, 5, 10, STUNS, 50, 50, 3, 1] },
    // $1C1516: whatever is stronger than a light dart or a short bolt turns it back at once.
    Dinosaur { name: "T-Rex", kind: 5, strength: 15, hits: [1, STOPS, STOPS, STOPS, STOPS, STOPS, STOPS, STOPS, 3] },
    // $1D408A, its body, from behind; gas and flash count on its head ($1D3F56).
    Dinosaur { name: "Trike", kind: 6, strength: 4, hits: [1, 3, 10, 10, STUNS, 10, 10, 5, 3] },
    // $292A2: it comes down at any hit but a flash.
    Dinosaur { name: "Flyer", kind: 7, strength: 1, hits: [STOPS, STOPS, STOPS, STOPS, 0, STOPS, STOPS, STOPS, STOPS] },
    // $3982A: 15 points, and it gives way at 5.
    Dinosaur { name: "Brachio", kind: 8, strength: 10, hits: [1, 3, 10, 3, 0, 10, 0, 5, 3] },
];

/// Estimated hits at the highest charge the ammunition allows.
pub fn needed(d: &Dinosaur, weapon: i32, strength: i32, left: i32) -> Result<i32, &'static str> {
    let at = match weapon {
        STUN_GUN if left < HALF => 8,
        STUN_GUN if left < FULL => 7,
        _ => weapon - 1,
    };
    match d.hits[at as usize] {
        STOPS => Ok(1),
        STUNS => Err("Stuns"),
        0 => Err("No"),
        hit => Ok(((strength + hit - 1) / hit).max(1)),
    }
}

#[derive(Clone, Copy, Default, PartialEq)]
pub struct Near {
    /// Strength it has left.
    pub strength: i32,
    /// Down: asleep, or giving way.
    pub down: bool,
}
say::fields!(Near { strength, down });

/// In a thing: the marks and the place of its own record.
const OWN: i32 = 0x14;
const DOWN_MARK: i32 = 0x10;

fn strength_of(ram: &[u8], thing: i32, kind: i32) -> Near {
    let own = ram.u16(thing + OWN + 2);
    let signed = |at: i32| i32::from(ram.u8(at) as u8 as i8);
    let near = |strength: i32, down: bool| Near { strength, down };
    match kind {
        2 => near(signed(own + 0x14), ram.u8(thing + OWN) & DOWN_MARK != 0),
        4 => near(2 - ram.u8(own + 0x14), ram.u8(own + 0x14) >= 2),
        5 => near(signed(thing + 0x15), signed(thing + 0x15) <= 0),
        8 => near(signed(thing + 0x15) - 5, signed(thing + 0x15) <= 5),
        6 => near(signed(own + 0x13), signed(own + 0x13) <= 0),
        _ => near(1, false),
    }
}

/// By dinosaur: the nearest one in the console's picture.
fn nearby(ram: &[u8]) -> Vec<Option<Near>> {
    let (x, y) = (pixels(ram, THINGS + AT_X), pixels(ram, THINGS + AT_Y));
    let mut best = [(i32::MAX, None); DINOSAURS.len()];
    for i in 1..THING_COUNT {
        let at = THINGS + i * THING_SIZE;
        let Some(n) = DINOSAURS.iter().position(|d| ram.u16(at) == d.kind << 8) else { continue };
        // Two are made of two things, told apart by how many tiles they take: a triceratops counts strength in its body,
        // a brachiosaurus in its head.
        let (kind, tiles) = (ram.u8(at), ram.u8(at + 0x24));
        if kind == 6 && tiles < 40 || kind == 8 && tiles > 60 {
            continue;
        }
        let (tx, ty) = (pixels(ram, at + AT_X), pixels(ram, at + AT_Y));
        let (sx, sy) = (tx - ram.u16(CAMERA_X), ty - ram.u16(CAMERA_Y));
        if !(-40..=360).contains(&sx) || !(-20..=264).contains(&sy) {
            continue;
        }
        let away = (tx - x).abs() + (ty - y).abs();
        if away < best[n].0 {
            best[n] = (away, Some(strength_of(ram, at, kind)));
        }
    }
    best.into_iter().map(|b| b.1).collect()
}

#[derive(Clone, Default)]
pub struct Weapons {
    /// From 1; 0 with nothing in hand.
    pub chosen: i32,
    /// The one a tap asked for that is not in hand yet, or 0.
    pub wanted: i32,
    pub counts: Vec<i32>,
    pub near: Vec<Option<Near>>,
}
say::fields!(Weapons { chosen, wanted, counts, near });

#[derive(Clone, Copy, Default)]
pub struct Raptor {
    /// What is left of 96.
    pub energy: i32,
    pub difficulty: i32,
}
say::fields!(Raptor { energy, difficulty });

#[derive(Clone, Default)]
pub struct Seen {
    pub place: Option<Place>,
    pub weapons: Option<Weapons>,
    pub raptor: Option<Raptor>,
}
say::fields!(Seen { place, weapons, raptor });

/// Three bars of 32 at most.
fn energy(ram: &[u8]) -> i32 {
    let bars = ram.u16(BARS);
    if (1..=3).contains(&bars) { (bars - 1) * BAR + ram.u16(ENERGY).min(BAR) } else { 0 }
}

pub fn read(rom: &[u8], ram: &[u8]) -> Seen {
    if shift(rom).is_none() || !in_level(ram) {
        return Seen::default();
    }
    let raptor = ram.u8(RAPTOR) != 0;
    let playing = ram.u8(RECORDING) == 0;
    Seen {
        place: place(rom, ram),
        weapons: (playing && !raptor).then(|| Weapons {
            chosen: ram.u16(CHOSEN),
            wanted: 0,
            counts: (1..=WEAPONS).map(|w| ram.u8(COUNTS + w)).collect(),
            near: nearby(ram),
        }),
        raptor: (playing && raptor).then(|| Raptor { energy: energy(ram), difficulty: ram.u16(DIFFICULTY) }),
    }
}

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        read(rom, ram)
    }
}
