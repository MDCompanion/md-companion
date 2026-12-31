// SPDX-License-Identifier: GPL-3.0-only
//! Where the game keeps what the pages and the wider picture read. One version is known, sold in the US and Europe.

use shared::Bytes;

/// 1 to 21; 22 is the end.
pub const LEVEL: i32 = 0x1432;
/// 1 in the level's second part: the caves, reached by a door, with art and things of its own.
pub const PART: i32 = 0x0f41;
/// 1 where the level's map is held in pairs of blocks.
pub const PACKED: i32 = 0x0136;
/// The top left corner of the picture, in pixels of the level's map.
pub const CAMERA_X: i32 = 0x0fbc;
pub const CAMERA_Y: i32 = 0x0fc0;
/// 1 while the picture stands still and is not play: the shop, the stories.
pub const STILL: i32 = 0x050c;
pub const COINS: i32 = 0x146c;
pub const BOMBS: i32 = 0x146a;
/// Hits the armour still takes; one more is the end. And what a new life begins with.
pub const ARMOUR: i32 = 0x1470;
pub const NEW_LIFE: i32 = 0x1474;
/// The shop writes the whole longword, which the lightning routine compares with 6.
pub const SWORD: i32 = 0x147a;
/// 0 easy, 1 normal, 2 hard.
pub const DIFFICULTY: i32 = 0x14e2;
/// The portal key is in hand.
pub const KEY: i32 = 0x1428;
/// The shop's own: the thing on show, and the picture pointed at.
pub const ON_SHOW: i32 = 0x145d;
/// The colours a screen is about to be shown in; the shop's are in the cartridge.
pub const COLOURS: i32 = 0x05b0;
pub const SHOP_COLOURS: i32 = 0xc45a;
/// The things of a level: 25 to a part, 68 bytes each.
pub const THINGS: i32 = 0x22b8;
pub const THING: i32 = 0x44;
pub const A_PART: i32 = 25;
pub static SAMPLES: &[[u32; 2]] = &[
    [0x1a9cc, 0xffff0fba],
    [0x33eae, 0xffff3000],
    [0x2884, 0xffff1442],
    [0xb766, 0x01f403e8],
    [0x26b2c, 0xffff146c],
    [0x274a2, 0x000274da],
];

/// The code and the tables these addresses come from.
pub fn known_layout(rom: &[u8]) -> bool {
    rom.len() >= 0x100000 && SAMPLES.iter().all(|&[at, value]| rom.u32(at as i32) == value)
}

pub fn in_shop(rom: &[u8], ram: &[u8]) -> bool {
    ram.u16(STILL) == 1 && ram.u8(ON_SHOW) <= 11 && (0..32).all(|i| ram.u8(COLOURS + i) == rom.u8(SHOP_COLOURS + i))
}

/// The number of the level on the screen, or of a shop in it; 0 for none.
pub fn level(ram: &[u8]) -> i32 {
    let n = ram.u16(LEVEL);
    if (1..=21).contains(&n) { n } else { 0 }
}

/// A level is being put up.
const DRAWING: i32 = 0x0c2d;

pub fn under_way(ram: &[u8]) -> bool {
    level(ram) > 0 && ram.u16(STILL) == 0
}

pub fn in_play(ram: &[u8]) -> bool {
    under_way(ram) && ram.u8(DRAWING) == 0
}
