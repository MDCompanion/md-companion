// SPDX-License-Identifier: GPL-3.0-only
//! What the map's picture is made with: the ground alone, since what is behind it repeats and moves at a speed of its own.

use crate::level::*;
use crate::view::area;
use mdpages::artmap::Facts;
use mdpages::Console;
use shared::Bytes;

/// The level's colours as they are when it is light ($752E); some caves go dark.
const COLOURS: i32 = 0x81a2;

#[derive(Default)]
pub struct Art {
    pub playing: bool,
}

impl Facts for Art {
    fn key(&mut self, c: &Console) -> String {
        room(c.ram).map_or_else(String::new, |part| area(c.ram.u8(LEVEL), part))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        room(c.ram).map(|p| [(p.right - p.left) as usize, (p.bottom - p.top) as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        // The ground has its own colours: no fade, and not one of the caves' dark stretches.
        let own = (1..16).filter(|&n| i32::from(c.vdp.cram[n]) == c.ram.u16(COLOURS + n as i32 * 2)).count();
        self.playing = same_code(c.rom) && room(c.ram).is_some() && c.ram.u8(LEVEL) < LEVELS && chip_ready(c.vdp) && own >= 12;
        self.playing
    }

    /// One entry for both layers.
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        room(c.ram).map_or(0, |p| level_cell(c.ram, 0, x + p.left / 8, y + p.top / 8) as u16)
    }

    /// The colours that some levels turn round are not the ground's first ones.
    fn colours(&self, c: &Console) -> u32 {
        c.vdp.cram[1..16].iter().map(|&v| u32::from((v >> 8) + (v >> 4 & 15) + (v & 15))).sum()
    }
}
