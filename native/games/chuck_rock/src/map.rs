// SPDX-License-Identifier: GPL-3.0-only
//! The two layers of a stage as the game keeps them in work RAM: numbers of blocks, each block two cells by two in the
//! cartridge. The routines read are the ones that draw a whole picture ($ECC8), a column of the ground ($F54C) and a
//! column of the far layer ($F8C0).

use mdengine::vdp::Vdp;
use shared::Bytes;

/// The block table's place in the cartridge; the far layer's blocks begin FAR_BLOCKS after it.
const BLOCKS: i32 = 0x0606;
const FAR_BLOCKS: i32 = 0xc00;
/// The ground: a word a block. Whatever is eaten or broken is changed here too.
const GROUND: i32 = 0x2494;
const GROUND_ACROSS: i32 = 334;
/// Seven blocks stand before the stage on each side of its first corner, where the camera never goes.
pub const EDGE: i32 = 7;
/// The far layer: a byte a block, 14 rows, as high as the picture.
const FAR: i32 = 0xa70c;
const FAR_ACROSS: i32 = 160;
const FAR_ROWS: i32 = 28;
/// By how many bits the far layer goes slower than the ground, 2 or 1.
const SLOWER: i32 = 0x05fc;
/// A stage is 36 blocks high; the camera's lowest place shows the last of them.
pub const STAGE_HEIGHT: i32 = 0x160 + 224;

/// The rows drawn on the stage map, without the scrolling border.
pub(crate) fn ground_rows(ram: &[u8], width: usize) -> impl Iterator<Item = &[u8]> {
    let stride = GROUND_ACROSS as usize * 2;
    let start = GROUND as usize + EDGE as usize * (stride + 2);
    (0..STAGE_HEIGHT as usize / 16).map(move |row| {
        let pos = start + row * stride;
        &ram[pos..pos + width / 16 * 2]
    })
}

pub const CAMERA_X: i32 = 0x0600;
pub const CAMERA_Y: i32 = 0x05fe;
pub const FAR_X: i32 = 0x05f8;
/// Cells of the picture that may differ from the map.
const DIFFERENT: usize = 60;

/// The code this was read from.
const CODE: [(i32, u32); 9] = [
    (0x1fd8a, 0x3cfc0000),
    (0x1fa7a, 0x203cffff),
    (0x1fcda, 0xd2f20000),
    (0xecc8, 0x4df900c0),
    (0xf5e6, 0x3412e742),
    (0xf94a, 0x1412e742),
    (0xb3b2, 0x32106754),
    (0xbca6, 0xb05062ec),
    (0xbb48, 0xd4433631),
];

/// False for a copy whose code lies elsewhere or was changed there.
pub fn same_code(rom: &[u8]) -> bool {
    CODE.iter().all(|&(at, code)| rom.u32(at) == code)
}

/// Work RAM as its low 16 bits.
pub fn word(ram: &[u8], at: i32) -> i32 {
    ram.u8(at & 0xffff) << 8 | ram.u8((at + 1) & 0xffff)
}

#[derive(Clone, Copy, Default)]
pub struct Layers {
    /// The stage's length in pixels.
    pub length: i32,
    /// The far layer's length in cells.
    far_end: i32,
    /// The plain entry it goes on with above and below, if there is one.
    above: Option<i32>,
    below: Option<i32>,
}

fn cell(ram: &[u8], rom: &[u8], blocks: i32, block: i32, x: i32, y: i32) -> i32 {
    let table = (word(ram, BLOCKS) as u32) << 16 | word(ram, BLOCKS + 2) as u32;
    let at = table as i64 + i64::from(blocks + i32::from((block << 3) as i16) + (y & 1) * 4 + (x & 1) * 2);
    usize::try_from(at).ok().and_then(|at| rom.get(at..at.checked_add(2)?)).map_or(0, |w| w.u16(0))
}

/// The chip's entry for a cell of the ground, counted from the stage's first corner.
pub fn ground(ram: &[u8], rom: &[u8], x: i32, y: i32) -> i32 {
    let column = ((x >> 1) + EDGE).clamp(0, GROUND_ACROSS - 1);
    let row = ((y >> 1) + EDGE).max(0);
    cell(ram, rom, 0, word(ram, GROUND + (row * GROUND_ACROSS + column) * 2), x, y)
}

