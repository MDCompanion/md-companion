// SPDX-License-Identifier: GPL-3.0-only
//! The hand-lettering of the comic's balloons and captions, from the cartridge. It is one picture of all characters side by
//! side, each as wide as it needs, standing upright: the game leans them as it writes.

use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;
use shared::Bytes;

/// Where the US, European and Japanese releases have the lettering, each with the palette line of its balloons.
const AT: [(usize, usize); 3] = [(0x6dfea, 0x6f25c), (0x64c7a, 0x66a8e), (0x6dcf4, 0x6effe)];
/// The rows of a character.
const HIGH: usize = 7;
/// The characters from the space to Z, which every release has.
const COUNT: usize = 59;

const INK: u8 = 1;
const WHITE: u8 = 15;

const FACTS: StyleFacts = StyleFacts {
    text: INK,
    back: WHITE,
    // No frame: nine tiles that stay empty.
    frame: Some([0x100, 0x101, 0x102, 0x103, 0x104, 0x105, 0x106, 0x107, 0x108]),
    frame_line: Some(0),
    capitals: true,
    accept: |look| look.text == [0, 0, 0, 255] && look.back == [238, 238, 238, 255],
    ..StyleFacts::new(0, COUNT - 1, |code| match code as u8 + b' ' {
        // Not drawn in this lettering.
        b'<' => None,
        letter => Some(letter.into()),
    })
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    AT.into_iter().find_map(|(at, line)| read(rom, at, line))
}

fn read(rom: &[u8], at: usize, line: usize) -> Option<Look> {
    let own = rom.get(at..)?;
    let head = own.get(..10)?;
    // The bytes of a row of the picture, its rows, the characters, and where the lean of each row and the picture lie.
    let [across, high, count, lean, picture] = [0, 2, 4, 6, 8].map(|n| head.u16(n) as usize);
    if high != HIGH || count < COUNT {
        return None;
    }
    let widths = own.get(10..10 + COUNT)?;
    let lean = own.get(lean..)?.get(..HIGH * 2)?;
    let picture = own.get(picture..)?.get(..across * HIGH)?;
    let mut tiles = vec![u8::MAX; COUNT * 32];
    let mut left = 0;
    for (tile, &wide) in tiles.chunks_exact_mut(32).zip(widths) {
        for (y, row) in picture.chunks_exact(across).enumerate() {
            for x in 0..usize::from(wide) {
                let two = *row.get((left + x) / 2)?;
                let colour = if (left + x) % 2 == 0 { two >> 4 } else { two & 15 };
                // The ink and its dark edge; the light dots beside it only soften it at the game's own size.
                if !matches!(colour, 1 | 7) {
                    continue;
                }
                // The first column is empty but for the 1. What a wide letter has past the eighth falls on that.
                let to = x.saturating_sub(1).min(7);
                // The foot of the capitals on the seventh row.
                let two = &mut tile[(y + 1) * 4 + to / 2];
                *two = if to % 2 == 0 { *two & 0x0f | INK << 4 } else { *two & 0xf0 | INK };
            }
        }
        left += usize::from(wide);
    }
    let from = tiles.len();
    tiles.extend(rom.get(line..)?.get(..32)?);
    let mut look = gamestyle::from_rom(&FACTS, &tiles, 0, from)?;
    for (to, row) in look.slant[1..].iter_mut().zip(lean.chunks_exact(2)) {
        *to = row[1].min(8);
    }
    look.slant[0] = look.slant[1];
    Some(look)
}
