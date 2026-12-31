// SPDX-License-Identifier: GPL-3.0-only
//! The two rows of the score display, available before the first ball.

use mdpages::console::{colour, tile, Bytes};
use mdpages::ui::{contrast, Look};

pub fn read(rom: &[u8]) -> Option<Look> {
    // The loader puts this block at tile 1 and adds one to each map entry.
    // Indexing the original block with the original entries preserves the flips.
    let tiles = rom.get(0x8db4..0x8db4 + 0x3bf * 32)?;
    let map = rom.get(0x1837c..0x184f4)?;
    let line = rom.get(0x184f4 + 3 * 32..0x184f4 + 4 * 32)?;
    let mut palette = std::array::from_fn(|i| colour(line.u16(i * 2) as u16));
    palette[0] = [0; 4];
    if contrast(palette[2], palette[1]) < 4.5 || contrast(palette[8], palette[1]) < 4.5 {
        return None;
    }

    let cell = |at| {
        let entry = map.u16(at) as u16;
        (entry & 0x6000 == 0x6000 && (0x398..=0x3bb).contains(&(entry & 0x7ff))).then(|| tile(tiles, entry))
    };
    // The space carries the display's two continuous rails, with no lettering.
    let top = cell(0x90)?;
    let bottom = cell(0xbc + 0x90)?;
    let mut frame = vec![0; 24 * 24];
    for x in 0..24 {
        frame[x] = top[x % 8];
        frame[24 + x] = top[8 + x % 8];
        frame[23 * 24 + x] = bottom[56 + x % 8];
    }

    let mut wide = Vec::new();
    // The score writer advances four bytes on each row, except for the one-tile comma.
    for (index, letter) in ('A'..='Z').chain('0'..='9').chain([' ', ',']).enumerate() {
        let columns = if letter == ',' { 1 } else { 2 };
        let mut rows = [0u16; 16];
        for half in 0..2 {
            for column in 0..columns {
                let pixels = cell(half * 0xbc + index * 4 + column * 2)?;
                for (i, pixel) in pixels.into_iter().enumerate() {
                    match pixel {
                        // The lit strokes and their edges. The dim dots also occur on a space.
                        2 | 4 | 6..=8 => rows[half * 8 + i / 8] |= 0x8000 >> (column * 8 + i % 8),
                        1 | 5 | 11..=15 => (),
                        _ => return None,
                    }
                }
            }
        }
        if (rows == [0; 16]) != (letter == ' ') {
            return None;
        }
        wide.push((letter, rows, (columns * 8) as u8));
    }
    Some(Look {
        text: palette[2],
        back: palette[1],
        accents: vec![("score".into(), palette[8])],
        palette,
        frame,
        letters: Vec::new(),
        wide,
        tall: true,
        slant: [0; 8],
    })
}
