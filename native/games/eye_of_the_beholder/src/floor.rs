// SPDX-License-Identifier: GPL-3.0-only
//! The loaded floor, as the game walks it: 32 by 32 squares of ten bytes at $3757E, the first four the faces that a
//! party meets when it comes from the north, the east, the south and the west ($107F4). The bits of every kind of face
//! are at $41E08, and bit 0 lets the party through ($10822), bit 3 is a door ($13766).
//!
//! A square may have a script, run when the party enters it, leaves it or uses its wall ($15808). What a square does is
//! read from there. A script that cannot be followed to its end says nothing.

use crate::record::{self, Seen};
use std::collections::BTreeSet;

const SQUARES: usize = 0x3757e;
const FACE_BITS: usize = 0x41e08;
/// How each kind of face is drawn: 1 and 2 as wall, 4 and 5 as stairs ($41DC2, $2A9E2).
const FACE_LOOK: usize = 0x41dc2;
/// What is on it besides, as the number of a small picture ($2A9F6).
const FACE_PICTURE: usize = 0x41e4e;
/// What using it does ($140D6): 2 and 8 run the script, 3 and 4 also turn a switch, 10 holds things.
const FACE_USE: usize = 0x41e94;
/// As many kinds of face as the loader sets up ($2ABFA).
const FACES: usize = 70;

/// Where the loaded floor's scripts are ($3CD6A); they begin with their length, low byte first.
const SCRIPTS: usize = 0x3cd6a;
/// More commands than any one script has.
const LONGEST: usize = 400;

/// What a side of a square is, for `Seen`.
pub mod side {
    pub const OPEN: u32 = 1;
    pub const WALL: u32 = 2;
    pub const DOOR: u32 = 3;
    pub const UP: u32 = 4;
    pub const DOWN: u32 = 5;
    pub const LOCK: u32 = 6;
    pub const EXAMINE: u32 = 7;
    pub const ALCOVE: u32 = 8;
    /// The party can work it. It may be too small to notice, so it counts as seen once it was used.
    pub const SWITCH: u32 = 9;
    /// It looks like a wall and lets the party through. Seen once the party went through it.
    pub const SECRET: u32 = 10;
}

/// What a square is, for `Seen`.
pub mod spot {
    pub const DOOR: u32 = 1;
    pub const UP: u32 = 2;
    pub const DOWN: u32 = 3;
    /// It shows on the ground and works a door or a wall.
    pub const PLATE: u32 = 4;
    /// The rest is seen only when it happens, or not at all.
    pub const LEAVES: u32 = 5;
    pub const MOVES: u32 = 6;
    pub const TURNS: u32 = 7;
    pub const TRAP: u32 = 8;
    pub const TRIGGER: u32 = 9;
}

/// Where a square takes the party that enters it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Exit {
    pub from: usize,
    /// From 0.
    pub floor: usize,
    pub to: usize,
    pub spot: u32,
}

/// A command of a script and what follows it.
struct Command<'a> {
    code: u8,
    with: &'a [u8],
}

fn low_first(bytes: &[u8], at: usize) -> Option<usize> {
    Some(*bytes.get(at)? as usize | (*bytes.get(at + 1)? as usize) << 8)
}

/// How many bytes follow the first one of a condition's parts ($14D68).
fn part_length(part: u8) -> usize {
    match part {
        0xf2 => 4,
        0xdb | 0xe9 | 0xf5 => 3,
        0xf1 | 0xf3 | 0xf7 => 2,
        0xdc | 0xdd | 0xe7 | 0xef | 0xf0 => 1,
        _ => 0,
    }
}

