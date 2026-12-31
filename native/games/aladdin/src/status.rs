// SPDX-License-Identifier: GPL-3.0-only
//! The figures of Aladdin's status display, from work RAM.
//!
//! Addresses from the public Data Crystal RAM map (corrected on this ROM), each confirmed
//! by buttons: apples and gems are two ASCII digits each, tens first; lives
//! one ASCII digit; health counts down by one a hit from its largest (8 at the start; 8, 7, 6 ... in
//! the Market walk, the largest staying 8); continues a plain count (1 at the start, 0 after the
//! first game over).

use shared::facts::Table;
use shared::Bytes;

#[derive(Clone, Copy)]
pub struct AladdinView {
    /// False outside a level (logos, title, level pictures, the game-over screen).
    pub on: bool,
    pub level: &'static str,
    pub apples: i32,
    pub gems: i32,
    pub lives: i32,
    pub health: i32,
    pub largest: i32,
    pub continues: i32,
}
pub struct Ram {
    pub apples: i32,
    pub gems: i32,
    pub health: i32,
    pub largest: i32,
    pub lives: i32,
    pub continues: i32,
    pub state: i32,
}

/// Work RAM offsets ($FFxxxx on the bus).
pub static RAM: Ram = Ram {
    apples: 0xefe0,
    gems: 0xefe2,
    // Byte: health now; the next byte its largest.
    health: 0xeffa,
    largest: 0xeffb,
    lives: 0x7e3c,
    continues: 0x7e3f,
    // Word: the game state (the low word of the running handler's address).
    state: 0x7264,
};
/// The game states measured after each level skip, with the place's name as the game's own title pictures give it.
pub static LEVELS: Table<i32, &'static str> = Table(&[
    (0x9052, "Rooftops"),
    (0x90d2, "Agrabah Market"),
    (0x9172, "The Desert"),
    (0x91f2, "Sultan's Dungeon"),
    (0x9272, "Cave of Wonders"),
    (0x9332, "The Escape"),
    (0x93b2, "Rug Ride"),
    (0x9432, "Inside the Lamp"),
    (0x94b2, "Sultan's Palace"),
    (0x9552, "Jafar's Palace"),
    (0x9632, "Iago's Room"),
]);
pub static OFF: AladdinView = AladdinView { on: false, level: "", apples: 0, gems: 0, lives: 0, health: 0, largest: 0, continues: 0 };

/// Two ASCII digits, tens first, or -1 when they are not digits.
fn digits(ram: &[u8], at: i32) -> i32 {
    let (tens, ones) = (ram.u8(at) - 0x30, ram.u8(at + 1) - 0x30);
    if (0..10).contains(&tens) && (0..10).contains(&ones) { tens * 10 + ones } else { -1 }
}

pub(super) fn gems_and_lives(ram: &[u8]) -> (i32, i32) {
    (digits(ram, RAM.gems), ram.u8(RAM.lives) - 0x30)
}

pub fn aladdin_view(ram: &[u8]) -> AladdinView {
    let level = LEVELS.get(ram.u16(RAM.state));
    let apples = digits(ram, RAM.apples);
    let (gems, lives) = gems_and_lives(ram);
    let (health, largest) = (ram.u8(RAM.health), ram.u8(RAM.largest));
    let sound = apples >= 0 && gems >= 0 && (0..10).contains(&lives) && (1..=16).contains(&largest) && health <= largest;
    match level {
        Some(&level) if sound => {
            AladdinView { on: true, level, apples, gems, lives, health, largest, continues: ram.u8(RAM.continues) }
        }
        _ => OFF,
    }
}
