// SPDX-License-Identifier: GPL-3.0-only
//! Where Sonic the Hedgehog 2 has its level, its objects and its rings.
//!
//! The layout has 16 rows of $100 bytes, the foreground's 128 chunks and then the background's. A chunk is 128 x 128 pixels:
//! 8 x 8 words, each with a block's number in the low 10 bits, bit 10 for mirrored and 11 for upside down. A block is 2 x 2
//! entries of the name table.

use crate::act::has_tables;
use shared::chunked::objects::{is_far, is_loaded, Objects, Pieces};
use shared::chunked::{blank, is_set_for_an_act, move_sonic_display, Land, Level};
use shared::Bytes;
use widescreen::{Machine, Round, Sprite};

pub const GAME_MODE: i32 = 0xf600;
const ACT: i32 = 0x0c;
const TWO_PLAYERS: i32 = 0xffd8;
pub const ZONE: i32 = 0xfe10;
pub const CAMERA: [i32; 2] = [0xee00, 0xee04];
pub const LAYOUT: i32 = 0x8000;
const BLOCKS: i32 = 0x9000;

pub const OBJECTS: Objects = Objects {
    first: 0xb000,
    count: 144,
    size: 0x40,
    // A copy of the camera, made for the sprites.
    camera: [0xeef0, 0xeef4],
    pieces: Pieces::Eight,
    render: 1,
    art: 2,
    mappings: 4,
    x: 8,
    y: 0x0c,
    frame: 0x1a,
    priority: |ram, record| ram.u8(record + 0x18),
    single: true,
    // Tails, and $98, a shot: in their records the tile and the place change during the frame. And $03, which switches the
    // path the player runs on: the game never draws it, but gives it the picture of four rings.
    shown: |ram, record| !matches!(ram.u8(record), 0 | 2 | 3 | 0x98),
};

pub fn is_act(ram: &[u8]) -> bool {
    ram.u8(GAME_MODE) == ACT && ram.u16(TWO_PLAYERS) == 0
}

/// How many chunks a row of the background holds.
fn background_width(ram: &[u8], row: i32) -> i32 {
    let at = LAYOUT + row * 0x100 + 0x80;
    (0..0x80).rev().find(|x| ram.u8(at + x) != 0).map_or(0, |x| x + 1)
}

/// An entry of the name table from a chunk; `x` and `y` in cells, of which only the place in the chunk counts.
pub fn chunk_cell(ram: &[u8], chunk: i32, x: i32, y: i32) -> i32 {
    let block = ram.u16(chunk * 0x80 + (y >> 1 & 7) * 0x10 + (x >> 1 & 7) * 2);
    let (mirrored, upside_down) = (block >> 10 & 1, block >> 11 & 1);
    let entry = BLOCKS + (block & 0x3ff) * 8 + ((y & 1) ^ upside_down) * 4 + ((x & 1) ^ mirrored) * 2;
    ram.u16(entry) ^ (block & 0xc00) << 1
}

/// The rows of Emerald Hill's sky and horizon, which move a pixel for every 64 of the camera: the console's picture never
/// gets to either end of them, where they do not fit together. A wider one does, and shows them mirrored there.
const HORIZON: std::ops::Range<i32> = 0..14;
/// How many columns the background has there.
const WIDE: i32 = 64;

#[derive(Default)]
pub struct Zones;

impl Level for Zones {
    const CAMERA: [i32; 2] = CAMERA;
    const BACK_X: &'static [i32] = &[0xee08, 0xee10, 0xee18];
    const BACK_Y: i32 = 0xee0c;

    fn in_act(m: &Machine) -> bool {
        is_act(m.ram) && m.vdp.reg[12] & 6 == 0 && is_set_for_an_act(m, false)
    }

    /// While the act's clock runs.
    fn player(ram: &[u8]) -> Option<[i32; 2]> {
        (ram.u8(OBJECTS.first) != 0 && ram.u8(0xfe1e) != 0).then(|| [ram.u16(OBJECTS.first + 8), ram.u16(OBJECTS.first + 0x0c)])
    }

    /// A row of the background goes on to both sides as the same row again: several zones scroll theirs by lines with the
    /// background's camera left at 0.
    fn layout(ram: &[u8], layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if y < 0 {
            return;
        }
        let chunks = LAYOUT + (y >> 4 & 15) * 0x100 + layer as i32 * 0x80;
        let width = if layer == 1 { background_width(ram, y >> 4 & 15) } else { 0 };
        for (x, cell) in (x..).zip(row).filter(|(x, _)| layer == 1 || *x >= 0) {
            let column = if width != 0 { (x >> 4).rem_euclid(width) } else { x >> 4 & 0x7f };
            *cell = blank(chunk_cell(ram, ram.u8(chunks + column), x, y));
        }
    }

    /// In Casino Night without the sign there, whose letters would be turned round.
    fn apart(ram: &[u8]) -> Option<i32> {
        Some(if ram.u8(ZONE) == 0x0c { 13 } else { 0 })
    }

    /// Down to the last row that holds a chunk; the rows have widths of their own.
    fn background(ram: &[u8]) -> Option<[i32; 2]> {
        let rows = (0..16).rev().find(|&row| background_width(ram, row) != 0).map_or(0, |row| row + 1);
        Some([0, rows * 16])
    }

    fn cells(&self, m: &Machine, land: &Land<Self>, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer != 1 || m.ram.u8(ZONE) != 0 || !HORIZON.contains(&y) {
            return land.cells(m, layer, x, y, row);
        }
        for (x, cell) in (x..).zip(row) {
            let (at, turn) = match x {
                ..0 => (-1 - x, 0x800),
                WIDE.. => (2 * WIDE - 1 - x, 0x800),
                _ => (x, 0),
            };
            land.cells(m, layer, at, y, std::slice::from_mut(cell));
            *cell = blank(*cell ^ turn);
        }
    }

