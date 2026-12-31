// SPDX-License-Identifier: GPL-3.0-only
//! The game's own look for the pages, from the cartridge: the capitals and the round white edge of the boxes the Vikings
//! speak in. The game writes white on red. A whole screen of that red is hard on the eyes and hides the colours of the keys,
//! so the pages stand on black and the red is kept for the Viking being played.

use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::Look;
use shared::{fnv, Bytes};

/// The archive: a list of long words, whose low 24 bits say where each part begins.
const ARCHIVE: i32 = 0x30000;
/// The font, 80 tiles as they are, and the packed colours of the first level. Every level has the same second line.
const FONT: i32 = 0;
const COLOURS: i32 = 22;
/// The US and the European release have the same font. A translation's may have other letters at the same codes.
const FONT_HASH: u32 = 0x6f24_9b02;
/// The code of the font's first tile. The space is ASCII, and so is what follows it.
const FIRST: usize = 0x10;
const LINE: usize = 1;

const FACTS: StyleFacts = StyleFacts {
    text: 5,
    back: 10,
    shadows: &[15],
    frame: Some([0x12, 0x13, 0x14, 0x15, 0x1d, 0x16, 0x17, 0x18, 0x19]),
    frame_line: Some(LINE),
    fill: Some(10),
    accents: &[("box", LINE, 10)],
    capitals: true,
    ..StyleFacts::new(0, 0x5e, |code| if code > 0x20 { char::from_u32(code as u32) } else { None })
};

fn part(rom: &[u8], n: i32) -> Option<&[u8]> {
    let at = |n: i32| (ARCHIVE + (rom.u32(ARCHIVE + 4 * n) & 0xff_ffff) as i32) as usize;
    rom.get(at(n)..at(n + 1))
}

/// The first bytes of a packed part, after its two of another use: flags a byte, low bit first; 1 is a plain byte, 0 a copy
/// from the place that the low twelve bits of the next two bytes give, 3 bytes and as many more as the high four say.
fn unpack(packed: &[u8], most: usize) -> Option<Vec<u8>> {
    let mut bytes = packed.iter().skip(2).map(|&b| usize::from(b));
    let mut out: Vec<u8> = Vec::new();
    while out.len() < most {
        let flags = bytes.next()?;
        for bit in 0..8 {
            if out.len() >= most {
                break;
            }
            if flags >> bit & 1 != 0 {
                out.push(bytes.next()? as u8);
                continue;
            }
            let from = bytes.next()? | bytes.next()? << 8;
            for i in 0..(from >> 12) + 3 {
                out.push(out.get((from + i) & 0xfff).copied().unwrap_or(0));
            }
        }
    }
    Some(out)
}

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    let font = part(rom, FONT).filter(|font| fnv(font.iter().copied()) == FONT_HASH)?;
    let colours = unpack(part(rom, COLOURS)?, 64)?;
    let mut vram = vec![0; 0x10000];
    vram.get_mut(FIRST * 32..)?.get_mut(..font.len())?.copy_from_slice(font);
    let cram = std::array::from_fn(|i| colours.u16(2 * i as i32) as u16);
    let look = read_from(&FACTS, &Source { vram: &vram, cram: &cram, reg: &[0; 24] })?;
    (look.text == [238, 238, 238, 255]).then_some(Look { back: [0, 0, 0, 255], ..look })
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_cartridge_without_the_font_gives_no_look() {
        assert!(super::from_rom(&[]).is_none());
        assert!(super::from_rom(&vec![0; 0x100000]).is_none());
    }

    #[test]
    fn plain_bytes_and_copies() {
        // Two plain bytes, then five from the first on.
        assert_eq!(super::unpack(&[0, 0, 0b011, 7, 9, 0, 0x20], 7), Some(vec![7, 9, 7, 9, 7, 9, 7]));
        assert_eq!(super::unpack(&[0, 0, 0b011, 7], 7), None);
    }
}
