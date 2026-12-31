// SPDX-License-Identifier: GPL-3.0-only
//! Where Ecco the Dolphin has its level, its objects and Ecco.
//!
//! Read from the routine that fills a column of a plane (ROM $216E to $2284): the planes' records of $124 bytes hold at +8
//! and +$A the map pixel at the picture's top-left, at +$18 the address of the map, at +$1C its size in bytes, at +$1E its
//! width in blocks, and at +$24 the addresses of 64 blocks. A byte of the map is a block's number in the low 6 bits, bit 7
//! for mirrored and bit 6 for upside down. $FF is a block in the cartridge.
//!
//! The object loop is at ROM $53114; it draws the lists at $FFD828 and $FFD82C. A record has at +$30 and +$34 half the width
//! and height as longs in 1/1024 of a pixel, at +$38 the address of the animation, at +$3C the frame, and at +$63 not 0 while
//! the object blinks. Pieces are read as in JohnnyLdeAlba's ecco-lib.

use shared::ecco::objects::Facts;
use shared::ecco::{is_set_for_a_level, memory, move_meters, Ecco, BLOCK};
use shared::Bytes;
use widescreen::{Machine, Round};

const PLANES: [i32; 2] = [0xdb64, 0xdc88];
const POSITION: i32 = 0x08;
const MAP: i32 = 0x18;
const SIZE: i32 = 0x1c;
const STRIDE: i32 = 0x1e;
const BLOCKS: i32 = 0x24;
/// The block of a map byte of $FF (ROM $21B0).
const EMPTY_BLOCK: u32 = 0x69c68;
/// 1 during the opening and the title, which are drawn from the same records; 0 in play and in the demonstration.
const OPENING: i32 = 0xa576;
/// Ecco's head, two longs in 1/1024 of a pixel.
const HEAD: i32 = 0xa5a6;
/// Not 0 in the frames that show a blinking object.
const BLINK_ON: i32 = 0xa584;

pub struct Dolphin;

/// A long in 1/1024 of a pixel.
fn pixels(ram: &[u8], at: i32) -> i32 {
    ram.u32(at) as i32 >> 10
}

impl Ecco for Dolphin {
    const FRAME_TILES: bool = true;
    const DIALOGUE: Option<u32> = Some(0x66f7a);

    fn speech_key(ram: &[u8]) -> Option<(i32, i32, i32)> {
        use crate::status::{level, SPEECH};
        let number = ram.u8(SPEECH.number);
        // Message $2B sets a timer without showing words.
        if !(1..SPEECH.messages).contains(&number) || number == 0x2b {
            return None;
        }
        let speaker = (SPEECH.record)(ram.u32(SPEECH.speaker))?;
        Some((level(ram), number, speaker))
    }

    const FACTS: Facts = Facts {
        loop_start: 0x53114,
        loop_end: 0x537ea,
        placed: &[0x534d6, 0x53690],
        x: 3,
        y: 4,
        wait: 0x2cf4,
        wait_end: 0x2cfa,
        expect: &[(0x53114, 0x48e7), (0x537ea, 0x4fef), (0x534d6, 0x08aa), (0x53690, 0x3005), (0x2cf4, 0x4a78)],
        animation: 0x38,
        frame: 0x3c,
        half: |ram, record| [0x30, 0x34].map(|at| pixels(ram, record + at) as i16 as i32),
        hidden: |ram, record| ram.u8(record + 0x63) != 0 && ram.u16(BLINK_ON) == 0,
        sprite_list: 0xa100,
        flags: None,
        animation_mask: 0xbfff,
        is_loaded: |sort| sort == 4,
        loaded_counted: false,
        small_pictures: 0xa458,
    };
    const FACING: i32 = 0xb690;

    fn blocks(ram: &[u8], plane: usize) -> Option<[i32; 2]> {
        let (size, stride) = (ram.u16(PLANES[plane] + SIZE), ram.u16(PLANES[plane] + STRIDE));
        (stride != 0 && size != 0 && size % stride == 0).then(|| [stride, size / stride])
    }

    fn position(ram: &[u8], plane: usize) -> [i32; 2] {
        [0, 2].map(|at| ram.s16(PLANES[plane] + POSITION + at))
    }

    fn block_row(rom: &[u8], ram: &[u8], plane: usize, column: i32, row: i32) -> [i32; BLOCK as usize] {
        let own = PLANES[plane];
        let at = (row / BLOCK * ram.u16(own + STRIDE) + column) as u32;
        let empty = [0; BLOCK as usize];
        let Some((map, at)) = memory(rom, ram, ram.u32(own + MAP).wrapping_add(at), 1) else { return empty };
        let (block, mirrored, upside_down) = match map.u8(at) {
            0xff => (EMPTY_BLOCK, false, false),
            b => (ram.u32(own + BLOCKS + (b & 0x3f) * 4), b & 0x80 != 0, b & 0x40 != 0),
        };
        let Some((block, at)) = memory(rom, ram, block, 0x200) else { return empty };
        let row = if upside_down { 15 - row % BLOCK } else { row % BLOCK };
        let flips = (mirrored as i32) << 11 | (upside_down as i32) << 12;
        std::array::from_fn(|x| {
            let x = if mirrored { 15 - x as i32 } else { x as i32 };
            block.u16(at + (row * BLOCK + x) * 2) ^ flips
        })
    }

    fn is_loaded(m: &Machine) -> bool {
        let maps = (0..2).all(|plane| Self::blocks(m.ram, plane).is_some());
        m.ram[OPENING as usize] == 0 && m.vdp.reg[11] & 7 == 0 && is_set_for_a_level(m) && maps
    }

    fn place(ram: &[u8]) -> [i32; 2] {
        [0, 4].map(|at| pixels(ram, HEAD + at))
    }

    fn level_key(ram: &[u8]) -> Vec<u32> {
        let mut key = Vec::with_capacity(2 * 67);
        for own in PLANES {
            key.extend([ram.u32(own + MAP), ram.u16(own + SIZE) as u32, ram.u16(own + STRIDE) as u32]);
            key.extend((0..64).map(|n| ram.u32(own + BLOCKS + n * 4)));
        }
        key
    }

    fn move_display(m: &Machine, round: &mut Round) {
        move_meters(m, round);
    }
}
