// SPDX-License-Identifier: GPL-3.0-only
//! What the three Ecco games share: Ecco the Dolphin, Ecco: The Tides of Time and Ecco Jr. (Novotrade). Each keeps its whole
//! level in memory as blocks of 16 x 16 cells, and its animals and objects as records in linked lists.

pub mod blocks;
pub mod chart;
pub mod heard;
pub mod hud;
pub mod look;
pub mod objects;
pub mod pages;
pub mod whole;
pub mod wideview;

use crate::Bytes;
use objects::{Facts, Piece};
use widescreen::{h_scroll, nearest, plane_row, v_scroll, Machine, Round};

pub const SCREEN_WIDTH: i32 = 320;
pub const SCREEN_HEIGHT: i32 = 224;
/// Cells along a side of a block.
pub const BLOCK: i32 = 16;

/// One of the games. Addresses are offsets from $FF0000; plane 0 is A and plane 1 is B.
pub trait Ecco: 'static {
    const FACTS: Facts;

    /// The far objects alone own the tile bank and rebuild it for each new picture.
    const FRAME_TILES: bool = false;

    /// Optional entry to the routine that displays a message. Its level, message and speaker
    /// identify a possible return to the same swim, not whether the words are still on screen.
    const DIALOGUE: Option<u32> = None;
    fn speech_key(_ram: &[u8]) -> Option<(i32, i32, i32)> {
        None
    }

    /// Columns and rows of a plane's map in blocks, when a level is in memory.
    fn blocks(ram: &[u8], plane: usize) -> Option<[i32; 2]>;

    /// The map pixel at the top-left of the console's picture. It may lie outside the map, which repeats.
    fn position(ram: &[u8], plane: usize) -> [i32; 2];

    /// The nametable entries of one row of cells of a block; `row` counts cells from the top of the map.
    fn block_row(rom: &[u8], ram: &[u8], plane: usize, column: i32, row: i32) -> [i32; BLOCK as usize];

    /// The memory and the VDP are set up for a level. What the planes show is compared separately.
    fn is_loaded(m: &Machine) -> bool;

    /// Ecco's place in the level, not yet brought inside the map.
    fn place(ram: &[u8]) -> [i32; 2];

    /// The way he faces: a whole turn in 256 steps, 0 to the right and 64 down.
    const FACING: i32;

    /// Numbers that change whenever another level is put in memory.
    fn level_key(ram: &[u8]) -> Vec<u32>;

    /// The instructions at which objects are drawn that are not in the common loop, each with its first word.
    const OTHERS: &'static [(u32, i32)] = &[];

    /// Reads such an object when the processor is at one of `OTHERS`.
    fn other(_pc: u32, _registers: &[u32; 16], _rom: &[u8], _ram: &[u8], _pieces: &mut Vec<Piece>) {}

    /// Moves the status display to the edges of the bigger picture.
    fn move_display(m: &Machine, round: &mut Round);
}

/// The size of plane A's map in pixels.
pub fn level_size<E: Ecco>(ram: &[u8]) -> Option<[i32; 2]> {
    E::blocks(ram, 0).map(|size| size.map(|n| n * BLOCK * 8))
}

/// One axis of a plane's map. The camera stops at the edges of a level, so what lies past them is never seen in the game.
/// There the copy of the map that holds the picture is mirrored, which continues the edge without a seam. Where the picture
/// itself reaches into the next copy, the level wraps round in the game and so here.
struct Axis {
    /// In cells.
    size: i32,
    copy: i32,
    wraps: bool,
}

impl Axis {
    /// `at` and `seen`: the picture's first pixel in memory and on the VDP, which may be a frame apart.
    fn new(size: i32, at: i32, seen: i32, picture: i32) -> Axis {
        let (first, last) = (at.min(seen) >> 3, (at.max(seen) + picture - 1) >> 3);
        let copy = first.div_euclid(size);
        Axis { size, copy, wraps: last.div_euclid(size) != copy }
    }

    /// The map's cell at `n`, and whether it is mirrored.
    fn cell(&self, n: i32) -> (i32, bool) {
        if self.wraps {
            return (n.rem_euclid(self.size), false);
        }
        let m = (n - self.copy * self.size).rem_euclid(self.size * 2);
        if m < self.size { (m, false) } else { (self.size * 2 - 1 - m, true) }
    }
}

/// Fills `row` with a plane's entries from cell `x` of row `y` on, mirrored past the edges of the level. `seen`: the pixel at
/// the picture's top-left as the VDP shows it.
pub fn layout_row<E: Ecco>(rom: &[u8], ram: &[u8], plane: usize, seen: [i32; 2], x: i32, y: i32, row: &mut [i32]) {
    let Some([columns, rows]) = E::blocks(ram, plane) else { return row.fill(0) };
    let at = E::position(ram, plane);
    let across = Axis::new(columns * BLOCK, at[0], seen[0], SCREEN_WIDTH);
    let (y, upside_down) = Axis::new(rows * BLOCK, at[1], seen[1], SCREEN_HEIGHT).cell(y);
    let down = (upside_down as i32) << 12;
    let (mut column, mut cells) = (-1, [0; BLOCK as usize]);
    for (x, cell) in (x..).zip(row) {
        let (x, mirrored) = across.cell(x);
        if x / BLOCK != column {
            column = x / BLOCK;
            cells = E::block_row(rom, ram, plane, column, y);
        }
        *cell = cells[(x % BLOCK) as usize] ^ down ^ (mirrored as i32) << 11;
    }
}