    fn extras(&mut self, m: &Machine, round: &mut Round) {
        // In Emerald Hill the game scrolls 222 lines and leaves old values for the last two.
        round.last_scrolled = if m.ram.u8(ZONE) == 0 { 221 } else { i32::MAX };
        round.lines.end = round.last_scrolled.saturating_add(1);
        round.extras.clear();
        OBJECTS.place(m, &mut round.extras);
        round.extras.extend(rings(m.rom, m.ram).filter(|s| is_far(s) && is_loaded(m, s)));
    }

    fn move_display(&self, m: &Machine, round: &mut Round) {
        move_sonic_display(m, round);
    }
}

/// The rings of an act: 6 bytes each, of which the first word is 0 until the ring is taken (its low byte is then a frame of
/// the sparkle), and the others x and y. The first record is not used.
pub const RINGS: i32 = 0xe800;
pub const RINGS_END: i32 = RINGS + 0x600;
/// The frame shown of all rings that turn.
const RING_FRAME: i32 = 0xfea3;
/// Eight frames of one piece in the cartridge, and what is added to its tile.
const RING_MAPPINGS: i32 = 0x1736a;
const RING_ART: i32 = 0x26bc;

/// None from a cartridge of another build than the tables': the pieces are read at a place in it.
fn rings<'a>(rom: &'a [u8], ram: &'a [u8]) -> impl Iterator<Item = Sprite> + 'a {
    let known = has_tables(rom);
    let camera = CAMERA.map(|at| ram.s16(at));
    (RINGS + 6..RINGS_END).step_by(6).take_while(move |_| known).filter_map(move |at| {
        let (x, y) = (ram.s16(at + 2), ram.s16(at + 4));
        if ram.s16(at) < 0 || (x, y) == (0, 0) {
            return None;
        }
        let frame = match ram.u8(at + 1) {
            0 => ram.u8(RING_FRAME),
            sparkle => sparkle,
        };
        let piece = RING_MAPPINGS + rom.s16(RING_MAPPINGS + frame * 2);
        (frame < 8).then(|| Sprite {
            x: x - camera[0] + rom.s16(piece + 6),
            y: y - camera[1] + rom.u8(piece) as i8 as i32,
            size: rom.u8(piece + 1),
            attr: (rom.u16(piece + 2) + RING_ART) & 0xffff,
            bank: false,
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::status::Reader;
    use mdengine::vdp::Vdp;
    use shared::View;

    /// What is shown of an object to the right of the console's picture, at 400, 100. From $200 on its cartridge has a table
    /// of one frame, and at $204 that frame's only piece.
    fn beside(kind: u8, render: u8, mappings: u8, frame: u8) -> Vec<Sprite> {
        let (mut rom, mut ram, mut vdp) = (vec![0; 0x300], vec![0; 0x10000], Vdp::new(false));
        rom[0x200..0x20c].copy_from_slice(&[0, 2, 0, 1, 0xf8, 5, 0, 0, 0, 0, 0xff, 0xf8]);
        let record = OBJECTS.first as usize;
        ram[record..record + 14].copy_from_slice(&[kind, render, 0, 0x10, 0, 0, 2, mappings, 1, 0x90, 0, 0, 0, 100]);
        ram[record + 0x1a] = frame;
        vdp.vram[0x10 * 32] = 1;
        let mut extras = Vec::new();
        OBJECTS.place(&Machine { rom: &rom, ram: &ram, vdp: &vdp }, &mut extras);
        extras
    }

    const PIECE: Sprite = Sprite { x: 392, y: 92, size: 5, attr: 0x10, bank: false };

    #[test]
    fn a_switch_of_paths_is_not_shown() {
        assert_eq!(beside(0x26, 4, 0, 0), [PIECE]);
        assert_eq!(beside(3, 4, 0, 0), []);
    }

    #[test]
    fn what_rises_from_a_monitor_is_one_piece() {
        assert_eq!(beside(0x2e, 0x24, 4, 7), [PIECE]);
    }

    #[test]
    fn a_cartridge_without_the_tables_gives_no_rings_or_posts() {
        let (mut rom, mut ram) = (vec![0; 0xe7000], vec![0; 0x10000]);
        // One ring laid in the first act, and one star post.
        rom[0xe4300..0xe430a].copy_from_slice(&[0, 4, 0, 0, 0, 100, 0, 0, 0xff, 0xff]);
        rom[0xe6800..0xe6802].copy_from_slice(&[0, 0x10]);
        rom[0xe6810..0xe6818].copy_from_slice(&[0, 100, 0, 0, 0x79, 1, 0xff, 0xff]);
        // An act for one player, with a ring lying.
        ram[GAME_MODE as usize] = ACT as u8;
        ram[OBJECTS.first as usize] = 1;
        ram[RINGS as usize + 9] = 100;
        let seen = |rom: &[u8]| {
            let hunt = Reader::default().read(rom, &ram, 0).hunt.unwrap();
            (rings(rom, &ram).count(), hunt.laid, hunt.all_posts)
        };
        assert_eq!(seen(&rom), (0, 0, 0));
        // The words of the two routines.
        rom[0x172ce..0x172d4].copy_from_slice(&[0x43, 0xf9, 0, 0x0e, 0x43, 0]);
        rom[0x17ac6..0x17aca].copy_from_slice(&0x000e_6800u32.to_be_bytes());
        assert_eq!(seen(&rom), (1, 1, 1));
    }
}
