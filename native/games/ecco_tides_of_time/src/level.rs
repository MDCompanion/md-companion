// SPDX-License-Identifier: GPL-3.0-only
//! Where The Tides of Time has its level, its objects and Ecco. `shared::ecco::blocks` explains the level.
//!
//! The object loop is at ROM $965F0; it draws the lists at $FFCFB8 and $FFCFBC. A record has at +$10 its flags, at +$24 and
//! +$28 its place and at +$44 and +$48 half its size as longs in 1/65536 of a pixel, at +$68 the address of the animation,
//! at +$6C the frame, and at +$7B not 0 while it blinks. Some levels draw things in routines of their own (`OTHERS`).

use crate::messages;
use shared::ecco::blocks::{self, half, has_loaded_tiles};
use shared::ecco::objects::{Facts, Picture, Piece};
use shared::ecco::{move_meters, Ecco, BLOCK, SCREEN_HEIGHT, SCREEN_WIDTH};
use shared::Bytes;
use widescreen::{Machine, Round};

const MAP: blocks::Level = blocks::Level { base: shared::ecco::WORK, planes: [0xdcc6, 0xdcf0], table: 0xdd1a, pictures: 0xa568 };
/// The level's number, a byte: 0 at the title.
pub const LEVEL: i32 = 0xa7d0;
/// This level scrolls plane B by lines.
const TUBE_OF_MEDUSA: i32 = 25;
/// Two longs.
const ECCO: i32 = 0xaa1a;
/// Two words: the level's pixel at the picture's top-left, as the object loop has it.
pub const CAMERA: [i32; 2] = [0xad9c, 0xad9e];
const BLINK_ON: i32 = 0xa7ca;
/// The flags for the drawing routine: 0 in the sea, $8000 (in front of the planes) in the sky and the later levels.
const DRAW_FLAGS: i32 = 0xa582;
const ANIMATION: i32 = 0x68;
const FRAME: i32 = 0x6c;

pub struct Tides;

