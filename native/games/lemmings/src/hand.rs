// SPDX-License-Identifier: GPL-3.0-only
//! The game's cursor worked by the game's own buttons, for taps on the picture, presses on the page, and a controller's
//! extra buttons and sticks. It only reads work RAM.
//!
//! The game reads the cursor every frame and moves it 1 to 4 pixels a frame, faster the longer a direction is held.
//! Everything else it reads at its own step, about 13 times a second, so a button is held until the game shows that it
//! read it.

use crate::level::*;
use shared::stickcursor::StickCursor;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;
use std::collections::VecDeque;
use widescreen::Spot;

const UP: u32 = 1;
const DOWN: u32 = 2;
const LEFT: u32 = 4;
const RIGHT: u32 = 8;
const B: u32 = 16;
const C: u32 = 32;
const A: u32 = 64;
const START: u32 = 128;
const Z: u32 = 256;
const X: u32 = 1024;
/// X, Y, Z and Mode: the game never asks for them.
const OWN: u32 = X | Z | 512 | 2048;
const WAYS: u32 = UP | DOWN | LEFT | RIGHT;

/// Bits of the pad as the game keeps it.
const READ_LEFT: i32 = 0x04;
const READ_RIGHT: i32 = 0x08;
const READ_B: i32 = 0x10;
const READ_C: i32 = 0x20;
const READ_START: i32 = 0x80;

/// The game's table: pixels a frame after so many frames of holding, 15 being the most it counts.
const SPEED: [i32; 16] = [1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 4];
/// The furthest the cursor goes, right of the view's left edge and down.
const HAND_MAX: [i32; 2] = [0xef, 0xbf];
/// A lemming's middle above its feet: the cursor takes one from 11 above to its feet, 4 to each side.
const MIDDLE: i32 = 5;
/// The places on the game's bar are 16 wide; this is the height of their middles.
const BAR_Y: i32 = 0xb8;
/// Frames: nothing takes longer than the view from end to end.
const PATIENCE: u32 = 420;

/// How far a finger may land from a lemming's middle, in console pixels: about 6 mm at Zoom 4x on a 5.4-inch screen.
const REACH: i32 = 14;
/// The bar in console pixels below the level: its pictures start at 176, and the figures above take the lower half.
const BAR_TOP: i32 = 164;
const BAR_MAP: i32 = 200;
/// Two taps on the bomb count together within this many frames.
const TWICE: u64 = 180;
/// A step along the jobs that the game does not take within this many frames is dropped.
const STEP_PATIENCE: i32 = 60;
/// The right stick moves the view from here on: the game knows one speed for it.
const LOOK: f32 = 0.4;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Order {
    /// Console pixels right of the view's left edge, and down.
    Move(i32, i32),
    Job(i32),
    /// Gives the chosen job to the lemming with this number.
    Give(i32),
    /// The level's x to be at the left of the picture.
    View(i32),
    Rate(i32),
    Pause,
    Bomb,
}

/// The cursor on its way.
#[derive(Default)]
struct Cursor {
    orders: VecDeque<Order>,
    age: u32,
    still: u32,
    last_view: Option<i32>,
    pressing: bool,
    presses: u32,
    /// The jobs left when a `Give` began.
    counted: Option<i32>,
    wait: u32,
    was_paused: bool,
    said: VecDeque<String>,
}

/// One frame's buttons on the way to another job: B with a direction, which the game must see go down while B is held.
pub fn step_job(ram: &[u8], to: i32) -> u32 {
    let right = (to - job(ram) + 8) % 8 <= 4;
    let read = ram.u8(PAD_READ);
    if read & (if right { READ_RIGHT } else { READ_LEFT }) != 0 && read & READ_B == 0 {
        B
    } else {
        B | if right { RIGHT } else { LEFT }
    }
}

