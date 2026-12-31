// SPDX-License-Identifier: GPL-3.0-only
//! Three things the pad needs a chord or several presses for, each on one button, and always by the game's own buttons:
//!   X  the slide: Down, the side he faces and C.
//!   Y  the next weapon. The game's A does that too, but not while fire is held: then it changes the way of shooting.
//!      A tap on the Weapons page asks for a weapon by the same road.
//!   The right stick stands still and shoots where it points. The game has two ways of shooting, one that walks and one
//!      that stands, and A with fire held goes from one to the other: this is pressed as the stick is pushed, and again
//!      once it is let go, so the player's own choice comes back. With the left stick pushed as well he keeps running.
//! Player 1 only.

use crate::facts::{is_us, known_code, DEMO, GAME_STEP, HELD, LIVES, PLAYER, WEAPONS};
use crate::status::PLAY;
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
const START: u32 = 1 << 7;
const Y: u32 = 1 << 9;
const X: u32 = 1 << 10;
const SIDES: u32 = LEFT | RIGHT;
const WAYS: u32 = UP | DOWN | SIDES;
/// The eight ways, clockwise from up.
const EIGHT: [u32; 8] = [UP, UP | RIGHT, RIGHT, DOWN | RIGHT, DOWN, DOWN | LEFT, LEFT, UP | LEFT];
/// How far the right stick has to be pushed.
const PUSHED: f32 = 0.4;

/// Counts the game's turns; it stands still while the game is busy.
const TURN: i32 = 0xa000;
/// The buttons as the game read them on its last turn: its bit 6 is A.
const READ: i32 = 0xa060;
const READ_A: i32 = 0x40;
/// Not 0 where the game itself takes no weapon button.
const NO_CHANGE: i32 = 0xa0e3;
/// Not 0 while a scene plays or a text waits: the pad answers that then.
const SCENE: i32 = 0xa0d9;
/// The way of shooting: 0 walks, anything else stands.
const STANDS: i32 = WEAPONS + 2;
/// What he does, in the player's own object, and what is under his feet and either side of them.
const DOES: i32 = PLAYER + 2;
const SLIDES: i32 = 7;
const FLOOR: [i32; 3] = [PLAYER + 0x6e, PLAYER + 0x70, PLAYER + 0x7f];
const FLAGS: i32 = PLAYER + 0x1c;
const FACES_LEFT: i32 = 0x10;

const SLOTS: i32 = 6;
/// Turns a wish may take. A wish the game has not met by then is dropped.
const GIVE_UP: i32 = 60;

/// What the Weapons page presses, with the slot.
pub const WEAPON: &str = "weapon";

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| known_code(rom).then(|| Box::<Buttons>::default() as Box<dyn Hand>),
};

/// The bomb's bit is there only while one is left.
fn holds(ram: &[u8], slot: i32) -> bool {
    (0..SLOTS).contains(&slot) && ram.u8(HELD) & 1 << slot != 0
}

/// The next weapon he holds after `from`.
fn next(ram: &[u8], from: i32) -> Option<i32> {
    (1..SLOTS).map(|i| (from + i) % SLOTS).find(|&slot| holds(ram, slot))
}

fn in_play(ram: &[u8]) -> bool {
    let quiet = [DEMO, NO_CHANGE, SCENE].iter().all(|&at| ram.u8(at) == 0);
    ram.u16(GAME_STEP) == PLAY && quiet && ram.u16(PLAYER) != 0 && ram.u8(LIVES) > 0
}

/// The way the right stick points, or 0.
fn aim_of([x, y]: [f32; 2]) -> u32 {
    if x.hypot(y) < PUSHED {
        return 0;
    }
    let eighths = (x.atan2(-y) * 4.0 / std::f32::consts::PI + 0.5).floor() as i32;
    EIGHT[(eighths & 7) as usize]
}

#[derive(Clone, Copy)]
struct Request {
    slot: i32,
    tapped: bool,
}

#[derive(Default)]
struct Buttons {
    stick: [f32; 2],
    before: u32,
    turn: Option<i32>,
    /// The weapon asked for, and the turns it has taken.
    wanted: Option<Request>,
    waited: i32,
    slide: i32,
    /// The stick has changed the way of shooting, and has to change it back.
    changed: bool,
    /// Turns since the stick was let go.
    rest: i32,
    out: u32,
    without: u32,
}

impl Buttons {
    fn wish(&mut self, ram: &[u8], request: Request) -> bool {
        let has = holds(ram, request.slot);
        if has {
            self.wanted = Some(request);
            self.waited = 0;
        }
        has
    }

    /// The buttons the game sees when the player holds `held`.
    fn give(&mut self, ram: &[u8], held: u32) -> u32 {
        let mut fresh = held & !self.before;
        self.before = held;
        let mut mask = held & !(X | Y);
        if !in_play(ram) {
            self.wanted = None;
            self.slide = 0;
            // A new life or another stage keeps the way of shooting, so what is owed stays owed.
            self.out = 0;
            return mask;
        }
        // A pickup can replace the tapped weapon. Drop the tap before Y chooses
        // where to start cycling, even if a slide delays the next weapon press.
        if self.wanted.is_some_and(|w| w.tapped && !holds(ram, w.slot)) {
            self.wanted = None;
        }
        let aim = aim_of(self.stick);
        // The stick holds fire, and A would then change the way of shooting: it is the next weapon still.
        if aim != 0 && mask & A != 0 {
            if fresh & A != 0 {
                fresh |= Y;
            }
            mask &= !A;
        }
        if fresh & Y != 0 {
            let from = self.wanted.map_or(ram.u8(WEAPONS), |w| w.slot);
            if let Some(slot) = next(ram, from) {
                self.wish(ram, Request { slot, tapped: false });
            }
        }
        if fresh & X != 0 && FLOOR.iter().any(|&at| ram.u8(at) != 0) {
            self.slide = 4;
        }
        let turn = Some(ram.u16(TURN));
        // Between two turns of the game the same is held, so that each press is read once and read whole.
        if turn != self.turn {
            self.turn = turn;
            self.out = self.decide(ram, mask, aim);
            return self.out;
        }
        if self.wanted.is_some() || self.slide != 0 || aim != 0 || self.changed { self.out | mask & START } else { mask }
    }

