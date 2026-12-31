// SPDX-License-Identifier: GPL-3.0-only
//! The game's own window letters, frame and colours for the pages, from its disc. $207BB4 unpacks them to the start of video
//! memory, where the tile of a sign has its ASCII number and the small letters follow from $81 on.

use mdengine::m68k::{Bus, M68k};
use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;
use shared::pages::Sectors;

/// The first sector of the main program, SFEMAIN.X, which the game loads to $200000.
const PROGRAM: i32 = 0x3d5e;
const LOADED: usize = 0x20_0000;
const SECTOR: usize = 2048;
/// The unpacker, and the letters after the palette line that they are drawn with. Each lies within two sectors.
const UNPACK: usize = 0x20_1f56;
const COLOURS: usize = 0x22_ca82;
const PACKED: usize = 0x22_cac2;
/// The 256 tiles.
const LONG: usize = 0x2000;
/// It takes 66,723.
const MOST_STEPS: usize = 100_000;

const CORNER: u16 = 0x60;
const TOP: u16 = 0x61;
const SIDE: u16 = 0x70;
const FILL: u16 = 0x20;
const ACROSS: u16 = 0x0800;
const DOWN: u16 = 0x1000;

const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 15,
    frame: Some([CORNER, TOP, CORNER | ACROSS, SIDE, FILL, SIDE | ACROSS, CORNER | DOWN, TOP | DOWN, CORNER | ACROSS | DOWN]),
    frame_line: Some(2),
    // Use each digit's own width so two narrow ones read as one number.
    accents: &[("gold", 2, 11), ("bronze", 2, 12), ("close-figures", 2, 1)],
    ..StyleFacts::new(0, 0x9a, letter)
};

fn letter(code: usize) -> Option<char> {
    match code as u8 {
        // Small pictures and signs of the game's own.
        b'#' | b'$' | b'*' | b'=' | b'@' => None,
        c @ 0x21..=0x5a => Some(c as char),
        c @ 0x81..=0x9a => Some((c - 0x20) as char),
        _ => None,
    }
}

/// Two sectors of the program, and their address in it.
struct Part(usize, Vec<u8>);

impl Part {
    fn read(disc: &Sectors, at: usize) -> Option<Part> {
        let sector = (at - LOADED) / SECTOR;
        let data = disc(PROGRAM + sector as i32, 2)?;
        Some(Part(LOADED + sector * SECTOR, data))
    }

    fn at(&self, at: usize) -> Option<&[u8]> {
        self.1.get(at.checked_sub(self.0)?..)
    }
}

/// Only the unpacker, its input and a scratch memory.
struct Bench {
    parts: [Part; 2],
    ram: Vec<u8>,
}

impl Bus for Bench {
    fn read8(&mut self, _: &mut M68k, at: u32) -> u32 {
        let at = at as usize & 0xff_ffff;
        let byte = if at >= 0xff_0000 { Some(self.ram[at & 0xffff]) } else { self.parts.iter().find_map(|part| part.at(at)?.first().copied()) };
        byte.unwrap_or(0).into()
    }
    fn read16(&mut self, cpu: &mut M68k, at: u32) -> u32 {
        self.read8(cpu, at) << 8 | self.read8(cpu, at + 1)
    }
    fn write8(&mut self, _: &mut M68k, at: u32, value: u32) {
        if at & 0xff_0000 == 0xff_0000 {
            self.ram[at as usize & 0xffff] = value as u8;
        }
    }
    fn write16(&mut self, cpu: &mut M68k, at: u32, value: u32) {
        self.write8(cpu, at, value >> 8);
        self.write8(cpu, at + 1, value & 0xff);
    }
}

pub fn from_disc(disc: &Sectors) -> Option<Look> {
    let parts = [Part::read(disc, UNPACK)?, Part::read(disc, COLOURS)?];
    let colours = parts[1].at(COLOURS)?.get(..32)?.to_vec();
    // Another edition has something else in these places.
    if !parts[0].at(UNPACK)?.starts_with(&[0x48, 0xe7, 0x7f, 0xfc]) || !colours.starts_with(&[0, 0, 0x0e, 0xee]) {
        return None;
    }
    let mut bench = Bench { parts, ram: vec![0; 0x1_0000] };
    let mut cpu = M68k::new();
    cpu.set_sr(0x2700);
    cpu.r[8] = PACKED as u32;
    cpu.r[9] = 0xffff_0000;
    // The return address on the blank stack is 0.
    cpu.r[15] = 0xffff_f000;
    cpu.pc = UNPACK as u32;
    for _ in 0..MOST_STEPS {
        if cpu.pc == 0 || cpu.halted {
            break;
        }
        cpu.step(&mut bench);
    }
    if cpu.pc != 0 {
        return None;
    }
    let mut tiles = bench.ram;
    tiles.truncate(LONG);
    tiles.extend(colours);
    gamestyle::from_rom(&FACTS, &tiles, 0, LONG)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn another_disc_has_no_look() {
        assert!(from_disc(&|_, _| None).is_none());
        assert!(from_disc(&|_, count| Some(vec![0; count * SECTOR])).is_none());
        assert_eq!([letter(0x41), letter(0x81), letter(0x24), letter(0x61)], [Some('A'), Some('a'), None, None]);
    }
}
