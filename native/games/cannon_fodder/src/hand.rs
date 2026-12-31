// SPDX-License-Identifier: GPL-3.0-only
//! The squad led by the game's own buttons, for taps on the picture and on the page: the pointer steered to a place with
//! the directions, then A to go there, B to shoot, both for a grenade or a rocket, and Start for the bar. On a
//! controller the left stick walks, the right one aims and shoots, and X, no button of this game's, throws. It only reads work RAM.
//!
//! The directions move the pointer every frame, faster the longer one way is held, but the game acts on a press only at
//! its own step, every third frame or later. So A stays down until the game's note of it says it was taken.

use crate::phase::*;
use shared::nameentry::Prompt;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;
use std::collections::VecDeque;
use widescreen::Spot;

const UP: u32 = 1;
const DOWN: u32 = 2;
const LEFT: u32 = 4;
const RIGHT: u32 = 8;
const WAYS: u32 = UP | DOWN | LEFT | RIGHT;
const B: u32 = 16;
const C: u32 = 32;
const A: u32 = 64;
const START: u32 = 128;
const X: u32 = 1024;

/// How far from the middle of a thing a finger may land, in the game's pixels: about 6 mm at Zoom 4x on a 5.4-inch
/// screen. Vehicles and buildings are larger than a man.
const REACH: f64 = 14.0;
const REACH_LARGE: f64 = 22.0;
/// Frames one tap keeps the squad shooting at most; it stops when the enemy falls.
const VOLLEY: i32 = 90;
/// Two taps on the white flag count together within this many frames.
const TWICE: u64 = 180;
/// A rocket comes down this far below the pointer.
const ROCKET_LOW: i32 = 8;
/// Where on a vehicle the pointer goes to have the squad get in, from its middle, one after another: a man goes straight
/// at the pointer, and one way there can be blocked where the next is not.
const INTO: [[i32; 2]; 4] = [[0, 0], [-8, 0], [-8, 8], [8, 8]];
/// The letters of a mission's code as they are chosen on the game's screen for it; 0 for none yet.
const CODE: i32 = 0x280e;
/// The bar's parts as the game lists them for its pointer: where each is, in the console's picture.
const PARTS: i32 = 0x2a08;
const PART_BYTES: i32 = 16;
/// Less than this is a stick at rest.
const REST: f64 = 0.35;
/// How far ahead of the leader the left stick sends the squad, and how much of the way is left when the next order is due.
const AHEAD: f64 = 40.0;
const DUE: f64 = 18.0;
/// The same while the other stick shoots: each order takes the pointer away from the enemy for a moment.
const FAR_AHEAD: f64 = 72.0;
/// Near enough to stop at, and not on the leader himself: a press on him is no order.
const STOP: f64 = 15.0;
/// How far from the leader the pointer is to shoot, and to throw.
const AIM: f64 = 56.0;
const THROW_FAR: f64 = 88.0;
/// The pointer is on the stick's way within 20 degrees.
const ON_AIM: f64 = 0.939_692_620_785_908_4;
/// The same within 12 degrees, to walk; and the stick turned when it is more than 14 from the last order.
const ON_WAY: f64 = 0.978_147_600_733_805_6;
const TURNED: f64 = 0.970_295_726_275_996_5;

/// A place the pointer is steered to, which need not fall on a pixel.
#[derive(Clone, Copy, Debug, PartialEq)]
struct At {
    x: f64,
    y: f64,
}

impl From<Place> for At {
    fn from(p: Place) -> At {
        At { x: f64::from(p.x), y: f64::from(p.y) }
    }
}

fn at(x: i32, y: i32) -> At {
    At { x: f64::from(x), y: f64::from(y) }
}
fn far(a: At, b: At) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}

/// The map's place under a pixel of the console's picture.
fn on_map(ram: &[u8], x: i32, y: i32) -> Place {
    let v = view(ram);
    Place { x: x - FIELD_X + v.x, y: y + v.y }
}
/// The pointer's place for its tip on a place of the map.
fn pointer_for(ram: &[u8], to: At) -> At {
    let v = view(ram);
    At { x: to.x - f64::from(v.x) + f64::from(FIELD_X - TIP), y: to.y - f64::from(v.y) }
}
fn clamp(p: At) -> At {
    At {
        x: p.x.clamp(f64::from(POINTER_LEFT), f64::from(POINTER_RIGHT)),
        y: p.y.clamp(f64::from(POINTER_TOP), f64::from(POINTER_BOTTOM)),
    }
}

