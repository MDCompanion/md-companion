// SPDX-License-Identifier: GPL-3.0-only
//! The four weapons and the ten pairs they make: what one hit takes, how often each lands, how it flies, what the one on
//! the ground would make of the two in hand, and the button that switches between them. Read from work RAM and the
//! cartridge, never written.

use crate::wideview::{playing, ACTIVE, SCENE};
use shared::facts::Table;
use shared::touch::{Change, Hand as Doing, Hands, Moment, Touch};
use shared::Bytes;

pub struct Shot {
    /// The one or two weapons, the lower number first.
    pub of: &'static [i32],
    /// Four words in the cartridge, by difficulty: what one hit takes.
    pub harm: i32,
    /// Hits a second on something as wide as a guardian that stands still, counted on the running game: near, and most of a screen away.
    pub near: i32,
    pub far: i32,
    /// Pixels ahead of the player, whether it turns to an enemy, and whether walls let it through.
    pub reach: i32,
    pub seeks: bool,
    pub walls: bool,
    pub does: &'static str,
}

pub const FORCE: i32 = 1;
pub const FIRE: i32 = 4;
pub static NAMES: &[&str] = &["", "Force", "Lightning", "Chaser", "Fire"];
/// As the marks in the top strip are coloured.
pub static COLOURS: &[i32] = &[0, 0xe8663c, 0x5aa0ff, 0x6fe03c, 0xffb02e];
pub const FIRST: i32 = 0xa46e;
pub const SECOND: i32 = 0xa470;
pub const FIRING: i32 = 0xa472;
/// 0 Easy to 6 Expert.
pub const DIFFICULTY: i32 = 0xa20a;
/// Which button has which use, as set on the options screen: the switch of weapons, the shot.
pub const SWITCH_BUTTON: i32 = 0xff20;
pub const SHOT_BUTTON: i32 = 0xff22;
/// The room before the first stage: what the cursor is on there (8 a weapon, 4 the way of shooting), and that way.
pub const ROOM: i32 = 0x20;
pub const ROOM_STEP: i32 = 0xa286;
pub const CURSOR: i32 = 0xa4c8;
pub const FIXED: i32 = 0xa4ca;
/// Everything but the players and their shots, and the first of the four weapons that lie about.
pub const THINGS: i32 = 0xc800;
pub const THINGS_END: i32 = 0xe000;
pub const THING_SIZE: i32 = 0x60;
pub const LYING: i32 = 0x58;
pub static SHOTS: &[Shot] = &[
    Shot {
        of: &[1],
        harm: 0x19ea2,
        near: 40,
        far: 40,
        reach: 320,
        seeks: false,
        walls: false,
        does: "Fast shots straight ahead, across the whole screen.",
    },
    Shot {
        of: &[2],
        harm: 0x19f06,
        near: 21,
        far: 21,
        reach: 320,
        seeks: false,
        walls: true,
        does: "A beam that goes through walls and through everyone in its way.",
    },
    Shot {
        of: &[3],
        harm: 0x19ea2,
        near: 40,
        far: 23,
        reach: 320,
        seeks: true,
        walls: false,
        does: "Each shot finds an enemy by itself. Far away fewer land.",
    },
    Shot {
        of: &[4],
        harm: 0x19f54,
        near: 60,
        far: 0,
        reach: 115,
        seeks: false,
        walls: false,
        does: "A flame a third of the screen long. It burns all it touches, but stops at walls.",
    },
    Shot {
        of: &[1, 1],
        harm: 0x19ea2,
        near: 58,
        far: 46,
        reach: 320,
        seeks: false,
        walls: false,
        does: "Twice the shots, big ones that spread a little.",
    },
    Shot {
        of: &[1, 2],
        harm: 0x19f06,
        near: 32,
        far: 29,
        reach: 320,
        seeks: false,
        walls: true,
        does: "A long beam that goes through walls and through everyone in its way.",
    },
    Shot {
        of: &[1, 3],
        harm: 0x19eca,
        near: 60,
        far: 60,
        reach: 320,
        seeks: true,
        walls: false,
        does: "Big shots that turn to an enemy as they leave. Weak hits, but nearly all land.",
    },
    Shot {
        of: &[1, 4],
        harm: 0x1a038,
        near: 41,
        far: 41,
        reach: 320,
        seeks: false,
        walls: false,
        does: "A ball that bursts where it hits, or where you let go of fire.",
    },
    Shot {
        of: &[2, 2],
        harm: 0x19f06,
        near: 52,
        far: 50,
        reach: 320,
        seeks: false,
        walls: true,
        does: "Twice the beam. It goes through walls and through everyone in its way.",
    },
    Shot {
        of: &[2, 3],
        harm: 0x19ef2,
        near: 60,
        far: 60,
        reach: 320,
        seeks: true,
        walls: true,
        does: "It hunts one enemy through walls and stays on it. You are free to dodge.",
    },
    Shot {
        of: &[2, 4],
        harm: 0x19ede,
        near: 60,
        far: 0,
        reach: 100,
        seeks: false,
        walls: true,
        does: "The hardest of all, but only a third of the screen long. It goes through walls.",
    },
    Shot {
        of: &[3, 3],
        harm: 0x19eb6,
        near: 39,
        far: 40,
        reach: 320,
        seeks: true,
        walls: false,
        does: "Each shot finds an enemy by itself, near or far.",
    },
    Shot {
        of: &[3, 4],
        harm: 0x1a098,
        near: 17,
        far: 14,
        reach: 320,
        seeks: true,
        walls: false,
        does: "A ball of fire you steer with the directions. Leave them alone and it seeks.",
    },
    Shot {
        of: &[4, 4],
        harm: 0x19fd2,
        near: 60,
        far: 0,
        reach: 170,
        seeks: false,
        walls: false,
        does: "A flame half the screen long. It burns all it touches, but stops at walls.",
    },
];
/// What the game keeps for a button, its letter, and its bit in the console's pad.
pub static BUTTONS: Table<i32, &'static str> = Table(&[(4, "B"), (5, "C"), (6, "A")]);