impl Cursor {
    /// A new order takes the place of what was asked before, except that a job asked for is still chosen first.
    fn ask(&mut self, order: Order) {
        match (order, self.orders.front().copied()) {
            (o, Some(now @ Order::Job(_))) if !matches!(o, Order::Job(_)) => {
                self.orders.clear();
                self.orders.extend([now, o]);
            }
            (Order::Pause, Some(now @ Order::Give(_))) => {
                self.orders.clear();
                self.orders.extend([order, now]);
                self.fresh();
            }
            (Order::View(x), Some(Order::View(_))) => self.orders[0] = Order::View(x),
            _ => {
                self.orders.clear();
                self.orders.push_back(order);
                self.fresh();
            }
        }
    }

    fn fresh(&mut self) {
        (self.age, self.still, self.presses, self.wait) = (0, 0, 0, 0);
        (self.last_view, self.counted, self.pressing) = (None, None, false);
    }

    fn done(&mut self) -> u32 {
        self.orders.pop_front();
        self.fresh();
        0
    }

    fn give_up(&mut self, why: String) -> u32 {
        self.said.clear();
        self.said.push_back(why);
        self.done()
    }

    fn cancel(&mut self) {
        self.orders.clear();
        self.fresh();
    }

    /// The buttons for the frame that follows. A button of the player's own takes the cursor back.
    fn frame(&mut self, ram: &[u8], held: u32) -> u32 {
        let Some(&order) = self.orders.front() else { return 0 };
        let give = matches!(order, Order::Give(_));
        // Except Start on a game that stands still: the lemming asked for meanwhile is what the player goes on for.
        if held != 0 && !(paused(ram) && give && held & !START == 0) || !in_level(ram) {
            self.cancel();
            return 0;
        }
        if self.age == 0 {
            self.was_paused = paused(ram);
        }
        self.age += 1;
        // A lemming asked for during a pause is waited for.
        if self.age > PATIENCE && !(give && paused(ram)) {
            return self.give_up("The hand did not get there.".into());
        }
        match order {
            Order::Move(x, y) => match self.toward(ram, x, y) {
                0 => self.done(),
                way => way,
            },
            Order::Job(to) if job(ram) == to => self.done(),
            Order::Job(to) => step_job(ram, to),
            Order::View(x) => self.scroll(ram, x),
            Order::Rate(to) => {
                let (now, least) = rate(ram);
                let to = to.clamp(least, 99.max(least));
                if now == to || paused(ram) {
                    return self.done();
                }
                match self.toward(ram, i32::from(now < to) * 16 + 8, BAR_Y) {
                    0 => C,
                    way => way,
                }
            }
            // Start, held until the game stands still or goes on.
            Order::Pause if paused(ram) != self.was_paused => self.done(),
            Order::Pause if ram.u8(PAD_READ) & READ_START != 0 && !self.pressing => 0,
            Order::Pause => {
                self.pressing = true;
                START
            }
            Order::Bomb if bombed(ram) => self.done(),
            Order::Bomb => match self.toward(ram, 11 * 16 + 8, BAR_Y) {
                // Twice in quick succession, as the game wants it.
                0 => u32::from(self.click(ram)) * C,
                way => way,
            },
            Order::Give(at) => self.give(ram, at),
        }
    }

    /// C down until the game has read it, then up until it has read that.
    fn click(&mut self, ram: &[u8]) -> bool {
        let read = ram.u8(PAD_READ) & READ_C != 0;
        if self.pressing && read {
            self.pressing = false;
            self.presses += 1;
        } else if !self.pressing && !read {
            self.pressing = true;
        }
        self.pressing
    }

    /// The directions that bring the cursor to a place; 0 once it is there.
    fn toward(&self, ram: &[u8], x: i32, y: i32) -> u32 {
        let at = hand_at(ram);
        let step = SPEED[(ram.u8(HELD_FOR) + 1).min(15) as usize];
        let go = |d: i32, less, more| {
            if d.abs() * 2 <= step && d.abs() < step {
                0
            } else if d < 0 {
                less
            } else if d > 0 {
                more
            } else {
                0
            }
        };
        go(x - at.x, LEFT, RIGHT) | go(y.clamp(0, HAND_MAX[1]) - at.y, UP, DOWN)
    }