/// The directions that bring the pointer to a place of its own; 0 once it is there.
fn toward(ram: &[u8], to: At) -> u32 {
    let now = At::from(pointer(ram));
    let (dx, dy) = (to.x - now.x, to.y - now.y);
    let sign = |d: f64| i32::from(d > 0.0) - i32::from(d < 0.0);
    // As near as one more step would leave it: the slowest step is 2 pixels.
    let step = pointer_step(ram, sign(dx), sign(dy));
    let goes = |d: f64, by: i32| d.abs() * 2.0 > f64::from(by.abs());
    let across = if !goes(dx, step.x) { 0 } else if dx < 0.0 { LEFT } else { RIGHT };
    let down = if !goes(dy, step.y) { 0 } else if dy < 0.0 { UP } else { DOWN };
    across | down
}

/// A press of A would be a new order. A button still down is no new press, and an order too soon after the last would only
/// be added to it.
fn takes_order(ram: &[u8]) -> bool {
    !(down(ram, HELD_A) || down(ram, HELD_B) || press_taken(ram) || (order_fresh(ram) && !in_vehicle(ram)))
}

/// The middle of a man, a door or a vehicle on the map, from the left of its picture and its feet.
fn middle(one: &Thing) -> Place {
    if one.is_vehicle() {
        Place { x: one.x + 16, y: one.y - one.up - 13 }
    } else {
        Place { x: one.x + 8, y: one.y - one.up - 7 }
    }
}

/// Where the pointer goes for a grenade to come down at a place. The game gives a grenade one step in the air for every
/// 5 pixels to the pointer (and no fewer than 4), but it goes only about 4 a step and slower with each, so with the
/// pointer on the place itself it falls short by a third.
fn grenade_pointer(from: At, to: At) -> At {
    let hand = At { x: from.x + 3.0, y: from.y + 1.0 };
    let (dx, dy) = (to.x - hand.x, to.y - hand.y);
    let length = dx.hypot(dy);
    if length < 8.0 {
        return to;
    }
    let mut steps = 4.0;
    while steps < 40.0 && 4.15 * steps * (1.0 - (steps - 1.0) / 100.0) < length {
        steps += 1.0;
    }
    let by = (steps * 5.0 / length).max(1.0);
    At { x: hand.x + dx * by, y: hand.y + dy * by + 2.0 }
}
/// The pointer's place nearest to one it cannot reach, on the line from a place of the picture.
fn along(from: At, to: At) -> At {
    let room = |at: f64, d: f64, least: i32, most: i32| {
        if d > 0.0 {
            (f64::from(most) - at) / d
        } else if d < 0.0 {
            (f64::from(least) - at) / d
        } else {
            1.0
        }
    };
    let (dx, dy) = (to.x - from.x, to.y - from.y);
    let part = room(from.x, dx, POINTER_LEFT, POINTER_RIGHT).min(room(from.y, dy, POINTER_TOP, POINTER_BOTTOM)).min(1.0);
    if part > 0.0 {
        At { x: from.x + dx * part, y: from.y + dy * part }
    } else {
        clamp(to)
    }
}

/// What the hand was asked to do. Places are the map's, except where said.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Order {
    /// `into` is a vehicle of the player's, by its place in the game's list.
    Go { to: Place, into: Option<i32> },
    /// Shoots at a thing of the game's list as long as it is there, or at a place, for so many frames.
    Shoot { to: Place, at: i32, frames: i32 },
    /// Shoots at a place of the console's picture until told otherwise: where a finger is.
    Fire(Place),
    /// A grenade or a rocket; with neither named, the one the game has ready.
    Throw { to: Place, with: Option<Heavy> },
    Ready(Heavy),
    /// Something on the game's own bar, by a place of the picture; `twice` for the white flag.
    Bar { to: Place, twice: bool },
    /// The game's other screens: these buttons one after another.
    Press(&'static [u32]),
    /// The code of a mission, a letter after another, on the game's own screen for it.
    Code([u8; 5]),
}

/// A part of the bar: its place in work RAM and in the console's picture.
struct Part {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    at: i32,
}
fn part_at(ram: &[u8], x: i32, y: i32) -> Option<Part> {
    (0..32)
        .map(|n| PARTS + n * PART_BYTES)
        .take_while(|&at| ram.u8(at) == 0)
        .map(|at| Part { x: ram.u16(at + 4), w: ram.u16(at + 6), y: ram.u16(at + 8), h: ram.u16(at + 10), at })
        .find(|p| p.h < 200 && x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h)
}
/// What a part of the bar means here, by the routine behind it; the rest are the squads and their men.
fn bar_part(ram: &[u8], x: i32, y: i32) -> Option<&'static str> {
    part_at(ram, x, y).map(|part| match ram.u32(part.at + 12) {
        0x12424 => "flag",
        0x124a2 => "map",
        0x126a2 => "grenade",
        0x1278e => "rocket",
        _ => "squad",
    })
}

