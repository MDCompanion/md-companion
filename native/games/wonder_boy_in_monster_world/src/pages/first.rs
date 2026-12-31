// SPDX-License-Identifier: GPL-3.0-only
//! The letters and message box before the game has put its status bar in video memory.

use super::style::{FACTS, KANA_FACTS};
use crate::builds::Build;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::unpack::westone_page;
use shared::Bytes;

const PAGE: usize = 32 * 32;

pub(super) fn read(rom: &[u8], build: &Build) -> Option<Look> {
    // The same directory as the item pictures. Put the font and the two pages of
    // the status bar where the live reader expects them, including the space tile.
    let mut tiles = vec![0; 0x10000];
    for (page, slot) in [(1, 1), (2, 2), (3, 3), (0x20, 0x3c), (0x21, 0x3d)] {
        if page == 3 && build.kana {
            continue;
        }
        let entry = build.icons[1] + 4 * page;
        let start = rom.u32(entry);
        let end = rom.u32(entry + 4) & 0xff_ffff;
        if start >> 24 != 2 {
            return None;
        }
        let packed = rom.get((start & 0xff_ffff) as usize..end as usize)?;
        westone_page(packed, &mut tiles[slot * PAGE..(slot + 1) * PAGE])?;
    }

    // $1370 reads 15 colours per line. The word ahead of them holds each
    // colour's top blue bit, low bit first. Lines 0 and 1 include both accents.
    let table = rom.u32(0x1378) as usize;
    let mut colours = [0; 64];
    for (i, line) in rom.get(table..)?.get(..34)?.chunks_exact(17).enumerate() {
        let blue = u16::from_be_bytes([line[0], line[1]]);
        for (j, &byte) in line[2..].iter().enumerate() {
            let c = u16::from(byte);
            colours[i * 16 + 1 + j] = (c & 7) << 1 | (c & 0x38) << 2 | (c & 0xc0) << 3 | (blue >> j & 1) << 11;
        }
    }
    let facts = if build.kana { KANA_FACTS } else { FACTS };
    let style = StyleFacts { frame_line: Some(0), ..facts };
    let look = read_from(&style, &Source { vram: &tiles, cram: &colours, reg: &[0; 24] })?;
    (contrast(look.text, look.back) >= 4.5).then_some(look)
}
