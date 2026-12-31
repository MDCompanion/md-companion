// SPDX-License-Identifier: GPL-3.0-only
//! Herzog Zwei by touch, by the console's buttons only: the jet flown to a tapped place, a unit lifted or dropped there,
//! and a unit bought through the game's own order menu. Each frame the pilot or the buyer reads player 1's mech in work RAM
//! and answers with the buttons to hold, as a player would; any press of the player's own stops it. The game's speed, fuel
//! and dangers stay as they are: there is no jump.
//!
//! How the game reads the pad (the public hz-engine port: mech_update.c mech_buttons, mech_steer, order_menu.c
//! order_menu_input, checked on the running game): A as a robot takes off; A as a jet lifts the own unit under it, or else
//! lands; A while carrying drops the unit (only on open ground: the game refuses elsewhere, silently). Held A as a jet over
//! the own HQ or outpost collects a unit that is ready. C opens and closes the order menu; in it Up and Down pick the row
//! (unit, order, radar), Left and Right step the unit or order through what this battlefield sells, and A buys (the money
//! goes at once, the unit is built at the HQ over time). Every button acts on its press, so a held button is let go before
//! it is pressed again.

use crate::figures::UNIT_STATS;
use crate::panels::*;
use shared::Bytes;

pub const UP: u32 = 1;
pub const DOWN: u32 = 2;
pub const LEFT: u32 = 4;
pub const RIGHT: u32 = 8;
const C: u32 = 32;
const A: u32 = 64;

/// Player 1's mech record (the port's game.h, hz.sym).
const M: i32 = MECHS[0];
/// The low byte of mech_speed ($24), the part the steering changes.
const SPEED: i32 = 0x25;
const ROW: i32 = 0x48;
/// Row, unit and order as the menu shows them stand one byte after those chosen.
const SHOWN: i32 = 1;
/// obj_size in a unit record.
const UNIT_SIZE_AT: i32 = 0x0c;
/// mech_form: 0 robot, 1 jet, 2 jet carrying.
const ROBOT: i32 = 0;
const CARRYING: i32 = 2;

/// ROM tables (hz.sym): UnitAvailByMap (a word a battlefield), OrderInfo ($10 an order: fee +$A).
const AVAIL_BY_MAP: i32 = 0x5de00;
const ORDER_INFO: i32 = 0x5de20;

/// The mech's middle is this far from its record's place (a 32-pixel sprite).
const HALF: i32 = 16;
/// The mech's middle this close to a place, in pixels on each axis, is there.
const NEAR: i32 = 24;
/// For a lift the jet's middle must be over the unit's (the game's reach is the unit's size less than 48 pixels).
const LIFT_NEAR: i32 = 10;
/// A direction is pressed when the place lies within this share of it (8 ways: about 22 degrees either side).
const SLANT: f64 = 0.42;
/// A whole errand gives up after this many frames (30 seconds).
const GIVE_UP: i32 = 1800;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Errand {
    #[default]
    Fly,
    Lift,
    Drop,
}

pub struct Mech {
    /// Its middle in world pixels.
    pub x: i32,
    pub y: i32,
    form: i32,
    pub menu: bool,
    pub destroyed: bool,
}

pub fn mech(ram: &[u8]) -> Mech {
    let flags = ram.u8(M + FLAGS);
    Mech {
        x: ram.u16(M + X) + HALF,
        y: ram.u16(M + Y) + HALF,
        form: ram.u16(M + FORM),
        menu: flags & MENU_OPEN != 0,
        destroyed: flags & DESTROYED != 0,
    }
}

/// The directions (8 ways) toward (dx, dy); 0 when within `near` on both axes.
fn toward(dx: i32, dy: i32, near: i32) -> u32 {
    let (ax, ay) = (dx.abs(), dy.abs());
    if ax <= near && ay <= near {
        return 0;
    }
    let across = if f64::from(ax) <= f64::from(ay) * SLANT { 0 } else if dx > 0 { RIGHT } else { LEFT };
    let down = if f64::from(ay) <= f64::from(ax) * SLANT { 0 } else if dy > 0 { DOWN } else { UP };
    across | down
}

/// How far from a tap the unit to lift may stand, in world pixels.
const LIFT_REACH: i32 = 40;