/// The thing a finger meant at a place of the map, the nearest within reach; a building is its door.
fn meant(ram: &[u8], to: Place) -> Option<Thing> {
    let (mut best, mut near) = (None, 1.0);
    for one in things(ram) {
        if !matches!(one.kind, "enemy" | "enemyVehicle" | "building" | "vehicle") {
            continue;
        }
        let d = far(to.into(), middle(&one).into()) / if one.kind == "enemy" { REACH } else { REACH_LARGE };
        if d <= near {
            (best, near) = (Some(one), d);
        }
    }
    best
}

/// What a tap on a place of the map asks for, with what the player chose to throw first.
fn order_for(ram: &[u8], to: Place) -> Order {
    if let Some(with) = armed() {
        return Order::Throw { to, with: Some(with) };
    }
    let Some(one) = meant(ram, to) else { return Order::Go { to, into: None } };
    let to = middle(&one);
    if one.kind == "vehicle" {
        Order::Go { to, into: (!in_vehicle(ram)).then_some(one.at) }
    } else if one.kind != "enemy" && heavy(ram).is_some() {
        Order::Throw { to, with: None }
    } else {
        Order::Shoot { to, at: one.at, frames: VOLLEY }
    }
}

/// The orders under way.
#[derive(Default)]
struct Orders {
    order: Option<Order>,
    age: i32,
    /// How far the order is, and since when.
    stage: i32,
    since: i32,
    count: i32,
    /// The screen, the count or the button from before.
    was: i32,
    from: Option<Place>,
    note: Option<&'static str>,
}

impl Orders {
    /// A new order takes the place of the last.
    fn ask(&mut self, order: Order) {
        let was = self.order.replace(order);
        // The finger only moved: the shooting goes on.
        if matches!((was, order), (Some(Order::Fire(_)), Order::Fire(_))) {
            self.age = 1;
        } else {
            self.fresh();
        }
    }
    fn fresh(&mut self) {
        (self.age, self.stage, self.since, self.count, self.was, self.from) = (0, 0, 0, 0, 0, None);
    }
    fn cancel(&mut self) {
        self.order = None;
        self.fresh();
    }
    fn done(&mut self) -> u32 {
        self.cancel();
        0
    }
    fn give_up(&mut self, note: &'static str) -> u32 {
        self.note = Some(note);
        self.done()
    }
    fn next(&mut self, stage: i32) {
        (self.stage, self.since) = (stage, self.age);
    }
    fn waited(&self) -> i32 {
        self.age - self.since
    }
    fn tap(&mut self, mask: u32, stage: i32) -> u32 {
        self.next(stage);
        mask
    }

    /// The buttons for the frame that follows. A button of the player's own takes the pointer back.
    fn frame(&mut self, ram: &[u8], held: bool) -> u32 {
        let Some(order) = self.order else { return 0 };
        self.age += 1;
        if held {
            return self.done();
        }
        match order {
            Order::Press(buttons) => return self.press(ram, buttons),
            Order::Bar { to, twice } => return self.bar(ram, to, twice),
            Order::Code(letters) => return self.code(ram, &letters),
            _ => {}
        }
        // Nothing takes longer than this; a finger that stays down is let go when it lifts.
        let patience = if matches!(order, Order::Fire(_) | Order::Go { .. }) { 1500 } else { 300 };
        if !in_play(ram) || self.age > patience {
            return self.done();
        }
        match order {
            Order::Go { to, into: None } => self.go(ram, to),
            Order::Go { into: Some(vehicle), .. } => self.get_in(ram, vehicle),
            Order::Shoot { to, at, frames } => self.shoot(ram, to, at, frames),
            Order::Fire(p) => B | toward(ram, clamp(at(p.x - TIP, p.y))),
            Order::Throw { to, with } => self.throw_at(ram, to, with),
            Order::Ready(what) => match self.ready(ram, what) {
                Some(press) => press,
                None => self.done(),
            },
            Order::Press(_) | Order::Bar { .. } | Order::Code(_) => 0,
        }
    }