impl Layers {
    /// Reads how long the stage is: round it the game keeps one block over and over.
    pub fn measure(ram: &[u8], rom: &[u8]) -> Layers {
        let at = |row: i32, column: i32| word(ram, GROUND + (row * GROUND_ACROSS + column) * 2);
        let border = at(0, 0);
        let mut column = GROUND_ACROSS - 1;
        while column >= EDGE && (EDGE..EDGE + STAGE_HEIGHT / 16).all(|row| at(row, column) == border) {
            column -= 1;
        }
        let length = (column + 1 - EDGE).max(0) * 16;
        // The far layer ends about where the console's picture stops at the stage's end; after it come odd cells at most.
        let filler = ram.u8(FAR + FAR_ACROSS * 14 - 1);
        let odd = |end: i32| (0..14).filter(|row| ram.u8(FAR + row * FAR_ACROSS + end - 1) != filler).count();
        let end = (1..=FAR_ACROSS).rev().find(|&end| odd(end) > 3).unwrap_or(0);
        let shown = ((length - 320).max(0) >> (word(ram, SLOWER) & 7)) + 320;
        let far_end = FAR_ACROSS.min(end.max((shown + 15) >> 4)) * 2;
        let mut layers = Layers { length, far_end, above: None, below: None };
        (layers.above, layers.below) = (layers.plain(ram, rom, 0), layers.plain(ram, rom, FAR_ROWS - 1));
        layers
    }

    /// The entry that fills more than half of a row of the far layer.
    fn plain(&self, ram: &[u8], rom: &[u8], row: i32) -> Option<i32> {
        let entries: Vec<i32> = (0..self.far_end).map(|x| self.far(ram, rom, x, row)).collect();
        entries.iter().copied().find(|&e| entries.iter().filter(|&&o| o == e).count() as i32 * 2 > self.far_end)
    }

    /// The same as `ground` for the far layer. It does not go up and down, and it goes slower than the ground, so the
    /// sides reach past its first and last columns and a tall picture past its rows: there it goes on as its
    /// reflection, or as plain sky or grass where its outer row is mostly that.
    pub fn far(&self, ram: &[u8], rom: &[u8], x: i32, y: i32) -> i32 {
        let end = self.far_end;
        let across = if x < 0 { -1 - x } else if x >= end { 2 * end - 1 - x } else { x };
        let beyond = if y < 0 { self.above } else if y >= FAR_ROWS { self.below } else { None };
        if let Some(plain) = beyond {
            return plain;
        }
        let down = if y < 0 { -1 - y } else if y >= FAR_ROWS { 2 * FAR_ROWS - 1 - y } else { y };
        let block = ram.u8((FAR + (down >> 1) * FAR_ACROSS + (across >> 1)) & 0xffff);
        let entry = cell(ram, rom, FAR_BLOCKS, block, across, down);
        entry ^ (if across == x { 0 } else { 0x800 } | if down == y { 0 } else { 0x1000 })
    }
}

/// True where the console's picture shows the ground work RAM holds, with the camera there.
pub fn ground_shown(vdp: &Vdp, ram: &[u8], rom: &[u8], [camera_x, camera_y]: [i32; 2]) -> bool {
    if vdp.reg[12] & 0x81 != 0x81 || vdp.reg[16] != 1 || vdp.reg[11] != 0 {
        return false;
    }
    let vram = &vdp.vram[..];
    // The chip knows the camera only as far as its plane goes round.
    let near = |value: i32, to: i32, size: i32| to + (value - to + size / 2).rem_euclid(size) - size / 2;
    let table = (i32::from(vdp.reg[13]) & 0x3f) << 10;
    let x0 = (near(-vram.u16(table), camera_x, 512) + 7) >> 3;
    let y0 = (near(i32::from(vdp.vsram[0]), camera_y, 256) + 7) >> 3;
    let plane = (i32::from(vdp.reg[2]) & 0x38) << 10;
    let cells = (y0..y0 + 27).flat_map(|y| (x0..x0 + 39).map(move |x| (x, y)));
    let differs = |&(x, y): &(i32, i32)| ground(ram, rom, x, y) != vram.u16(plane + (y & 31) * 128 + (x & 63) * 2);
    cells.filter(differs).nth(DIFFERENT).is_none()
}