/// How many bytes follow a command. The handlers are in the table at $158BC. A number that is no command is passed over.
fn length(code: u8, after: &[u8]) -> Option<usize> {
    let kind = *after.first()?;
    Some(match code {
        0xe6 | 0xed if code == 0xe6 || kind == 0xff => 1,
        0xe7 | 0xe8 | 0xef | 0xf2 | 0xf4 | 0xf5 | 0xfc | 0xfd => 2,
        0xe9 => 7,
        0xea | 0xec => 5,
        0xeb => 1 + 2 * usize::from(kind == 0xe2),
        0xed | 0xf6 => 3,
        0xee => {
            let mut at = 0;
            while *after.get(at)? != 0xee {
                at += 1 + part_length(after[at]);
            }
            at + 3
        }
        0xf3 | 0xf9 => 4,
        0xf7 => match kind {
            0xf3 => 3,
            0xef | 0xf0 => 2,
            _ => 1,
        },
        // Its colour is passed over as a number that is no command.
        0xf8 => after.iter().position(|&b| b == 0)? + 1,
        0xfa => 5 - 2 * usize::from(kind == 0xf1),
        0xfb => 13,
        0xfe => match kind {
            0xf7 => 5,
            0xe9 => 6,
            0xea => 3,
            _ => 1,
        },
        0xff => match kind {
            0xf7 => 4,
            0xe9 => 5,
            0xed => 2,
            _ => 1,
        },
        _ => 0,
    })
}

/// The square on that side: north, east, south, west ($4783C). The floor has no edge ($107EA).
pub fn beside(square: usize, way: usize) -> usize {
    square.wrapping_add([1024 - 32, 1, 32, 1024 - 1][way]) & 1023
}

pub struct Floor<'a>(pub &'a [u8]);

/// Every square of the loaded floor, as the party would know it if it had been everywhere. This never enters the record.
#[derive(Default)]
pub struct Layout {
    /// The memory it was made from.
    from: Vec<u8>,
    pub squares: Vec<Seen>,
}

impl Layout {
    /// True: it changed.
    pub fn read(&mut self, ram: &[u8]) -> bool {
        let from = &ram[SQUARES..SQUARES + 10 * record::SQUARES];
        if self.from == from {
            return false;
        }
        self.from = from.to_vec();
        let squares = (0..record::SQUARES).map(|n| Floor(ram).whole(n)).collect();
        let changed = self.squares != squares;
        self.squares = squares;
        changed
    }
}

impl<'a> Floor<'a> {
    /// The face on side `way` of a square.
    fn face(&self, square: usize, way: usize) -> Option<usize> {
        Some(self.0[SQUARES + 10 * square + way] as usize).filter(|&face| face < FACES)
    }

