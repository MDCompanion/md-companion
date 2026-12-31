// SPDX-License-Identifier: GPL-3.0-only
//! Controllers, each tracked separately. Buttons are named by their position, not by what they do.

pub const UP: u32 = 1;
pub const DOWN: u32 = 1 << 1;
pub const LEFT: u32 = 1 << 2;
pub const RIGHT: u32 = 1 << 3;
pub const A: u32 = 1 << 4;
pub const B: u32 = 1 << 5;
pub const X: u32 = 1 << 6;
pub const Y: u32 = 1 << 7;
pub const L1: u32 = 1 << 8;
pub const R1: u32 = 1 << 9;
pub const L2: u32 = 1 << 10;
pub const R2: u32 = 1 << 11;
pub const SELECT: u32 = 1 << 12;
pub const START: u32 = 1 << 13;
pub const L3: u32 = 1 << 14;
pub const R3: u32 = 1 << 15;
/// The sticks as buttons: four bits each, from here on in the order up, down, left, right.
pub const LEFT_STICK: u32 = 1 << 16;
pub const RIGHT_STICK: u32 = 1 << 20;

/// How far a stick or trigger must go to count as pressed.
const PRESSED: f32 = 0.5;

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Pad {
    /// The system's id of the controller.
    pub device: i32,
    pub held: u32,
    /// Pressed since the last frame, so that a press shorter than a frame still counts.
    pub pressed: u32,
    /// Left stick x and y, then right stick x and y, from -1 to 1.
    pub sticks: [f32; 4],
}

/// A controller's axes: `sticks` as in `Pad`, `hat` x and y, and the left and right trigger.
#[derive(Clone, Copy, Default)]
pub struct Axes {
    pub sticks: [f32; 4],
    pub hat: [f32; 2],
    pub triggers: [f32; 2],
}

#[derive(Default)]
struct Seen {
    pad: Pad,
    keys: u32,
    axes: u32,
    /// `axes_unless_held` was called since the controller came, or came back with the focus.
    moved: bool,
}

/// The buttons that changed on one controller.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Change {
    pub device: i32,
    pub down: u32,
    pub up: u32,
}

impl Change {
    pub fn events(self) -> impl Iterator<Item = crate::Event> {
        [(self.down, true), (self.up, false)].into_iter().flat_map(move |(bits, down)| {
            let buttons = (0..32).map(|i| 1 << i).filter(move |b| bits & b != 0);
            buttons.map(move |button| crate::Event::Button { pad: self.device, button, down })
        })
    }
}

#[derive(Default)]
pub struct Pads {
    seen: Vec<Seen>,
}

impl Pads {
    pub const fn new() -> Pads {
        Pads { seen: Vec::new() }
    }

    fn seen(&mut self, device: i32) -> &mut Seen {
        let at = self.seen.iter().position(|s| s.pad.device == device).unwrap_or_else(|| {
            self.seen.push(Seen { pad: Pad { device, ..Pad::default() }, ..Seen::default() });
            self.seen.len() - 1
        });
        &mut self.seen[at]
    }

    pub fn key(&mut self, device: i32, button: u32, down: bool) -> Change {
        let seen = self.seen(device);
        seen.keys = if down { seen.keys | button } else { seen.keys & !button };
        seen.update()
    }

    pub fn axes(&mut self, device: i32, axes: &Axes) -> Change {
        fn sides(across: f32, down: f32) -> u32 {
            let one = |value: f32, less: u32, more: u32| {
                if value < -PRESSED {
                    less
                } else if value > PRESSED {
                    more
                } else {
                    0
                }
            };
            one(down, UP, DOWN) | one(across, LEFT, RIGHT)
        }
        let seen = self.seen(device);
        let [x, y, z, rz] = axes.sticks;
        seen.pad.sticks = axes.sticks;
        seen.axes = sides(axes.hat[0], axes.hat[1])
            | sides(x, y) * LEFT_STICK
            | sides(z, rz) * RIGHT_STICK
            | if axes.triggers[0] > PRESSED { L2 } else { 0 }
            | if axes.triggers[1] > PRESSED { R2 } else { 0 };
        seen.update()
    }