    fn get_in(&mut self, ram: &[u8], vehicle: i32) -> u32 {
        // The man walks to it and climbs in by himself; nothing more to press then.
        let one = thing(ram, vehicle);
        let Some((one, &[x, y])) = one.zip(INTO.get(self.count as usize)).filter(|_| !in_vehicle(ram)) else {
            return if one.is_some() && !in_vehicle(ram) { self.give_up("The squad cannot get to it from here.") } else { self.done() };
        };
        if self.stage == 2 {
            // On his way still, or stopped by something: then the next place.
            if self.waited() >= 30 && leader(ram).is_none_or(|now| far(leader_target(ram).into(), now.into()) <= 3.0) {
                self.count += 1;
                self.next(0);
            }
            return 0;
        }
        let m = middle(&one);
        self.press_at(ram, clamp(pointer_for(ram, at(m.x + x, m.y + y))))
    }

    /// The pointer to a place of its own and A there, until the game has acted on it: stage 2 then.
    fn press_at(&mut self, ram: &[u8], to: At) -> u32 {
        if self.stage == 1 {
            if !press_taken(ram) && self.waited() < 30 {
                return A;
            }
            self.next(2);
            return 0;
        }
        let ways = toward(ram, to);
        if ways != 0 {
            return ways;
        }
        if !takes_order(ram) {
            return 0;
        }
        self.tap(A, 1)
    }

    fn go(&mut self, ram: &[u8], to: Place) -> u32 {
        let there = pointer_for(ram, to.into());
        let near = clamp(there);
        if self.stage == 2 {
            if (near.x - there.x).abs() + (near.y - there.y).abs() <= 2.0 {
                return self.done();
            }
            // The place is outside the picture: as the squad and the view go there, the order is given again.
            self.from = self.from.or_else(|| leader(ram));
            if self.waited() < 40 {
                return toward(ram, near);
            }
            if !leader(ram).zip(self.from).is_some_and(|(now, from)| far(now.into(), from.into()) >= 6.0) {
                return self.give_up("The squad cannot get there by itself.");
            }
            self.from = None;
            self.next(0);
        }
        self.press_at(ram, near)
    }

    fn shoot(&mut self, ram: &[u8], to: Place, target: i32, frames: i32) -> u32 {
        let one = thing(ram, target);
        if target >= 0 && one.is_none() {
            return self.done();
        }
        let to = clamp(pointer_for(ram, one.map_or(to, |one| middle(&one)).into()));
        if far(to, pointer(ram).into()) < 14.0 && self.stage == 0 {
            self.next(1);
        }
        if self.stage != 0 && self.waited() > frames {
            return self.done();
        }
        toward(ram, to) | if self.stage != 0 { B } else { 0 }
    }

    /// The button that makes a weapon the one B with A throws; none once it is.
    fn ready(&mut self, ram: &[u8], what: Heavy) -> Option<u32> {
        if weapon(ram) == what || count_of(ram, what) == 0 || self.waited() > 40 {
            return None;
        }
        // One press, seen by the game at its next step.
        Some(if down(ram, HELD_C) || self.count != 0 {
            0
        } else {
            self.count += 1;
            C
        })
    }

    fn throw_at(&mut self, ram: &[u8], to: Place, with: Option<Heavy>) -> u32 {
        if self.stage == 0 {
            let what = with.or_else(|| heavy(ram));
            let Some(what) = what.filter(|&what| count_of(ram, what) != 0) else {
                return self.give_up(match what {
                    Some(Heavy::Rocket) => "No rockets left.",
                    Some(Heavy::Grenade) => "No grenades left.",
                    None => "No grenades or rockets.",
                });
            };
            if let Some(press) = self.ready(ram, what) {
                return press;
            }
            self.next(1);
        }
        let total = count_of(ram, Heavy::Grenade) + count_of(ram, Heavy::Rocket);
        let Some(from) = leader(ram) else { return self.done() };
        let goal = if weapon(ram) == Heavy::Grenade { grenade_pointer(from.into(), to.into()) } else { at(to.x, to.y - ROCKET_LOW) };
        let ways = toward(ram, clamp(along(pointer_for(ram, from.into()), pointer_for(ram, goal))));
        if self.stage == 1 {
            if ways != 0 {
                return ways;
            }
            self.was = total;
            self.next(2);
        }
        // B alone first: A in the same frame would be an order to go.
        if self.stage == 2 {
            if firing(ram) && !down(ram, HELD_A) {
                self.next(3);
            }
            return B;
        }
        if self.stage == 3 {
            if throw_asked(ram) || total < self.was {
                self.next(4);
            }
            return A | B;
        }
        // Until it has left.
        if total < self.was || self.waited() > 90 {
            return self.done();
        }
        B | ways
    }

