// SPDX-License-Identifier: GPL-3.0-only
//! The act's picture for the map, in the game's own art. All chunks are read from the console once an act; from them the act is
//! put together as its layout has it now.

use crate::act::{act_key, ActMap, CHUNK, CLOCK_RUNS, SIGNS};
use crate::level::{chunk, is_act, BLOCKS};
use crate::status::Ground as Layout;
use mdpages::artmap::{Builder, Facts, Pace, Picture};
use mdpages::ui::Land;
use mdpages::{Console, Shelf};
use shared::{fnv, Bytes};
use std::sync::Arc;

/// Dark blue behind the ground: the far background moves at a speed of its own and cannot be in a map.
const BEHIND: u16 = 0x420;
/// The act's colours, never those under water.
const PALETTE: i32 = 0xfb00;
/// Tiles still to be unpacked: an address.
const TILE_QUEUE: i32 = 0xf680;
/// Cells along a chunk.
const CELLS: usize = 32;
/// The picture of all chunks has so many in a row and so many rows; work RAM has room for 82 of them.
const ACROSS: usize = 8;
const DOWN: usize = 11;
const CHUNKS: usize = 82;
const SIDE: usize = ACROSS * CELLS;
/// Below the chunks stands a row with the monitors' signs, and nothing else.
const FOOT: usize = DOWN * CELLS;
const CLEAR: [usize; 2] = [SIDE - 1, FOOT];

struct Chunks;

impl Facts for Chunks {
    fn key(&mut self, c: &Console) -> String {
        act_key(c.ram)
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        Some([SIDE * 8, FOOT * 8 + 16])
    }

    /// The clock starts once the title card has gone.
    fn in_play(&mut self, c: &Console) -> bool {
        is_act(c.ram) && c.ram.u8(CLOCK_RUNS) != 0 && c.ram.u32(TILE_QUEUE) == 0
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        if layer != 0 {
            return 0;
        }
        if y >= FOOT as i32 {
            // A sprite counts its tiles downwards first.
            let sign = SIGNS.get(x as usize / 2);
            return sign.map_or(0, |(_, tile)| 0x8000 | (tile + (x & 1) * 2 + (y & 1)) as u16);
        }
        // Chunks are counted from 1.
        let number = y as usize / CELLS * ACROSS + x as usize / CELLS + 1;
        if number > CHUNKS {
            return 0;
        }
        let block = c.ram.u16(chunk(number as i32) + (y >> 1 & 15) * 0x20 + (x >> 1 & 15) * 2);
        let (mirrored, upside_down) = (block >> 11 & 1, block >> 12 & 1);
        let entry = BLOCKS + (block & 0x3ff) * 8 + ((y & 1) ^ upside_down) * 4 + ((x & 1) ^ mirrored) * 2;
        (c.ram.u16(entry) ^ (block & 0x1800)) as u16
    }

    fn behind_all(&self) -> Option<u16> {
        Some(BEHIND)
    }

    fn palette(&self, c: &Console) -> [u16; 64] {
        std::array::from_fn(|n| if n == 0 { BEHIND } else { c.ram.u16(PALETTE + n as i32 * 2) as u16 })
    }

    /// The act's own lines change all the time; Sonic's does not.
    fn colours(&self, c: &Console) -> u32 {
        self.palette(c)[1..16].iter().map(|&colour| u32::from(colour)).sum()
    }
}

pub struct Ground {
    /// Another one is another picture. It begins with the act's name.
    key: String,
    pub land: Arc<Land>,
    /// The y in the act of the picture's first row.
    pub top: i32,
}

pub struct Art {
    chunks: Builder<Chunks>,
    ground: Option<Ground>,
}

/// The name of a monitor's sign on the shelf.
pub fn sign(chunks: &Picture, holds: i32) -> String {
    format!("{} {holds}", chunks.key)
}

impl Art {
    /// `run`: a number that differs each time the program runs.
    pub fn new(run: u32) -> Art {
        Art { chunks: Builder::new(Chunks, Pace::default(), run), ground: None }
    }

    /// Called after every frame.
    pub fn after_frame(&mut self, c: &Console) {
        self.chunks.after_frame(c);
    }

    pub fn reset(&mut self) {
        self.chunks.reset();
    }

    /// The picture of the chunks, if they are this act's.
    pub fn chunks(&self, act: &str) -> Option<&Picture> {
        self.chunks.picture().filter(|p| p.key.strip_prefix(act).is_some_and(|rest| rest.starts_with('#')))
    }

    /// Puts the act together, unless it is there already.
    pub fn update(&mut self, m: &ActMap, layout: &Layout) {
        let Some(chunks) = self.chunks(&m.key) else { return };
        // On whole cells.
        let (top, bottom) = (m.top as usize / 8, (m.top + m.height) as usize / 8);
        let (columns, rows) = (m.width as usize / 8, bottom - top);
        let key = format!("{} {top} {columns}x{rows} {:08x}", chunks.key, fnv(layout.layout.iter().copied()));
        if columns == 0 || rows == 0 || self.ground.as_ref().is_some_and(|g| g.key == key) {
            return;
        }
        let land = chunks.land.arranged(columns, rows, |x, y| {
            let y = y + top;
            // The highest bit marks a loop.
            match layout.layout[(y / CELLS & 7) * 64 + (x / CELLS & 63)] as usize & 0x7f {
                n @ 1..=CHUNKS => [(n - 1) % ACROSS * CELLS + x % CELLS, (n - 1) / ACROSS * CELLS + y % CELLS],
                _ => CLEAR,
            }
        });
        self.ground = land.map(|land| Ground { key, land: Arc::new(land), top: top as i32 * 8 });
    }

    /// The act in its own art, once it was read.
    pub fn ground(&self, act: &str) -> Option<&Ground> {
        self.ground.as_ref().filter(|g| g.key.strip_prefix(act).is_some_and(|rest| rest.starts_with('#')))
    }

    pub fn pictures(&self, shelf: &mut Shelf<()>) {
        let Some(chunks) = self.chunks.picture() else { return };
        for (n, (holds, _)) in SIGNS.iter().enumerate() {
            shelf.add(&sign(chunks, *holds), 16, 16, |x, y| chunks.land.pixel(n * 16 + x, FOOT * 8 + y));
        }
    }
}

const _: () = assert!(CHUNK as usize == CELLS * 8);
