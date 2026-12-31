// SPDX-License-Identifier: GPL-3.0-only
//! The part of a stage as one picture in the game's own art, and the yellow capitals of its text screens.

use crate::status::{scene_name, status};
use crate::wideview::{agrees, map_blocks, map_entry, stage_plane};
use mdpages::artmap::Facts;
use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;
use mdpages::Console;
use widescreen::Machine;

#[derive(Default)]
pub struct Land {
    colours: Vec<u16>,
    /// Counts the frames in which 16 colours or more change on three of the four palette lines, as in a fade. The lamps,
    /// the snow, the factory's alarm and Apocalypse's room change fewer, again and again, and are let pass.
    fades: u32,
}

/// The plane with the ground; that in front where no plane is wider than the screen.
fn ground(c: &Console) -> usize {
    stage_plane(c.ram).unwrap_or(0)
}

impl Facts for Land {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.colours.resize(64, 0);
        let mut changed = [0; 4];
        for (i, _) in self.colours.iter().zip(&c.vdp.cram).enumerate().filter(|(_, (was, is))| was != is) {
            changed[i >> 4] += 1;
        }
        self.colours.copy_from_slice(&c.vdp.cram);
        self.fades += (changed.iter().sum::<i32>() >= 16 && changed.iter().filter(|&&n| n > 0).count() >= 3) as u32;
        scene_name(c.ram).into()
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        map_blocks(c.ram, ground(c)).map(|(width, height)| [width as usize * 32, height as usize * 32])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        status(c.ram).on
    }

    fn colours(&self, _c: &Console) -> u32 {
        self.fades
    }

    /// Not in the dark start of a fade, nor while the map in memory is not the one on the screen.
    fn prepare(&mut self, c: &Console) -> bool {
        let bright = |&c: &u16| c & 0xe >= 0xa || c & 0xe0 >= 0xa0 || c & 0xe00 >= 0xa00;
        c.vdp.cram.iter().any(bright) && agrees(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp }, ground(c))
    }

    /// The ground alone, in both layers.
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        map_entry(c.rom, c.ram, ground(c), x, y).unwrap_or(0) as u16
    }
}

const FONT: usize = 0x6c0;
const LAST: usize = 0x3a;
const LINE: usize = 3;
const TEXT: usize = 15;
const EDGE: usize = 14;

/// Codes are those of ASCII less $20. Left out are the halves of a copyright sign, a bullet and a blank.
const FACTS: StyleFacts = StyleFacts {
    text: TEXT as u8,
    back: 0,
    edges: &[EDGE as u8],
    // The text screens have no window: nine clear tiles.
    frame: Some([0x100; 9]),
    frame_line: Some(LINE),
    accents: &[("gold", LINE, EDGE)],
    accept: |look| look.back == [0, 0, 0, 255],
    ..StyleFacts::new(FONT, LAST, |code| match code {
        1..=7 | 0xb..=0x1f | 0x21..=LAST => char::from_u32(0x20 + code as u32),
        _ => None,
    })
};

/// The packed font in the cartridge, and its two colours, edge first.
const FONT_AT: usize = 0x63d7e;
const COLOURS_AT: usize = 0x683a2;

/// Tiles in the game's own form of the Nemesis packing: a word with the number of rows; for each code its length in bits
/// and its colour and run (up to 16), the codes counting up from 0 and $FF after the last; then the bits.
fn unpack(rom: &[u8], at: usize) -> Option<Vec<u8>> {
    let size = usize::from(u16::from_be_bytes([*rom.get(at)?, *rom.get(at + 1)?])) * 8;
    let mut packed = rom.get(at + 2..)?.iter();
    let mut codes = Vec::new();
    let (mut code, mut length) = (0u32, 0);
    loop {
        let long = *packed.next()?;
        if long == 0xff {
            break;
        }
        code <<= long.checked_sub(length).filter(|_| long <= 8)?;
        length = long;
        codes.push((length, code, *packed.next()?));
        code += 1;
    }
    let mut bits = packed.flat_map(|&byte| (0..8).rev().map(move |bit| u32::from(byte >> bit & 1)));
    let mut pixels = Vec::with_capacity(size + 16);
    while pixels.len() < size {
        let (mut code, mut length) = (0, 0);
        let run = loop {
            (code, length) = (code << 1 | bits.next()?, length + 1);
            if (length, code) == (6, 0x3f) {
                break (0..8).try_fold(0, |all, _| Some(all << 1 | bits.next()? as u8))?;
            }
            if let Some(found) = codes.iter().find(|c| (c.0, c.1) == (length, code)) {
                break found.2;
            }
            if length == 8 {
                return None;
            }
        };
        pixels.extend(std::iter::repeat_n(run & 15, usize::from(run >> 4) + 1));
    }
    pixels.truncate(size);
    Some(pixels.chunks_exact(2).map(|two| two[0] << 4 | two[1]).collect())
}

/// The look of the text screens, from the cartridge.
pub fn look(rom: &[u8]) -> Option<Look> {
    let mut own = unpack(rom, FONT_AT)?;
    let line = own.len();
    own.resize(line + EDGE * 2, 0);
    own.extend(rom.get(COLOURS_AT..)?.get(..4)?);
    gamestyle::from_rom(&FACTS, &own, 0, line)
}

#[cfg(test)]
mod tests {
    use super::unpack;

    #[test]
    fn letters_unpack() {
        // One row: code 0 is two of colour 1, code 10 one of colour 2; after six ones a run of its own, five of colour 3.
        let packed = [0, 1, 1, 0x11, 2, 0x02, 0xff, 0b0_10_11111, 0b1_0100_001, 0b1_0000000];
        assert_eq!(unpack(&packed, 0).unwrap(), [0x11, 0x23, 0x33, 0x33]);
        assert_eq!(unpack(&packed[..8], 0), None);
    }
}
