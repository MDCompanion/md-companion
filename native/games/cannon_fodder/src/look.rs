// SPDX-License-Identifier: GPL-3.0-only
//! The European cartridge's briefing and code entry share a proportional face.
//! The game plots each row into a bitmap, so there is no alphabet in the tile map.

use mdpages::console::colour;
use mdpages::ui::{contrast, Colour, Look};
use mdpages::Bytes;

pub const STYLE: &str = "
.look .note, .look .phase-tap { font-family: game; font-size: var(--gs-body); color: var(--gs-text); }
.look .phase-tap { background: var(--gs-back); border: none; border-radius: 0; frame: var(--gs-button-fw); min-height: calc(var(--mm) * 12); }
.look .phase-tap.on { color: var(--gs-light); }
";

/// $16D36 draws the briefing border twice with $178A4. The first
/// rectangle is displaced one pixel down and right beneath the second.
fn frame() -> Vec<u8> {
    let mut pixels = vec![0; 24 * 24];
    for (offset, ink) in [(1, 6), (0, 7)] {
        let end = offset + 22;
        for i in offset..end {
            pixels[offset * 24 + i] = ink;
            pixels[end * 24 + i] = ink;
            pixels[i * 24 + offset] = ink;
            pixels[i * 24 + end] = ink;
        }
    }
    pixels
}

pub fn read(rom: &[u8]) -> Option<Look> {
    if rom.len() != 0x180000 || rom.get(0x180..0x18e)? != b"GM T-070366-50" {
        return None;
    }
    // $16ABC and $1A062 load a single run of colours through $F62.
    // Both fill the name table with palette line three ($16ACE and $1A074).
    if rom.u16(0xf17e8) != 48 || rom.u16(0xf17ea) != 16 {
        return None;
    }
    let palette: [Colour; 16] = std::array::from_fn(|i| colour(rom.u16(0xf17ec + 2 * i) as u16));
    let (text, back) = (palette[6], palette[0]);
    if contrast(text, back) < 4.5 || contrast(palette[7], back) < 4.5 {
        return None;
    }

    // $16D24 selects picture $F4. $162B0 adds 0 for A, 26 for 0,
    // then the index at $1639C for punctuation, starting at 36.
    let advance = |c: char| rom[0x1652c + c as usize];
    let space = advance(' ');
    if !(1..=16).contains(&space) {
        return None;
    }
    let mut wide = vec![(' ', [0; 16], space)];
    // The apostrophe is the only visible punctuation in this face.
    for (n, ch) in ('A'..='Z').chain('0'..='9').chain(['\'']).enumerate() {
        let entry = 0x133f6 + (0xf4 + n) * 6;
        let index = rom.u16(entry) as usize;
        if index != 0x3d0 + 4 * n || rom.u16(entry + 2) != 16 || rom.u16(entry + 4) != 20 {
            return None;
        }
        // $144E8 indexes a directory of offsets, then skips two rows at
        // each end for the briefing. $146E8 reads two masks followed by
        // eight bytes of colour data, high nibble first.
        let offset = rom.u32(0xd6a84 + index) as usize;
        let picture = rom.get(0xd7398..)?.get(offset..)?.get(20..180)?;
        let mut rows = [0u16; 16];
        for (row, line) in rows.iter_mut().zip(picture.chunks_exact(10)) {
            for x in 0..16 {
                let ink = (line[2 + x / 2] >> (4 - 4 * (x % 2))) & 15;
                match ink {
                    6..=8 => *row |= 0x8000 >> x,
                    0 | 4 | 12 => (), // transparent and two dark shades
                    _ => return None,
                }
            }
        }
        let step = advance(ch);
        if rows == [0; 16] || !(1..=16).contains(&step) {
            return None;
        }
        wide.push((ch, rows, step));
    }
    Some(Look {
        text, back, palette, frame: frame(), accents: Vec::new(),
        letters: Vec::new(), wide, tall: true, slant: [0; 8],
    })
}
