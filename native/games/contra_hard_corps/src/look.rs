// SPDX-License-Identifier: GPL-3.0-only
//! The game's own letters and colours for the pages, from the cartridge: the white capitals with a black shadow of its
//! titles, menus and counters. They lie packed among the 256 tiles that the game unpacks to the start of video memory.

use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;

/// The packed tiles behind the word with their length, and the palette line of the letters: in the US release and in the
/// European one.
const AT: [(usize, usize); 2] = [(0x12a002, 0xa5b7a), (0x12a00c, 0xa584c)];
const LONG: usize = 0x2000;
const LAST_CODE: usize = 0xb5;

const FACTS: StyleFacts = StyleFacts {
    text: 15,
    back: 1,
    shadows: &[0],
    // No frame: nine tiles that stay empty.
    frame: Some([0x200, 0x201, 0x202, 0x203, 0x204, 0x205, 0x206, 0x207, 0x208]),
    frame_line: Some(0),
    capitals: true,
    accept: |look| look.text == [238, 238, 238, 255] && look.back == [0, 0, 0, 255],
    ..StyleFacts::new(0, LAST_CODE, |code| match code {
        0x90..=0x99 => Some(char::from(b'0' + (code - 0x90) as u8)),
        0x9a..=0xb3 => Some(char::from(b'A' + (code - 0x9a) as u8)),
        0xb4 => Some(','),
        0xb5 => Some('.'),
        _ => None,
    })
};

/// Each bit of a byte before the eight, the lowest first, announces a byte (0) or a command (1): a stretch from up to
/// 1023 bytes back, a short one from up to 15 back, several bytes, or the end. None for what is not packed so.
fn unpack(rom: &[u8], at: usize) -> Option<Vec<u8>> {
    let mut packed = rom.get(at..)?.iter().map(|&b| usize::from(b));
    let mut out = Vec::new();
    loop {
        let kinds = packed.next()?;
        for bit in 0..8 {
            if out.len() > LONG {
                return None;
            }
            let one = packed.next()?;
            if kinds >> bit & 1 == 0 {
                out.push(one as u8);
                continue;
            }
            let (back, long) = match one {
                0x1f => return (out.len() == LONG).then_some(out),
                0..0x80 => ((one >> 5) << 8 | packed.next()?, (one & 0x1f) + 3),
                0x80..0xc0 => (one & 15, (one >> 4) - 6),
                _ => {
                    for _ in 0..one - 0xb8 {
                        out.push(packed.next()? as u8);
                    }
                    continue;
                }
            };
            for _ in 0..long {
                out.push(*out.get(out.len().checked_sub(back)?)?);
            }
        }
    }
}

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    AT.into_iter().find_map(|(tiles, line)| {
        let mut own = unpack(rom, tiles)?;
        own.extend(rom.get(line..)?.get(..32)?);
        gamestyle::from_rom(&FACTS, &own, 0, LONG)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_look_comes_from_the_cartridge() {
        let mut rom = vec![0; AT[1].0];
        assert!(from_rom(&rom).is_none());
        // A tile with one lit pixel at its top left, the rest shadow, and the same again 255 times.
        let mut parts: Vec<(u8, &[u8])> = vec![(0, &[0xf1]), (0, &[0x11]), (1, &[0x1b, 1])];
        parts.extend([(1, &[0x1e, 32][..]); 247]);
        parts.extend([(1, &[0x06, 32][..]), (1, &[0x1f])]);
        for eight in parts.chunks(8) {
            rom.push((0..).zip(eight).map(|(bit, part)| part.0 << bit).sum());
            eight.iter().for_each(|part| rom.extend(part.1));
        }
        rom[AT[1].1 + 30..][..2].copy_from_slice(&[0x0e, 0xee]);
        let look = from_rom(&rom).unwrap();
        let rows = |c| look.letters.iter().find(|l| l.0 == c).map(|l| l.1[..2].to_vec());
        assert_eq!((rows('A'), rows('9'), rows('!')), (Some(vec![0x80, 0]), Some(vec![0x80, 0]), None));
    }
}