/// Where to fly the jet's middle to lift the nearest own unit on the ground round (x, y). The game lifts a unit whose
/// place + 8 lies within the mech's place + (48 - the unit's size) on both axes (the port's `liftable`): the middle of that
/// window, for the mech's middle.
fn lift_place(ram: &[u8], x: i32, y: i32) -> Option<(i32, i32)> {
    let (mut best, mut least) = (None, LIFT_REACH * LIFT_REACH);
    for i in 0..SIDE_UNITS {
        let at = UNIT_LISTS[0] + i * UNIT_SIZE;
        // Active, not carried.
        if ram.u8(at + FLAGS) & 0x88 != 0x80 {
            continue;
        }
        let (ux, uy) = (ram.u16(at + X) + 8, ram.u16(at + Y) + 8);
        let far = (ux - x).pow(2) + (uy - y).pow(2);
        if far <= least {
            least = far;
            let lead = HALF - ((0x30 - ram.u8(at + UNIT_SIZE_AT)) >> 1);
            best = Some((ux + lead, uy + lead));
        }
    }
    best
}

#[derive(Clone, Copy, Default, PartialEq)]
enum Flight {
    TakeOff,
    #[default]
    Fly,
    Settle,
    Release,
    Act,
    Check,
}

/// How a frame of the pilot or the buyer went: the buttons to hold, or its end, with a line for the player where there is
/// something to say.
type Step = Result<u32, Option<String>>;

fn end<T>(why: &str) -> Result<T, Option<String>> {
    Err(Some(why.into()))
}

/// Flies player 1's jet to a place by the pad, then does the errand there: nothing (`Fly`), A to lift the own unit under it
/// or collect one that is ready at an own base (`Lift`, held until the jet carries it), or A to put down what it carries
/// (`Drop`).
#[derive(Default)]
pub struct Pilot {
    errand: Errand,
    goal: (i32, i32),
    /// How close counts as there: a unit is lifted only from just over it.
    near: i32,
    phase: Flight,
    frames: i32,
    step: i32,
}

impl Pilot {
    /// To world place (x, y).
    pub fn new(errand: Errand, x: i32, y: i32) -> Pilot {
        let near = if errand == Errand::Lift { LIFT_NEAR } else { NEAR };
        Pilot { errand, goal: (x.clamp(0, WORLD - 1), y.clamp(0, WORLD - 1)), near, ..Pilot::default() }
    }

    /// To the own unit nearest to (x, y).
    pub fn lift(ram: &[u8], x: i32, y: i32) -> Option<Pilot> {
        lift_place(ram, x, y).map(|(x, y)| Pilot::new(Errand::Lift, x, y))
    }

    fn go(&mut self, phase: Flight) {
        (self.phase, self.step) = (phase, 0);
    }

    fn pad(&mut self, ram: &[u8], held: u32) -> Step {
        if held != 0 {
            return end("Stopped: the pad has the jet.");
        }
        let me = mech(ram);
        if me.destroyed {
            return end("Stopped: your mech is down.");
        }
        if me.menu {
            return end("Stopped: the order menu is open.");
        }
        self.frames += 1;
        if self.frames > GIVE_UP {
            return end("Could not get there in 30 seconds.");
        }
        let dirs = toward(self.goal.0 - me.x, self.goal.1 - me.y, self.near);
        self.step += 1;
        match self.phase {
            // A as a robot takes off; let go once the form has changed, or press again after a pause.
            Flight::TakeOff if me.form != ROBOT => self.go(Flight::Fly),
            Flight::TakeOff if self.step > 90 => return end("The robot cannot take off here."),
            Flight::TakeOff => return Ok(if self.step % 20 < 4 { A } else { 0 }),
            Flight::Fly if me.form == ROBOT => self.go(Flight::TakeOff),
            Flight::Fly if dirs != 0 => return Ok(dirs),
            Flight::Fly => self.go(Flight::Settle),
            // No direction: the jet slows by 4 a frame. Once still, back to flying if it drifted off.
            Flight::Settle if ram.u8(M + SPEED) != 0 && self.step < 120 => {}
            Flight::Settle if dirs != 0 => self.go(Flight::Fly),
            Flight::Settle => match self.errand {
                Errand::Fly => return Err(None),
                Errand::Drop if me.form != CARRYING => return end("The jet carries nothing to drop."),
                Errand::Lift if me.form == CARRYING => return end("The jet already carries a unit."),
                _ => self.go(Flight::Act),
            },
            // A held until the game shows it took it (collecting at a base needs it held).
            Flight::Act if (self.errand == Errand::Lift) == (me.form == CARRYING) => self.go(Flight::Release),
            Flight::Act if self.step > if self.errand == Errand::Lift { 150 } else { 10 } => self.go(Flight::Check),
            Flight::Act => return Ok(A),
            Flight::Release => return end(if self.errand == Errand::Lift { "Lifted." } else { "Put down." }),
            Flight::Check => {
                return end(match (self.errand, me.form) {
                    (Errand::Drop, _) => "Can't drop the unit here. Try open ground.",
                    (_, ROBOT) => "Nothing of yours to lift there: the jet landed.",
                    _ => "Nothing of yours to lift there.",
                })
            }
        }
        Ok(0)
    }
}