impl Ecco for Tides {
    const FACTS: Facts = Facts {
        loop_start: 0x965f0,
        loop_end: 0x96cc6,
        placed: &[0x96a20, 0x96b9e],
        x: 4,
        y: 5,
        wait: 0x286e,
        wait_end: 0x2874,
        expect: &[
            (0x965f0, 0x4e56),
            (0x96cc6, 0x4e5e),
            (0x96a20, 0x08aa),
            (0x96b9e, 0x3003),
            (0x286e, 0x4a78),
            (0x23b4, 0x206f),
        ],
        animation: ANIMATION,
        frame: FRAME,
        half,
        hidden: |ram, record| ram.u8(record + 0x10) & 0x20 != 0 && ram.u8(record + 0x7b) != 0 && ram.u16(BLINK_ON) == 0,
        sprite_list: 0xa200,
        flags: Some(DRAW_FLAGS),
        animation_mask: 0xff,
        is_loaded: has_loaded_tiles,
        loaded_counted: true,
        small_pictures: 0xa564,
    };
    const FACING: i32 = 0xaa52;
    /// The first test of an object's place in each routine, and the moments a message begins.
    const OTHERS: &'static [(u32, i32)] = &[
        (0xc9790, 0x0c41),
        (0xc9c0c, 0x0c45),
        (0x97732, 0x0c45),
        (0xb6742, 0x3003),
        (0x9edba, 0x0c41),
        (0xc4840, 0x0c45),
        (messages::TALK, 0x0038),
        (messages::TALK_2, 0x0038),
    ];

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
        let (level, scroll) = (m.ram.u8(LEVEL), m.vdp.reg[11] & 7);
        level != 0 && (scroll == 0 || scroll == 3 && level == TUBE_OF_MEDUSA) && MAP.is_loaded(m)
    }

    fn place(ram: &[u8]) -> [i32; 2] {
        blocks::place(ram, ECCO)
    }

    fn level_key(ram: &[u8]) -> Vec<u32> {
        [ram.u8(LEVEL) as u32].into_iter().chain(MAP.key(ram)).collect()
    }

    fn other(pc: u32, r: &[u32; 16], rom: &[u8], ram: &[u8], out: &mut Vec<Piece>) {
        let d = |n: usize| r[n] as i16 as i32;
        let record = |n: usize| (r[8 + n] & 0xffff) as i32;
        let down = |record: i32| (ram.u16(record + 0x28) - ram.u16(CAMERA[1])) as i16 as i32;
        // The game draws what is less than `pad` pixels outside the picture.
        let is_far = |[x, y]: [i32; 2], pad: i32| {
            !((1 - pad..SCREEN_WIDTH + pad).contains(&x) && (1 - pad..SCREEN_HEIGHT + pad).contains(&y))
        };
        let flags = ram.u16(DRAW_FLAGS);
        let mut draw = |picture: Option<Picture>, at: [i32; 2]| {
            picture.iter().for_each(|p| p.pieces(&Self::FACTS, rom, ram, at, out));
        };
        let animated = |pointer: i32, frame: i32| Picture::of(rom, ram, pointer, frame, flags);
        match pc {
            messages::TALK => messages::tell(rom, ram, r[3], r[11]),
            messages::TALK_2 => messages::tell(rom, ram, r[3], ram.u32(messages::SPEAKER)),
            // Skylands and Gateway: no frame below the fourth.
            0xc9790 => {
                let (record, at) = (record(1), [d(1), d(2)]);
                if is_far(at, 64) {
                    draw(animated(record + ANIMATION, ram.s16(record + FRAME).max(4)), at);
                }
            }
            // The Secret Cave's particles, with a record they share.
            0xc9c0c => {
                let (record, at) = (record(2), [d(5), d(3)]);
                if is_far(at, 64) {
                    draw(animated(record + 8, ram.u8(record + 0x16)), at);
                }
            }
            // Fish City's small fish, mirrored by the way they swim (ROM $97732 to $97790).
            0x97732 => {
                let record = record(2);
                let at = [d(5), down(record)];
                if is_far(at, 9) {
                    let frame = ram.u16(record + FRAME);
                    let frame = match (r[3] as i32).signum() {
                        1 => frame | 0x800,
                        -1 => frame & !0x800,
                        _ => frame,
                    };
                    draw(Some(Picture { frame, flags, ..Picture::default() }), at);
                }
            }
            // Gravitorbox.
            0xb6742 => {
                let record = record(2);
                let at = [d(3), down(record)];
                if !shared::ecco::objects::is_near(at, [d(4), ram.s16(record + 0x48)]) {
                    draw(animated(record + ANIMATION, ram.u16(record + FRAME)), at);
                }
            }
            0x9edba => {
                let (record, at) = (record(0), [d(1), d(2)]);
                if is_far(at, 32) {
                    let picture = Picture { set: 0x1e54e8, animation: ram.u16(record + 0x6e), frame: ram.u16(record + FRAME), flags };
                    draw(Some(picture), at);
                }
            }
            // The fall from the Tube of Medusa: two halves and four particles.
            0xc4840 => {
                let (record, [x, y]) = (record(2), [d(5), d(6)]);
                if !is_far([x, y], 64) {
                    return;
                }
                for at in (record + 0x5c..record + 0x68).step_by(3).filter(|at| ram.u8(at + 2) != 0) {
                    let by = |at| ram.u8(at) as i8 as i32;
                    draw(Some(Picture { set: 0x1dfcbc, animation: 3, frame: ram.u8(at + 2), flags }), [x + by(at), y + by(at + 1)]);
                }
                let gap = ram.u8(record + 0x7a) * 4;
                for (animation, y) in [(1, y + gap), (2, y - gap)] {
                    draw(Some(Picture { set: 0x1e1e14, animation, frame: 0, flags }), [x, y]);
                }
            }
            _ => {}
        }
    }

    fn move_display(m: &Machine, round: &mut Round) {
        move_meters(m, round);
    }
}
