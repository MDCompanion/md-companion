// SPDX-License-Identifier: GPL-3.0-only
//! Presses one of the game's own buttons for the player, by the pad alone. The game has a cursor that the A button moves
//! from one group of buttons to the next and the D-pad moves inside a group; C presses the button under it. The game
//! reads the pad only now and then, so each press is held until the cursor has moved.

use shared::touch::{Change, Hand, Hands, Moment, Touch};

/// What a page asks for: `numbers` are the group and the button in it.
pub const PRESS: &str = "press";
/// The groups, as the A button reaches them from the view.
pub const BUTTONS: i32 = 1;
pub const FACES: i32 = 2;
pub const OPTIONS: i32 = 3;
/// In a fight the cursor starts on the fight's buttons, and the A button reaches the faces first.
pub const FIGHT: i32 = 0;
pub const FIGHT_FACES: i32 = 1;

/// Words of the cursor in work RAM: how many groups there are, the group it is in (0: none), the button in that group.
const GROUPS: usize = 0xffa8;
const GROUP: usize = 0xffd8;
const BUTTON: usize = 0xffd4;
/// With the view up and nothing over it there are four groups: none, the buttons, the faces, the options.
const IN_VIEW: u16 = 4;

const RIGHT: u32 = 1 << 3;
const C: u32 = 1 << 5;
const A: u32 = 1 << 6;
const ALL: u32 = 0xfff;

/// Frames a press is held at most while the cursor does not move, and frames between two presses.
const HELD: u32 = 60;
const APART: u32 = 20;
/// Frames C is held on the button: the game often misses a shorter press.
const PUSH: u32 = 30;
/// Frames after which it gives up.
const PATIENCE: u32 = 900;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |_| Some(Box::<Presser>::default() as Box<dyn Hand>),
};

#[derive(Default)]
pub struct Presser {
    /// The group and button to press.
    goal: Option<(u16, u16)>,
    /// The button held, the cursor's place when the press began, and for how many frames.
    holding: Option<(u32, (u16, u16), u32)>,
    apart: u32,
    /// Frames of C still to hold; the goal is reached when they are over.
    pushing: u32,
    frames: u32,
    said: Vec<String>,
}

fn word(ram: &[u8], at: usize) -> u16 {
    u16::from_be_bytes([ram[at], ram[at + 1]])
}

impl Presser {
    fn give_up(&mut self, why: &str) {
        let said = std::mem::take(&mut self.said);
        *self = Presser { said, ..Presser::default() };
        self.said.push(why.into());
    }
}

impl Hand for Presser {
    fn touch(&mut self, now: &Moment, touch: Touch) -> bool {
        let Touch::Press { what: PRESS, numbers: [group, button] } = touch else { return false };
        if self.goal.is_some() {
            return false;
        }
        if word(now.m.ram, GROUPS) != IN_VIEW {
            self.said.push("The game takes this only while the view shows.".into());
            return false;
        }
        (self.goal, self.frames) = (Some((group as u16, button as u16)), 0);
        true
    }

    fn frame(&mut self, now: &Moment, _held: u32, _changes: &mut Vec<Change>) -> u32 {
        let Some(goal) = self.goal else { return 0 };
        let ram = now.m.ram;
        let cursor = (word(ram, GROUP), word(ram, BUTTON));
        self.frames += 1;
        if self.pushing > 0 {
            // C may already have opened a window or moved the cursor.
            if word(ram, GROUPS) != IN_VIEW || cursor != goal {
                self.pushing = 0;
                self.goal = None;
                return 0;
            }
            self.pushing -= 1;
            if self.pushing == 0 {
                self.goal = None;
            }
            return C;
        }
        if self.frames > PATIENCE || word(ram, GROUPS) != IN_VIEW {
            self.give_up("The game did not take the press.");
            return 0;
        }
        if let Some((button, from, frames)) = self.holding {
            if cursor != from || frames >= HELD {
                (self.holding, self.apart) = (None, APART);
                return 0;
            }
            self.holding = Some((button, from, frames + 1));
            return button;
        }
        if self.apart > 0 {
            self.apart -= 1;
            return 0;
        }
        let button = match cursor {
            (group, _) if group != goal.0 => A,
            (_, button) if button != goal.1 => RIGHT,
            _ => {
                self.pushing = PUSH;
                return C;
            }
        };
        self.holding = Some((button, cursor, 0));
        button
    }

    fn without(&self) -> u32 {
        // The player's own presses would move the cursor.
        if self.goal.is_some() { ALL } else { 0 }
    }

    fn cancel(&mut self) {
        *self = Presser::default();
    }

    fn said(&mut self) -> Option<String> {
        (!self.said.is_empty()).then(|| self.said.remove(0))
    }

    fn busy(&self) -> bool {
        self.goal.is_some()
    }
}