    /// The view moves 8 pixels a step of the game, and stops at the nearest step to the place asked.
    fn scroll(&mut self, ram: &[u8], to: i32) -> u32 {
        let now = view_x(ram);
        let d = to.clamp(0, VIEW_MAX) - now;
        self.still = if self.last_view == Some(now) { self.still + 1 } else { 0 };
        self.last_view = Some(now);
        if d.abs() <= 4 || self.still > 20 {
            return self.done();
        }
        A | if d < 0 { LEFT } else { RIGHT }
    }

    fn give(&mut self, ram: &[u8], at: i32) -> u32 {
        let Some(one) = lemming(ram, at) else { return self.give_up("That lemming is gone.".into()) };
        let name = JOBS[job(ram) as usize].to_lowercase();
        let count = ram.u8(JOB_COUNTS + job(ram));
        let counted = match self.counted {
            Some(counted) => counted,
            None if count == 0 => return self.give_up(format!("No {name}s left.")),
            None => *self.counted.insert(count),
        };
        if count < counted {
            return self.done();
        }
        let x = one.x - view_x(ram);
        let steer = self.toward(ram, x, one.y - MIDDLE);
        if paused(ram) {
            self.age = 1;
            return if (0..=HAND_MAX[0]).contains(&x) { steer } else { 0 };
        }
        let h = hand_at(ram);
        let on = h.x >= x - 4 && h.x < x + 4 && h.y >= one.y - 11 && h.y <= one.y;
        if !on && !self.pressing {
            self.wait = 0;
            return steer;
        }
        // The game says which lemming the cursor has. Where several stand on one spot it may name another: then that
        // one, as with the pad.
        self.wait += 1;
        let has = ram.u8(POINTED);
        if self.presses >= 3 {
            return if self.wait > 12 { self.give_up(format!("That lemming cannot be a {name} now.")) } else { steer };
        }
        if self.pressing || has == at + 1 || (has != 0 && self.wait > 10) {
            return u32::from(self.click(ram)) * C | steer;
        }
        steer
    }
}

/// The controller's own: X and Z step along the jobs, the left stick moves the cursor and the right one the view. By the game's buttons alone.
#[derive(Default)]
struct Pad {
    was: u32,
    job: Option<i32>,
    left: i32,
    stick: [f32; 2],
    left_stick: [f32; 2],
    slow: StickCursor,
}

impl Pad {
    /// The player's buttons the game is not to see, and those to hold in their place.
    fn frame(&mut self, ram: &[u8], held: u32) -> (u32, u32) {
        let fresh = held & !self.was;
        self.was = held;
        if !in_level(ram) || two_players(ram) {
            self.job = None;
            return (OWN, 0);
        }
        let now = job(ram);
        let way = i32::from(fresh & Z != 0) - i32::from(fresh & X != 0);
        if way != 0 {
            self.job = Some((self.job.unwrap_or(now) + way + 8) & 7);
            self.left = STEP_PATIENCE;
        }
        self.left -= 1;
        if self.job == Some(now) || self.left < 0 {
            self.job = None;
        }
        // The cursor stands still for the few frames of a step, as it does with B held by the player.
        if let Some(to) = self.job {
            return (OWN | WAYS | A | B, step_job(ram, to));
        }
        if held & (A | B) == 0 && self.stick[0].abs() > LOOK {
            return (OWN | WAYS, A | if self.stick[0] < 0.0 { LEFT } else { RIGHT });
        }
        let step = SPEED[(ram.u8(HELD_FOR) + 1).min(15) as usize];
        match self.slow.ways(self.left_stick, SPEED[15] as f32, false, |_, _| step).filter(|_| held & (A | B) == 0) {
            Some(ways) => (OWN | WAYS, ways),
            None => (OWN, 0),
        }
    }
}

