// SPDX-License-Identifier: GPL-3.0-only
//! A second button for each weapon, for players who assign one. In a race the game gives X, Y and Z of a six-button pad
//! one job, the nitro or the jump: X keeps it, Y stands for A (front weapon), Z for C (rear).

use shared::touch::{Change, Hand, Hands, Moment, Touch};

const C: u32 = 32;
const A: u32 = 64;
const Z: u32 = 256;
const Y: u32 = 512;

struct Weapons;

impl Hand for Weapons {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }
    fn frame(&mut self, _now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        (if held & Y != 0 { A } else { 0 }) | (if held & Z != 0 { C } else { 0 })
    }
    fn without(&self) -> u32 {
        Y | Z
    }
    fn cancel(&mut self) {}
    fn said(&mut self) -> Option<String> {
        None
    }
}

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |_| Some(Box::new(Weapons)),
};
