// SPDX-License-Identifier: GPL-3.0-only
//! An area as one picture, all of it from the cartridge.
//!
//! The tiles are in a packing of the game's own, and its routine at $C500 (A0 the packed tiles, A1 where they go; it
//! returns their length in D1) reads tables that the one at $C5BE builds (A2 where). Both run here on a processor with a
//! copy of the cartridge, a little in each frame: the largest set takes about 2 million instructions.

use crate::area::{part, Layout, HEIGHT, TILES_HIGH};
use mdpages::console::{colour, tile};
use mdpages::ui::{Colour, Land};
use shared::twin::Twin;
use shared::Bytes;
use std::collections::HashMap;
use std::sync::Arc;

/// Work RAM: the four palette lines on their way to the chip.
const PALETTE: i32 = 0x9f4c;
pub const BUILD_TABLES: u32 = 0xc5be;
pub const UNPACK: u32 = 0xc500;
const TABLES: u32 = 0xffff_d4ca;
pub const TILES: usize = 0x100;
const STACK: u32 = 0xffff_fefc;
/// Instructions in one frame, and frames after which the routine has gone astray.
pub const STEPS: usize = 100_000;
const FRAMES: u32 = 200;
/// Where plane A is empty: a dark blue, before which the rooms stand out.
const EMPTY: Colour = [24, 30, 48, 255];

/// The registers with which both routines start, for the packed tiles at `at`.
pub fn registers(at: u32) -> [u32; 16] {
    let mut r = [0; 16];
    (r[8], r[9], r[10], r[15]) = (at, 0xffff_0000 | TILES as u32, TABLES, STACK);
    r
}

enum Work {
    Tables,
    Tiles,
}

struct Job {
    area: i32,
    work: Work,
    twin: Twin,
    frames: u32,
}

#[derive(Default)]
pub struct Art {
    /// The areas drawn; None for one without a layout.
    lands: HashMap<i32, Option<Arc<Land>>>,
    job: Option<Job>,
    /// Palette line 3, which is the same in all areas: Dizzy's and the strip's.
    line: Option<[Colour; 16]>,
}

impl Art {
    pub fn land(&self, area: i32) -> Option<&Arc<Land>> {
        self.lands.get(&area)?.as_ref()
    }

    /// Whether this area cannot be drawn.
    pub fn fails(&self, area: i32) -> bool {
        self.lands.get(&area).is_some_and(Option::is_none)
    }

    /// Goes on with the picture of `area`, the one to be shown. `here` is the area in play. True when it is done.
    pub fn after_frame(&mut self, rom: &[u8], ram: &[u8], area: i32, here: Option<i32>) -> bool {
        // The colours are read when the area's own show that no picture is coming or going.
        if let Some(here) = here.filter(|_| self.line.is_none()) {
            let own = part(rom, here, 0x18);
            if (0..32).step_by(2).all(|n| ram.u16(PALETTE + n) & 0xeee == rom.u16(own + n) & 0xeee) {
                self.line = Some(line(ram, PALETTE + 96));
            }
        }
        let Some(status) = self.line.filter(|_| !self.lands.contains_key(&area)) else { return false };
        let mut job = self.job.take().filter(|job| job.area == area).unwrap_or_else(|| {
            let mut twin = Twin::new(rom.to_vec());
            twin.start(BUILD_TABLES, registers(0));
            Job { area, work: Work::Tables, twin, frames: 0 }
        });
        job.frames += 1;
        if !job.twin.run(0, STEPS, |_, _| {}) {
            if job.frames < FRAMES {
                self.job = Some(job);
                return false;
            }
            self.lands.insert(area, None);
            return true;
        }
        if let Work::Tables = job.work {
            job.twin.start(UNPACK, registers(part(rom, area, 0) as u32));
            job.work = Work::Tiles;
            self.job = Some(job);
            return false;
        }
        let length = job.twin.cpu.r[1] as usize;
        let tiles = job.twin.ram()[TILES..].get(..length);
        let land = tiles.and_then(|tiles| draw(tiles, &Layout::read(rom, area)?, &line(rom, part(rom, area, 0x18)), &status));
        self.lands.insert(area, land.map(Arc::new));
        true
    }
}

fn line(from: &[u8], at: i32) -> [Colour; 16] {
    std::array::from_fn(|n| colour(from.u16(at + 2 * n as i32) as u16))
}

fn draw(tiles: &[u8], layout: &Layout, own: &[Colour; 16], status: &[Colour; 16]) -> Option<Land> {
    // As long as video memory, for the tiles that a cell may name.
    let mut vram = tiles.to_vec();
    vram.resize(0x10000, 0);
    let mut all: HashMap<i32, [u8; 64]> = HashMap::new();
    for y in 0..TILES_HIGH {
        for x in 0..layout.width {
            let entry = layout.entry(x, y);
            all.entry(entry).or_insert_with(|| tile(&vram, entry as u16));
        }
    }
    Land::from_picture(layout.width as usize * 8, HEIGHT as usize, |x, y| {
        let entry = layout.entry(x as i32 >> 3, y as i32 >> 3);
        let ink = usize::from(all[&entry][(y & 7) * 8 + (x & 7)]);
        match ink {
            0 => EMPTY,
            _ if entry >> 13 & 3 == 3 => status[ink],
            _ => own[ink],
        }
    })
}