/// Whether the game would let this lemming take the job, as far as its record says.
pub fn can_take(one: &Lemming, job: i32) -> bool {
    // Hit the ground, drowned or burnt.
    if one.doing == 0x03 || one.doing == 0x0c {
        return false;
    }
    // What a lemming doing the job is busy with, for the jobs that are something it does.
    let doing = [BLOCKING, 0x11, 0x12, 0x0f, 0x0d];
    match job {
        0 => !one.climber,
        1 => !one.floater,
        2 => !one.fuse,
        _ => !one.blocker && doing.get(job as usize - 3) != Some(&one.doing),
    }
}

/// The lemming a finger meant at a place of the level: the nearest within reach that can take the job.
pub fn meant(ram: &[u8], x: i32, y: i32, job: i32) -> Option<Lemming> {
    lemmings(ram)
        .filter(|one| can_take(one, job))
        .map(|one| (((x - one.x).pow(2) + (y - (one.y - MIDDLE)).pow(2)), one))
        .filter(|&(far, _)| far <= REACH * REACH)
        .min_by_key(|&(far, _)| far)
        .map(|(_, one)| one)
}

#[derive(Default)]
struct LemmingsHand {
    cursor: Cursor,
    pad: Pad,
    without: u32,
    frame: u64,
    bomb_at: Option<u64>,
    /// The drag under way: where it began, and the view then.
    dragged: Option<(Spot, i32)>,
}

impl LemmingsHand {
    fn tap(&mut self, ram: &[u8], spot: Spot, hold: bool) -> bool {
        if !in_level(ram) {
            return false;
        }
        if two_players(ram) {
            self.cursor.said.push_back("Taps work in the one-player game.".into());
            return false;
        }
        let (x, y) = (spot.x - FIELD, spot.y - FIELD);
        if y >= BAR_TOP {
            self.bar(ram, x, hold);
            return true;
        }
        if !(0..VIEW_W).contains(&x) || !(0..LEVEL_H).contains(&y) {
            return false;
        }
        let order = match meant(ram, x + view_x(ram), y, job(ram)) {
            Some(one) => Order::Give(one.at),
            None => Order::Move(x, y),
        };
        self.cursor.ask(order);
        true
    }

    fn bar(&mut self, ram: &[u8], x: i32, hold: bool) {
        if x >= BAR_MAP {
            return self.look((x - BAR_MAP) * 16);
        }
        let order = match (x >> 4).max(0) {
            // Lemmings come out faster or slower: 5 for a tap, all the way for a hold.
            place @ 0..=1 => {
                let way = place * 2 - 1;
                Order::Rate(if hold { if way > 0 { 99 } else { 0 } } else { rate(ram).0 + way * 5 })
            }
            place @ 2..=9 => Order::Job(place - 2),
            10 => Order::Pause,
            _ => {
                let again = self.bomb_at.take().is_some_and(|at| self.frame - at < TWICE);
                if !again {
                    self.bomb_at = Some(self.frame);
                    self.cursor.said.push_back("Tap the bomb again to blow up every lemming.".into());
                    return;
                }
                Order::Bomb
            }
        };
        self.cursor.ask(order);
    }

    /// The view, with a place of the level in the middle.
    fn look(&mut self, x: i32) {
        self.cursor.ask(Order::View(x - VIEW_W / 2));
    }

    /// A finger dragging: the level goes with it as fast as the game scrolls.
    fn drag(&mut self, ram: &[u8], from: Spot, now: Spot) -> bool {
        if !in_level(ram) || two_players(ram) || from.y - FIELD >= BAR_TOP {
            return false;
        }
        let view = match self.dragged {
            Some((began, view)) if began == from => view,
            _ => view_x(ram),
        };
        self.dragged = Some((from, view));
        self.cursor.ask(Order::View(view + from.x - now.x));
        true
    }
}

/// Whether a finger came down beside the console's own picture: the sides of widescreen are only to look at.
fn beside(touch: &Touch) -> bool {
    let down = match touch {
        Touch::Tap(spot) | Touch::Drags { from: spot, .. } => Some(spot),
        Touch::Lifted { way, .. } => way.first(),
        _ => None,
    };
    down.is_some_and(|spot| !(0..256).contains(&spot.x) || !(0..224).contains(&spot.y))
}

