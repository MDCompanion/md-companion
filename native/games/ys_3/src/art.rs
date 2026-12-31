// SPDX-License-Identifier: GPL-3.0-only
//! The area's ground as one picture in the game's own tiles, and a small picture of each kind of foe as it stands on
//! the screen.

use crate::areas::{area_key, loaded_area, whereabouts, Whereabouts};
use crate::level::{foreground, unlit};
use crate::pieces::body;
use crate::wideview::{far_picture, Far};
use mdpages::artmap::{brightness, Facts};
use mdpages::console::{colour, is_dark};
use mdpages::ui::Colour;
use mdpages::Console;
use shared::Bytes;
use std::collections::HashMap;

/// Is this area's ground what the game is showing? The main program waits for the picture in one of four places.
fn playing(ram: &[u8]) -> bool {
    [0xe6a, 0x110e].contains(&ram.u32(0xffdc)) || [0x124e, 0x12dc].contains(&ram.u32(0xffda))
}

#[derive(Default)]
pub struct Ground {
    at: Option<Whereabouts>,
}

impl Facts for Ground {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.at = whereabouts(c.ram);
        self.at.map_or_else(String::new, |_| area_key(c.ram))
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.at.map(|at| [at.width as usize, at.height as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        loaded_area(c.rom, c.ram).is_some() && playing(c.ram) && c.ram.u8(0xe1f3) & 1 == 0
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        let Some(at) = self.at else { return 0 };
        let ram = c.ram;
        let column = x + at.left / 8;
        if layer == 0 {
            let shift = if at.height > 128 { 6 } else { 8 };
            return if unlit(ram) { 0 } else { foreground(ram, column, y, shift) as u16 };
        }
        let far = far_picture(c.rom, at.area);
        if let Far::Map { top } = far {
            let column = if y < top { column & 31 } else { column };
            return (ram.u16(0x2802 + (y & 15) * 256 + (column & 127) * 2) & 0xf9ff) as u16;
        }
        let (mut cell, mut flip) = (column & if far == Far::Copies { 31 } else { 63 }, 0);
        if let Far::Ends { end, .. } = far {
            let wide = end / 8;
            let round = column % (2 * wide);
            (cell, flip) = if round < wide { (round, 0) } else { (2 * wide - 1 - round, 0x800) };
        }
        // The game's own copy of the far plane, 32 rows; a taller one is shown twice.
        let row = y & if far == Far::Copies { 15 } else { 31 };
        (ram.u16(0xa8c4 + row * 128 + cell * 2) ^ flip) as u16
    }

    /// Hits flash the foes' colours, and the bars have their own: only the ground's two lines count.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[..32])
    }
}

/// The largest a foe's small picture is, in its own dots; a larger foe is shown with every second or third dot.
const PORTRAIT: i32 = 56;

/// A foe's small picture: a colour of the picture it was cut from for each dot, 0 for none.
pub struct Portrait {
    pub width: i32,
    pub height: i32,
    pub dots: Vec<u8>,
    pub colours: [Colour; 64],
    /// How many dots of the console's picture it covers.
    full: i32,
}

/// By kind: sent once a kind, to tell the rows of the Foes page apart.
#[derive(Default)]
pub struct Portraits(pub HashMap<i32, Portrait>);

impl Portraits {
    /// True when one was added.
    pub fn after_frame(&mut self, c: &Console) -> bool {
        let ram = c.ram;
        if c.frame % 20 != 0 || !playing(ram) || is_dark(c.vdp) || unlit(ram) {
            return false;
        }
        let mut added = false;
        for a in (0xe300..=0xe882).step_by(94) {
            let kind = ram.u16(a + 4);
            // Not one beaten, struck just now (its colours flash) or without strength.
            let seen = self.0.get(&kind);
            if ram.u8(a) & 0xe0 != 0x80 || (seen.is_some() && ram.u8(a) & 4 == 0) || ram.u16(a + 0x1e) == 0 {
                continue;
            }
            // A guardian may come in folded up: a fuller picture of it takes the place of the first.
            if let Some(cut) = cut(c, a).filter(|cut| seen.is_none_or(|old| 5 * cut.full > 6 * old.full)) {
                self.0.insert(kind, cut);
                added = true;
            }
        }
        added
    }
}

/// The picture of the thing whose record is at `a`.
fn cut(c: &Console, a: i32) -> Option<Portrait> {
    let mut pieces = Vec::new();
    body(c.ram, c.rom, a, &mut pieces);
    let x = pieces.iter().map(|p| p.x).min()?;
    let y = pieces.iter().map(|p| p.y).min()?;
    let width = pieces.iter().map(|p| p.x + p.width).max()? - x;
    let height = pieces.iter().map(|p| p.y + p.height).max()? - y;
    let step = (width.max(height) + PORTRAIT - 1) / PORTRAIT;
    if step < 1 || width.max(height) > 512 {
        return None;
    }
    let [w, h] = [width, height].map(|n| (n + step - 1) / step);
    let mut dots = vec![0u8; (w * h) as usize];
    for p in pieces.iter().rev() {
        for (j, i) in (0..h).flat_map(|j| (0..w).map(move |i| (j, i))) {
            let (mut px, mut py) = (i * step + x - p.x, j * step + y - p.y);
            if px < 0 || py < 0 || px >= p.width || py >= p.height {
                continue;
            }
            if p.tile & 0x800 != 0 {
                px = p.width - 1 - px;
            }
            if p.tile & 0x1000 != 0 {
                py = p.height - 1 - py;
            }
            let tile = (p.tile & 0x7ff) + (px >> 3) * (p.height / 8) + (py >> 3);
            let pair = c.vdp.vram[((tile * 32 + (py & 7) * 4 + ((px & 7) >> 1)) & 0xffff) as usize];
            let dot = if px & 1 != 0 { pair & 15 } else { pair >> 4 };
            if dot != 0 {
                dots[(j * w + i) as usize] = ((p.tile >> 9) & 48) as u8 | dot;
            }
        }
    }
    let full = dots.iter().filter(|&&d| d != 0).count() as i32 * step * step;
    let colours = std::array::from_fn(|i| colour(c.vdp.cram[i]));
    Some(Portrait { width: w, height: h, dots, colours, full })
}