    fn bar(&mut self, ram: &[u8], to: Place, twice: bool) -> u32 {
        if !in_phase(ram) || self.age > 400 {
            return self.done();
        }
        let open = bar_open(ram);
        let waited = self.waited();
        match self.stage {
            0 if open => self.tap(0, 2),
            0 => self.tap(START, 1),
            1 => {
                // Two frames down; then until the game opened it.
                if waited < 3 && !open {
                    return START;
                }
                if !open || down(ram, HELD_START) || gliding(ram) {
                    return if waited > 60 { self.done() } else { 0 };
                }
                self.tap(0, 2)
            }
            2 => {
                if gliding(ram) || waited < 3 {
                    return 0;
                }
                let now = pointer(ram);
                let x = now.x + TIP;
                let part = part_at(ram, to.x, to.y).filter(|_| open);
                if part.is_some() {
                    self.count += 1;
                }
                let Some(part) = part.filter(|_| self.count <= 24) else { return self.tap(START, 5) };
                let level = now.y >= part.y && now.y <= part.y + part.h;
                let inside = level && x >= part.x && x <= part.x + part.w;
                // A list of men is one part with a row of 12 pixels a man.
                if inside && (part.h <= 24 || (now.y - to.y).abs() <= 6) {
                    return self.tap(A, 3);
                }
                let way = if level && !inside {
                    if x > to.x { LEFT } else { RIGHT }
                } else if now.y > to.y {
                    UP
                } else {
                    DOWN
                };
                self.tap(way, 2)
            }
            3 => {
                if waited < 4 {
                    A
                } else if waited < 9 {
                    0
                } else if !twice {
                    self.tap(0, 4)
                } else if waited < 13 {
                    A
                } else {
                    self.tap(0, 4)
                }
            }
            4 if waited < 8 => 0,
            4 if open => self.tap(START, 5),
            4 => self.done(),
            _ if waited < 3 => START,
            _ => self.done(),
        }
    }

    fn press(&mut self, ram: &[u8], buttons: &[u32]) -> u32 {
        if self.age == 1 {
            self.was = screen(ram);
        }
        let button = buttons.get(self.stage as usize);
        // The game's own map leaves the bar open behind it.
        if button.is_none() && in_phase(ram) && !in_play(ram) && self.age < 120 {
            if bar_open(ram) && self.count == 0 {
                self.count = self.age;
            }
            return if self.count != 0 && self.age - self.count < 3 { START } else { 0 };
        }
        let Some(&button) = button else { return self.done() };
        if self.age > 120 || (self.stage != 0 && screen(ram) != self.was) {
            return self.done();
        }
        let waited = self.waited();
        if waited <= 3 {
            return button;
        }
        // The pointer of the hill glides from one picture to the other.
        if waited >= 8 && !gliding(ram) {
            self.next(self.stage + 1);
        }
        0
    }

    /// Up and down change the letter under the pointer by one, right goes to the next, A takes the code.
    fn code(&mut self, ram: &[u8], letters: &[u8; 5]) -> u32 {
        if screen(ram) != LOAD || self.age > 1500 {
            return self.done();
        }
        let waited = self.waited();
        if waited <= 2 {
            return self.was as u32;
        }
        if waited < 8 || gliding(ram) {
            return 0;
        }
        // `was` is the button of this turn, `count` the letter under the pointer.
        let now = ram.u8(CODE + self.count);
        let want = i32::from(letters[self.count as usize]);
        if now != want {
            let steps = (want - now.max(65) + 26) % 26;
            self.was = if now == 0 || steps <= 13 { UP } else { DOWN } as i32;
        } else if self.count < 4 {
            self.was = RIGHT as i32;
            self.count += 1;
        } else {
            if self.was == A as i32 {
                return self.done();
            }
            self.was = A as i32;
        }
        self.next(self.stage + 1);
        0
    }
}

#[derive(Default)]
struct Squad {
    phase: Option<i32>,
    /// What was asked by touch, and the throw of the controller's button.
    touch: Orders,
    throwing: Orders,
    said: VecDeque<String>,
    /// Frames of play so far, and the one of the last tap on the white flag.
    frames: u64,
    flag: Option<u64>,
    /// The right stick, and the way a stick last pointed, until the directions or a tap moved the pointer.
    stick: [f32; 2],
    left_stick: [f32; 2],
    last: Option<At>,
    /// The way the left stick last sent the squad, until it was let go and the squad was stopped.
    sent: Option<At>,
    walking: bool,
    /// Its press of A is under way.
    pressing: bool,
    threw: bool,
    hidden: u32,
}