impl Hand for LemmingsHand {
    fn touch(&mut self, now: &Moment, touch: Touch) -> bool {
        if beside(&touch) {
            return false;
        }
        let ram = now.m.ram;
        match touch {
            Touch::Tap(spot) => self.tap(ram, spot, false),
            Touch::Drags { from, now } => self.drag(ram, from, now),
            Touch::Lifted { way, still: true } => way.first().is_some_and(|&spot| self.tap(ram, spot, true)),
            Touch::Lifted { way, .. } => {
                let (Some(&from), Some(&to)) = (way.first(), way.last()) else { return false };
                match self.dragged.take() {
                    None => {
                        let taken = self.drag(ram, from, to);
                        self.dragged = None;
                        taken
                    }
                    Some((from, view)) => {
                        // The view is on its way already: only the last of the way is new.
                        if !self.cursor.orders.is_empty() {
                            self.cursor.ask(Order::View(view + from.x - to.x));
                        }
                        true
                    }
                }
            }
            Touch::Press { what: "job", numbers: [job @ 0..=7, _] } => {
                self.cursor.ask(Order::Job(job));
                true
            }
            Touch::Press { what: "look", numbers: [x, _] } => {
                self.look(x);
                true
            }
            Touch::Press { what: "pause", .. } => {
                self.cursor.ask(Order::Pause);
                true
            }
            _ => false,
        }
    }

    fn right_stick(&mut self, at: [f32; 2]) {
        self.pad.stick = at;
    }

    fn left_stick(&mut self, at: [f32; 2]) {
        self.pad.left_stick = at;
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        self.frame += 1;
        let (without, more) = self.pad.frame(now.m.ram, held);
        self.without = without;
        // A slow push leaves out frames, but the player has the cursor.
        more | self.cursor.frame(now.m.ram, held & !without | more | without & WAYS)
    }

    fn without(&self) -> u32 {
        self.without
    }

    fn cancel(&mut self) {
        self.cursor.cancel();
        (self.bomb_at, self.dragged) = (None, None);
    }

    fn said(&mut self) -> Option<String> {
        self.cursor.said.pop_front()
    }

    fn busy(&self) -> bool {
        !self.cursor.orders.is_empty()
    }
}

pub static HANDS: Hands = Hands {
    label: "Tap to give jobs",
    hint: "Tap a job, then a lemming. Tap the ground to move the hand there. Drag to look left and right. Any button takes the hand back.",
    controls: "Tap a job on the bar, then tap a lemming: the hand goes to it and gives it the job. A tap on the ground only moves the hand; a drag, or a tap on the small map, moves the view. Slower and faster change by 5 at a tap; hold for all the way. The bomb wants two taps. Tap the paw prints to pause: you can still look round and choose a job. Any button of yours stops the hand.",
    on_with_touch: true,
    changes: &[],
    open: |_| Some(Box::new(LemmingsHand::default())),
};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_finger_means_the_nearest_lemming_that_can_take_the_job() {
        let one = Lemming { doing: 1, climber: true, ..Lemming::default() };
        assert!(!can_take(&one, 0) && can_take(&one, 1) && can_take(&one, 3));
        assert!(!can_take(&Lemming { doing: 0x12, ..one }, 5));
        assert!(!can_take(&Lemming { doing: 0x0c, ..one }, 7));
    }

    #[test]
    fn the_sides_of_widescreen_take_no_touch() {
        let at = |x, y| Spot { x, y, display: false };
        assert!([at(-1, 100), at(256, 190), at(100, -1), at(100, 224)].iter().all(|&spot| beside(&Touch::Tap(spot))));
        assert!([at(0, 0), at(255, 223)].iter().all(|&spot| !beside(&Touch::Tap(spot))));
        // Where a drag began counts, not where it went.
        assert!(beside(&Touch::Drags { from: at(-1, 100), now: at(100, 100) }));
        assert!(!beside(&Touch::Lifted { way: &[at(100, 100), at(-50, 100)], still: false }));
        assert!(!beside(&Touch::Press { what: "job", numbers: [0, 0] }));
    }
}
