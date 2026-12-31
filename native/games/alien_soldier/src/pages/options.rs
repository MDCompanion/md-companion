// SPDX-License-Identifier: GPL-3.0-only
//! The Japanese Options menu prints pairs of tiles, each eight pixels wide.

use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use shared::Bytes;

// The heading stands alone. Its blank tile surrounds it, with no separate frame.
const FONT: StyleFacts = StyleFacts {
    lower_tile: Some(1),
    capitals: true,
    text: 2,
    back: 0,
    shadows: &[1],
    frame: Some([0; 9]),
    frame_line: Some(1),
    accents: &[("orange", 0, 2), ("shadow", 1, 1)],
    ..StyleFacts::new(0, 72, |n| match n {
        2..=20 if n % 2 == 0 => Some((b'0' + (n / 2 - 1) as u8) as char),
        22..=72 if n % 2 == 0 => Some((b'A' + (n / 2 - 11) as u8) as char),
        _ => None,
    })
};

fn japanese(rom: &[u8]) -> bool {
    // Both lists point at the same packed art, with different VRAM destinations.
    rom.len() == 0x200000 && &rom[0x183..0x18e] == b"G-004130-00"
        && [0xa1b6, 0xa1f8].into_iter().all(|at| {
            rom.u16(at) == 3 && rom.u32(at + 2) == 0x182f24
                && rom.u16(at + 8) == 3 && rom.u32(at + 10) == 0x184378
        })
}

// Options finishes loading its backgrounds, then transfers the large font
// separately. The DMA routine halves the byte address for the VDP registers.
pub(super) fn from_rom(rom: &[u8]) -> Option<Look> {
    if !japanese(rom) || rom.u32(0x960e) != 0x1127e || rom.u16(0x11288) != 0x6000
        || rom.u32(0x112a6) != 0xed7a4 || rom.u32(0x963e) != 0xb948
        || rom.u32(0xb938) != 0xb9ea || rom.u32(0xb948) != 0x006000e2 || rom.u16(0xb94c) != 0
    {
        return None;
    }
    // Rebase the blank pair and the 36 digit and capital pairs to tile zero.
    let base = rom.u32(0x112a6) as usize;
    let vram = rom.get(base..base + 37 * 64)?;
    if vram[..64].iter().any(|&p| p != 0) {
        return None;
    }

    // The initial palette is followed by two Options offsets relative to
    // the palette directory. Each entry starts with byte destination and count minus one.
    let mut cram = [0; 64];
    for at in [0xba2a, 0xb9ea + rom.u16(0xb948), 0xb9ea + rom.u16(0xb94a)] {
        let dst = rom.u8(at) as usize;
        let count = rom.u8(at + 1) as usize + 1;
        if dst % 2 != 0 {
            return None;
        }
        for (i, colour) in cram.get_mut(dst / 2..dst / 2 + count)?.iter_mut().enumerate() {
            *colour = rom.u16(at + 2 + 2 * i as i32) as u16;
        }
    }
    let mut look = read_from(&FONT, &Source { vram, cram: &cram, reg: &[0; 24] })?;
    let orange = look.accents[0].1;
    if [look.back, look.palette[1]].into_iter()
        .any(|back| contrast(look.text, back) < 4.5 || contrast(orange, back) < 4.5)
    {
        return None;
    }
    // These capitals fill both halves. Use the sixteen-row baseline and preserve
    // the menu's fixed advance, including the blank, instead of trimming the ink.
    look.wide = look.letters.drain(..).map(|(ch, rows)| (ch, rows.map(|r| u16::from(r) << 8), 8)).collect();
    look.wide.push((' ', [0; 16], 8));
    Some(look)
}
