// SPDX-License-Identifier: GPL-3.0-only
//! A stage as the game keeps it, and what it wants of the player. When a stage begins its whole ground is unpacked into
//! work RAM: 128 by 70 blocks of 32 x 32 pixels, a byte each, and the plane is drawn from there. Doors that open change
//! it. Every place below is a pixel of that ground.

use crate::facts::Table;
use shared::Bytes;

pub struct Doors {
    pub kind: i32,
    pub x: i32,
    pub y: i32,
    pub column: i32,
    pub row: i32,
    pub open: i32,
    pub fetch: &'static str,
    pub bring: &'static str,
}

pub const COLUMNS: i32 = 512;
pub const ROWS: i32 = 280;
pub const GROUND: i32 = 0x0d78;
/// For each stage, where its blocks lie in the cartridge: 16 words each, as the plane takes them.
pub const BLOCKS: i32 = 0x19472;
/// 0 to 15.
pub const STAGE: i32 = 0x9aa;
pub const STAGES: i32 = 16;
pub const CAMERA_X: i32 = 0x9de;
pub const CAMERA_Y: i32 = 0x9e2;
/// 1 from the moment a stage is all there until it ends.
pub const IN_PLAY: i32 = 0x4b0;
/// The player, counted as the camera is when he stands in the middle.
pub const PLAYER_X: i32 = 0x9ce;
pub const PLAYER_Y: i32 = 0x9d2;
/// The missile weapon in hand and what is left of it. Both 0: none.
pub const WEAPON: i32 = 0xa96;
pub const AMMO: i32 = 0xaae;
/// The blade: the sword, or 0 for the dagger.
pub const BLADE: i32 = 0xa94;
/// 2: the hard game, which starts with the dagger and lays out swords.
pub const DIFFICULTY: i32 = 0x974;
/// The key or the book in hand.
pub const CARRIED: i32 = 0xa92;
/// Ten things to pick up: x, y, kind, and whether it is there before Van Helsing was found.
pub const THINGS: i32 = 0x308c;
pub const THING_COUNT: i32 = 10;
/// Van Helsing: x, y; which way he faces; the weapon he thinks of; 1 once he was found.
pub const HELSING: i32 = 0x986;
pub const HINT: i32 = 0x9a6;
pub const MET: i32 = 0xaa0;
/// Where he stands in each stage: x (0: he is not there), y, facing, weapon.
pub const HELSINGS: i32 = 0xd75c;
/// The way out of each stage that has him.
pub const EXITS: i32 = 0x225fe;
/// Where the game's own pointing hand points in the stages of the guardians.
pub const HAND_X: i32 = 0x4da;
pub const HAND_Y: i32 = 0x4dc;
/// The weapon that costs the guardian of this stage two points a hit; every other hit costs one.
pub const FEARS: i32 = 0x4d8;
/// What the guardian has left; 0 until he wakes.
pub const GUARDIAN: i32 = 0x49d0;
/// Code this was read from, so that nothing is asked of another cartridge.
pub static CODE: &[[i32; 2]] = &[
    [0x6dac, 0x3039ffff],
    [0x19d58, 0x33fc8f02],
    [0x1939a, 0x43fa00d6],
    [0x1f3b2, 0x5279ffff],
    [0x1f3c0, 0x45f9ffff],
    [0x20c14, 0x3a39ffff],
    [0x2254c, 0x43f90002],
    [0x226c8, 0x45f9ffff],
    [0xd390, 0x45f9ffff],
    [0x26212, 0x3039ffff],
];
/// The part of each stage a player gets to, in blocks: across, down, width, height. The rest is filling.
pub static PARTS: &[[i32; 4]] = &[
    [3, 16, 36, 11],
    [0, 22, 75, 39],
    [10, 10, 51, 33],
    [2, 3, 94, 49],
    [3, 3, 110, 18],
    [0, 10, 42, 26],
    [0, 14, 126, 43],
    [24, 8, 42, 25],
    [0, 0, 127, 52],
    [3, 45, 54, 18],
    [2, 25, 125, 16],
    [4, 23, 105, 38],
    [5, 16, 71, 20],
    [3, 9, 108, 54],
    [6, 0, 25, 14],
    [2, 18, 124, 43],
];
pub const DAGGER: i32 = 0;
pub const STAKE: i32 = 1;
pub const DYNAMITE: i32 = 2;
pub const PISTOL: i32 = 3;
pub const SWORD: i32 = 4;
pub const AXE: i32 = 5;
pub const RIFLE: i32 = 6;
/// Not a thing to take: the sign over the way out.
pub const SIGN: i32 = 8;
pub const KEY: i32 = 9;
pub const BOOK: i32 = 10;
pub static NAMES: Table<i32, &'static str> = Table(&[
    (0, "Dagger"),
    (1, "Stakes"),
    (2, "Dynamite"),
    (3, "Pistol"),
    (4, "Sword"),
    (5, "Axes"),
    (6, "Rifle"),
    (9, "Key"),
    (10, "Book"),
    (11, "Health"),
    (12, "Life"),
]);
/// The stage that is a guardian's room and nothing else.
pub const ROOM: i32 = 14;
/// The one stage with a key and a book: what each opens, where, and the block that stands there once it is open.
pub const LOCKED: i32 = 12;
pub static DOORS: &[Doors] = &[
    Doors {
        kind: 9,
        x: 976,
        y: 1088,
        column: 30,
        row: 33,
        open: 113,
        fetch: "Fetch the key",
        bring: "Take the key to the locked door",
    },
    Doors {
        kind: 10,
        x: 2080,
        y: 1088,
        column: 65,
        row: 31,
        open: 29,
        fetch: "Fetch the book",
        bring: "Take the book to the bookcase",
    },
];

