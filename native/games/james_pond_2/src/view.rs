// SPDX-License-Identifier: GPL-3.0-only
//! What the Map page shows: the player's place in the level, how many penguins are still to be freed, where they are and
//! where every way out leads. Outside the factory: every door, what is behind it and whether it is finished, open or still
//! shut.

use crate::level::*;
use crate::things::{ASLEEP, CREATURES, PLACES};
use shared::{Bytes, View};

/// Where each level's description begins ($703C): its size, then runs of a step and what stands there ($78CA).
const LEVELS: i32 = 0x43f78;
const END: u32 = 0x454e4421;
/// Not 0 for every level the player has left by a way out ($37C8).
const LEFT: i32 = 0xb300;
/// Penguins still to be freed; the ways out open at 0 ($3790).
const PENGUINS: i32 = 0xb4a6;
const PENGUIN: i32 = 0xf000;
/// Rooms with no way out but the one back to where the player came from.
const SIDE_ROOMS: [i32; 10] = [0x16, 0x1f, 0x22, 0x23, 0x24, 0x2f, 0x35, 0x38, 0x47, 0x4c];
const BACK: i32 = 0xfe;
/// The doors of the factory in the order they open: the first level behind each, what it is about, and the one to finish
/// first ($7A46).
const DOORS: [(i32, &str, i32); 14] = [
    (0x01, "Sports", 0),
    (0x0c, "Teddy bears", 0),
    (0x10, "Guardian", 0x0c),
    (0x13, "Cakes and sweets", 0x10),
    (0x1c, "Toy trains", 0x10),
    (0x2b, "Guardian", 0x1c),
    (0x30, "Bath time", 0x2b),
    (0x05, "Toy cars", 0x2b),
    (0x11, "Guardian", 0x30),
    (0x25, "Building bricks", 0x11),
    (0x39, "Music", 0x25),
    (0x12, "Guardian", 0x39),
    (0x41, "Circus", 0x12),
    (0x2e, "Last guardian", 0x41),
];
/// A door nothing points to. It is always open, once.
const HIDDEN_DOOR: i32 = 0x40;

/// The part of a level its picture holds, across: outside the factory without the bare snow on both sides, so that the
/// doors come out larger.
pub fn part(level: i32, across: i32) -> [i32; 2] {
    if level == 0 { [256, 1696] } else { [0, across * 16] }
}

#[derive(Clone, Copy, Default, PartialEq)]
pub struct Spot {
    /// In pixels of the picture of the level.
    pub x: i32,
    pub y: i32,
    /// "on", "out", "side", "again" or "penguin".
    pub kind: &'static str,
    /// The way out is shut while there are penguins to free.
    pub waits: bool,
}
say::fields!(Spot { x, y, kind, waits });

#[derive(Clone, Default, PartialEq)]
pub struct Door {
    /// Counted as the doors open; G for a guardian's.
    pub mark: String,
    pub name: &'static str,
    pub x: i32,
    pub y: i32,
    /// "done", "open" or "shut".
    pub is: &'static str,
}
say::fields!(Door { mark, name, x, y, is });

#[derive(Clone, Default, PartialEq)]
pub struct Place {
    pub level: i32,
    /// The player's middle, in pixels of the picture of the level.
    pub x: i32,
    pub y: i32,
    pub penguins: i32,
    /// Penguins and ways out.
    pub spots: Vec<Spot>,
    /// Outside the factory only.
    pub doors: Vec<Door>,
}
say::fields!(Place { level, x, y, penguins, spots, doors });

/// Every way out of a level as the cartridge has it: block across and down, and where it goes. From $FF00 on it waits for
/// the penguins.
fn ways_out(rom: &[u8], level: i32) -> Vec<(i32, i32, i32)> {
    let mut at = rom.u32(LEVELS + level * 4) as i32;
    let across = rom.u16(at).max(1);
    let mut found = Vec::new();
    at += 4;
    let mut place = 0;
    while rom.u32(at) != END && (at as usize) < rom.len() - 5 {
        let step = rom.u8(at);
        at += 1;
        if step == 0xff {
            place += rom.u16(at);
            at += 2;
        } else {
            place += step;
        }
        let what = rom.u16(at);
        if what >= 0xfe00 && what != 0xffff {
            found.push((place % across, place / across, what));
        }
        at += 2;
    }
    found
}

fn doors(rom: &[u8], ram: &[u8]) -> Vec<Door> {
    let places = ways_out(rom, 0);
    let mut count = 0;
    let door = |&(level, name, after): &(i32, &'static str, i32)| {
        let &(x, y, _) = places.iter().find(|w| w.2 & 0xff == level)?;
        let mark = if name.ends_with("uardian") {
            "G".to_string()
        } else {
            count += 1;
            count.to_string()
        };
        let is = if ram.u8(LEFT + level) != 0 {
            "done"
        } else if after == 0 || ram.u8(LEFT + after) != 0 {
            "open"
        } else {
            "shut"
        };
        Some(Door { mark, name, x: x * 16 + 8 - part(0, 0)[0], y: y * 16 + 8, is })
    };
    DOORS.iter().filter_map(door).collect()
}

