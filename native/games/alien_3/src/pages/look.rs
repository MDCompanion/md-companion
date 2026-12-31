// SPDX-License-Identifier: GPL-3.0-only
//! The look of the options screen. Its capitals stay in video memory through play: code c at tile $760 + c (ASCII), colour 1
//! of the last palette line on nothing. "!" is left out: play uses its tile again. In the cartridge they are packed, and
//! the game's own routine unpacks them.

use crate::level::Level;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::{Bytes, Console};
use shared::scratch;
use std::rc::Rc;

const FONT: usize = 0x760;
const LAST: usize = 0x5a;
const LINE: usize = 3;

/// The tiles from the space to "Z", which the cartridge keeps in one packed block.
const SPACE: usize = 0x20;
const TILES: usize = LAST + 1 - SPACE;
/// The block and the last palette line of play, in revision 01 and in 00.
const PLACES: [(usize, usize); 2] = [(0x6d98c, 0x11c26), (0x6d892, 0x11c1a)];
/// How a block begins: a sign, then its length.
const SIGN: &[u8] = b"FIRE";
/// The routine that unpacks the block at A0, in place, and where in work RAM the game has it do so.
const UNPACK: u32 = 0xbe42;
const PLACE: usize = 0x5fb8;
const STACK: u32 = 0xf000;
/// It takes 31,000 instructions.
const STEPS: usize = 100_000;

const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 0,
    // One stray pixel each in "0" and "5".
    shadows: &[5, 12],
    // The screen has no box: nine empty tiles.
    frame: Some([0; 9]),
    frame_line: Some(LINE),
    ..StyleFacts::new(FONT, LAST, |code| if code >= 0x22 { char::from_u32(code as u32) } else { None })
};

fn read(c: &Console) -> Option<Look> {
    look_of(&c.vdp.vram[(FONT + SPACE) * 32..][..TILES * 32], &c.vdp.cram)
}

fn from_rom(rom: &[u8]) -> Option<Look> {
    let &(block, line) = PLACES.iter().find(|(block, _)| rom.get(*block..).is_some_and(|b| b.starts_with(SIGN)))?;
    let packed = rom.get(block..)?.get(..rom.get(block + 4..block + 8)?.u16(2) as usize + 4)?;
    let mut ram = vec![0; 0x10000];
    ram.get_mut(PLACE..)?.get_mut(..packed.len())?.copy_from_slice(packed);
    let mut registers = [0; 16];
    registers[8] = 0xffff_0000 | PLACE as u32;
    let ram = scratch::call(&Rc::from(rom), ram, UNPACK, STACK, &mut registers, STEPS)?;
    let line = rom.get(line..)?.get(..32)?;
    let cram = std::array::from_fn(|n| if n / 16 == LINE { line.u16(n % 16 * 2) as u16 } else { 0 });
    look_of(&ram[PLACE..][..TILES * 32], &cram)
}

/// From the letters alone, so that the tiles of the box are empty.
fn look_of(letters: &[u8], cram: &[u16; 64]) -> Option<Look> {
    let mut vram = vec![0; 0x10000];
    vram[(FONT + SPACE) * 32..][..letters.len()].copy_from_slice(letters);
    let mut look = read_from(&FACTS, &Source { vram: &vram, cram, reg: &[0; 24] })?;
    if look.back[..3] != [0; 3] || contrast(look.text, look.back) < 4.5 {
        return None;
    }
    // Signs the game has no letter for are all the same cross. Without it they come from the plain letters.
    let cross = look.letters.iter().find(|l| l.0 == '&').map(|l| l.1);
    look.letters.retain(|l| Some(l.1) != cross);
    // Capitals stand for the small letters too.
    let small: Vec<_> = look.letters.iter().filter(|l| l.0.is_ascii_uppercase()).map(|l| (l.0.to_ascii_lowercase(), l.1)).collect();
    look.letters.extend(small);
    Some(look)
}

/// Frames from one reading to the next.
const EVERY: u64 = 30;

/// The cartridge's look, or that of the running game. A level fades in, so a look counts once two readings in a row are the
/// same.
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
        if c.frame % EVERY != 0 || Level::read(c.rom, c.ram).is_none() {
            return;
        }
        let look = read(c);
        if look.is_some() && look == self.last && look != self.look {
            self.look.clone_from(&look);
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
        let mut rom = vec![0; 0x80000];
        rom[0x6d98c..][..4].copy_from_slice(super::SIGN);
        assert!(super::from_rom(&rom).is_none());
    }
}
