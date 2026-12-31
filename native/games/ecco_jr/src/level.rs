// SPDX-License-Identifier: GPL-3.0-only
//! Where Ecco Jr. has its level, its animals and the dolphin. `shared::ecco::blocks` explains the level; the routine that
//! reads it is at ROM $AAC06.
//!
//! The objects are one list, headed at $FFD8B0, with records as in The Tides of Time. The loop at ROM $91EA2 computes where
//! each is on the picture, and marks those outside; the loop after it draws the others.

use crate::boxes::move_boxes;
use shared::ecco::blocks::{self, half, has_loaded_tiles};
use shared::ecco::objects::Facts;
use shared::ecco::{Ecco, BLOCK};
use shared::Bytes;
use widescreen::{Machine, Round};

const MAP: blocks::Level = blocks::Level { base: shared::ecco::WORK, planes: [0xed12, 0xed3c], table: 0xed66, pictures: 0xa566 };
/// Two longs.
const DOLPHIN: i32 = 0xb21a;
/// A long, the first object's record. In a record: the flags, 0 when it is free, and the kind.
const LIST: i32 = 0xd8b0;
pub const FLAGS: i32 = 0x10;
pub const KIND: i32 = 0x14;
const MOST_RECORDS: usize = 128;
/// Kinds the game draws only in some frames, by a rule not known. They are left out of the margins.
const SOMETIMES: [i32; 2] = [0x45, 0x4f];

/// The records of all objects, in their order.
pub fn records(ram: &[u8]) -> Vec<i32> {
    let mut all = Vec::new();
    let mut next = ram.u32(LIST);
    while next >> 16 == 0xffff && all.len() < MOST_RECORDS {
        let at = (next & 0xffff) as i32;
        if at > 0xff80 || all.contains(&at) {
            break;
        }
        all.push(at);
        next = ram.u32(at);
    }
    all
}

pub struct Jr;

impl Ecco for Jr {
    const FACTS: Facts = Facts {
        loop_start: 0x91ea2,
        loop_end: 0x92086,
        placed: &[0x91efe],
        x: 5,
        y: 6,
        wait: 0x2962,
        wait_end: 0x2970,
        expect: &[(0x91ea2, 0x48e7), (0x92086, 0x4e75), (0x91efe, 0x3003), (0x2962, 0x4a78), (0x2514, 0x206f)],
        animation: 0x68,
        frame: 0x6c,
        half,
        hidden: |ram, record| SOMETIMES.contains(&ram.u8(record + KIND)),
        sprite_list: 0xa200,
        flags: Some(0xa580),
        animation_mask: 0xff,
        is_loaded: has_loaded_tiles,
        loaded_counted: true,
        small_pictures: 0xa562,
    };
    const FACING: i32 = 0xb252;

    fn blocks(ram: &[u8], plane: usize) -> Option<[i32; 2]> {
        MAP.blocks(ram, plane)
    }

    fn position(ram: &[u8], plane: usize) -> [i32; 2] {
        MAP.position(ram, plane)
    }

    fn block_row(rom: &[u8], ram: &[u8], plane: usize, column: i32, row: i32) -> [i32; BLOCK as usize] {
        MAP.block_row(rom, ram, plane, column, row)
    }

    fn is_loaded(m: &Machine) -> bool {
        m.vdp.reg[11] & 7 == 0 && MAP.is_loaded(m)
    }

    fn place(ram: &[u8]) -> [i32; 2] {
        blocks::place(ram, DOLPHIN)
    }

    /// The game has no number for a level that could be relied on: its maps tell it from another.
    fn level_key(ram: &[u8]) -> Vec<u32> {
        MAP.key(ram).collect()
    }

    fn move_display(m: &Machine, round: &mut Round) {
        move_boxes(m, round);
    }
}
