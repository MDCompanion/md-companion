// SPDX-License-Identifier: GPL-3.0-only
//! The levels of Ecco: The Tides of Time and Ecco Jr. The public disassembly of the first by Cokie1 shows how its drawing
//! routine (ROM $E8EBA, $E9094 and $E94BE) reads them.
//!
//! Each plane has a record: at +8 and +$A the map pixel at the picture's top-left, at +$14 the address of the map, at +$1A
//! its width in blocks, at +$1C its height, at +$22 the address of the overlay map, at +$26 that of the overlay lists. A
//! word of the map: bit 10 set, the low byte is a block's number, bit 9 mirrored, bit 8 upside down; bit 10 clear, the block
//! is empty, with priority when bit 11 is set. With bit 15 set the block has overlays. The word at the same place of the
//! overlay map is then the only one (bit 14 clear) or an offset into the lists. An overlay's high byte is its row and column
//! in the block, its low byte the number of its picture: the width and height as bytes, then the entries.

use super::{is_set_for_a_level, memory_from, BLOCK};
use crate::Bytes;
use widescreen::Machine;

const POSITION: i32 = 0x08;
const MAP: i32 = 0x14;
const WIDTH: i32 = 0x1a;
const HEIGHT: i32 = 0x1c;
const OVERLAYS: i32 = 0x22;
const LISTS: i32 = 0x26;
/// The end of an overlay list, and the most entries read of one.
const END: i32 = 0xffff;
const MOST: u32 = 64;

/// Where a game keeps its level, as offsets from `base`.
pub struct Level {
    /// `super::WORK` or, on a CD, `super::WORD`.
    pub base: i32,
    pub planes: [i32; 2],
    /// A long, the address of the addresses of the blocks.
    pub table: i32,
    /// The same for the overlays' pictures.
    pub pictures: i32,
}

fn word(base: i32, rom: &[u8], ram: &[u8], address: u32) -> i32 {
    memory_from(base, rom, ram, address, 2).map_or(END, |(bytes, at)| bytes.u16(at))
}

fn long(base: i32, rom: &[u8], ram: &[u8], address: u32) -> u32 {
    memory_from(base, rom, ram, address, 4).map_or(0, |(bytes, at)| bytes.u32(at))
}

impl Level {
    pub fn blocks(&self, ram: &[u8], plane: usize) -> Option<[i32; 2]> {
        let own = self.planes[plane];
        let size = [ram.u16(own + WIDTH), ram.u16(own + HEIGHT)];
        (size.iter().all(|n| (1..=256).contains(n)) && ram.u32(own + MAP) & 1 == 0).then_some(size)
    }

    pub fn position(&self, ram: &[u8], plane: usize) -> [i32; 2] {
        [0, 2].map(|at| ram.s16(self.planes[plane] + POSITION + at))
    }

    pub fn is_loaded(&self, m: &Machine) -> bool {
        let table = m.ram.u32(self.table);
        let inside = (table & 0xff_ffff) as i32 - self.base;
        let has_table = (0..m.ram.len() as i32).contains(&inside) || (0x200..m.rom.len() as u32).contains(&table);
        is_set_for_a_level(m) && self.blocks(m.ram, 0).is_some() && has_table
    }

    pub fn key(&self, ram: &[u8]) -> impl Iterator<Item = u32> {
        let of = |own| [ram.u32(own + MAP), ram.u16(own + WIDTH) as u32, ram.u16(own + HEIGHT) as u32];
        [ram.u32(self.table)].into_iter().chain(self.planes.map(of).into_iter().flatten())
    }

    pub fn block_row(&self, rom: &[u8], ram: &[u8], plane: usize, column: i32, row: i32) -> [i32; BLOCK as usize] {
        let own = self.planes[plane];
        let at = ((row / BLOCK * ram.u16(own + WIDTH) + column) * 2) as u32;
        let row = row % BLOCK;
        let map = word(self.base, rom, ram, ram.u32(own + MAP).wrapping_add(at));
        let mut cells = [(map & 0x0800) << 4; BLOCK as usize];
        if map & 0x0400 != 0 {
            let block = long(self.base, rom, ram, ram.u32(self.table).wrapping_add((map as u32 & 0xff) * 4));
            let Some((block, from)) = memory_from(self.base, rom, ram, block, 0x200) else { return [0; BLOCK as usize] };
            let (mirrored, upside_down) = (map & 0x0200 != 0, map & 0x0100 != 0);
            let flips = (mirrored as i32) << 11 | (upside_down as i32) << 12;
            let row = if upside_down { 15 - row } else { row };
            for (x, cell) in cells.iter_mut().enumerate() {
                let x = if mirrored { 15 - x as i32 } else { x as i32 };
                *cell = block.u16(from + (row * BLOCK + x) * 2) ^ flips;
            }
        }
        if map & 0x8000 != 0 {
            let first = word(self.base, rom, ram, ram.u32(own + OVERLAYS).wrapping_add(at));
            let list = ram.u32(own + LISTS).wrapping_add(first as u32);
            let listed = (0..MOST).map(|n| word(self.base, rom, ram, list.wrapping_add(n * 2))).take_while(|&n| n != END);
            if map & 0x4000 != 0 {
                listed.for_each(|one| self.overlay(rom, ram, one, row, &mut cells));
            } else if first != END {
                self.overlay(rom, ram, first, row, &mut cells);
            }
        }
        cells
    }

    fn overlay(&self, rom: &[u8], ram: &[u8], one: i32, row: i32, cells: &mut [i32]) {
        let picture = long(self.base, rom, ram, ram.u32(self.pictures).wrapping_add((one as u32 & 0xff) * 4));
        let Some((bytes, at)) = memory_from(self.base, rom, ram, picture, 2) else { return };
        let (width, height) = (bytes.u8(at), bytes.u8(at + 1));
        let row = row - (one >> 12);
        if (0..height).contains(&row) {
            for (x, cell) in (0..width).zip(&mut cells[(one >> 8 & 15) as usize..]) {
                *cell = bytes.u16(at + 2 + (row * width + x) * 2);
            }
        }
    }
}

/// `Ecco::place` of these games: two words, the whole pixels of two longs.
pub fn place(ram: &[u8], at: i32) -> [i32; 2] {
    [ram.s16(at), ram.s16(at + 4)]
}

/// Half an object's size, as whole pixels of two longs of its record.
pub fn half(ram: &[u8], record: i32) -> [i32; 2] {
    [ram.s16(record + 0x44), ram.s16(record + 0x48)]
}

/// Every sprite set of these games but sort 0 has its tiles in VRAM.
pub fn has_loaded_tiles(sort: i32) -> bool {
    sort != 0
}