/// The number in `SHOTS` of what one weapon or two fire together, 0 standing for none.
pub fn index_of(a: i32, b: i32) -> Option<usize> {
    let pair = [a.min(b), a.max(b)];
    let of = if pair[0] == 0 { &pair[1..] } else { &pair[..] };
    SHOTS.iter().position(|s| s.of == of)
}

pub fn name_of(shot: usize) -> String {
    SHOTS[shot].of.iter().map(|&w| NAMES[w as usize]).collect::<Vec<_>>().join(" + ")
}

/// The code every figure here was read from: the choice of a shot and the loop that lets shots hit.
pub fn known_shots(rom: &[u8]) -> bool {
    rom.u16(0x177ec) == 0x102d && rom.u16(0xb5fc) == 0x996c && rom.u16(0x19e9a) == 0x3b7b && rom.u16(0x18a24) == 0x0828
}

pub struct Figure {
    pub hit: i32,
    pub hits: i32,
    /// What it takes in a second near by, and most of a screen away; to the nearest ten.
    pub near: i32,
    pub far: i32,
}
say::fields!(Figure { hit, hits, near, far });

/// What one shot does at a difficulty, 0 to 3. The words of the longer tables stand eight to a difficulty, the burst's four.
pub fn figure(rom: &[u8], shot: &Shot, level: i32) -> Figure {
    let step = match shot.harm {
        0x19f54 | 0x19fd2 | 0x1a098 => 16,
        0x1a038 => 8,
        _ => 2,
    };
    let hit = rom.u16(shot.harm + level * step);
    let ten = |hits: i32| (hit * hits + 5) / 10 * 10;
    Figure { hit, hits: shot.near, near: ten(shot.near), far: ten(shot.far) }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hand {
    pub first: i32,
    pub second: i32,
    /// Bit 0 the first fires, bit 1 the second.
    pub firing: i32,
}
say::fields!(Hand { first, second, firing });

impl Hand {
    pub fn shot(&self) -> Option<usize> {
        index_of(if self.firing & 1 != 0 { self.first } else { 0 }, if self.firing & 2 != 0 { self.second } else { 0 })
    }

    /// The two in hand after picking up `weapon`, and what is left behind ($F8A4).
    pub fn take(self, weapon: i32) -> (Hand, i32) {
        match self.firing {
            1 => (Hand { first: weapon, ..self }, self.first),
            2 => (Hand { second: weapon, ..self }, self.second),
            // With both firing the new one goes first, the first moves over and the second is lost.
            _ => (Hand { first: weapon, second: self.first, ..self }, self.second),
        }
    }
}

pub struct Arms {
    pub hand: Hand,
    /// Player two's weapons and the pickup in contact, or 0 for none.
    pub partner: Option<(Hand, i32)>,
    /// 0 Easy to 3 Expert.
    pub level: i32,
    /// A weapon lying in the picture, the nearest; 0 for none.
    pub lies: i32,
    /// The buttons as they are set.
    pub switch_button: &'static str,
    pub shot_button: &'static str,
    /// Before the first stage.
    pub room: Option<Room>,
}
say::fields!(Arms { hand, partner, level, lies, switch_button, shot_button, room });

pub struct Room {
    /// Which of the two choices the cursor is on: "way", "weapon" or "end".
    pub choosing: &'static str,
    /// Fixed shot: the player stands still while firing.
    pub fixed: bool,
}
say::fields!(Room { choosing, fixed });

/// A quarter of a number, when that is a whole one.
fn quarter(n: i32) -> Option<i32> {
    (n % 4 == 0).then_some(n / 4)
}

// The HUD at $AEEA reads the same two slots and firing bits from each player's record.
fn hand(ram: &[u8], offset: i32) -> Option<Hand> {
    let held = |at: i32| quarter(ram.u16(at + offset)).filter(|&w| w <= FIRE);
    Some(Hand { first: held(FIRST)?, second: held(SECOND)?, firing: ram.u8(FIRING + offset) & 3 })
}

fn partner(ram: &[u8]) -> Option<(Hand, i32)> {
    if ram.u8(ACTIVE) & 3 != 3 || ram.u16(0xa614) == 0 || ram.s16(0xa624) <= 0 {
        return None;
    }
    let held = hand(ram, 0x200)?;
    held.shot()?;
    // $F710 clears the player's contact bit before drawing. Use the two links and object flag
    // set at $B48C, only for a landed weapon ($1A380), excluding the one just tossed at $F918.
    let at = ram.u16(0xa642);
    let contact = (THINGS..THINGS_END).contains(&at)
        && (at - THINGS) % THING_SIZE == 0
        && ram.u16(at + 0x40) == 0xa600
        && ram.u8(at + 0x22) & 0x10 != 0
        && ram.u8(at + 0x23) & 8 != 0
        && ram.u16(at + 4) == 8
        && ram.u32(at + 0x1c) == 0;
    Some((held, if contact { pickup(ram, at).unwrap_or(0) } else { 0 }))
}

pub fn arms(ram: &[u8]) -> Option<Arms> {
    let room = ram.u16(SCENE) == ROOM && ram.u16(ROOM_STEP) == 4;
    if ram.u8(ACTIVE) & 1 == 0 || !room && !playing(ram) {
        return None;
    }
    let button = |at: i32, usual| BUTTONS.get(ram.u8(at)).copied().unwrap_or(usual);
    Some(Arms {
        hand: hand(ram, 0)?,
        partner: if room { None } else { partner(ram) },
        level: (ram.u16(DIFFICULTY) >> 1).min(3),
        lies: if room { 0 } else { lying(ram) },
        switch_button: button(SWITCH_BUTTON, "A"),
        shot_button: button(SHOT_BUTTON, "B"),
        room: room.then(|| Room {
            choosing: match ram.u16(CURSOR) {
                8 => "weapon",
                4 => "way",
                _ => "end",
            },
            fixed: ram.u16(FIXED) != 0,
        }),
    })
}

fn pickup(ram: &[u8], at: i32) -> Option<i32> {
    let kind = quarter(ram.u16(at) - LYING)? + 1;
    (FORCE..=FIRE).contains(&kind).then_some(kind)
}

/// The weapon on the ground that is nearest to player one, of those in the console's picture.
fn lying(ram: &[u8]) -> i32 {
    let near = |at: i32| {
        let kind = pickup(ram, at)?;
        let (x, y) = (ram.u16(at + 0x10), ram.u16(at + 0x14));
        let shows = (128..448).contains(&x) && (128..352).contains(&y);
        let (dx, dy) = (x - ram.u16(0xa410), y - ram.u16(0xa414));
        shows.then(|| (dx as i64 * dx as i64 + dy as i64 * dy as i64, kind))
    };
    let things = (THINGS..THINGS_END).step_by(THING_SIZE as usize);
    things.filter_map(near).min_by_key(|&(far, _)| far).map_or(0, |(_, kind)| kind)
}

/// The weapon button of the Weapons page. It presses the console's buttons and changes nothing in memory.
pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| known_shots(rom).then(|| Box::<Switch>::default() as Box<dyn Doing>),
};