    /// The same for a system that does not tell what is held when a controller or the focus comes back. A trigger or the right
    /// stick that is already pushed in a controller's first axes was held before: all of it is taken over, and the answer is
    /// None, for `Event::LetGo`. A trigger whose key went down since then is a press.
    pub fn axes_unless_held(&mut self, device: i32, axes: &Axes) -> Option<Change> {
        let first = !core::mem::replace(&mut self.seen(device).moved, true);
        let change = self.axes(device, axes);
        let held = change.down & (L2 | R2 | RIGHT_STICK * 0b1111) != 0;
        (!first || !held).then_some(change)
    }

    /// Releases everything that a disconnected controller held.
    pub fn gone(&mut self, device: i32) -> Option<Change> {
        let at = self.seen.iter().position(|s| s.pad.device == device)?;
        Some(Change { device, down: 0, up: self.seen.remove(at).pad.held })
    }

    /// Releases everything one controller holds. Call it until it returns `None`.
    pub fn clear(&mut self) -> Option<Change> {
        self.seen.first().map(|s| s.pad.device).and_then(|device| self.gone(device))
    }

    /// The controllers for the coming frame, in the order they were first used.
    pub fn take(&mut self, out: &mut Vec<Pad>) {
        out.clear();
        for seen in &mut self.seen {
            out.push(seen.pad);
            seen.pad.pressed = 0;
        }
    }
}

impl Seen {
    fn update(&mut self) -> Change {
        let now = self.keys | self.axes;
        let before = core::mem::replace(&mut self.pad.held, now);
        self.pad.pressed |= now & !before;
        Change { device: self.pad.device, down: now & !before, up: before & !now }
    }
}

/// The button of an Android key code (`KeyEvent`), or 0.
pub fn button(code: i32) -> u32 {
    match code {
        19 => UP,
        20 => DOWN,
        21 => LEFT,
        22 => RIGHT,
        96 => A,
        97 => B,
        99 => X,
        100 => Y,
        102 => L1,
        103 => R1,
        104 => L2,
        105 => R2,
        106 => L3,
        107 => R3,
        108 => START,
        109 => SELECT,
        _ => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_short_press_still_counts_once() {
        let (mut pads, mut out) = (Pads::default(), Vec::new());
        assert_eq!(pads.key(3, A, true), Change { device: 3, down: A, up: 0 });
        assert_eq!(pads.key(3, A, false), Change { device: 3, down: 0, up: A });
        pads.take(&mut out);
        assert_eq!((out[0].held, out[0].pressed), (0, A));
        pads.take(&mut out);
        assert_eq!(out[0].pressed, 0);
    }

    #[test]
    fn a_trigger_held_since_before_the_focus_came_back_is_no_press() {
        let mut pads = Pads::default();
        let trigger = Axes { triggers: [1.0, 0.0], ..Axes::default() };
        let mut out = Vec::new();
        assert_eq!(pads.axes_unless_held(1, &trigger), None);
        pads.take(&mut out);
        assert_eq!(out[0].held, L2, "the program does not wait for its release");
        assert_eq!(pads.axes_unless_held(1, &Axes::default()), Some(Change { device: 1, down: 0, up: L2 }));
        assert_eq!(pads.axes_unless_held(1, &trigger), Some(Change { device: 1, down: L2, up: 0 }));
        // The focus goes and comes back. The key of the trigger went down before its axis, so it is pressed now.
        while pads.clear().is_some() {}
        assert_eq!(pads.key(1, L2, true).down, L2);
        assert_eq!(pads.axes_unless_held(1, &trigger), Some(Change { device: 1, down: 0, up: 0 }));
        let hat = Axes { hat: [-1.0, 0.0], ..Axes::default() };
        assert_eq!(pads.axes_unless_held(2, &hat), Some(Change { device: 2, down: LEFT, up: 0 }));
    }

    #[test]
    fn a_direction_held_twice_is_let_go_once() {
        let mut pads = Pads::default();
        let hat = Axes { hat: [-1.0, 0.0], sticks: [0.0, 0.9, 0.0, 0.0], ..Axes::default() };
        assert_eq!(pads.axes(1, &hat).down, LEFT | DOWN * LEFT_STICK);
        assert_eq!(pads.key(1, LEFT, true).down, 0);
        assert_eq!(pads.axes(1, &Axes::default()).up, DOWN * LEFT_STICK);
        pads.key(2, START, true);
        assert_eq!(pads.clear(), Some(Change { device: 1, down: 0, up: LEFT }));
        assert_eq!(pads.clear(), Some(Change { device: 2, down: 0, up: START }));
        assert_eq!(pads.clear(), None);
    }
}