/// The way a stick points, as one step long; none for a stick at rest.
fn way_of(stick: [f32; 2]) -> Option<At> {
    let (x, y) = (f64::from(stick[0]), f64::from(stick[1]));
    let length = x.hypot(y);
    (length > REST).then(|| At { x: x / length, y: y / length })
}
fn ahead(from: At, way: At, by: f64) -> At {
    At { x: from.x + way.x * by, y: from.y + way.y * by }
}
fn dot(a: At, b: At) -> f64 {
    a.x * b.x + a.y * b.y
}
/// How far the pointer's tip is from a place of the map, and the way there.
fn tip_from(ram: &[u8], from: At) -> (f64, At) {
    let p = pointer(ram);
    let tip = At::from(on_map(ram, p.x + TIP, p.y));
    let off = far(tip, from);
    (off, At { x: (tip.x - from.x) / off, y: (tip.y - from.y) / off })
}
/// The middle of the man the squad follows.
fn chest(leader: Place) -> At {
    at(leader.x + 8, leader.y - 7)
}

impl Squad {
    // A tap can arrive before the first frame of a new phase.
    fn follow_phase(&mut self, ram: &[u8]) {
        let phase = current_phase(ram);
        if self.phase.is_some() && self.phase != phase {
            self.cancel();
            self.last = None;
            self.said.clear();
            self.touch.note = None;
            self.throwing.note = None;
        }
        self.phase = phase;
    }

    fn say(&mut self, line: impl Into<String>) {
        self.said.push_back(line.into());
    }

    /// Chooses a weapon for the next tap, or puts it away when it was chosen already.
    fn arm(&mut self, ram: &[u8], what: Heavy) {
        let was = armed();
        set_armed(None);
        if was == Some(what) {
            return;
        }
        let rocket = what == Heavy::Rocket;
        if count_of(ram, what) == 0 {
            return self.say(if rocket { "No rockets left." } else { "No grenades left." });
        }
        set_armed(Some(what));
        self.say(if rocket { "Now tap where to fire the rocket." } else { "Now tap where to throw the grenade." });
    }

    /// The throw button: where the stick points, else where the pointer is.
    fn throw(&mut self, ram: &[u8], way: Option<At>) {
        let p = pointer(ram);
        let to = match way.zip(leader(ram)) {
            Some((way, from)) => {
                let to = ahead(chest(from), way, THROW_FAR);
                Place { x: to.x.round() as i32, y: to.y.round() as i32 }
            }
            None => on_map(ram, p.x + TIP, p.y),
        };
        self.throwing.ask(Order::Throw { to, with: None });
        self.stand();
    }

    /// Forgets what the left stick had under way.
    fn stand(&mut self) {
        (self.sent, self.walking, self.pressing) = (None, false, false);
    }

    /// A press of A under way: down until the game has acted on it.
    fn hold_a(&mut self, ram: &[u8]) -> u32 {
        self.pressing &= !press_taken(ram);
        if self.pressing { A } else { 0 }
    }

    /// Another order is needed: the stick turned, or the squad is nearly where it was sent.
    fn is_due(&self, ram: &[u8], way: At, leader: Place) -> bool {
        self.sent.is_none_or(|sent| dot(sent, way) < TURNED) || far(leader_target(ram).into(), leader.into()) < DUE
    }

    /// Keeps the pointer a little ahead of the leader, and sends the squad there.
    fn walk(&mut self, ram: &[u8], way: At, by: f64) -> u32 {
        let Some(leader) = leader(ram) else { return 0 };
        let feet = at(leader.x + 6, leader.y);
        let ways = toward(ram, clamp(pointer_for(ram, ahead(feet, way, by))));
        self.walking = true;
        let press = self.hold_a(ram);
        if press != 0 || !self.is_due(ram, way, leader) {
            return press | ways;
        }
        // On the way there already is good enough: the squad turns with the pointer.
        let (off, there) = tip_from(ram, feet);
        if off < by / 2.0 || dot(there, way) < ON_WAY || !takes_order(ram) {
            return ways;
        }
        (self.sent, self.pressing) = (Some(way), true);
        A | ways
    }