/// What that button is called in `Touch::Press`. Its first number says what is to fire, as `Hand::firing` does.
pub const FIRE_WITH: &str = "fire with";

/// Presses the game's own switch button until the wanted weapons fire, or gives up after a second and a half.
#[derive(Default)]
pub struct Switch {
    wanted: i32,
    frames: i32,
}

impl Switch {
    /// `firing` as in `Hand`.
    pub fn ask(&mut self, firing: i32) {
        *self = Switch { wanted: firing & 3, frames: 0 };
    }

    /// Before each frame: the buttons to press beside the player's own, as the console's pad has them.
    pub fn press(&mut self, ram: &[u8]) -> u32 {
        if self.wanted == 0 {
            return 0;
        }
        let both = playing(ram) && ram.u8(ACTIVE) & 1 != 0 && ram.u16(FIRST) != 0 && ram.u16(SECOND) != 0;
        self.frames += 1;
        if !both || ram.u8(FIRING) & 3 == self.wanted || self.frames > 90 {
            self.wanted = 0;
            return 0;
        }
        // Down for three pictures, up for five, so that each press is one of its own. The game counts the buttons as the
        // pad's bits do.
        let button = ram.u8(SWITCH_BUTTON);
        if self.frames % 8 < 3 { 1 << if BUTTONS.get(button).is_some() { button } else { 6 } } else { 0 }
    }
}

impl Doing for Switch {
    fn touch(&mut self, _now: &Moment, touch: Touch) -> bool {
        let Touch::Press { what: FIRE_WITH, numbers: [firing, _] } = touch else { return false };
        self.ask(firing);
        true
    }

    fn frame(&mut self, now: &Moment, _held: u32, _changes: &mut Vec<Change>) -> u32 {
        self.press(now.m.ram)
    }

    fn cancel(&mut self) {
        *self = Switch::default();
    }

    fn said(&mut self) -> Option<String> {
        None
    }
}