fn place(rom: &[u8], ram: &[u8]) -> Option<Place> {
    let level = ram.u16(LEVEL);
    let size = level_size(ram).filter(|_| same_code(rom) && level < 0x50)?;
    let mut spots: Vec<Spot> = Vec::new();
    let mut add = |x: i32, y: i32, kind: &'static str, waits: bool| {
        // A way out may be some blocks wide.
        let near = |s: &Spot| s.kind == kind && (s.x - x).abs() <= 16 && (s.y - y).abs() <= 16;
        if kind == "penguin" || !spots.iter().any(near) {
            spots.push(Spot { x, y, kind, waits });
        }
    };
    let penguins = ram.u16(PENGUINS);
    let left_by = |next: i32| ram.u8(LEFT + next) != 0;
    for (x, y, to) in ways_out(rom, level) {
        let next = to & 0xff;
        let hidden = if level == 0 {
            next != HIDDEN_DOOR || left_by(next)
        } else {
            to >= 0xff00 && next != 0 && next != BACK && left_by(next)
        };
        if hidden {
            continue;
        }
        let kind = match next {
            _ if level == 0 => "side",
            _ if next == level || next == BACK => "again",
            0 => "out",
            _ if SIDE_ROOMS.contains(&next) => "side",
            _ => "on",
        };
        add(x * 16 + 8, y * 16 + 8, kind, to >= 0xff00 && penguins > 0);
    }
    let mut at = ASLEEP;
    for _ in 0..PLACES {
        if ram.u8(at) & 0x80 != 0 {
            break;
        }
        if ram.u16(at + 4) == PENGUIN {
            add(ram.u16(at) + 8, ram.u16(at + 2) + 8, "penguin", false);
        }
        at += 6;
    }
    for n in 0..32 {
        let at = CREATURES + n * 44;
        if ram.u8(at + 1) == 0 && ram.u8(at + 0x14) == 0 && ram.u8(at + 11) & 0x80 == 0 {
            add(ram.u16(at + 2) + 16, ram.u16(at + 6) + 16, "penguin", false);
        }
    }
    let over = turned_over(ram);
    let turn = |y: i32| if over { size[1] * 16 - y } else { y };
    let [left, width] = part(level, size[0]);
    for s in &mut spots {
        s.x -= left;
        s.y = turn(s.y);
    }
    Some(Place {
        level,
        x: (ram.u16(PLAYER_X) + (ram.u16(PLAYER_W) >> 1) - left).min(width).max(if level == 0 { 48 } else { 0 }),
        y: turn(ram.u16(PLAYER_Y) + (ram.u16(PLAYER_H) >> 1)),
        penguins,
        spots,
        doors: if level == 0 { doors(rom, ram) } else { Vec::new() },
    })
}

/// The US/Europe header, the two bounds on the pickup number and the increment of energy.
pub(crate) fn refills_known(rom: &[u8]) -> bool {
    rom.len() == 0x80000 && &rom[0x180..0x18e] == b"GM T-50296 -00"
        && rom.u16(0x18e) == 0x1887 && rom.u8(0x1f0) == i32::from(b'U')
        && rom.u32(0x90a6) == 0xb03c004d && rom.u32(0x90ae) == 0xb03c0051
        && rom.u32(0x90b2) == 0x650000ca && rom.u32(0x9186) == 0x5278b3fc
}

/// Direct energy pickups in the live level. The factory has its own cropped map.
pub(crate) fn refills(rom: &[u8], ram: &[u8], points: &mut Vec<[f32; 2]>) {
    points.clear();
    // The map reader has checked the level and object routines.
    if ram.u16(LEVEL) == 0 || !refills_known(rom) {
        return;
    }
    let Some([across, down]) = level_size(ram) else { return };
    let over = turned_over(ram);
    let mut pickup = |kind: i32, x: i32, y: i32| {
        // $9094 dispatches on the low byte. $917E adds one, up to five.
        if !(0xe000..0xf000).contains(&kind) || !(0x4d..0x51).contains(&(kind & 0xff)) {
            return;
        }
        // Centre of the 16-pixel contact box ($899C, $68F0), independent of a bouncing picture.
        let (x, y) = (x + 8, y + 8);
        if (0..across * 16).contains(&x) && (0..down * 16).contains(&y) {
            points.push([x as f32, (if over { down * 16 - y } else { y }) as f32]);
        }
    };
    // Waking sets the sleeping kind to $FFFF ($63F4). Scrolling away restores
    // it ($8F9C), but collection clears only the active slot ($913E).
    for n in 0..PLACES {
        let at = ASLEEP + n * 6;
        if ram.s16(at) < 0 {
            break;
        }
        pickup(ram.u16(at + 4), ram.u16(at), ram.u16(at + 2));
    }
    for n in 0..LOOSE_COUNT {
        let at = LOOSE + n * LOOSE_SIZE;
        pickup(ram.u16(at), ram.s16(at + 2), ram.s16(at + 6));
    }
}

#[derive(Clone, Default)]
pub struct Seen {
    pub at: Option<Place>,
}
say::fields!(Seen { at });

pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { at: place(rom, ram) }
    }
}