    /// The left stick was let go: the squad is told to stop where it is, unless it is nearly there.
    fn stop(&mut self, ram: &[u8]) -> u32 {
        if !self.walking {
            return 0;
        }
        let press = self.hold_a(ram);
        if press != 0 {
            return press;
        }
        let on = self.sent.zip(leader(ram)).filter(|&(_, leader)| far(leader_target(ram).into(), leader.into()) >= STOP + 4.0);
        let Some((way, leader)) = on else {
            self.stand();
            return 0;
        };
        let near = clamp(pointer_for(ram, ahead(at(leader.x + 6, leader.y), way, STOP)));
        if far(near, pointer(ram).into()) > 5.0 || !takes_order(ram) {
            return toward(ram, near);
        }
        self.pressing = true;
        A
    }

    fn aim(&mut self, ram: &[u8], way: At, left: Option<At>) -> u32 {
        let Some(from) = leader(ram) else { return 0 };
        match left {
            Some(left) if self.pressing || self.is_due(ram, left, from) => return self.walk(ram, left, FAR_AHEAD),
            Some(_) => {}
            None => {
                let stop = self.stop(ram);
                if stop != 0 {
                    return stop;
                }
            }
        }
        let middle = chest(from);
        let ways = toward(ram, clamp(pointer_for(ram, ahead(middle, way, AIM))));
        let (off, there) = tip_from(ram, middle);
        if off > 14.0 && dot(there, way) > ON_AIM && !down(ram, HELD_A) {
            B | ways
        } else {
            ways
        }
    }

    fn ready_if_armed(&mut self, what: Heavy) {
        if armed().is_some() {
            self.touch.ask(Order::Ready(what));
        }
    }

    fn tap(&mut self, ram: &[u8], Spot { x, y, .. }: Spot) -> bool {
        if !(0..SCREEN_W).contains(&x) || !(0..SCREEN_H).contains(&y) || mouse(ram) {
            return false;
        }
        if !in_phase(ram) {
            // The hill has a picture to load a code with at its left top, and one to be told a code at its right.
            let hill = screen(ram) == HILL && y < 40;
            if screen(ram) == LOAD {
                return false;
            }
            self.touch.ask(Order::Press(if hill && x < 48 {
                &[LEFT, A]
            } else if hill && x >= 272 {
                &[RIGHT, A]
            } else {
                &[START]
            }));
        } else if !in_play(ram) {
            // The game's own map, "mission complete" and the like: Start goes on.
            self.touch.ask(Order::Press(&[START]));
        } else if x < BAR_W {
            return self.tap_bar(ram, Place { x, y });
        } else {
            self.touch.ask(order_for(ram, on_map(ram, x, y)));
            set_armed(None);
        }
        true
    }

    fn tap_bar(&mut self, ram: &[u8], to: Place) -> bool {
        match bar_part(ram, to.x, to.y) {
            None => return false,
            Some(part @ ("grenade" | "rocket")) => {
                let what = if part == "rocket" { Heavy::Rocket } else { Heavy::Grenade };
                self.arm(ram, what);
                self.ready_if_armed(what);
            }
            Some("flag") => {
                let again = self.flag.is_some_and(|at| self.frames - at < TWICE);
                self.flag = (!again).then_some(self.frames);
                if again {
                    self.touch.ask(Order::Bar { to, twice: true });
                } else {
                    self.say("Tap the white flag again to give up this phase.");
                }
            }
            Some(_) => self.touch.ask(Order::Bar { to, twice: false }),
        }
        true
    }

    /// A finger that stays down: the squad shoots where it is.
    fn fire(&mut self, ram: &[u8], Spot { x, y, .. }: Spot) -> bool {
        if !in_play(ram) {
            return false;
        }
        self.touch.ask(Order::Fire(Place { x: x.max(BAR_W), y }));
        true
    }
}

