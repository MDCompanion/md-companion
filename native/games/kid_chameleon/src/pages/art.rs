// SPDX-License-Identifier: GPL-3.0-only
//! The level as one picture in the game's own art, made again when a block breaks, and the letters of the opening story.

use crate::marks::list;
use crate::player::whereabouts;
use crate::wideview::{clear_pattern, layout_entry, level_ready, FAR_STILL, HEIGHT_BLOCKS, LAYOUT, LEVEL, WIDTH_BLOCKS};
use mdpages::artmap::{brightness, Facts};
use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;
use mdpages::Console;
use shared::Bytes;
use widescreen::Machine;

const PAUSED: i32 = 0xfad0;
/// Ghost blocks: a list of rows of them, each with its first block, how many and whether they stand one under the other.
const GHOSTS: i32 = 0xf8da;
const GHOST: [u8; 2] = [0xe3, 0x04];
/// Frames from one look at the level to the next.
const EVERY: u32 = 16;

#[derive(Default)]
pub struct Land {
    asked: u32,
    key: String,
    /// The game's memory with every ghost block there: they come and go by themselves, and the map shows them all.
    still: Vec<u8>,
    clear: i32,
}

/// The beginning of the keys of a level's pictures.
pub fn key_of(level: i32) -> String {
    format!("kid {level} ")
}

fn steady(ram: &[u8]) -> Vec<u8> {
    let mut copy = ram.to_vec();
    for entry in list(ram, GHOSTS, 16) {
        let step = if ram.u8(entry + 15) != 0 { 2 * ram.u16(WIDTH_BLOCKS) } else { 2 };
        let from = ram.u16(entry + 8);
        for at in (0..ram.u8(entry + 14)).map(|i| from + i * step).filter(|at| (LAYOUT..0xfffe).contains(at)) {
            copy[at as usize..][..2].copy_from_slice(&GHOST);
        }
    }
    copy
}

fn key(ram: &[u8]) -> String {
    let end = (LAYOUT + 2 * ram.u16(WIDTH_BLOCKS) * ram.u16(HEIGHT_BLOCKS)).min(0x10000);
    // A block in the middle of its bounce has the number of the ground behind it, and some blocks turn without end.
    let moves = |entry: i32| entry >> 12 == 6 || entry >> 8 == 0x8d;
    let blocks = (LAYOUT..end).step_by(2).map(|at| (at, ram.u16(at))).filter(|&(_, entry)| !moves(entry));
    let sum = blocks.fold(0i32, |sum, (at, entry)| sum.wrapping_mul(31).wrapping_add(entry + at));
    format!("{}{sum}", key_of(ram.u16(LEVEL)))
}

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        if self.asked % EVERY == 0 || !self.key.starts_with(&key_of(c.ram.u16(LEVEL))) {
            self.still = steady(c.ram);
            self.key = key(&self.still);
        }
        self.asked = self.asked.wrapping_add(1);
        self.key.clone()
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        whereabouts(c.ram).map(|at| at.size.map(|n| n as usize))
    }

    /// Not in the pause, which is dim: the page keeps the picture it has.
    fn in_play(&mut self, c: &Console) -> bool {
        let m = Machine { rom: c.rom, ram: c.ram, vdp: c.vdp };
        level_ready(&m) && c.ram.u8(FAR_STILL) == 0 && c.ram.u8(PAUSED) == 0 && whereabouts(c.ram).is_some()
    }

    fn prepare(&mut self, c: &Console) -> bool {
        self.clear = clear_pattern(c.vdp, 0);
        true
    }

    /// The colours the ground keeps: the others glow, or flash when Kid is hurt.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[..7]) + brightness(&c.vdp.cram[11..32])
    }

    /// The far picture moves at speeds of its own: the map has the ground on the backdrop's colour.
    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        let entry = if layer == 0 { layout_entry(c.rom, &self.still, x, y) } else { 0 };
        (if entry != 0 { entry } else { self.clear }) as u16
    }
}

const LETTERS: [char; 42] = [
    'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y',
    'Z', '·', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '.', '\'', ',', '!', '?',
];
const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 0,
    edges: &[2],
    // The story has no window: nine clear tiles.
    frame: Some([0x100; 9]),
    frame_line: Some(2),
    accept: |look| look.back == [0, 0, 0, 255],
    ..StyleFacts::new(0x7d2, LETTERS.len(), |code| LETTERS.get(code.wrapping_sub(1)).copied())
};

/// The packed letters in the cartridge, and the colours of the story's second picture, which are those of all its words.
const LETTERS_AT: usize = 0x1da86;
const COLOURS_AT: usize = 0x1c330;

/// The first `size` bytes of art in the game's own packing (sonicretro/kid-chameleon-disasm, `doc/formats.txt`): a word
/// with the length of the orders, the orders bit by bit, then the bytes they take.
fn unpack(rom: &[u8], at: usize, size: usize) -> Option<Vec<u8>> {
    let mut from = at + 2 + usize::from(u16::from_be_bytes([*rom.get(at)?, *rom.get(at + 1)?]));
    let mut order = (at + 2) * 8;
    let mut bits = |count: usize| {
        (0..count).try_fold(0, |all, _| {
            order += 1;
            Some(all << 1 | usize::from(rom.get((order - 1) / 8)? >> (7 - (order - 1) % 8) & 1))
        })
    };
    let mut next = || {
        from += 1;
        rom.get(from - 1).map(|&byte| usize::from(byte))
    };
    let mut out: Vec<u8> = Vec::with_capacity(size);
    while out.len() < size {
        if bits(1)? == 1 {
            out.push(next()? as u8);
            continue;
        }
        let (back, count) = if bits(1)? == 0 {
            (next()?, 2 + bits(1)?)
        } else {
            let back = bits(3)? << 8 | next()?;
            match bits(2)? {
                3 => match next()? {
                    0 => return None,
                    // The game empties its buffer here.
                    1..=5 => continue,
                    count => (back, count),
                },
                more => (back, 3 + more),
            }
        };
        let start = out.len().checked_sub(back).filter(|_| back > 0)?;
        for i in start..start + count {
            out.push(out[i]);
        }
    }
    out.truncate(size);
    Some(out)
}

/// The look of the opening story, from the cartridge.
pub fn look(rom: &[u8]) -> Option<Look> {
    // Code 0 is no letter.
    let mut own = vec![0; 32];
    own.extend(unpack(rom, LETTERS_AT, LETTERS.len() * 32)?);
    let line = own.len();
    own.extend(rom.get(COLOURS_AT..)?.get(..6)?);
    own.resize(line + 32, 0);
    gamestyle::from_rom(&FACTS, &own, 0, line)
}

#[cfg(test)]
mod tests {
    use super::unpack;

    #[test]
    fn letters_unpack() {
        // Three plain bytes, three from 2 back, eight from 6 back with a count of their own.
        let packed = [0, 2, 0b1110_0101, 0b0001_1000, 7, 8, 9, 2, 6, 8];
        assert_eq!(unpack(&packed, 0, 14).unwrap(), [7, 8, 9, 8, 9, 8, 7, 8, 9, 8, 9, 8, 7, 8]);
        assert_eq!(unpack(&packed, 0, 15), None);
    }
}