/// What a battlefield's order menu sells, read from the ROM's tables (hz.sym; prices as the menu shows them, in G).
#[derive(Clone)]
pub struct ShopItem {
    pub r#type: i32,
    pub name: String,
    pub price: i32,
    pub orders: Vec<ShopOrder>,
}
say::fields!(ShopItem { r#type, name, price, orders });

#[derive(Clone)]
pub struct ShopOrder {
    pub order: i32,
    pub name: String,
    pub fee: i32,
}
say::fields!(ShopOrder { order, name, fee });

impl ShopItem {
    /// The price with its cheapest order.
    pub fn least(&self) -> i32 {
        self.price + self.orders.iter().map(|o| o.fee).min().unwrap_or(0)
    }
}

pub fn shop(rom: &[u8], map: i32) -> Vec<ShopItem> {
    if (rom.len() as i32) < ORDER_INFO + 0x100 {
        return Vec::new();
    }
    let avail = rom.u16(AVAIL_BY_MAP + (map & 7) * 2);
    let bits = |mask: i32| (0..16).filter(move |n| mask >> n & 1 != 0);
    let item = |kind: i32| {
        let at = UNIT_STATS + kind * 0x20;
        let order = |order: i32| ShopOrder { order, name: order_name(order), fee: rom.u16(ORDER_INFO + order * 0x10 + 0x0a) * MONEY_SHOWN };
        ShopItem { r#type: kind, name: unit_name(kind), price: rom.u16(at + 8) * MONEY_SHOWN, orders: bits(rom.u16(at + 0x1e)).map(order).collect() }
    };
    bits(avail).map(item).collect()
}

#[derive(Clone, Copy, Default, PartialEq)]
enum Buying {
    #[default]
    Open,
    UnitRow,
    Unit,
    OrderRow,
    Order,
    Buy,
    Close,
}

/// Buys a unit with an order through the order menu, by the pad: C to open it, Up or Down to the unit row, Right until the
/// unit is the one asked for, Down, Right until the order is, A, then C to close it. Each press is let go and the menu read
/// again before the next. A unit or order the menu never comes round to is refused by name.
#[derive(Default)]
pub struct Buyer {
    kind: i32,
    order: i32,
    /// Frames until the next press: a button is let go in between, so that each one is a new press.
    gap: i32,
    presses: i32,
    money: i32,
    phase: Buying,
    /// How it went, told as soon as it is known; the menu is still to be closed then.
    said: Option<String>,
}

impl Buyer {
    pub fn new(kind: i32, order: i32) -> Buyer {
        Buyer { kind, order, ..Buyer::default() }
    }

    fn go(&mut self, phase: Buying) -> Step {
        (self.phase, self.presses) = (phase, 0);
        Ok(0)
    }

    fn press(&mut self, button: u32) -> Step {
        self.gap = 6;
        self.presses += 1;
        if self.presses > 40 {
            return end("Order menu didn't respond.");
        }
        Ok(button)
    }

    fn finish(&mut self, said: String, ram: &[u8]) -> Step {
        self.said = Some(said);
        let _ = self.go(Buying::Close);
        self.pad(ram, 0)
    }

    fn pad(&mut self, ram: &[u8], held: u32) -> Step {
        if held != 0 {
            return end("Stopped: the pad has the menu.");
        }
        let flags = ram.u8(M + FLAGS);
        if flags & DESTROYED != 0 {
            return end("Stopped: your mech is down.");
        }
        if self.gap > 0 {
            self.gap -= 1;
            return Ok(0);
        }
        let open = flags & MENU_OPEN != 0;
        // The menu has caught up with the last change (OrderMenu_Settle copies these).
        let settled = [ROW, MENU_TYPE, MENU_ORDER].iter().all(|&at| ram.u8(M + at) == ram.u8(M + at + SHOWN));
        let row = ram.u8(M + ROW);
        let name = unit_name(self.kind);
        match self.phase {
            Buying::Open if ram.u16(M + FORM) == CARRYING => end("Put down your unit first or you'll change its orders."),
            Buying::Open if open && settled => self.go(Buying::UnitRow),
            Buying::Open if open => Ok(0),
            Buying::Open => self.press(C),
            Buying::Buy => {
                let label = format!("{name} ({})", order_name(self.order));
                // Bought when the HQ starts building; refused when it is busy or the money is short.
                let said = match ram.u8(M + PROD_STATE) {
                    1 if ram.u16(M + MONEY) < self.money => format!("Bought: {label}."),
                    0xff => format!("Not enough money for {label}. No order placed. Try again later."),
                    2 => "Collect the unit at HQ first.".into(),
                    1 => "Your HQ is still building.".into(),
                    _ => format!("Not bought: {label}."),
                };
                self.finish(said, ram)
            }
            Buying::Close if open => self.press(C),
            Buying::Close => Err(None),
            _ if !settled => Ok(0),
            Buying::UnitRow if row == 0 => self.go(Buying::Unit),
            Buying::UnitRow => self.press(if row == 1 { UP } else { DOWN }),
            Buying::Unit if ram.u8(M + MENU_TYPE) == self.kind => self.go(Buying::OrderRow),
            Buying::Unit if self.presses >= 16 => self.finish(format!("This battlefield does not sell the {name}."), ram),
            Buying::Unit => self.press(RIGHT),
            Buying::OrderRow if row == 1 => self.go(Buying::Order),
            Buying::OrderRow => self.press(DOWN),
            Buying::Order if ram.u8(M + MENU_ORDER) == self.order => {
                let _ = self.go(Buying::Buy);
                self.money = ram.u16(M + MONEY);
                self.press(A)
            }
            Buying::Order if self.presses >= 16 => self.finish(format!("The {name} does not take that order."), ram),
            Buying::Order => self.press(RIGHT),
        }
    }
}

/// What has the pad: the newest that was asked for.
#[derive(Default)]
pub enum Way {
    #[default]
    None,
    Flies(Pilot),
    Buys(Buyer),
}

impl Way {
    pub fn is_none(&self) -> bool {
        matches!(self, Way::None)
    }

    /// The buttons for this frame, and what there is to say. `held` is the player's own; any press ends it.
    pub fn pad(&mut self, ram: &[u8], held: u32) -> (u32, Option<String>) {
        let step = match self {
            Way::None => return (0, None),
            Way::Flies(pilot) => pilot.pad(ram, held),
            Way::Buys(buyer) => buyer.pad(ram, held),
        };
        let said = if let Way::Buys(buyer) = self { buyer.said.take() } else { None };
        match step {
            Ok(buttons) => (buttons, said),
            Err(why) => {
                *self = Way::None;
                (0, why.or(said))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn eight_ways_and_nothing_once_near() {
        assert_eq!(toward(300, 0, NEAR), RIGHT);
        assert_eq!(toward(-300, -280, NEAR), LEFT | UP);
        assert_eq!(toward(10, 300, NEAR), DOWN);
        assert_eq!(toward(20, -20, NEAR), 0);
    }

    fn put(ram: &mut [u8], at: i32, word: i32) {
        ram[at as usize..][..2].copy_from_slice(&(word as u16).to_be_bytes());
    }

    #[test]
    fn a_jet_flies_there_and_any_press_stops_it() {
        let mut ram = vec![0; 0x10000];
        put(&mut ram, M + FORM, 1);
        put(&mut ram, M + X, 100);
        put(&mut ram, M + Y, 100);
        let mut way = Way::Flies(Pilot::new(Errand::Fly, 500, 116));
        assert_eq!(way.pad(&ram, 0), (RIGHT, None));
        put(&mut ram, M + X, 484);
        assert_eq!([way.pad(&ram, 0), way.pad(&ram, 0)], [(0, None), (0, None)]);
        assert!(way.is_none());
        way = Way::Flies(Pilot::new(Errand::Fly, 900, 116));
        assert_eq!(way.pad(&ram, UP), (0, Some("Stopped: the pad has the jet.".into())));
    }
}
