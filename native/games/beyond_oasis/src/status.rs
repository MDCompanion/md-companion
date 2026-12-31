// SPDX-License-Identifier: GPL-3.0-only
//! Ali, the things carried and the room, from work RAM.
//!
//! Addresses are from the public disassembly at github.com/tylerphotos/beyondoasis-disasm, and all six builds share them.
//! Ali is the first of 21 object records. A record's first word is its kind (0: empty), +8 and +$0C its place in the room,
//! +$88 and +$8A health at most and now, +$8C and +$8E spirit points. The second record is the spirit: kind $16 the orb
//! without one, then the four spirits. From the fourth on they are the room's people and foes.

use crate::builds::Build;
use crate::game::TWEAKS;
use mdpages::say;
use shared::facts::Edit;
use shared::Bytes;

pub const MODE: i32 = 0x10ae;
pub const OBJECTS: i32 = 0x19e8;
pub const OBJECT_BYTES: i32 = 0xbc;
pub const OBJECT_COUNT: i32 = 21;
pub const X: i32 = 0x08;
pub const Y: i32 = 0x0c;
pub const HP_MAX: i32 = OBJECTS + 0x88;
pub const HP: i32 = OBJECTS + 0x8a;
pub const SP_MAX: i32 = OBJECTS + 0x8c;
pub const SP: i32 = OBJECTS + 0x8e;
pub const COMPANION: i32 = OBJECTS + OBJECT_BYTES;
/// Pairs of an item and its uses, 255 without end, and the pair in hand.
pub const WEAPONS: i32 = 0x0d80;
pub const WEAPON_SLOTS: i32 = 8;
pub const WEAPON_CHOSEN: i32 = 0x0db0;
/// Pairs of an item and how many.
pub const ITEMS: i32 = 0x0d90;
pub const ITEM_SLOTS: i32 = 16;
/// How many of each of the four keys, and the level of each spirit's stone.
pub const KEYS: i32 = 0x0db2;
pub const STONES: i32 = 0x0db6;
/// A bit each: lasting boons, and the spirits met.
const BOONS: i32 = 0x0dba;
pub const SPIRITS_MET: i32 = 0x0d7a;
/// Number of the first key, stone and boon among the items.
pub const FIRST_KEY: i32 = 0x0d;
pub const FIRST_GEM: i32 = 0x12;
const FIRST_BOON: i32 = 0x16;
pub const ROOM: i32 = 0x0e40;
pub const MAP_FLAGS: i32 = 0x16f0;
/// Set while the pause menu is open: it takes Ali out of the object records and is drawn over the room.
pub const MENU_HOLD: i32 = 0x185d;
/// The records of the two planes' maps: +0 and +4 the camera, +$20 and +$22 the room's size in cells.
pub const STATES: [i32; 2] = [0x1716, 0x173e];
/// The records of the ground, for the same two: its address, and at +8 the shift from one row to the next.
const GRIDS: [i32; 2] = [0x1766, 0x1770];
/// Items that have a name in the cartridge.
const NAMES: i32 = 0x40;

pub const SPIRITS: [&str; 4] = ["Dytto", "Efreet", "Shade", "Bow"];

/// The game's own names of the items.
#[derive(Default)]
pub struct Names(Vec<String>);

