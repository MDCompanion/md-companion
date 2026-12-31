// SPDX-License-Identifier: GPL-3.0-only
//! The levels as the cartridge keeps them: a list of screens for each of the two planes, each screen packed on its own.
//! The game copies the places of a level's lists into work memory when the level begins, and everything here starts from
//! those.

use mdengine::vdp::Vdp;
use shared::Bytes;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

/// Four worlds of play; the fifth is the hall with the orchestra, the titles and the end.
pub const WORLD: i32 = 0x792;
pub const WORLDS: i32 = 4;
/// The part of the world under way ($1582), and how many it has; the last is the bonus room.
pub const PART: i32 = 0x78c;
pub const PARTS: i32 = 0x7a0;
/// 1 in the world that goes up instead of along.
const TALL: i32 = 0x79e;
/// The part's number while it goes to be loaded anew, with the old one still on the screen ($240C, $CFFE).
pub const GOES: i32 = 0xff;
pub const CAMERA_X: i32 = 0x800;
pub const CAMERA_Y: i32 = 0x804;
/// Not 0 where the near plane passes by faster than the ground.
const FASTER: i32 = 0x770;
/// The player's foot from the left and the top of the picture, and their width and height.
pub const PLAYER_X: i32 = 0x7fc;
pub const PLAYER_Y: i32 = 0x7fe;
pub const PLAYER_W: i32 = 0x7cc;
pub const PLAYER_H: i32 = 0x7ce;
/// A screen of a plane, in cells.
const ACROSS: i32 = 40;
const DOWN: i32 = 32;

/// For each plane: where the words lie that say which screens follow each other, where each is packed, how many there are
/// and where the lower half begins ($138C).
struct Lists {
    order: i32,
    packed: i32,
    count: i32,
    split: i32,
    /// Added to every entry: the near plane is always in front, in the fourth palette ($8DEC).
    more: i32,
}

const PLANES: [Lists; 2] = [
    Lists { order: 0x8d2, packed: 0x8d6, count: 0x8de, split: 0x8f6, more: 0 },
    Lists { order: 0x8fe, packed: 0x902, count: 0x90a, split: 0x922, more: 0xe000 },
];

/// The routines this reads the same way as: the screens, the columns, the things, the score that is counted as notes.
pub fn same_code(rom: &[u8]) -> bool {
    [(0xa9fe, 0x4e560000), (0x45c4, 0x4e56fffc), (0x86d4, 0x33fc0001), (0xb946, 0x00ff244c)].iter().all(|&(at, code)| rom.u32(at) == code)
}

pub fn is_tall(ram: &[u8]) -> bool {
    ram.u8(TALL) == 1
}

/// Cells across and down of the part under way, or None when there is none in memory.
pub fn part_size(rom: &[u8], ram: &[u8]) -> Option<[i32; 2]> {
    let part = ram.u8(PART);
    if ram.u8(WORLD) >= WORLDS || (part >= ram.u8(PARTS) && part != GOES) || ram.u8(TALL) > 1 {
        return None;
    }
    let at = ram.u32(PLANES[0].count) as usize;
    if at < 0x200 || at >= rom.len() {
        return None;
    }
    let screens = rom.u16(at as i32);
    if !(1..=30).contains(&screens) {
        return None;
    }
    Some(if is_tall(ram) { [ACROSS, screens * DOWN] } else { [screens * ACROSS, DOWN] })
}

/// The screens unpacked so far, by their place in the cartridge.
#[derive(Default)]
pub struct Screens(RefCell<HashMap<i32, Rc<[u16]>>>);

/// One screen of 40 by 32 cells ($A9FE): runs of one entry, and runs of different ones with the high bit set.
pub fn unpack(rom: &[u8], at: i32) -> Rc<[u16]> {
    let mut cells = vec![0u16; (ACROSS * DOWN) as usize];
    let mut p = at + 2;
    if rom.u16(at) == 0 {
        for cell in &mut cells {
            *cell = rom.u16(p) as u16;
            p += 2;
        }
        return cells.into();
    }
    let mut i = 0;
    while i < cells.len() && (p as usize) < rom.len().saturating_sub(3) {
        let run = rom.u16(p);
        p += 2;
        if run == 0 {
            break;
        }
        let length = ((run & 0x7fff) as usize).min(cells.len() - i);
        for cell in &mut cells[i..i + length] {
            *cell = rom.u16(p) as u16;
            if run > 0x8000 {
                p += 2;
            }
        }
        if run <= 0x8000 {
            p += 2;
        }
        i += length;
    }
    cells.into()
}

impl Screens {
    /// The chip's entry for a cell of a plane's own world, 0 outside it.
    pub fn cell(&self, rom: &[u8], ram: &[u8], plane: usize, x: i32, y: i32) -> i32 {
        let lists = &PLANES[plane];
        let tall = is_tall(ram);
        let n = if tall { y / DOWN } else { x / ACROSS };
        let beside = if tall { x >= ACROSS } else { y >= DOWN };
        if x < 0 || y < 0 || beside || n >= rom.u16(ram.u32(lists.count) as i32) {
            return 0;
        }
        let row = y & (DOWN - 1);
        let lower = i32::from(tall || row >= rom.u16(ram.u32(lists.split) as i32));
        let which = rom.u8(ram.u32(lists.order) as i32 + n * 2 + lower);
        let at = rom.u32(ram.u32(lists.packed) as i32 + which * 4) as i32;
        let screen = self.0.borrow_mut().entry(at).or_insert_with(|| unpack(rom, at)).clone();
        i32::from(screen[(row * ACROSS + x % ACROSS) as usize]) | lists.more
    }
}

/// Where a plane stands for this camera ($CAEC): the near one a quarter faster where the level asks for it.
pub fn plane_at(ram: &[u8], plane: usize, [x, y]: [i32; 2]) -> [i32; 2] {
    if plane == 0 || ram.u8(FASTER) == 0 {
        [x, y]
    } else if is_tall(ram) {
        [x, y + (y >> 2)]
    } else {
        [x + (x >> 2), y]
    }
}

/// A part is up and lit.
pub fn part_up(rom: &[u8], ram: &[u8], vdp: &Vdp) -> bool {
    part_size(rom, ram).is_some() && vdp.reg[1] & 0x40 != 0 && vdp.reg[16] == 1 && vdp.reg[2] == 0x30
}