    fn decide(&mut self, ram: &[u8], mask: u32, aim: u32) -> u32 {
        let read_a = ram.u8(READ) & READ_A != 0;
        if self.slide != 0 {
            self.slide -= 1;
            if ram.u16(DOES) != SLIDES {
                let faces = if ram.u8(FLAGS) & FACES_LEFT != 0 { LEFT } else { RIGHT };
                let side = if mask & SIDES != 0 { mask & SIDES } else { faces };
                // C has to be seen let go before it counts as pressed.
                return mask & !(WAYS | A | C) | DOWN | side | if self.slide & 1 != 0 { C } else { 0 };
            }
            self.slide = 0;
        }
        if let Some(Request { slot, .. }) = self.wanted {
            self.waited += i32::from(ram.u8(WEAPONS) != slot && holds(ram, slot));
            if ram.u8(WEAPONS) == slot || !holds(ram, slot) || self.waited > GIVE_UP {
                self.wanted = None;
            } else {
                // A alone: with fire held it would be the other thing.
                return mask & !(A | B) | if read_a { 0 } else { A };
            }
        }
        let stands = ram.u8(STANDS) != 0;
        if aim == 0 {
            if self.changed && !stands {
                self.changed = false;
            } else if self.changed {
                // A moment later, so that a charged shot has left; and not into the player's own A.
                self.rest += 1;
                if self.rest > 6 && !read_a && mask & A == 0 {
                    return mask | A | B;
                }
            }
            return mask;
        }
        self.rest = 0;
        let (walk, side) = (mask & SIDES, aim & SIDES);
        let runs = walk != 0 && (side == 0 || side == walk);
        let mut out = mask & !WAYS | B | if runs { walk | aim & (UP | DOWN) } else { aim };
        if runs == stands && (!runs || self.changed) {
            if !read_a {
                out |= A;
            }
            self.changed |= !runs;
        }
        out
    }
}

impl Hand for Buttons {
    fn touch(&mut self, now: &Moment, touch: Touch) -> bool {
        let Touch::Press { what: WEAPON, numbers: [slot, _] } = touch else { return false };
        is_us(now.m.rom) && in_play(now.m.ram) && self.wish(now.m.ram, Request { slot, tapped: true })
    }

    fn right_stick(&mut self, at: [f32; 2]) {
        self.stick = at;
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let seen = self.give(now.m.ram, held);
        self.without = held & !seen;
        seen
    }

    fn without(&self) -> u32 {
        self.without
    }

    fn cancel(&mut self) {
        // What the stick changed in the game is still to be changed back.
        *self = Buttons { stick: self.stick, before: self.before, changed: self.changed, ..Buttons::default() };
    }

    fn said(&mut self) -> Option<String> {
        None
    }

    fn busy(&self) -> bool {
        self.wanted.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A stage with the gun of the start and weapon B, which the game answers in turns.
    struct Play {
        ram: Vec<u8>,
        buttons: Buttons,
    }

    impl Play {
        fn new() -> Play {
            let mut ram = vec![0; 0x10000];
            for (at, value) in [(GAME_STEP + 1, PLAY as u8), (PLAYER, 1), (LIVES, 3), (HELD, 0b101), (FLOOR[0], 1)] {
                ram[at as usize] = value;
            }
            Play { ram, buttons: Buttons::default() }
        }

        fn turn(&mut self, held: u32) -> u32 {
            self.ram[TURN as usize + 1] += 1;
            let seen = self.buttons.give(&self.ram, held);
            self.ram[READ as usize] = if seen & A != 0 { READ_A as u8 } else { 0 };
            seen
        }
    }

    #[test]
    fn y_presses_a_until_the_next_weapon_is_there() {
        let mut play = Play::new();
        assert_eq!([play.turn(B | Y), play.turn(B | Y), play.turn(B | Y)], [A, 0, A]);
        play.ram[WEAPONS as usize] = 2;
        assert_eq!(play.turn(B | Y), B);
    }

    #[test]
    fn x_slides_where_he_faces() {
        let mut play = Play::new();
        assert_eq!([0; 5].map(|_| play.turn(X)), [DOWN | RIGHT | C, DOWN | RIGHT, DOWN | RIGHT | C, DOWN | RIGHT, 0]);
        // Not in the air.
        play.turn(0);
        play.ram[FLOOR[0] as usize] = 0;
        assert_eq!(play.turn(X), 0);
    }

    #[test]
    fn the_right_stick_stands_and_shoots_and_gives_the_choice_back() {
        let mut play = Play::new();
        play.buttons.right_stick([0.7, -0.7]);
        assert_eq!(play.turn(0), A | B | UP | RIGHT);
        play.ram[STANDS as usize] = 1;
        assert_eq!(play.turn(0), B | UP | RIGHT);
        play.buttons.right_stick([0.0, 0.0]);
        let seen = [0; 7].map(|_| play.turn(0));
        assert_eq!(seen, [0, 0, 0, 0, 0, 0, A | B]);
        play.ram[STANDS as usize] = 0;
        assert_eq!(play.turn(0), 0);
        // He keeps running with the left stick.
        play.buttons.right_stick([1.0, 0.0]);
        assert_eq!(play.turn(RIGHT), B | RIGHT);
    }
}
