// SPDX-License-Identifier: GPL-3.0-only
//! A drag holds directions on the game's pad. Only the player presses an action button.

use shared::touch::{Change, Hand, Hands, Moment, Touch};

pub static HANDS: Hands = Hands {
    label: "Drag to steer the cursor",
    hint: "Drag from any point on the game picture. Return there or lift to stop. Taps don't select. Use the pad or turn on Touch buttons in Controls.",
    controls: "Drag from anywhere on the game picture to hold a D-pad direction. Lift or return to where you first touched to stop. Taps on the picture don't select. Use the game's A, B and C buttons separately. Pressing a button ends the drag. On touchscreens, set Controls > Touch buttons to On to show them. On the Map panel, drag to pan when zoomed in.",
    on_with_touch: false,
    changes: &[],
    open: |_| Some(Box::new(Drag::Idle)),
};

const UP: u32 = 1;
const DOWN: u32 = 2;
const LEFT: u32 = 4;
const RIGHT: u32 = 8;

/// Leave a small neutral area around the starting point and allow diagonal steering.
fn directions(x: i32, y: i32) -> u32 {
    let (across, down) = (x.abs(), y.abs());
    if across.max(down) < 3 {
        return 0;
    }
    let mut held = 0;
    if across > down / 2 {
        held |= if x < 0 { LEFT } else { RIGHT };
    }
    if down > across / 2 {
        held |= if y < 0 { UP } else { DOWN };
    }
    held
}

enum Drag {
    Idle,
    Steering(u32),
    // Ignore further movement of the same finger after the player took over.
    Interrupted,
}

impl Hand for Drag {
    fn touch(&mut self, _: &Moment, touch: Touch) -> bool {
        match touch {
            Touch::Drags { from, now } => {
                if !matches!(self, Self::Interrupted) {
                    *self = Self::Steering(directions(now.x - from.x, now.y - from.y));
                }
                true
            }
            Touch::Gone => {
                *self = Self::Idle;
                true
            }
            _ => false,
        }
    }

    fn frame(&mut self, _: &Moment, held: u32, _: &mut Vec<Change>) -> u32 {
        if held != 0 {
            self.cancel();
        }
        match *self {
            Self::Steering(bits) => bits,
            _ => 0,
        }
    }

    fn cancel(&mut self) {
        if matches!(self, Self::Steering(_)) {
            *self = Self::Interrupted;
        }
    }

    fn said(&mut self) -> Option<String> {
        None
    }
}