impl Names {
    pub fn read(rom: &[u8], build: Option<&Build>) -> Names {
        let Some(at) = build.map(|build| build.names[1]) else { return Names::default() };
        let name = |i: i32| {
            let letters: String = (0..8).map(|k| rom.u8(at + i * 8 + k) as u8 as char).collect();
            letters.bytes().all(|c| (0x20..=0x7e).contains(&c)).then(|| letters.trim().to_string())
        };
        let names: Option<Vec<String>> = (0..NAMES).map(name).collect();
        // The first weapon's must be a word, or this is not the table.
        Names(names.filter(|names| names[1].starts_with(|c: char| c.is_ascii_uppercase())).unwrap_or_default())
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub fn of(&self, item: i32) -> String {
        let name = self.0.get(item as usize).filter(|name| !name.is_empty());
        name.cloned().unwrap_or_else(|| format!("item ${item:02X}"))
    }
}

/// Ali walks: the main loop is in its field mode, in a room.
pub fn in_play(ram: &[u8]) -> bool {
    [8, 12].contains(&(ram.u16(MODE) & 0x7c)) && ram.u16(ROOM) != 0 && ram.u16(HP_MAX) > 0 && ram.u16(OBJECTS) != 0
}

#[derive(Clone, PartialEq)]
pub struct Held {
    pub name: String,
    /// Uses left of a weapon, or how many of an item; none without end.
    pub count: Option<i32>,
}
say::fields!(Held { name, count });

#[derive(Clone)]
pub struct StatusView {
    pub goal: &'static str,
    pub hp: i32,
    pub hp_max: i32,
    pub sp: i32,
    pub sp_max: i32,
    /// The spirit that is out.
    pub spirit: Option<&'static str>,
    /// The No drain Tweak is in the cartridge: a spirit that is out takes no points as time passes.
    pub no_drain: bool,
    pub met: Vec<&'static str>,
    pub stones: [i32; 4],
    pub weapons: Vec<Weapon>,
    pub items: Vec<Held>,
    pub keys: Vec<Held>,
    pub boons: Vec<String>,
}
say::fields!(StatusView { goal, hp, hp_max, sp, sp_max, spirit, no_drain, met, stones, weapons, items, keys, boons });

#[derive(Clone)]
pub struct Weapon {
    pub name: String,
    pub count: Option<i32>,
    pub chosen: bool,
}
say::fields!(Weapon { name, count, chosen });

/// Whether the console's cartridge has the No drain Tweak's code now. A menu change can be pending or refused.
fn no_drain(rom: &[u8]) -> bool {
    let put_in = |change: &_| match *change {
        Edit { at, put, .. } => rom.get(at as usize..).is_some_and(|code| code.starts_with(put)),
        _ => false,
    };
    TWEAKS.iter().filter(|t| t.id == "spirit-points").flat_map(|t| t.choices).any(|c| c.patch.edits.iter().all(put_in))
}

/// The spirit that is out, by its number.
pub fn spirit_out(ram: &[u8]) -> Option<usize> {
    let kind = ram.u16(COMPANION);
    ((0x18..=0x1e).contains(&kind) && kind & 1 == 0).then_some((kind - 0x18) as usize >> 1)
}

impl StatusView {
    pub fn read(rom: &[u8], ram: &[u8], names: &Names, goal: &'static str) -> StatusView {
        let held = |id: i32, count: i32| Held { name: names.of(id), count: (count != 0).then_some(count) };
        let weapon = |slot: i32| {
            let [id, uses] = [0, 1].map(|i| ram.u8(WEAPONS + slot * 2 + i));
            let count = (uses != 0xff).then_some(uses);
            (id != 0).then(|| Weapon { name: names.of(id), count, chosen: slot == ram.u8(WEAPON_CHOSEN) })
        };
        let item = |slot: i32| Some([0, 1].map(|i| ram.u8(ITEMS + slot * 2 + i))).filter(|item| item[0] != 0).map(|[id, count]| held(id, count));
        let bits = |at: i32| (0..4).filter(move |i| ram.u8(at) & 1 << i != 0);
        StatusView {
            goal,
            hp: ram.u16(HP),
            hp_max: ram.u16(HP_MAX),
            sp: ram.u16(SP),
            sp_max: ram.u16(SP_MAX),
            spirit: spirit_out(ram).map(|i| SPIRITS[i]),
            no_drain: no_drain(rom),
            met: bits(SPIRITS_MET).map(|i| SPIRITS[i as usize]).collect(),
            stones: [0, 1, 2, 3].map(|i| ram.u8(STONES + i)),
            weapons: (0..WEAPON_SLOTS).filter_map(weapon).collect(),
            items: (0..ITEM_SLOTS).filter_map(item).collect(),
            keys: (0..4).filter(|i| ram.u8(KEYS + i) != 0).map(|i| held(FIRST_KEY + i, ram.u8(KEYS + i))).collect(),
            boons: bits(BOONS).map(|i| names.of(FIRST_BOON + i)).collect(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub x: f64,
    pub y: f64,
}
say::fields!(Spot { x, y });

/// Places and sizes are in cells of 8 pixels.
#[derive(Clone)]
pub struct RoomView {
    pub room: i32,
    pub width: i32,
    pub height: i32,
    /// A digit for each cell, row by row: nothing, floor, a thing, water, a wall.
    pub cells: String,
    pub ali: Spot,
    pub others: Vec<Spot>,
    /// What the console's own picture shows.
    pub view: Option<Seen>,
}
say::fields!(RoomView { room, width, height, cells, ali, others, view });

#[derive(Clone, Copy)]
pub struct Seen {
    pub x: f64,
    pub y: f64,
    pub width: i32,
    pub height: i32,
}
say::fields!(Seen { x, y, width, height });

/// The kind of a cell of the ground, by the upper half of its byte.
pub fn ground_kind(cell: u8) -> u8 {
    match cell {
        0 => 0,
        1..=0x0f => 1,
        0x10..=0x1f => 2,
        0x20..=0x2f => 3,
        _ => 4,
    }
}

impl RoomView {
    /// `rows`: rows of cells on the console's screen.
    pub fn read(ram: &[u8], rows: i32) -> Option<RoomView> {
        let which = usize::from(ram.u8(MAP_FLAGS) & 0x80 != 0);
        let (grid, state) = (GRIDS[which], STATES[which]);
        let (base, shift) = (ram.u16(grid + 2), ram.u16(grid + 8));
        if ram.u8(grid + 1) != 0xff || !(4..=8).contains(&shift) {
            return None;
        }
        let (width, height) = (ram.u16(state + 0x20).min(1 << shift), ram.u16(state + 0x22));
        if width < 8 || height < 8 || width * height > 0x4000 {
            return None;
        }
        let cell = |x: i32, y: i32| char::from(b'0' + ground_kind(ram.u8(base + (y << shift) + x & 0xffff) as u8));
        let part = |at: i32| f64::from(ram.u16(at)) / 8.0;
        let place = |at: i32| Spot { x: part(at + X), y: part(at + Y) };
        let (x, y) = (part(state), part(state + 4));
        Some(RoomView {
            room: ram.u16(ROOM),
            width,
            height,
            cells: (0..height).flat_map(|y| (0..width).map(move |x| (x, y))).map(|(x, y)| cell(x, y)).collect(),
            ali: place(OBJECTS),
            others: (3..OBJECT_COUNT).map(|i| OBJECTS + i * OBJECT_BYTES).filter(|&at| ram.u16(at) != 0).map(place).collect(),
            view: (x < f64::from(width) && y < f64::from(height)).then_some(Seen { x, y, width: 40, height: rows }),
        })
    }
}

/// `0-1B`: a room by the two halves of its number.
pub fn room_label(room: i32) -> String {
    format!("{:X}-{:02X}", room >> 8, room & 0xff)
}
