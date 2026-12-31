// SPDX-License-Identifier: GPL-3.0-only
//! Flying in one press, and running on a fourth button. The game takes off on a second press of its jump button in the air, so
//! C, which it does not read, gives both presses, with the gap the game needs between them. Another jump lets go, as
//! always. X is a second place for the sword, which held is also the run.

use crate::level::same_code;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// As `Genesis::set_buttons` takes them.
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const A: u32 = 1 << 6;
const X: u32 = 1 << 10;
/// What the player does ($E68): 1 stands, 2 walks, 3 ducks, 4 is in the air, 6 flies.
pub const DOES: i32 = 0x8aa3;
pub(crate) const STANDS: i32 = 1;
pub(crate) const AIR: i32 = 4;
pub const FLIES: i32 = 6;
/// The buttons as the game last read them ($37B2); bit 7: the jump.
const HELD: i32 = 0x805d;
const JUMP: i32 = 0x80;
/// Frames of flying left.
pub const FLYING: i32 = 0xdd7a;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| same_code(rom).then(|| Box::new(Fly) as Box<dyn Hand>),
};

struct Fly;

impl Hand for Fly {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn right_stick(&mut self, _at: [f32; 2]) {}

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let ram = now.m.ram;
        let sword = if held & X != 0 { A } else { 0 };
        if held & C == 0 || held & B != 0 {
            return sword;
        }
        let does = ram.u8(DOES);
        // With nothing to fly on, in the water and on a rope it is the jump button.
        let jumps = ram.u16(FLYING) == 0 || !(STANDS..=AIR).contains(&does) || ram.u8(HELD) & JUMP == 0;
        sword | if does != FLIES && jumps { B } else { 0 }
    }

    /// The game reads neither of the two: they are this hand's.
    fn without(&self) -> u32 {
        X | C
    }

    fn cancel(&mut self) {}

    fn said(&mut self) -> Option<String> {
        None
    }
}