/// A copy with its code elsewhere, or changed there, is not read.
pub fn same_code(rom: &[u8]) -> bool {
    rom.len() >= 0x10_0000 && CODE.iter().all(|&[at, code]| rom.u32(at) == code as u32)
}

pub fn stage_number(ram: &[u8]) -> i32 {
    let stage = ram.u16(STAGE);
    if stage < STAGES { stage } else { -1 }
}

pub fn camera(ram: &[u8]) -> [i32; 2] {
    [ram.u16(CAMERA_X), ram.u16(CAMERA_Y)]
}

pub fn in_play(ram: &[u8]) -> bool {
    ram.u8(IN_PLAY) == 1
}

fn met(ram: &[u8]) -> bool {
    ram.u16(MET) == 1
}

fn block(ram: &[u8], x: i32, y: i32) -> i32 {
    ram.u8(GROUND + y * 128 + x)
}

/// The word of a cell of the ground, as the plane takes it. Empty past the ends.
pub fn ground(rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
    let stage = stage_number(ram);
    if stage < 0 || x < 0 || y < 0 || x >= COLUMNS || y >= ROWS {
        return 0;
    }
    rom.u16(rom.address(BLOCKS + stage * 4) + block(ram, x >> 2, y >> 2) * 32 + (y & 3) * 8 + (x & 3) * 2)
}

/// The part of a stage a player gets to, in pixels: left, top, width, height.
pub fn part(stage: i32) -> [i32; 4] {
    PARTS[stage.max(0) as usize].map(|blocks| blocks * 32)
}

fn is_open(ram: &[u8], door: &Doors) -> bool {
    block(ram, door.column, door.row) == door.open
}

/// How many of the doors are open: the picture of the stage changes with it.
pub fn opened(ram: &[u8]) -> i32 {
    if stage_number(ram) != LOCKED {
        return 0;
    }
    DOORS.iter().filter(|door| is_open(ram, door)).count() as i32
}

pub fn name_of(kind: i32) -> &'static str {
    NAMES.get(kind).copied().unwrap_or("")
}

#[derive(Clone, PartialEq)]
pub struct Spot {
    pub x: i32,
    pub y: i32,
    pub name: &'static str,
}
say::fields!(Spot { x, y, name });

#[derive(Clone)]
pub struct Place {
    pub stage: i32,
    /// The middle of the player's body.
    pub x: i32,
    pub y: i32,
    /// What to do next, and why or how.
    pub task: String,
    pub more: String,
    /// Where; none where the guardian is already here.
    pub goal: Option<Spot>,
    /// What lies ready to be picked up.
    pub things: Vec<Spot>,
}
say::fields!(Place { stage, x, y, task, more, goal, things });

#[derive(Clone, PartialEq)]
pub struct Arms {
    pub sword: i32,
    /// The missile weapon, or -1.
    pub missile: i32,
    pub left: i32,
    /// Without one: how to come by one.
    pub none: &'static str,
}
say::fields!(Arms { sword, missile, left, none });

fn helsing_of(stage: i32) -> i32 {
    HELSINGS + stage * 8
}

pub fn arms(rom: &[u8], ram: &[u8]) -> Arms {
    let missile = ram.u16(WEAPON);
    let helsing = rom.u16(helsing_of(stage_number(ram).max(0))) != 0;
    Arms {
        sword: if ram.u16(BLADE) == SWORD { SWORD } else { DAGGER },
        missile: if missile > 0 && missile < SIGN { missile } else { -1 },
        left: ram.u16(AMMO),
        none: if !helsing {
            "You have your blade"
        } else if met(ram) {
            "Some lie ready here"
        } else {
            "Find Van Helsing first"
        },
    }
}

