// SPDX-License-Identifier: GPL-3.0-only
//! The map of a stage's part in the game's own art, made while that art is loaded, and the look of the strip at the top.

use crate::map::{ground, part_of};
use crate::wideview::{playing, stage_row};
use mdpages::artmap::Facts;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::{Bytes, Console};
use shared::scratch;
use std::rc::Rc;

pub struct Land;

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        ground(c.ram).map_or(String::new(), |g| g.key)
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        ground(c.ram).map(|g| [g.width as usize, g.height as usize])
    }

    /// Also in the places where widescreen keeps the console's width.
    fn in_play(&mut self, c: &Console) -> bool {
        playing(c.ram) && part_of(c.ram).is_some()
    }

    fn colours(&self, _c: &Console) -> u32 {
        0
    }

    /// The ground alone, one entry for both planes: what lies behind it moves at a speed of its own.
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        let Some((all, n)) = part_of(c.ram) else { return 0 };
        let mut entry = [0];
        stage_row(c.ram, x + all[n].left * 32, y + all[n].top * 32, &mut entry);
        entry[0] as u16
    }
}

/// The strip has no frame: its own fill stands on every side.
const FILL: usize = 0x700;
const FACTS: StyleFacts = StyleFacts {
    back: 8,
    shadows: &[7],
    frame: Some([FILL as u16; 9]),
    frame_line: Some(3),
    ..StyleFacts::new(0x5df, 38, |code| match code {
        1..=26 => Some((b'A' + code as u8 - 1) as char),
        27 => Some('?'),
        28 => Some('!'),
        29..=38 => Some((b'0' + code as u8 - 29) as char),
        _ => None,
    })
};

/// The letters of the prompt to join, in the cartridge: with two players the prompt is not there.
const PROMPT: usize = 0xd5c1e;
/// The strip's figures and its fill, in video memory.
const FIGURES: usize = 0x7ed;
const STRIP: usize = 0x7eb;
/// Both in the cartridge: the packed block, which begins with the number of its last tile, the tile in video memory that
/// its first one becomes, and the strip's palette line.
const BLOCK: usize = 0xd6650;
const LAST: u8 = 75;
const FIRST: usize = 0x7b4;
const LINE_AT: usize = 0xbbecc;
/// The game's routine that unpacks a block to work RAM. A0 points to the block's address and a word with the place for it.
const UNPACK: u32 = 0x2374;
const ORDER: usize = 0xf00;
const PLACE: usize = 0x1000;
const STACK: u32 = 0xe000;
/// It takes 67,000 instructions.
const STEPS: usize = 200_000;
/// Colours of the strip's palette line.
const STRIP_BLUE: usize = 7;
const QUIET: usize = 14;

fn read(c: &Console) -> Option<Look> {
    look_of(c.rom, |tile, count| &c.vdp.vram[tile * 32..][..count * 32], &c.vdp.cram)
}

/// The strip from the cartridge.
fn from_rom(rom: &[u8]) -> Option<Look> {
    if rom.get(BLOCK) != Some(&LAST) {
        return None;
    }
    let mut ram = vec![0; 0x10000];
    ram[ORDER..][..4].copy_from_slice(&(BLOCK as u32).to_be_bytes());
    ram[ORDER + 4..][..2].copy_from_slice(&(PLACE as u16).to_be_bytes());
    let mut registers = [0; 16];
    registers[8] = 0xffff_0000 | ORDER as u32;
    let ram = scratch::call(&Rc::from(rom), ram, UNPACK, STACK, &mut registers, STEPS)?;
    let line = rom.get(LINE_AT..)?.get(..32)?;
    let cram = std::array::from_fn(|n| if n >= 48 { line.u16((n - 48) * 2) as u16 } else { 0 });
    let look = look_of(rom, |tile, count| &ram[PLACE + (tile - FIRST) * 32..][..count * 32], &cram)?;
    (contrast(look.text, look.back) >= 4.5).then_some(look)
}

/// The two ranges side by side, as the letters are read. `from` gives so many of the strip's tiles.
fn look_of<'a>(rom: &[u8], from: impl Fn(usize, usize) -> &'a [u8], cram: &[u16; 64]) -> Option<Look> {
    let mut vram = vec![0; 0x10000];
    let mut lay = |tile: usize, dots: &[u8]| vram[tile * 32..][..dots.len()].copy_from_slice(dots);
    lay(0x5e0, rom.get(PROMPT..)?.get(..28 * 32)?);
    lay(0x5fc, from(FIGURES, 10));
    lay(FILL, from(STRIP, 1));
    let look = read_from(&FACTS, &Source { vram: &vram, cram, reg: &[0; 24] })?;
    Some(calm(look))
}

/// The strip's blue is too bright for a whole screen. Its place takes the quiet blue of the same palette line, and the
/// ground that blue as the console's shadow shows it, at half its brightness.
fn calm(mut look: Look) -> Look {
    let [r, g, b, a] = look.palette[QUIET];
    look.palette[STRIP_BLUE] = [r, g, b, a];
    look.back = [r / 2, g / 2, b / 2, a];
    look
}

/// Frames from one look at the strip to the next.
const EVERY: u64 = 20;

/// The cartridge's look, or that of the running game once two readings one after another are the same.
#[derive(Default)]
pub struct LookWatch {
    last: Option<Look>,
    look: Option<Look>,
}

impl LookWatch {
    pub fn start_with(&mut self, rom: &[u8]) {
        self.look = from_rom(rom);
    }

    pub fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    pub fn after_frame(&mut self, c: &Console) {
        // The window plane begins with the strip's own cell.
        let strip = c.vdp.vram[0xd000..][..2] == [0xe7, 0xeb];
        if self.look.is_some() || c.frame % EVERY != 0 || !playing(c.ram) || !strip {
            return;
        }
        let look = read(c);
        if look.is_some() && look == self.last {
            self.look = look.clone().filter(|l| contrast(l.text, l.back) >= 4.5);
        }
        self.last = look;
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_cartridge_without_the_font_gives_no_look() {
        assert!(super::from_rom(&[]).is_none());
        assert!(super::from_rom(&vec![0; 0x100000]).is_none());
        let mut rom = vec![0; 0x100000];
        rom[super::BLOCK] = super::LAST;
        assert!(super::from_rom(&rom).is_none());
    }
}
