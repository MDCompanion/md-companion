// SPDX-License-Identifier: GPL-3.0-only
//! The part of a stage as one picture in the game's own art, and the look of its windows.

use crate::map::{layout_cell, part, Part, CAMERA_Y};
use crate::sprites::has_sprite_layout;
use crate::wideview::{MINUS_X, PLAY, ROOM, SCENE, STATUS_LINES};
use mdpages::artmap::Facts;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::Console;
use shared::Bytes;

/// The colours above the water: the chip's own at the end of a picture are those under it.
const COLOURS: i32 = 0xf880;
const FAR_Y: i32 = 0x927e;
/// Parts whose far plane is painted 40 cells wide on a ring of 64: the rest of the ring is empty.
const NARROW_FAR: [i32; 3] = [0x11, 0x17, 0x21];

#[derive(Default)]
pub struct Land {
    part: Option<Part>,
}

pub fn key(part: &Part) -> String {
    format!("{:x}-{}", part.room, part.x)
}

impl Land {
    /// The share of the cells of the picture that the chip shows as the layout has them.
    fn agreement(&self, c: &Console, part: &Part) -> f32 {
        let (x0, y0) = ((-c.ram.s16(MINUS_X) + 7) >> 3, (c.ram.s16(CAMERA_Y) + STATUS_LINES + 7) >> 3);
        let vram = &c.vdp.vram[..];
        let shown = |x: i32, y: i32| vram.u16(0xc000 + (y & 63) * 128 + (x & 63) * 2);
        let all = (y0..y0 + 23).flat_map(|y| (x0..x0 + 39).map(move |x| (x, y)));
        let same = all.filter(|&(x, y)| layout_cell(c.ram, part.climbs, x, y) == shown(x, y)).count();
        same as f32 / (23 * 39) as f32
    }
}

impl Facts for Land {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.part = part(c.ram, c.rom).filter(|_| has_sprite_layout(c.rom));
        self.part.as_ref().map_or(String::new(), key)
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.part.as_ref().map(|p| [p.width as usize, p.height as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        self.part.is_some() && c.ram.u16(SCENE) == PLAY
    }

    fn prepare(&mut self, c: &Console) -> bool {
        self.part.as_ref().is_some_and(|p| self.agreement(c, p) > 0.8)
    }

    /// The far plane is taken as it stands on the chip.
    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        let Some(p) = &self.part else { return 0 };
        let (x, y) = ((p.x >> 3) + x, (p.y >> 3) + y);
        if layer == 0 {
            return layout_cell(c.ram, p.climbs, x, y) as u16;
        }
        let row = y + ((c.ram.s16(FAR_Y) - c.ram.s16(CAMERA_Y)) >> 3);
        let column = if NARROW_FAR.contains(&c.ram.u8(ROOM)) { x % 40 } else { x & 63 };
        c.vdp.vram[..].u16(0xe000 + (row & 63) * 128 + column * 2) as u16
    }

    fn palette(&self, c: &Console) -> [u16; 64] {
        std::array::from_fn(|i| c.ram.u16(COLOURS + i as i32 * 2) as u16 & 0xeee)
    }

    /// Two parts turn the chip's shadow on for the water, further down the picture: the land itself has none.
    fn shaded(&self, _c: &Console) -> bool {
        false
    }
}

const LAST: usize = 36;
const FACTS: StyleFacts = StyleFacts {
    text: 13,
    back: 1,
    shadows: &[0],
    // The small box round the special item, mirrored both ways.
    frame_line: Some(0),
    frame: Some([0x522, 0x523, 0xd22, 0x524, 0x500, 0xd24, 0x1522, 0x1523, 0x1d22]),
    accents: &[("life", 0, 11), ("metal", 0, 2)],
    ..StyleFacts::new(0, LAST, |code| b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ".get(code.wrapping_sub(1)).map(|&c| c as char))
};

/// The packed letters and the packed window tiles in the cartridge, each with its size unpacked, and the first palette line
/// of the first stage.
const LETTERS_AT: (usize, usize) = (0xa8336, 0x540);
const WINDOW_AT: (usize, usize) = (0xaca18, 0x780);
const COLOURS_AT: usize = 0xd21a4;

/// Tiles in the game's own packing: a word with their size, then bytes, each eight after one whose bits, the lowest first,
/// announce a plain byte (0) or a command (1). It copies from a ring of 1 KB, empty at first, that is written from place
/// $3DF on: a stretch by its place in the ring, or a short one from up to 15 back.
fn unpack(rom: &[u8], (at, size): (usize, usize)) -> Option<Vec<u8>> {
    const RING: usize = 0x400;
    const BEGIN: usize = RING + 0x3df;
    let mut packed = rom.get(at..)?.iter().map(|&b| usize::from(b));
    if packed.next()? << 8 | packed.next()? != size {
        return None;
    }
    let mut out = vec![0; BEGIN];
    loop {
        let kinds = packed.next()?;
        for bit in 0..8 {
            if out.len() > BEGIN + size {
                return None;
            }
            let one = packed.next()?;
            if kinds >> bit & 1 == 0 {
                out.push(one as u8);
                continue;
            }
            let (place, count) = match one {
                0x1f => return (out.len() == BEGIN + size).then(|| out.split_off(BEGIN)),
                0..0x80 => ((one >> 5) << 8 | packed.next()?, (one & 0x1f) + 3),
                0x80..=0xc0 => (out.len() - (one & 15), (one >> 4 & 3) + 2),
                _ => {
                    for _ in 0..one - 0xb8 {
                        out.push(packed.next()? as u8);
                    }
                    continue;
                }
            };
            for place in place..place + count {
                let back = (out.len() + RING - 1 - place % RING) % RING + 1;
                out.push(out[out.len() - back]);
            }
        }
    }
}

/// The look, from the cartridge: the letters as the menus have them, the window and the colours as in play.
pub fn look(rom: &[u8]) -> Option<Look> {
    let (letters, window) = (unpack(rom, LETTERS_AT)?, unpack(rom, WINDOW_AT)?);
    let mut own = vec![0; 0x525 * 32];
    own[32..][..letters.len()].copy_from_slice(&letters);
    own[0x500 * 32..].copy_from_slice(&window[..0x25 * 32]);
    let mut cram = [0; 64];
    for (to, two) in cram.iter_mut().zip(rom.get(COLOURS_AT..)?.get(..32)?.chunks_exact(2)) {
        *to = u16::from_be_bytes([two[0], two[1]]);
    }
    read_from(&FACTS, &Source { vram: &own, cram: &cram, reg: &[0; 24] }).filter(|l| contrast(l.text, l.back) >= 4.5)
}

#[cfg(test)]
mod tests {
    use super::unpack;

    #[test]
    fn tiles_unpack() {
        // Three plain bytes, four from the first place in the ring, two from 2 back, the end.
        let packed = [0, 9, 0b0011_1000, 1, 2, 3, 0x61, 0xdf, 0x82, 0x1f];
        assert_eq!(unpack(&packed, (0, 9)).unwrap(), [1, 2, 3, 1, 2, 3, 1, 3, 1]);
        assert_eq!(unpack(&packed, (0, 10)), None);
    }
}