/// The missile weapon the coming guardian fears most, once Van Helsing has shown it; in a guardian's stage, his own.
/// 0: none, or not yet.
pub fn feared(rom: &[u8], ram: &[u8]) -> i32 {
    let stage = stage_number(ram);
    if stage < 0 {
        return 0;
    }
    let kind = if rom.u16(helsing_of(stage)) == 0 {
        ram.u16(FEARS)
    } else if met(ram) {
        ram.u16(HINT)
    } else {
        0
    };
    if kind < SIGN && kind != SWORD { kind } else { 0 }
}

pub fn guardian_up(ram: &[u8]) -> bool {
    stage_number(ram) >= 0 && (1..0x100).contains(&ram.u16(GUARDIAN))
}

/// Only a live fight uses this stage's weakness. Van Helsing points to a later fight.
pub fn fighting_guardian(rom: &[u8], ram: &[u8]) -> bool {
    let stage = stage_number(ram);
    stage >= 0
        && in_play(ram)
        && rom.u16(helsing_of(stage)) == 0
        && ram.u8(crate::sprites::REST) == 1
        && (1..=16).contains(&ram.u16(GUARDIAN))
}

/// What to do next in a stage, and where.
fn next(rom: &[u8], ram: &[u8], stage: i32, lying: &[Spot]) -> (String, String, Option<Spot>) {
    let lies = |kind: i32| lying.iter().find(|spot| spot.name == name_of(kind)).cloned();
    let todo = |task: &str, more: &str, goal: Option<Spot>| (task.to_string(), more.to_string(), goal);
    let at = helsing_of(stage);
    if rom.u16(at) == 0 {
        let fears = feared(rom, ram);
        let more = if fears != 0 { format!("{}: twice the harm to this guardian.", name_of(fears)) } else { String::new() };
        if stage == ROOM || guardian_up(ram) {
            return todo("Beat the guardian", &more, None);
        }
        let hand = Spot { x: ram.u16(HAND_X), y: ram.u16(HAND_Y), name: "Guardian" };
        return todo("Go to the guardian", &more, Some(hand));
    }
    if !met(ram) {
        if let Some(door) = DOORS.iter().filter(|_| stage == LOCKED).find(|door| !is_open(ram, door)) {
            if ram.u16(CARRIED) == door.kind - SIGN {
                let goal = Spot { x: door.x, y: door.y, name: "Bring it here" };
                return todo(door.bring, "It opens as you get there.", Some(goal));
            }
            if let Some(spot) = lies(door.kind) {
                return todo(door.fetch, "Hold Down on it to pick it up.", Some(spot));
            }
        }
        let helsing = Spot { x: rom.u16(at) + 16, y: rom.u16(at + 2) + 32, name: "Van Helsing" };
        return todo("Find Van Helsing", "He brings out the weapons and the way out.", Some(helsing));
    }
    let wanted = ram.u16(HINT);
    if let Some(spot) = lies(wanted).filter(|_| ram.u16(WEAPON) != wanted) {
        let task = format!("Pick up the {}", name_of(wanted).to_lowercase());
        return todo(&task, "Twice the harm to the next guardian.", Some(spot));
    }
    let exit = EXITS + stage * 4;
    let sign = Spot { x: rom.u16(exit) + 176, y: rom.u16(exit + 2) + 96, name: "Exit" };
    todo("Go to the exit", "Stand under its sign and press Up.", Some(sign))
}

pub fn place(rom: &[u8], ram: &[u8]) -> Option<Place> {
    let stage = stage_number(ram);
    if stage < 0 {
        return None;
    }
    let [left, top, width, height] = part(stage);
    let things: Vec<Spot> = (0..THING_COUNT)
        .filter_map(|i| {
            let at = THINGS + i * 8;
            let (x, y) = (ram.u16(at) + 16, ram.u16(at + 2) + 16);
            let kind = ram.u16(at + 4);
            let early = ram.u16(at + 6) != 0;
            // One lies walled in, where nobody gets.
            let inside = x >= left && y >= top && x < left + width && y < top + height;
            let there = ram.u16(at) != 0 && !name_of(kind).is_empty() && is_shown(ram, kind, early) && inside;
            there.then(|| Spot { x, y, name: name_of(kind) })
        })
        .collect();
    let (task, more, goal) = next(rom, ram, stage, &things);
    let things = things.into_iter().filter(|thing| Some(thing) != goal.as_ref()).collect();
    let (x, y) = (ram.s16(PLAYER_X) + 160, ram.s16(PLAYER_Y) + 96);
    Some(Place { stage, x, y, task, more, goal, things })
}

/// Whether a thing can be seen and taken: most only after Van Helsing was found, and swords only in the hard game.
pub fn is_shown(ram: &[u8], kind: i32, early: bool) -> bool {
    (early || met(ram)) && (kind != SWORD || ram.u16(DIFFICULTY) > 1)
}
