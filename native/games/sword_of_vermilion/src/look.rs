// SPDX-License-Identifier: GPL-3.0-only
//! The game's look: the letters and the blue windows of its menus, on the black round them. The cartridge holds the tiles
//! packed; the game's own routine unpacks them once, as it starts.

use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::Look;
use shared::{scratch, Bytes};
use std::rc::Rc;

/// The letters stand at their ASCII codes, with gaps among the marks.
pub const FACTS: StyleFacts = StyleFacts {
    text: 15,
    back: 3,
    // Under each stroke, one pixel lower.
    shadows: &[4],
    frame: Some([0x5a0, 0x5a1, 0x5a2, 0x5a3, 0x5a4, 0x5a5, 0x5a6, 0x5a7, 0x5a8]),
    accents: &[("screen", 0, 0), ("window", 0, 3)],
    // Other palettes are loaded while a scene fades or a cave is dark.
    accept: |look| {
        let screen = look.accents.iter().find(|a| a.0 == "screen");
        look.text == [0xee, 0xee, 0xee, 255] && look.back == [0, 0, 0x66, 255] && screen.is_some_and(|a| a.1 == [0, 0, 0, 255])
    },
    ..StyleFacts::new(0x4c0, 0x7a, |code| {
        let c = char::from_u32(code as u32)?;
        (c.is_ascii_alphanumeric() || "!\"'()*+,-./:;?[]_".contains(c)).then_some(c)
    })
};

/// Unpacks 256 tiles, the first of them the font's, to work RAM; `BEGINS` is how it starts, with the packed block's address.
const UNPACK: i32 = 0xfcdc;
const BEGINS: [u32; 3] = [0x45f8_a000, 0x41f9_0004, 0x1a90_3a3c];
const PLACE: usize = 0xa000;
const SIZE: usize = 256 * 32;
/// The first palette line of the towns.
const COLOURS: i32 = 0x13e76;
const STACK: u32 = 0xf000;
/// It takes some 120,000 instructions.
const STEPS: usize = 500_000;

/// The look from the cartridge.
pub fn from_rom(rom: &[u8]) -> Option<Look> {
    if (0..3).any(|i| rom.u32(UNPACK + 4 * i) != BEGINS[i as usize]) {
        return None;
    }
    let ram = scratch::call(&Rc::from(rom), vec![0; 0x10000], UNPACK as u32, STACK, &mut [0; 16], STEPS)?;
    let mut vram = vec![0; 0x10000];
    vram[FACTS.font_tile * 32..][..SIZE].copy_from_slice(&ram[PLACE..][..SIZE]);
    let cram = std::array::from_fn(|i| if i < 16 { rom.u16(COLOURS + 2 * i as i32) as u16 } else { 0 });
    let facts = StyleFacts { frame_line: Some(0), ..FACTS };
    read_from(&facts, &Source { vram: &vram, cram: &cram, reg: &[0; 24] }).filter(FACTS.accept)
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_cartridge_without_the_font_gives_no_look() {
        assert!(super::from_rom(&[]).is_none());
        assert!(super::from_rom(&vec![0; 0xa0000]).is_none());
    }
}
