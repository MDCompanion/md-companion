// SPDX-License-Identifier: GPL-3.0-only
//! The carved goal box, available at power-on. The title, silver briefing and
//! rolling counters on the stone bar each have separate art.

use mdpages::console::{colour, tile, Bytes};
use mdpages::ui::{contrast, Look};

const TILES: usize = 0x621c6;
const CHARS: usize = 0x373d0;
const CODES: usize = 0x373f9;
const MAP: usize = 0x641b0;

pub(super) fn read(rom: &[u8]) -> Option<Look> {
    // The US box loader copies the block to work RAM before sending it to tile $780.
    if rom.len() != 0x100000
        || rom.u32(0x36dce) as usize != TILES
        || rom.u32(0x37328) as usize != MAP
        || rom.u32(0x3739e) as usize != CHARS
        || rom.u32(0x373a4) as usize != CODES
        || rom.u16(MAP) != 40
        || rom.u32(0x66d42) != 0x66d5a
    {
        return None;
    }
    let tiles = rom.get(TILES..TILES + 0xd60)?;
    let mut letters = Vec::new();
    // $37398 looks up the character, then $F2A72 takes a two-row picture by
    // index. Some letters share their upper tile but have different feet.
    for (i, ch) in ('A'..='Z').chain('0'..='9').chain(['!', '.', ',']).enumerate() {
        let code = *rom.get(CODES + i)? as usize;
        if char::from(*rom.get(CHARS + i)?) != ch || code >= 40 {
            return None;
        }
        let at = MAP + 2 + 40 * 2 + rom.u16(MAP + 2 + code * 2) as usize;
        if rom.u16(at) != 2 || rom.u16(at + 2) != 1 {
            return None;
        }
        let mut rows = [0u8; 16];
        for half in 0..2 {
            let entry = rom.u16(at + 4 + half * 2) as u16;
            if !(0x4001..=0x4049).contains(&entry) {
                return None;
            }
            for (n, ink) in tile(tiles, entry).into_iter().enumerate() {
                match ink {
                    1 => (),
                    9..=13 | 15 => rows[half * 8 + n / 8] |= 0x80 >> (n % 8),
                    _ => return None,
                }
            }
        }
        if rows == [0; 16] {
            return None;
        }
        letters.push((ch, rows));
        // The box printer has neither a time separator nor an apostrophe.
        // Compose them from two of its stops and a raised comma.
        if ch == '.' {
            rows.copy_within(10..14, 4);
            letters.push((':', rows));
        } else if ch == ',' {
            rows.rotate_left(7);
            letters.push(('\'', rows));
        }
    }

    // The first world's box uses palette line three, including the letters' highlights.
    let at = super::art::world_at(rom, 1, 0x1c) as usize;
    let line = rom.get(at..)?.get(96..128)?;
    let mut palette = std::array::from_fn(|i| colour(line.u16(i * 2) as u16));
    palette[0] = [0; 4];
    if [(13, 1), (3, 1), (2, 14), (12, 14)].iter().any(|&(ink, back)| contrast(palette[ink], palette[back]) < 4.5) {
        return None;
    }
    Some(Look {
        text: palette[13],
        back: palette[1],
        accents: vec![
            ("sun".into(), palette[3]),
            ("fire".into(), palette[2]),
            ("wood".into(), palette[12]),
            ("dark".into(), palette[14]),
        ],
        palette,
        frame: frame(tiles),
        letters,
        wide: Vec::new(),
        tall: true,
        slant: [0; 8],
    })
}

/// A two-tile border surrounds the goal. Fit each 16-pixel corner or run to
/// the page's eight-pixel frame, retaining the outer edge and inner keyline.
fn frame(tiles: &[u8]) -> Vec<u8> {
    let mut frame = vec![1; 24 * 24];
    let sample = [0usize, 2, 4, 6, 9, 11, 13, 15];
    // The box printer starts these strips $4a tiles into the same block.
    for (part, first) in [0x4b, 0x57, 0x5f, 0x4f, 0, 0x63, 0x53, 0x5b, 0x67].into_iter().enumerate() {
        if first == 0 {
            continue;
        }
        let cells = [first, first + 1, first + 2, first + 3].map(|n| tile(tiles, n));
        for (y, sy) in sample.into_iter().enumerate() {
            for (x, sx) in sample.into_iter().enumerate() {
                let offset = (part / 3 * 8 + y) * 24 + part % 3 * 8 + x;
                frame[offset] = cells[sy / 8 * 2 + sx / 8][sy % 8 * 8 + sx % 8];
            }
        }
    }
    frame
}
