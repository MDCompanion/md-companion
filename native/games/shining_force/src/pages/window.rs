// SPDX-License-Identifier: GPL-3.0-only
//! The window sheet transferred to tile zero at $cc036, and the separate frame at $1b74.

use super::style::FACTS;
use mdengine::m68k::{Bus, M68k};
use mdpages::gamestyle::{from_rom, StyleFacts};
use mdpages::ui::Look;

const UNPACK: usize = 0x25d0;
const RETURN: usize = 0x29f6;
const SHEET: usize = 0xcc05e;

/// Only the cartridge's picture unpacker, its input and a private scratch area.
struct Picture {
    code: Vec<u8>,
    packed: Vec<u8>,
    scratch: Vec<u8>,
}

impl Bus for Picture {
    fn read8(&mut self, _: &mut M68k, at: u32) -> u32 {
        let at = at as usize & 0xff_ffff;
        let byte = match at {
            0xff0000.. => self.scratch.get(at & 0xffff),
            SHEET.. => self.packed.get(at - SHEET),
            UNPACK.. => self.code.get(at - UNPACK),
            _ => None,
        };
        u32::from(byte.copied().unwrap_or(0))
    }

    fn read16(&mut self, cpu: &mut M68k, at: u32) -> u32 {
        self.read8(cpu, at) << 8 | self.read8(cpu, at.wrapping_add(1))
    }

    fn write8(&mut self, _: &mut M68k, at: u32, value: u32) {
        if at & 0xff_0000 == 0xff_0000 {
            self.scratch[at as usize & 0xffff] = value as u8;
        }
    }

    fn write16(&mut self, cpu: &mut M68k, at: u32, value: u32) {
        self.write8(cpu, at, value >> 8);
        self.write8(cpu, at.wrapping_add(1), value);
    }
}

fn sheet(rom: &[u8]) -> Option<Vec<u8>> {
    let mut picture = Picture {
        code: rom.get(UNPACK..RETURN + 2)?.to_vec(),
        packed: rom.get(SHEET..SHEET + 0x4000)?.to_vec(),
        scratch: vec![0; 0x10000],
    };
    let mut cpu = M68k::new();
    cpu.set_sr(0x2700);
    cpu.r[8] = SHEET as u32;
    cpu.r[15] = 0xffff_f000;
    cpu.pc = UNPACK as u32;
    for _ in 0..1_000_000 {
        if cpu.halted || !(UNPACK..=RETURN).contains(&(cpu.pc as usize)) {
            return None;
        }
        if cpu.pc as usize == RETURN {
            return Some(picture.scratch);
        }
        cpu.step(&mut picture);
    }
    None
}

pub(super) fn read(rom: &[u8]) -> Option<Look> {
    let mut tiles = sheet(rom)?;
    let first = 0x3000;
    // The border is stored tightly. The vertical edge follows the top row's five pieces.
    for (tile, offset) in [(0x80, 0x1f26), (0x81, 0x1f46), (0x90, 0x1fc6)] {
        let start = first + tile * 32;
        tiles[start..start + 32].copy_from_slice(rom.get(offset..offset + 32)?);
    }
    tiles.truncate(first + 0x91 * 32);
    let palette = tiles.len();
    tiles.extend_from_slice(rom.get(0x398c..0x39ac)?);
    from_rom(&StyleFacts { last_code: 0x90, ..FACTS }, &tiles, first, palette)
}
