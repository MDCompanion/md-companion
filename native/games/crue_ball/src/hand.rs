// SPDX-License-Identifier: GPL-3.0-only
//! The flippers on the lower shoulders and the nudge on the top face button. X, Y and Z stand for them: the game reads a
//! three-button pad and never sees those three.

use shared::touch::{Change, Hand, Hands, Moment, Touch};

const LEFT: u32 = 4;
const B: u32 = 16;
const C: u32 = 32;
const Z: u32 = 256;
const Y: u32 = 512;
const X: u32 = 1024;

struct Shoulders;

impl Hand for Shoulders {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }
    fn frame(&mut self, _now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        [(X, LEFT), (Y, C), (Z, B)].iter().filter(|(from, _)| held & from != 0).map(|(_, to)| to).sum()
    }
    fn without(&self) -> u32 {
        X | Y | Z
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
    open: |_| Some(Box::new(Shoulders)),
};
