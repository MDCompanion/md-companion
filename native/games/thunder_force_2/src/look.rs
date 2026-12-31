// SPDX-License-Identifier: GPL-3.0-only
//! The status sheet starts at tile $590 in both releases. Digits come first,
//! then the capitals at $5a1. The window uses the fourth palette line.

use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;

const SHEET: usize = 0x1e20e;
const BYTES: usize = 59 * 32;
const PALETTES: [usize; 2] = [0x5e30, 0x5e2a];

const HUD: StyleFacts = StyleFacts {
    text: 15,
    back: 7,
    edges: &[1, 3],
    shadows: &[5, 11],
    frame: Some([0x100; 9]),
    frame_line: Some(3),
    capitals: true,
    accept: |look| look.text == [238, 238, 238, 255],
    ..StyleFacts::new(0x58f, 59, |code| match code {
        1..=10 => Some((b'0' + (code - 1) as u8) as char),
        34..=59 => Some((b'A' + (code - 34) as u8) as char),
        _ => None,
    })
};

/// LZW, least significant bit first, followed by run expansion. The sheet's
/// alphabet ends before a reset or the switch to eleven-bit codes.
fn sheet(packed: &[u8]) -> Option<Vec<u8>> {
    let mut bit = 0usize;
    let mut starts = vec![0usize];
    let mut raw = Vec::new();
    let mut out = Vec::with_capacity(BYTES);
    let mut run = false;
    for index in 0..768 {
        let width = if index < 256 { 9 } else { 10 };
        let mut code = 0usize;
        for shift in 0..width {
            code |= usize::from(*packed.get(bit / 8)? >> (bit % 8) & 1) << shift;
            bit += 1;
        }
        let at = raw.len();
        match code {
            0..=255 => raw.push(code as u8),
            256 => return None,
            _ => {
                // An entry is a previous phrase plus the first byte of the next.
                // Copying in order also handles that byte coming from this phrase.
                let from = *starts.get(code - 257)?;
                let end = *starts.get(code - 256)?;
                for i in from..=end {
                    raw.push(*raw.get(i)?);
                }
            }
        }
        starts.push(raw.len());
        for &byte in &raw[at..] {
            if run {
                run = false;
                if byte == 0 {
                    out.push(0x90);
                } else {
                    let last = *out.last()?;
                    out.resize((out.len() + usize::from(byte) - 1).min(BYTES), last);
                }
            } else if byte == 0x90 {
                run = true;
            } else {
                out.push(byte);
            }
            if out.len() == BYTES {
                return Some(out);
            }
        }
    }
    None
}

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    // Reserve code zero for the reader, so the first digit has code one.
    let mut tiles = vec![0; 32];
    tiles.extend(sheet(rom.get(SHEET..SHEET + 3654)?)?);
    let line = tiles.len();
    PALETTES.into_iter().find_map(|at| {
        tiles.truncate(line);
        tiles.extend_from_slice(rom.get(at..at + 32)?);
        gamestyle::from_rom(&HUD, &tiles, 0, line)
    })
}
