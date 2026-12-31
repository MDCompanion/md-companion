// SPDX-License-Identifier: GPL-3.0-only
//! The game's own letters and colours for the pages. The letters are those of its memory screen, read from the disc when
//! the pages open; the colours are those of Sonic and the status display, taken from the console during an act.
//!
//! Where the letters lie was learnt from the littleplanet disassembly of the Japanese disc (BRAMMAIN.MMD,
//! github.com/carl0srmz/littleplanet, asm/brammain_mmd.s); nothing of it is copied. Its table names, for each packed block
//! of tiles, the place in video memory and the block's address, and its text routine gives A the tile 1, 0 the tile 27 and
//! the underline the tile 37. On the European disc the places in the file may differ, so the table is searched for and the
//! tiles are checked. A copy that does not fit keeps the app's look.

use mdpages::console::colour;
use mdpages::ui::{contrast, Look};
use mdpages::unpack::nemesis;
use shared::pages::Sectors;

/// The first sector of BRAMMAIN.MMD on the European disc, by the disc's own directory.
const FILE: i32 = 17057;
const SECTOR: usize = 2048;
/// The table and the packed tiles lie in the eight sectors from this one of the file on.
const SKIPPED: usize = 7;
/// The address in the console's memory of the file's first byte.
const START: usize = 0xff_1f00;
/// The console's commands to write video memory from tile 0 and from tile 1.
const TO_TILE_0: u32 = 0x4000_0000;
const TO_TILE_1: u32 = 0x4020_0000;
/// The tiles of the last figure and of the underline.
const LAST: usize = 36;
const UNDERLINE: usize = 37;
/// Console words of the first palette line in an act: Sonic's deep blue, white and the status display's yellow.
const BLUE: (usize, u16) = (2, 0x822);
const WHITE: (usize, u16) = (6, 0xeee);
const YELLOW: (usize, u16) = (15, 0x0ee);

pub type Letters = Vec<(char, [u8; 16])>;

fn dot(tile: &[u8], x: usize, y: usize) -> u8 {
    tile[y * 4 + x / 2] >> if x % 2 == 0 { 4 } else { 0 } & 15
}

/// The letters in these tiles, the first of which goes to tile `first`; none unless they look like A to Z, 0 to 9 and
/// the underline on a clear ground, in one colour with at most a shadow.
fn glyphs(tiles: &[u8], first: usize) -> Option<Letters> {
    let tile = |code: usize| tiles.get((code - first) * 32..)?.get(..32);
    let mut used = [0usize; 16];
    for code in 1..=LAST {
        let tile = tile(code)?;
        (0..64).for_each(|n| used[usize::from(dot(tile, n % 8, n / 8))] += 1);
    }
    let face = (1..16).max_by_key(|&c| used[c])?;
    if used[0] <= used[face] || used[1..].iter().filter(|&&n| n > 0).count() > 2 {
        return None;
    }
    let rows = |code: usize| {
        let tile = tile(code)?;
        let mut rows = [0u8; 16];
        (0..64).filter(|n| usize::from(dot(tile, n % 8, n / 8)) == face).for_each(|n| rows[n / 8] |= 0x80 >> (n % 8));
        Some(rows)
    };
    let under = rows(UNDERLINE)?;
    if under == [0; 16] || under[..4] != [0; 4] {
        return None;
    }
    let mut all = Vec::new();
    for code in 1..=LAST {
        let rows = rows(code)?;
        if !(6..=56).contains(&rows.iter().map(|r| r.count_ones()).sum::<u32>()) {
            return None;
        }
        all.push(rows);
    }
    // O and the figure 0 may be the same, and a few others.
    let mut distinct = all.clone();
    distinct.sort_unstable();
    distinct.dedup();
    if distinct.len() < LAST - 3 {
        return None;
    }
    let mut letters = Letters::new();
    for (c, rows) in ('A'..='Z').chain('0'..='9').zip(all) {
        letters.push((c, rows));
        // There are capitals only.
        if c.is_ascii_uppercase() {
            letters.push((c.to_ascii_lowercase(), rows));
        }
    }
    Some(letters)
}

pub fn letters(disc: &Sectors) -> Option<Letters> {
    let data = disc(FILE + SKIPPED as i32, 8)?;
    let long = |at: usize| Some(u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?));
    (0..data.len()).step_by(2).find_map(|at| {
        let first = match long(at)? {
            TO_TILE_0 => 0,
            TO_TILE_1 => 1,
            _ => return None,
        };
        let packed = (long(at + 4)? as usize).checked_sub(START + SKIPPED * SECTOR)?;
        glyphs(&nemesis(&data, packed, 512)?, first)
    })
}

/// The look with the letters in the colours of an act; none while the console has other colours.
pub fn dressed(letters: &Letters, cram: &[u16; 64]) -> Option<Look> {
    if [BLUE, WHITE, YELLOW].iter().any(|&(at, word)| cram[at] != word) {
        return None;
    }
    let (text, back, gold) = (colour(WHITE.1), colour(BLUE.1), colour(YELLOW.1));
    (contrast(text, back) >= 4.5 && contrast(gold, back) >= 4.5).then(|| Look {
        text,
        back,
        palette: [[0; 4]; 16],
        // The game has no window frame.
        frame: vec![0; 24 * 24],
        accents: vec![("gold".into(), gold)],
        letters: letters.clone(),
        wide: Vec::new(),
        tall: false,
        slant: [0; 8],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Made-up tiles from tile 1 on, packed with every dot written out, behind a table entry.
    fn disc(shift: usize) -> Vec<u8> {
        let mut bits = Vec::new();
        for code in 1..=UNDERLINE {
            for n in 0..64 {
                let (x, y) = (n % 8, n / 8);
                let lit = if code == UNDERLINE { y == 7 } else { y == 0 || y == 1 && code >> x & 1 == 1 };
                // The marker of a written-out run, its length less one and its colour.
                let run = 0x3f << 7 | u32::from(lit);
                bits.extend((0..13).rev().map(|bit| run >> bit & 1 == 1));
            }
        }
        let mut data = vec![0; 8 * SECTOR];
        let (entry, packed) = (100 + shift, 1000 + shift);
        data[entry..entry + 4].copy_from_slice(&TO_TILE_1.to_be_bytes());
        data[entry + 4..entry + 8].copy_from_slice(&((START + SKIPPED * SECTOR + packed) as u32).to_be_bytes());
        data[packed..packed + 3].copy_from_slice(&[0, UNDERLINE as u8, 0xff]);
        for (to, eight) in data[packed + 3..].iter_mut().zip(bits.chunks(8)) {
            *to = eight.iter().enumerate().fold(0, |all, (i, &bit)| all | u8::from(bit) << (7 - i));
        }
        data
    }

    #[test]
    fn letters_are_found_where_the_table_says_and_dressed_in_an_act() {
        assert!(letters(&|_, _| None).is_none());
        assert!(letters(&|_, count| Some(vec![0; count * SECTOR])).is_none());
        let found = letters(&|_, _| Some(disc(38))).unwrap();
        assert_eq!(found.len(), 62);
        assert_eq!((found[0].0, found[1].0, found[0].1[..2].to_vec()), ('A', 'a', vec![0xff, 0x80]));
        let mut cram = [0; 64];
        assert!(dressed(&found, &cram).is_none());
        for (at, word) in [BLUE, WHITE, YELLOW] {
            cram[at] = word;
        }
        assert_eq!(dressed(&found, &cram).unwrap().letters, found);
    }
}