    fn faces(&self, square: usize) -> impl Iterator<Item = usize> + '_ {
        (0..4).filter_map(move |way| self.face(square, way))
    }

    fn lets_through(&self, face: usize) -> bool {
        self.0[FACE_BITS + face] & 1 != 0
    }

    fn is_door(&self, face: usize) -> bool {
        self.0[FACE_BITS + face] & 8 != 0
    }

    fn look(&self, face: usize) -> u8 {
        self.0[FACE_LOOK + face]
    }

    fn level(&self) -> usize {
        (self.0[0x3d37d] as usize).wrapping_sub(1)
    }

    /// Every command that a square's script may come to, in no order. Empty where it has none or cannot be followed.
    fn script(&self, square: usize) -> Vec<Command<'a>> {
        self.follow(square).unwrap_or_default()
    }

    fn follow(&self, square: usize) -> Option<Vec<Command<'a>>> {
        let at = SQUARES + 10 * square + 8;
        let start = (self.0[at] as usize) << 8 | self.0[at + 1] as usize;
        if start == 0 {
            return None;
        }
        let base = u32::from_be_bytes(self.0[SCRIPTS..SCRIPTS + 4].try_into().ok()?) as usize;
        let scripts = self.0.get(base..base.checked_add(low_first(self.0, base)?)?)?;
        let (mut open, mut met, mut all) = (vec![start], BTreeSet::new(), Vec::new());
        while let Some(mut at) = open.pop() {
            while met.insert(at) {
                if all.len() == LONGEST {
                    return None;
                }
                let code = *scripts.get(at)?;
                // The last command of all has nothing after it.
                let after = scripts.get(at + 1..).filter(|a| !a.is_empty()).unwrap_or(&[0]);
                let length = length(code, after)?;
                let with = after.get(..length)?;
                match code {
                    0xee => open.push(low_first(with, length - 2)?),
                    0xef | 0xf2 => open.push(low_first(with, 0)?),
                    _ => {}
                }
                all.push(Command { code, with });
                if matches!(code, 0xf0..=0xf2) {
                    break;
                }
                at += 1 + length;
            }
        }
        Some(all)
    }

    /// The script, if it runs when the party enters.
    fn on_entering(&self, square: usize) -> Vec<Command<'a>> {
        // The reasons a script runs for are the upper five bits ($15854), and 1 is given for entering ($1353E).
        if self.0[SQUARES + 10 * square + 4] & 8 == 0 {
            return Vec::new();
        }
        self.script(square)
    }

    fn stairs(&self, square: usize) -> Option<u32> {
        self.faces(square).find_map(|face| match self.look(face) {
            4 => Some(spot::UP),
            5 => Some(spot::DOWN),
            _ => None,
        })
    }

    pub fn exit(&self, square: usize) -> Option<Exit> {
        self.exit_in(square, &self.on_entering(square))
    }

    fn exit_in(&self, square: usize, script: &[Command]) -> Option<Exit> {
        let hurts = script.iter().any(|c| c.code == 0xf3);
        script.iter().find_map(|c| {
            let (floor, to, spot) = match (c.code, c.with) {
                (0xec, &[_, level, low, high, _]) => (usize::from(level).checked_sub(1)?, [low, high], spot::LEAVES),
                (0xfa, &[0xe8, _, _, low, high]) => (self.level(), [low, high], spot::MOVES),
                _ => return None,
            };
            // Some stairs lead to another part of the same map.
            let spot = self.stairs(square).unwrap_or(if hurts { spot::TRAP } else { spot });
            Some(Exit { from: square, floor, to: usize::from(u16::from_le_bytes(to)), spot })
        })
    }

    /// What stands on side `way` of a square, seen from inside it. Zero: not known.
    pub fn side(&self, square: usize, way: usize) -> u32 {
        let there = beside(square, way);
        let Some(face) = self.face(there, way ^ 2) else { return 0 };
        if self.is_door(face) {
            return side::DOOR;
        }
        if self.lets_through(face) {
            return match self.look(face) {
                1 | 2 => side::SECRET,
                4 | 5 => match self.exit(there).map(|e| e.spot) {
                    Some(spot::UP) => side::UP,
                    Some(spot::DOWN) => side::DOWN,
                    _ => side::OPEN,
                },
                _ => side::OPEN,
            };
        }
        match self.0[FACE_USE + face] {
            3 | 4 => side::SWITCH,
            10 => side::ALCOVE,
            2 | 8 => {
                let script = self.script(there);
                if script.iter().any(|c| c.code == 0xed && c.with == &[0xff]) {
                    // It takes what is held.
                    side::LOCK
                } else if script.iter().any(works) {
                    side::SWITCH
                } else if script.iter().any(|c| c.code == 0xf8) {
                    side::EXAMINE
                } else {
                    side::WALL
                }
            }
            _ => side::WALL,
        }
    }

    /// The kind of face ahead, which changes when a switch is used.
    pub fn ahead(&self, square: usize, way: usize) -> Option<usize> {
        self.face(beside(square, way), way ^ 2)
    }

    /// What a square is. Zero: nothing that is told of.
    pub fn spot(&self, square: usize) -> u32 {
        if self.faces(square).any(|face| self.is_door(face)) {
            return spot::DOOR;
        }
        let script = self.on_entering(square);
        if let Some(exit) = self.exit_in(square, &script) {
            return exit.spot;
        }
        let has = |test: fn(&Command) -> bool| script.iter().any(test);
        if has(|c| matches!((c.code, c.with), (0xe8, [0xf1, ..]) | (0xff, [0xed, ..]))) {
            spot::TURNS
        } else if has(|c| matches!(c.code, 0xe9 | 0xf3 | 0xfb)) {
            // Something flies, hurts or appears.
            spot::TRAP
        } else if !has(works) {
            0
        } else if self.faces(square).all(|face| self.0[FACE_PICTURE + face] != 0) {
            spot::PLATE
        } else {
            spot::TRIGGER
        }
    }

    /// The same as the party knows it from standing there.
    pub fn plain_spot(&self, square: usize) -> u32 {
        match self.spot(square) {
            known @ spot::DOOR..=spot::PLATE => known,
            _ => 0,
        }
    }

    /// Whether the party can stand there at all.
    fn is_room(&self, square: usize) -> bool {
        self.faces(square).any(|face| self.lets_through(face) || self.is_door(face))
    }

    fn whole(&self, square: usize) -> Seen {
        if !self.is_room(square) {
            return Seen::default();
        }
        let seen = Seen::default().on_foot().with_spot(self.spot(square));
        (0..4).fold(seen, |seen, way| seen.with_side(way, self.side(square, way)))
    }
}

