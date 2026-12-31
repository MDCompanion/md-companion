// SPDX-License-Identifier: GPL-3.0-only
//! Where Sonic the Hedgehog has its level and its objects.
//!
//! The layout has 8 rows of $80 bytes, the foreground's 64 chunks and then the background's. A chunk's number counts from 1,
//! 0 being empty. A chunk is 256 x 256 pixels: 16 x 16 words, each with a block's number in the low 10 bits, bit 11 for
//! mirrored, 12 for upside down and 13 for ground that can be stood on. A block is 2 x 2 entries of the name table.

use shared::chunked::objects::{Objects, Pieces};
use shared::chunked::{blank, is_set_for_an_act, move_sonic_display, Level};
use shared::Bytes;
use widescreen::{Machine, Round};

pub const GAME_MODE: i32 = 0xf600;
const ACT: i32 = 0x0c;
pub const CAMERA: [i32; 2] = [0xf700, 0xf704];
/// The lowest y of the camera now.
const LOWEST: i32 = 0xf72e;
pub const LAYOUT: i32 = 0xa400;
pub const BLOCKS: i32 = 0xb000;
pub const ZONE: i32 = 0xfe10;
pub const RINGS: i32 = 0xfe20;
/// The giant ring is kept as an object but shown only to a player with 50 rings.
const GIANT_RING: i32 = 0x4b;

pub const OBJECTS: Objects = Objects {
    first: 0xd000,
    count: 128,
    size: 0x40,
    camera: CAMERA,
    pieces: Pieces::Five,
    render: 1,
    art: 2,
    mappings: 4,
    x: 8,
    y: 0x0c,
    frame: 0x1a,
    priority: |ram, record| ram.u8(record + 0x18),
    single: true,
    shown: |ram, record| match ram.u8(record) {
        0 => false,
        GIANT_RING => ram.u16(RINGS) >= 50,
        _ => true,
    },
};

pub fn is_act(ram: &[u8]) -> bool {
    ram.u8(GAME_MODE) == ACT
}

/// The first of a chunk's words.
pub fn chunk(number: i32) -> i32 {
    ((number - 1) & 0x7f) * 0x200
}

#[derive(Default)]
pub struct Zones;

impl Level for Zones {
    const CAMERA: [i32; 2] = CAMERA;
    const BACK_X: &'static [i32] = &[0xf708, 0xf710, 0xf718];
    const BACK_Y: i32 = 0xf70c;
    /// Green Hill scrolls its clouds and water by lines without redrawing them.
    const STEADY_ROWS: bool = true;

    fn in_act(m: &Machine) -> bool {
        is_act(m.ram) && is_set_for_an_act(m, false)
    }

    /// While the act's clock runs.
    fn player(ram: &[u8]) -> Option<[i32; 2]> {
        (ram.u8(0xd000) == 1 && ram.u8(0xfe1e) != 0).then(|| [ram.u16(0xd000 + 8), ram.u16(0xd000 + 0x0c)])
    }

    fn layout(ram: &[u8], layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if y < 0 {
            return;
        }
        let chunks = LAYOUT + (y >> 5 & 7) * 0x80 + layer as i32 * 0x40;
        for (x, cell) in (x..).zip(row).filter(|(x, _)| *x >= 0) {
            let number = ram.u8(chunks + (x >> 5 & 0x3f));
            if number == 0 {
                continue;
            }
            let block = ram.u16(chunk(number) + (y >> 1 & 15) * 0x20 + (x >> 1 & 15) * 2);
            let (mirrored, upside_down) = (block >> 11 & 1, block >> 12 & 1);
            let entry = BLOCKS + (block & 0x3ff) * 8 + ((y & 1) ^ upside_down) * 4 + ((x & 1) ^ mirrored) * 2;
            *cell = blank(ram.u16(entry) ^ (block & 0x1800));
        }
    }

    /// In Green Hill without the flower there, which would stand twice.
    fn apart(ram: &[u8]) -> Option<i32> {
        Some(if ram.u8(ZONE) == 0 { 4 } else { 0 })
    }

    /// Out to the last column and down to the last row of chunks that hold any.
    fn background(ram: &[u8]) -> Option<[i32; 2]> {
        let (mut columns, mut rows) = (0, 0);
        for (y, x) in (0..8).flat_map(|y| (0..0x40).map(move |x| (y, x))) {
            if ram.u8(LAYOUT + y * 0x80 + 0x40 + x) != 0 {
                (columns, rows) = (columns.max(x + 1), y + 1);
            }
        }
        Some([columns * 32, rows * 32])
    }

    /// A column that reaches the last row wraps round; one the camera can see below ends in open space.
    fn height(ram: &[u8], x: i32) -> i32 {
        let last = (0..8).rev().find(|row| ram.u8(LAYOUT + row * 0x80 + (x >> 5 & 0x3f)) != 0);
        match last {
            Some(row) if row != 7 && (row + 1) * 256 >= ram.u16(LOWEST) + 224 => (row + 1) * 32,
            _ => 0,
        }
    }

    fn extras(&mut self, m: &Machine, round: &mut Round) {
        // The water of Labyrinth and of Scrap Brain 3 has colours of its own.
        round.edge_palettes = m.ram.u8(ZONE) == 1;
        round.extras.clear();
        OBJECTS.place(m, &mut round.extras);
    }

    fn move_display(&self, m: &Machine, round: &mut Round) {
        move_sonic_display(m, round);
    }
}
