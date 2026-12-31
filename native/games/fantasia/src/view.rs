// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: how many notes this world still asks for, the spells left, and what stands in the part of the world.
//! The game counts no notes while the player plays: at the end of a world it takes the score, and every 2,000 of it (20,000
//! as the screen shows it) is a note.

use crate::level::*;
use crate::sprites::WORK;
use crate::things::{bringer, things, DOOR, NOTE, STONE};
use shared::{Bytes, View};

/// The score in tens, and how often it has gone past 99,999 of them ($60BA).
const SCORE: i32 = 0x856;
const SCORE_OVER: i32 = 0x2450;
/// Notes the game had counted when the last world was passed ($BDCE).
const COUNTED: i32 = 0x245e;
/// 0 to 2: Easy, Normal, Hard.
const DIFFICULTY: i32 = 0x744;
/// What the first world asks for at each, in the cartridge's picture of work memory; every world asks for two more ($B92E).
const ASKED: i32 = WORK + 0x244c;
const NOTE_SCORE: i64 = 2000;
/// More than this is never counted at the end of one world ($BE28).
const MOST: i64 = 15;
const MAGIC: i32 = 0x836;
/// Where the doors of each world lead: ten bytes for each part, six for each door ($4DFA).
const DOORS: i32 = 0x454;
/// A thing that is there but not drawn until the player stands on it ($5894, $54E8).
const UNSEEN: i32 = 0x0f;

#[derive(Clone, Default, PartialEq)]
pub struct Notes {
    pub world: i32,
    pub have: i32,
    pub need: i32,
    /// Points, as the game's screen shows them, until there are enough.
    pub to_go: i64,
    pub difficulty: i32,
    /// What every world asks for.
    pub asks: Vec<i32>,
    /// How many notes the blue one's points are.
    pub blue: i32,
}
say::fields!(Notes { world, have, need, to_go, difficulty, asks, blue });

/// What brings a hidden note out.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Bringer {
    pub x: i32,
    pub y: i32,
    /// "stand", "touch" or "beat".
    pub how: &'static str,
}
say::fields!(Bringer { x, y, how });

#[derive(Clone, Default, PartialEq)]
pub struct Spot {
    /// In pixels of the picture of the part.
    pub x: i32,
    pub y: i32,
    /// "end", "part", "bonus", "note" or "hidden".
    pub kind: &'static str,
    /// The part a door leads to, counted from 1.
    pub to: i32,
    pub by: Option<Bringer>,
}
say::fields!(Spot { x, y, kind, to, by });

/// A stone to stand on, by its left top corner.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Stone {
    pub x: i32,
    pub y: i32,
    pub unseen: bool,
}
say::fields!(Stone { x, y, unseen });

#[derive(Clone, Default, PartialEq)]
pub struct Place {
    pub world: i32,
    pub part: i32,
    /// Parts of the world, the bonus room left out.
    pub parts: i32,
    /// The player's middle.
    pub x: i32,
    pub y: i32,
    pub notes: Option<Notes>,
    pub magic: i32,
    /// Doors and notes: shown once asked for.
    pub spots: Vec<Spot>,
    /// The unseen ones are shown only once asked for.
    pub stones: Vec<Stone>,
}
say::fields!(Place { world, part, parts, x, y, notes, magic, spots, stones });

fn notes(rom: &[u8], ram: &[u8]) -> Option<Notes> {
    let world = ram.u8(WORLD);
    let difficulty = ram.u8(DIFFICULTY);
    if difficulty > 2 {
        return None;
    }
    let first = rom.u8(ASKED + difficulty);
    let asks = |world: i32| first + world * 2;
    if first == 0 || asks(WORLDS - 1) > MOST as i32 {
        return None;
    }
    let score = i64::from(ram.u8(SCORE_OVER)) * 100_000 + i64::from(ram.u32(SCORE));
    let need = asks(world);
    let counted = i64::from(ram.u8(COUNTED));
    Some(Notes {
        world,
        have: (score / NOTE_SCORE - counted).clamp(0, MOST) as i32,
        need,
        to_go: ((counted + i64::from(need)) * NOTE_SCORE - score).max(0) * 10,
        difficulty,
        asks: (0..WORLDS).map(asks).collect(),
        blue: difficulty + 1,
    })
}

/// The part behind the door on this screen of the part under way, as the game looks it up.
fn door_to(ram: &[u8], screen: i32) -> Option<i32> {
    let at = (ram.u32(DOORS + ram.u8(WORLD) * 4) & 0xffff) as i32 + ram.u8(PART) * 10;
    let list = (ram.u32(at + 2) & 0xffff) as i32;
    (0..ram.u8(at)).find(|n| ram.u8(list + n * 6) == screen).map(|n| ram.u8(list + n * 6 + 1))
}

fn place(rom: &[u8], ram: &[u8]) -> Option<Place> {
    let size = part_size(rom, ram).filter(|_| same_code(rom) && ram.u8(PART) != GOES)?;
    let tall = is_tall(ram);
    let last = ram.u8(PARTS) - 1;
    let mut spots = Vec::new();
    let mut stones = Vec::new();
    let all = things(rom, ram);
    for t in &all {
        if t.kind == DOOR {
            if let Some(to) = door_to(ram, if tall { t.y / 256 } else { t.x / 320 }) {
                let kind = match () {
                    _ if to > last => "end",
                    _ if to == last => "bonus",
                    _ => "part",
                };
                spots.push(Spot { x: t.x + 12, y: t.y - 16, kind, to: to + 1, by: None });
            }
        } else if t.kind == NOTE && !t.gone {
            let by = t.hidden.then(|| bringer(rom, &all, t)).flatten().map(|([x, y], how)| Bringer { x, y, how });
            spots.push(Spot { x: t.x + 8, y: t.y - 8, kind: if t.hidden { "hidden" } else { "note" }, to: 0, by });
        } else if t.kind == STONE && !t.gone {
            stones.push(Stone { x: t.x, y: t.y - 16, unseen: t.act == UNSEEN });
        }
    }
    let middle = |camera: i32, at: i32, half: i32, cells: i32| (ram.u16(camera) + ram.u16(at) + half).clamp(0, cells * 8);
    Some(Place {
        world: ram.u8(WORLD),
        part: ram.u8(PART),
        parts: last,
        x: middle(CAMERA_X, PLAYER_X, ram.u16(PLAYER_W) >> 1, size[0]),
        y: middle(CAMERA_Y, PLAYER_Y, -(ram.u16(PLAYER_H) >> 1), size[1]),
        notes: notes(rom, ram),
        magic: ram.u16(MAGIC),
        spots,
        stones,
    })
}

#[derive(Clone, Default)]
pub struct Seen {
    pub at: Option<Place>,
}
say::fields!(Seen { at });

#[derive(Default)]
pub struct Reader {
    at: Option<Place>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        // Keep the page between parts only while its note goal still belongs to this world.
        if ram.u8(PART) != GOES {
            self.at = place(rom, ram);
        } else if self.at.as_ref().is_some_and(|at| at.world != ram.u8(WORLD)) {
            self.at = None;
        }
        Seen { at: self.at.clone() }
    }
}