/// Whether a command changes a door or a wall.
fn works(c: &Command) -> bool {
    matches!((c.code, c.with), (0xfc..=0xfe, _) | (0xff, [0xe9 | 0xf7, ..]))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn face(ram: &mut [u8], square: usize, way: usize, face: u8) {
        ram[SQUARES + 10 * square + way] = face;
    }

    #[test]
    fn a_script_tells_what_a_square_does() {
        let mut ram = vec![0; 0x80000];
        // Kinds of face: 0 is open, 1 a wall, 2 a wall to walk through, 3 stairs, 4 a wall to use.
        ram[FACE_BITS..FACE_BITS + 5].copy_from_slice(&[7, 0, 7, 1, 0]);
        ram[FACE_LOOK..FACE_LOOK + 5].copy_from_slice(&[0, 1, 1, 5, 1]);
        ram[FACE_USE + 4] = 2;
        ram[0x3d37d] = 1;
        let base = 0x60000;
        ram[SCRIPTS..SCRIPTS + 4].copy_from_slice(&(base as u32).to_be_bytes());
        // A condition whose other way leads to a fall with damage; the way to floor 2; a door; one that does not end.
        let scripts: [&[u8]; 4] = [
            &[0xee, 0xef, 3, 0xee, 11, 0, 0xf1, 0, 0, 0xf3, 0xff, 1, 6, 0, 0xfa, 0xe8, 0, 0, 100, 0, 0xf1],
            &[0xec, 0xe5, 2, 0xf3, 2, 1, 0xf1],
            &[0xfd, 0x30, 0, 0xf1],
            &[0xfd, 0x30, 0, 0xf2, 0xff, 0x7f],
        ];
        let mut at = 2;
        for (n, script) in scripts.iter().enumerate() {
            ram[base + at..base + at + script.len()].copy_from_slice(script);
            let square = SQUARES + 10 * (200 + n);
            (ram[square + 4], ram[square + 9]) = (8, at as u8);
            at += script.len();
        }
        ram[base] = at as u8;
        face(&mut ram, 201, 3, 3);
        face(&mut ram, 210, 3, 2);
        (2..4).for_each(|n| face(&mut ram, 200 + n, 3, 4));
        let floor = Floor(&ram);
        assert_eq!(floor.exit(200), Some(Exit { from: 200, floor: 0, to: 100, spot: spot::TRAP }));
        assert_eq!(floor.exit(201), Some(Exit { from: 201, floor: 1, to: 755, spot: spot::DOWN }));
        assert_eq!(floor.side(200, 1), side::DOWN);
        assert_eq!((floor.spot(202), floor.side(201, 1)), (spot::TRIGGER, side::SWITCH));
        assert_eq!((floor.spot(203), floor.side(202, 1)), (0, side::WALL), "a script that cannot be followed says nothing");
        assert_eq!(floor.side(209, 1), side::SECRET);
        assert_eq!(floor.side(209, 3), side::OPEN);
    }
}
