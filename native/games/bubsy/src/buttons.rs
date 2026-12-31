// SPDX-License-Identifier: GPL-3.0-only
//! Looking round with the right stick, and gliding on a fourth button. The game moves its picture to a side while C and that side
//! are held, up while Up is held, and down while Down is. C stops a running Bubsy dead, and in the air it takes the
//! steering away, so the stick looks only while he is on the ground and nothing else is held. X, Y and Z, which the game's
//! three-button pad does not have, stand for gliding and for looking left and right. The game's memory is only read.

use crate::map::same_code;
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

/// Bit 1: on the ground.
const BODY: i32 = 0x22;
/// The button that glides: the options can change it with the one that jumps.
const GLIDE: i32 = 0x5e;
const GLIDE_IS_B: i32 = 0x80;
/// How far the stick has to be pushed.
const PUSHED: f32 = 0.5;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| same_code(rom).then(|| Box::<Buttons>::default() as Box<dyn Hand>),
};

/// The buttons the game sees when the player holds `held`.
fn seen(ram: &[u8], held: u32, [x, y]: [f32; 2]) -> u32 {
    // Y and Z also come with the stick's first push, as a tap.
    let (left, right) = (held & Y != 0, held & Z != 0);
    let mut mask = held & !(X | Y | Z);
    if held & X != 0 {
        mask |= if ram.u8(GLIDE) & GLIDE_IS_B != 0 { B } else { A };
    }
    if mask & (A | B | UP | DOWN | LEFT | RIGHT) != 0 || ram.u8(BODY) & 2 == 0 {
        return mask;
    }
    let pushed = x.abs().max(y.abs()) >= PUSHED;
    if pushed && y.abs() > x.abs() {
        mask | if y < 0.0 { UP } else { DOWN }
    } else if left || pushed && x < 0.0 {
        mask | C | LEFT
    } else if right || pushed {
        mask | C | RIGHT
    } else {
        mask
    }
}

#[derive(Default)]
struct Buttons {
    stick: [f32; 2],
    without: u32,
}

impl Hand for Buttons {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn right_stick(&mut self, at: [f32; 2]) {
        self.stick = at;
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let seen = seen(now.m.ram, held, self.stick);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_stick_looks_only_while_he_stands() {
        let mut ram = vec![0; 0x10000];
        ram[BODY as usize] = 2;
        assert_eq!(seen(&ram, 0, [-0.9, 0.1]), C | LEFT);
        assert_eq!(seen(&ram, Z, [0.0, 0.0]), C | RIGHT);
        assert_eq!(seen(&ram, 0, [0.1, -0.9]), UP);
        assert_eq!(seen(&ram, B, [-0.9, 0.0]), B);
        assert_eq!(seen(&ram, X, [0.0, 0.0]), A);
        ram[BODY as usize] = 0;
        assert_eq!(seen(&ram, Y, [-0.9, 0.0]), 0);
    }
}
