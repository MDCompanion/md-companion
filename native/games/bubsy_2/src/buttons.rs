// SPDX-License-Identifier: GPL-3.0-only
//! The right stick and a fourth button. On foot the stick looks up and down, as Up and Down do while Bubsy stands, but it
//! never goes through a door or throws a switch, which Up does too. Pushed to a side with the ballzooka in hand it turns
//! him there and fires one shot. In a plane it fires ahead, and drops a pie when pushed down. X, which the game's
//! three-button pad does not have, picks the next item, on the console a chord of Down and C. All of this only presses the
//! game's own buttons, as its options have them. The game's memory is only read.

use crate::map::{same_code, zones, BOSS, FLIGHT, HUB, WORLD};
use crate::sprites::{THINGS, TYPE, X as PLACE_X, Y as PLACE_Y};
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// The bits of the console's pad.
const UP: u32 = 1 << 0;
const DOWN: u32 = 1 << 1;
const LEFT: u32 = 1 << 2;
const RIGHT: u32 = 1 << 3;
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const A: u32 = 1 << 6;
const Z: u32 = 1 << 8;
const Y: u32 = 1 << 9;
const X: u32 = 1 << 10;

/// Bit 7: the options have changed A and B round.
const OPTIONS: i32 = 0x361;
/// What the game waits for: bit 5 is C, bit 1 Down, together for one of the two, by the options.
const USE: i32 = 0x3c8;
const CHANGE: i32 = 0x3ca;
/// The item in hand, 1 the ballzooka, and how many shots there are.
const ITEM: i32 = 0x41c;
pub const SHOTS: i32 = 0x434;
const GUN: i32 = 1;
/// Bubsy's speed, across and down, what he does (2 to 4: in the air), and bit 3: he faces left.
const SPEED: i32 = THINGS + 0x4a;
const DOES: i32 = THINGS + 0x52;
const FACES: i32 = THINGS + 1;
/// How far the stick has to be pushed.
const PUSHED: f32 = 0.5;
/// The chord is held this many frames, however long the button is.
const CHORD: u32 = 3;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| same_code(rom).then(|| Box::<Buttons>::default() as Box<dyn Hand>),
};

fn in_zone(ram: &[u8], rom: &[u8]) -> bool {
    let [x, y] = [PLACE_X, PLACE_Y].map(|at| ram.u16(THINGS + at) >> 3);
    zones(ram, rom).any(|z| x >= z.left && x <= z.right && y >= z.top && y <= z.bottom)
}

#[derive(Default)]
struct Buttons {
    stick: [f32; 2],
    without: u32,
    /// Frames for which X has been held.
    next: u32,
}

impl Buttons {
    /// The buttons the game sees when the player holds `held`.
    fn seen(&mut self, ram: &[u8], rom: &[u8], held: u32) -> u32 {
        // Y and Z also come with the stick's first push, as a tap.
        let (to_left, to_right) = (held & Y != 0, held & Z != 0);
        let mask = held & !(X | Y | Z);
        self.next = if held & X != 0 { self.next + 1 } else { 0 };
        let world = ram.u16(WORLD);
        if world <= HUB || world > BOSS {
            return mask;
        }
        if (1..=CHORD).contains(&self.next) {
            return mask | C | if ram.u16(CHANGE) & 2 != 0 { DOWN } else { 0 };
        }
        let [x, y] = self.stick;
        let aside = x.abs() >= y.abs();
        let left = to_left || aside && x <= -PUSHED;
        let right = to_right || aside && x >= PUSHED;
        let up = !aside && y <= -PUSHED;
        let low = !aside && y >= PUSHED;
        if !(left || right || up || low) {
            return mask;
        }
        let faces_left = ram.u8(FACES) & 8 != 0;
        if world == FLIGHT || ram.u16(THINGS + TYPE) != 0 {
            let changed = ram.u8(OPTIONS) & 0x80 != 0;
            return mask
                | match () {
                    _ if low => if changed { A } else { B },
                    _ if left == faces_left && !up => if changed { B } else { A },
                    _ => 0,
                };
        }
        let does = ram.u8(DOES);
        let stands = ram.u16(SPEED) == 0 && ram.u16(SPEED + 2) == 0 && !(2..=4).contains(&does);
        if mask & (A | B | C | UP | DOWN | LEFT | RIGHT) != 0 || !stands {
            mask
        } else if low {
            mask | DOWN
        } else if up {
            mask | if in_zone(ram, rom) { 0 } else { UP }
        } else if ram.u16(ITEM) != GUN || ram.u16(SHOTS) == 0 {
            mask
        } else if left != faces_left {
            mask | if left { LEFT } else { RIGHT }
        } else {
            mask | C | if ram.u16(USE) & 2 != 0 { DOWN } else { 0 }
        }
    }
}

impl Hand for Buttons {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn right_stick(&mut self, at: [f32; 2]) {
        self.stick = at;
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let seen = self.seen(now.m.ram, now.m.rom, held);
        self.without = held & !seen;
        seen
    }

    fn without(&self) -> u32 {
        self.without
    }

    fn cancel(&mut self) {}

    fn said(&mut self) -> Option<String> {
        None
    }
}