/// The map pixel at the picture's top-left as the VDP's scroll has it, near the position in memory. The game moves
/// the position first and the scroll follows at the next VBlank.
pub fn shown<E: Ecco>(m: &Machine, plane: usize) -> [i32; 2] {
    let [x, y] = E::position(m.ram, plane);
    [nearest(x, -h_scroll(m.vdp, plane, 0), 512), nearest(y, v_scroll(m.vdp, plane), 256)]
}

/// A level is on the screen: both planes hold exactly what its map says.
pub fn in_play<E: Ecco>(m: &Machine) -> bool {
    E::is_loaded(m)
        && (0..2).all(|plane| {
            let seen = shown::<E>(m, plane);
            let (mut map, mut held) = ([0; 40], [0; 40]);
            (0..SCREEN_HEIGHT / 8).all(|line| {
                let (x, y) = (seen[0] >> 3, (seen[1] >> 3) + line);
                layout_row::<E>(m.rom, m.ram, plane, seen, x, y, &mut map);
                plane_row(m.vdp, plane, x, y, &mut held);
                map == held
            })
        })
}

/// Where work RAM begins for the console's processor, and Word RAM for the one of the CD unit.
pub const WORK: i32 = 0xff_0000;
pub const WORD: i32 = 0x8_0000;

/// The bytes at a 24-bit address and where in them it lies: in work RAM from $FF0000 on, otherwise in the cartridge. None when
/// `length` bytes do not fit.
pub fn memory<'a>(rom: &'a [u8], ram: &'a [u8], address: u32, length: i32) -> Option<(&'a [u8], i32)> {
    memory_from(WORK, rom, ram, address, length)
}

/// The same where `ram` begins at `base`. On a CD `rom` is Program RAM.
pub fn memory_from<'a>(base: i32, rom: &'a [u8], ram: &'a [u8], address: u32, length: i32) -> Option<(&'a [u8], i32)> {
    let address = (address & 0xff_ffff) as i32;
    let (bytes, at) = if address >= base { (ram, address - base) } else { (rom, address) };
    (at + length <= bytes.len() as i32).then_some((bytes, at))
}

/// The VDP shows a level: 320 pixels wide, no interlace, planes of 64 x 32 cells.
pub fn is_set_for_a_level(m: &Machine) -> bool {
    m.vdp.reg[12] & 7 == 1 && m.vdp.reg[16] & 0x33 == 1
}

/// Moves the air and health meters, which Ecco the Dolphin and The Tides of Time put first in the sprite list: two pieces of
/// 32 x 8 each, the right one first. Each keeps the fraction of the picture it has from its nearest edge.
pub fn move_meters(m: &Machine, round: &mut Round) {
    let vram = &m.vdp.vram[..];
    let table = (m.vdp.reg[5] as i32 & 0x7e) << 9;
    let (width, height) = (round.asked.width, round.asked.height);
    let scaled = |at: i32, own: i32, all: i32| (2 * at * all + own).div_euclid(2 * own);
    let mut n = 0;
    for _ in 0..4 {
        let at = table + n * 8;
        let (attr, size) = (vram.u16(at + 4), vram.u8(at + 2));
        let (x, y) = ((vram.u16(at + 6) & 511) - 128, (vram.u16(at) & 511) - 128);
        if size != 12 || attr & 0x8000 == 0 || attr & 0x7f3 != 0x400 || y != 10 && y != 20 || n >= 80 {
            break;
        }
        let half = if attr & 4 == 0 { 32 } else { 0 };
        let start = x - half;
        let to = if start < 160 {
            scaled(start, SCREEN_WIDTH, width)
        } else {
            width - 64 - scaled(SCREEN_WIDTH - start - 64, SCREEN_WIDTH, width)
        };
        let moved = widescreen::Sprite {
            x: to + half - round.margins.left,
            y: scaled(y, SCREEN_HEIGHT, height) - round.margins.top,
            size,
            attr,
            bank: false,
        };
        round.sprites[n as usize] = widescreen::Place::Moved(moved);
        n = vram.u8(at + 3) & 127;
        if n == 0 {
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_level_is_mirrored_past_its_edge() {
        // The picture at the right end of a map of 64 cells, in its second copy.
        let axis = Axis::new(64, (64 + 24) * 8, (64 + 24) * 8, 320);
        assert_eq!([axis.cell(64 + 63), axis.cell(128), axis.cell(130), axis.cell(63)], [(63, false), (63, true), (61, true), (0, true)]);
        // Half in one copy and half in the next: it wraps.
        let axis = Axis::new(64, 40 * 8, 40 * 8, 320);
        assert_eq!([axis.cell(63), axis.cell(64), axis.cell(-1)], [(63, false), (0, false), (63, false)]);
    }
}
