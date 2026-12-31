// SPDX-License-Identifier: GPL-3.0-only
//! Fire again and again on X, the top face button. The game fires once a press, on either of its two fire buttons, and
//! reads a three-button pad, so holding X presses C for the player, about seven times a second.

use shared::touch::{Change, Hand, Hands, Moment, Touch};

/// The bits of the console's pad.
const C: u32 = 1 << 5;
const X: u32 = 1 << 10;
/// Frames down, and frames up, of one press.
const HALF: u32 = 4;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |_| Some(Box::<Buttons>::default()),
};

#[derive(Default)]
struct Buttons {
    /// Frames for which X has been held.
    held: u32,
}

impl Hand for Buttons {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, _now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        if held & X == 0 {
            self.held = 0;
            return held;
        }
        let press = self.held % (HALF * 2) < HALF;
        self.held = self.held.wrapping_add(1);
        held & !X | if press { C } else { 0 }
    }

    fn without(&self) -> u32 {
        if self.held > 0 {
            X
        } else {
            0
        }
    }

    fn cancel(&mut self) {
        self.held = 0;
    }

    fn said(&mut self) -> Option<String> {
        None
    }
}
