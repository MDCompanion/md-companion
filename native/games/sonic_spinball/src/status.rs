// SPDX-License-Identifier: GPL-3.0-only
//! What the Map page shows: where Sonic is on the table, which Chaos Emeralds are still there and how many rings are left. The
//! emeralds' places come from the cartridge, whether each was taken from the player's own record.

use crate::table::{is_known, MODE, TABLE, TABLES};
use shared::{Bytes, View};

/// Whose turn it is, and the players' records of 76 bytes.
const PLAYER: i32 = 0x5736;
const PLAYERS: i32 = 0x5758;
const RECORD: i32 = 76;
const X: i32 = 0x26;
const Y: i32 = 0x28;
/// A long word for each emerald, set once it is taken ($DC29C), and their number.
const TAKEN: i32 = 0x32;
const TAKEN_COUNT: i32 = 0x47;
/// How many each table wants before its guardian can be reached: a byte a table.
const WANTED: i32 = 0xc0702;
/// Each table's list of things, where it lies and how many, 20 bytes each: kind, slot, number, place ($E6240, $E4DD0, $F10C2,
/// $E9DC0).
const LISTS: [[i32; 2]; 4] = [[0xc39b0, 173], [0xc1f02, 211], [0xc6298, 158], [0xc4b40, 186]];
const EMERALD: i32 = 6;
/// The rings, 8 bytes each, and how many there are.
pub const RINGS: i32 = 0xee80;
pub const RING_COUNT: i32 = 0x9984;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub x: i32,
    pub y: i32,
}
say::fields!(Place { x, y });

pub struct Emerald {
    pub x: i32,
    pub y: i32,
    pub taken: bool,
}
say::fields!(Emerald { x, y, taken });

pub struct Status {
    pub table: i32,
    turn: i32,
    pub name: &'static str,
    /// Empty off the table or while the player's flags and count disagree.
    pub emeralds: Vec<Emerald>,
    pub taken: i32,
    /// None while something else than the table is played: a bonus stage or the multi-ball stage.
    pub sonic: Option<Place>,
    /// The rings still on the table, x and y in turn, and how many it began with. None as above.
    pub rings: Option<Vec<i32>>,
    pub rings_at_first: i32,
}
say::fields!(Status { table, name, emeralds, taken, sonic, rings, rings_at_first });

impl Status {
    // Two players can have the same count but different emeralds on the same table.
    pub(crate) fn markers_current(&self, ram: &[u8]) -> bool {
        ram.u16(PLAYER) == self.turn && ram.u16(TABLE) == self.table && matches!(ram.u16(MODE), 1 | 2)
    }

    /// Whose centre emerald is still sealed. In Toxic Caves the pickup at $E6BEE checks
    /// the tank separately from the gem. The cork below it can already be gone ($E6538).
    pub(crate) fn cork_hint(&self, rom: &[u8], ram: &[u8]) -> Option<i32> {
        let turn = ram.u16(PLAYER);
        if self.table != 0 || ram.u16(TABLE) != 0 || ram.u32(MODE - 2) != 2 || turn > 3 {
            return None;
        }
        if !has_cork(rom) {
            return None;
        }
        let player = PLAYERS + turn * RECORD;
        let [centre, _, _] = self.emeralds.as_slice() else { return None };
        if centre.taken || (centre.x, centre.y) != (640, 1348) || ram.u8(player + TAKEN_COUNT) != self.taken {
            return None;
        }
        if self.emeralds.iter().zip(0..).any(|(e, n)| e.taken != (ram.u32(player + TAKEN + n * 4) != 0)) {
            return None;
        }
        // The table loader copies each object's kind, slot, number and position to +$E.
        let intact = |slot, kind, y| {
            let at = 0x784c + slot * 34;
            ram.u8(at + 8) == 0
                && ram.u8(at + 0xe) == kind
                && ram.u8(at + 0xf) == slot
                && ram.u16(at + 0x10) == 0
                && ram.u16(at + 0x12) == 640
                && ram.u16(at + 0x14) == y
        };
        (intact(97, EMERALD, 1348) && intact(132, 22, 1300) && intact(133, 12, 1386)).then_some(turn)
    }
}

/// The US pickup routine refers to the centre gem of Toxic Caves and its gate where the hint expects them.
pub(crate) fn has_cork(rom: &[u8]) -> bool {
    rom.u32(0xe6bf0) == 0xff852e && rom.u32(0xe6bf8) == 0xff89dc
}

pub struct Views {
    /// None outside a game.
    pub game: Option<Status>,
}
say::fields!(Views { game });

/// The places of a table's emeralds, by their number.
fn emeralds(rom: &[u8], table: i32) -> Vec<Place> {
    let [list, count] = LISTS[table as usize];
    let mut found: Vec<(i32, Place)> = (0..count)
        .map(|n| list + n * 20)
        .filter(|&at| rom.u8(at) == EMERALD)
        .map(|at| (rom.u16(at + 2), Place { x: rom.s16(at + 4), y: rom.s16(at + 6) }))
        .collect();
    found.sort_by_key(|&(number, _)| number);
    found.into_iter().map(|(_, place)| place).collect()
}

fn status(rom: &[u8], ram: &[u8]) -> Option<Status> {
    let (mode, table) = (ram.u16(MODE), ram.u16(TABLE));
    let name = TABLES.get(table as usize).filter(|_| is_known(rom) && (1..=6).contains(&mode))?;
    let places = emeralds(rom, table);
    if places.len() as i32 != rom.u8(WANTED + table) {
        return None;
    }
    let turn = ram.u16(PLAYER);
    let player = PLAYERS + (turn & 3) * RECORD;
    let on_table = mode <= 2 && turn <= 3;
    let count = ram.u8(RING_COUNT).min(81);
    let rings = (0..count).map(|n| RINGS + n * 8).filter(|&at| ram.u8(at + 6) == 0);
    let taken = ram.u8(player + TAKEN_COUNT);
    let mut marks: Vec<Emerald> = Vec::new();
    if on_table {
        let flags = places.iter().zip(0..).map(|(p, n)| Emerald { x: p.x, y: p.y, taken: ram.u32(player + TAKEN + n * 4) != 0 });
        marks = flags.collect();
        if marks.iter().filter(|e| e.taken).count() as i32 != taken {
            marks.clear();
        }
    }
    Some(Status {
        table,
        turn,
        name,
        taken,
        emeralds: marks,
        sonic: on_table.then(|| Place { x: ram.u16(player + X), y: ram.u16(player + Y) }),
        rings: on_table.then(|| rings.flat_map(|at| [ram.u16(at + 2), ram.u16(at + 4) - 8]).collect()),
        rings_at_first: count,
    })
}

pub struct Reader;

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Views {
        Views { game: status(rom, ram) }
    }
}