impl Hand for Squad {
    fn touch(&mut self, now: &Moment, touch: Touch) -> bool {
        let ram = &now.m.ram[..];
        self.follow_phase(ram);
        match touch {
            Touch::Tap(spot) => self.tap(ram, spot),
            Touch::Rests(spot) => spot.x >= BAR_W && self.fire(ram, spot),
            Touch::Drags { from, now } => from.x >= BAR_W && self.fire(ram, now),
            Touch::Gone => {
                if matches!(self.touch.order, Some(Order::Fire(_))) {
                    self.touch.cancel();
                }
                true
            }
            Touch::Lifted { .. } => true,
            Touch::Map { x, y } if in_play(ram) => {
                let to = Place { x, y };
                let there = pointer_for(ram, to.into());
                let near = clamp(there);
                // Out of the game's picture nothing can be shot at: the squad goes towards it.
                let seen = (near.x - there.x).abs() + (near.y - there.y).abs() < 24.0;
                self.touch.ask(if seen { order_for(ram, to) } else { Order::Go { to, into: None } });
                if seen {
                    set_armed(None);
                }
                true
            }
            Touch::Press { what: "arm", numbers: [number, _] } if in_play(ram) => {
                if let Some(what) = u8::try_from(number).ok().and_then(Heavy::of) {
                    self.arm(ram, what);
                    self.ready_if_armed(what);
                }
                true
            }
            Touch::Map { .. } | Touch::Press { .. } => false,
        }
    }

    fn right_stick(&mut self, at: [f32; 2]) {
        self.stick = at;
    }

    fn left_stick(&mut self, at: [f32; 2]) {
        self.left_stick = at;
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let ram = &now.m.ram[..];
        self.follow_phase(ram);
        self.frames += 1;
        let press = held & X != 0;
        let pressed = press && !self.threw;
        self.threw = press;
        self.hidden = X;
        let mut out = 0;
        let mut aiming = false;
        if in_play(ram) {
            let [right, left] = [self.stick, self.left_stick].map(way_of);
            let way = right.or(left);
            if pressed && self.throwing.order.is_none() {
                self.throw(ram, way.or(self.last));
            }
            if self.throwing.order.is_some() {
                // The throw has the pad to itself.
                self.hidden = !0;
                return self.throwing.frame(ram, false);
            }
            // The player's own A or B while a stick is pushed is the player's.
            if let Some(way) = way.filter(|_| held & (A | B) == 0) {
                self.last = Some(way);
                self.hidden |= WAYS;
                out = if right.is_some() { self.aim(ram, way, left) } else { self.walk(ram, way, AHEAD) };
                aiming = true;
            } else {
                let touched = self.touch.order.is_some();
                if held & WAYS != 0 || touched {
                    self.last = None;
                }
                if held & !X != 0 || touched {
                    self.stand();
                }
                out = self.stop(ram);
            }
        } else {
            self.stand();
            self.throwing.cancel();
        }
        out | self.touch.frame(ram, held & !X != 0 || aiming)
    }

    fn without(&self) -> u32 {
        self.hidden
    }

    fn cancel(&mut self) {
        self.touch.cancel();
        self.throwing.cancel();
        self.stand();
        self.flag = None;
        set_armed(None);
    }

    fn said(&mut self) -> Option<String> {
        self.said.pop_front().or_else(|| self.touch.note.take().or_else(|| self.throwing.note.take()).map(Into::into))
    }

    /// The screen for a mission's code: typed in one go with a keyboard.
    fn prompt(&self, now: &Moment) -> Option<Prompt> {
        let ram = &now.m.ram[..];
        (screen(ram) == LOAD && !mouse(ram)).then(|| Prompt {
            label: "Mission code",
            hint: "5 letters".into(),
            letters: "ABCDEFGHIJKLMNOPQRSTUVWXYZ".into(),
            longest: 5,
            text: String::new(),
        })
    }

    fn typed(&mut self, now: &Moment, text: &str) -> String {
        self.follow_phase(&now.m.ram[..]);
        let letters: Vec<u8> = text.to_ascii_uppercase().bytes().filter(u8::is_ascii_uppercase).collect();
        match <[u8; 5]>::try_from(letters) {
            Ok(code) => self.touch.ask(Order::Code(code)),
            Err(_) => self.say("A mission code has 5 letters."),
        }
        String::new()
    }
}

pub static HANDS: Hands = Hands {
    label: "Tap to lead the squad",
    hint: "Tap the ground to go there, an enemy to shoot. Hold a finger down to keep shooting. Any button takes the pointer back.",
    controls: "Tap the ground and the squad goes there. Tap an enemy and it shoots. Hold a finger down, and slide it, to keep shooting where the finger is. Tap the grenade or the rocket on the bar, then tap where it goes; with one in hand, a tap on a building or an enemy vehicle throws it too. Tap your own vehicle to get in, and again to get out. Tap a man's name on the bar to pick him, then the squad's badge to split the squad. The white flag wants two taps. A tap goes on through the game's other screens. Any button of yours stops all this.",
    on_with_touch: true,
    changes: &[],
    open: |_| Some(Box::new(Squad::default())),
};
