// SPDX-License-Identifier: GPL-3.0-only
//! The game's large orange letters for the pages, read from the player's cartridge: the ones of its "Next up" and score
//! pages, sprites of two by two tiles. Their colours are taken from the console while they are on the screen.

use crate::map::same_code;
use mdengine::vdp::Vdp;
use mdpages::console::colour;
use mdpages::ui::{contrast, Look};
use mdpages::Kept;

/// The first letter's tiles. Each letter is four tiles (top left, bottom left, top right, bottom right) after a head of
/// four bytes, in one row: the figures, the full stop, others the pages do not use, then A to Z.
const FIRST: usize = 0x2f04a;
const STEP: usize = 0x84;
const STOP: usize = 10;
const LETTER_A: usize = 16;
/// From one letter to the next, and across a space.
const ADVANCE: u8 = 14;

pub const STYLE: &str = "
.look .bz, .look .bz b, .look .bz .head { color: var(--gs-text); font-weight: normal; }
.look .bz button, .look .bz button.on { color: var(--gs-text); background: var(--gs-back); border-color: var(--gs-text); border-radius: 0; }
.look .bz button.on { color: var(--gs-back); background: var(--gs-text); }
.look .bz .good.on, .look .bz .good.on * { color: var(--gs-back); background: var(--gs-text); border-radius: 0; }
.look .bz .mark { color: #000000; }
.look .bz .finished { color: #5dff8a; }
.look .bz .no { color: #ffb1a6; }
.look .bz .shop { line-height: 1.1; padding: .2em .5em; gap: 0 .4em; }
.look .bz .good { padding: .1em .4em; }
/* Two-tile letters need a full 20-dot em even at their smallest scale. */
.look .bz.narrow .shop, .look .bz.narrow .shop * { font-size: 20dot; }
.look .bz.narrow .shop { overflow: auto; }
.look .bz.narrow .shop .good b { display: block; }
.look .bz.narrow .shop .head, .look .bz.narrow .shop .amount { font-size: var(--gs-body); }
.look .bz .doors { grid-template-columns: auto 1.6fr 1fr; gap: .2em .6em; padding: .2em 0 .4em; }
.look .bz .doors .mark { min-width: 1.1em; height: 1.1em; line-height: 1.1em; }
.themed .pp-list button.on { color: var(--gs-back); background: var(--gs-text); }
";

/// None for a copy whose code is not the known one: the pages stay plain.
pub fn read(rom: &[u8]) -> Option<Look> {
    same_code(rom).then(|| letters(rom)).flatten()
}

fn letters(rom: &[u8]) -> Option<Look> {
    let tiles = |n: usize| rom.get(FIRST + n * STEP..FIRST + n * STEP + 128);
    // The game has the same dots for O and for nothing.
    if tiles(0)? != tiles(LETTER_A + 14)? {
        return None;
    }
    let all = ('0'..='9').zip(0..).chain([('.', STOP)]).chain(('A'..='Z').zip(LETTER_A..));
    let mut seen: Vec<&[u8]> = Vec::new();
    let mut wide = vec![(' ', [0; 16], ADVANCE)];
    for (ch, n) in all {
        let dots = tiles(n)?;
        if ch != 'O' {
            if seen.contains(&dots) {
                return None;
            }
            seen.push(dots);
        }
        // The letters sit at the foot of the page's line; the game draws its full stop nine dots lower than a letter.
        let down = if ch == '.' { 13 } else { 4 };
        let mut rows = [0u16; 16];
        for (i, byte) in dots.iter().enumerate() {
            let (tile, y) = (i / 32, i % 32 / 4);
            let (x, y) = (tile / 2 * 8 + i % 4 * 2, tile % 2 * 8 + y + down);
            for (x, ink) in [(x, byte >> 4), (x + 1, byte & 15)] {
                match ink {
                    // The face and its lights.
                    13..=15 => rows.get_mut(y).map_or((), |row| *row |= 0x8000 >> x),
                    // Clear, and the outline.
                    0 | 12 => (),
                    _ => return None,
                }
            }
        }
        if rows == [0; 16] {
            return None;
        }
        wide.push((ch, rows, ADVANCE));
        // Capitals only.
        if ch.is_ascii_uppercase() {
            wide.push((ch.to_ascii_lowercase(), rows, ADVANCE));
        }
    }
    // White on black until the game shows the letters in its own colours.
    Some(Look {
        text: [255; 4], back: [0, 0, 0, 255], palette: [[0; 4]; 16], frame: vec![0; 24 * 24], accents: Vec::new(),
        letters: Vec::new(), wide, tall: true, slant: [0; 8],
    })
}

/// The colours and the border of the last time, on this copy's own letters.
pub fn recall(look: &mut Look, kept: &Kept) {
    let Some(last) = kept.get("look").and_then(Look::read) else { return };
    if contrast(last.text, last.back) < 4.5 {
        return;
    }
    (look.text, look.back, look.palette) = (last.text, last.back, last.palette);
    if last.frame.iter().any(|&n| n != 0) {
        look.frame = last.frame;
    }
}

/// Takes the face (colour 15) and the outline (colour 12) from palette line 3 while at least three sprites of two by two
/// tiles in the chip's list use that line and begin with a letter's first tile. The clearest reading is kept: a fade
/// gives a weaker one.
pub fn ink(v: &Vdp, rom: &[u8], look: &mut Look) {
    if v.reg[1] & 0x40 == 0 {
        return;
    }
    let word = |at: usize| u16::from_be_bytes([v.vram[at & 0xffff], v.vram[(at + 1) & 0xffff]]);
    let table = usize::from(v.reg[5] & if v.reg[12] & 1 != 0 { 0x7e } else { 0x7f }) << 9;
    let letter = |tile: usize| {
        let shown = &v.vram[tile * 32..][..32];
        (0..LETTER_A + 26).any(|n| rom.get(FIRST + n * STEP..).and_then(|r| r.get(..32)) == Some(shown))
    };
    let (mut entry, mut found) = (0, 0);
    for _ in 0..80 {
        let at = table + entry * 8;
        let (size, attr) = (word(at + 2), word(at + 4));
        if size & 0x0f00 == 0x0500 && attr & 0x6000 == 0x6000 && letter(usize::from(attr & 0x7ff)) {
            found += 1;
        }
        entry = usize::from(size & 0x7f);
        if entry == 0 {
            break;
        }
    }
    let (text, back) = (colour(v.cram[63]), colour(v.cram[60]));
    let ratio = contrast(text, back);
    // Colour 15 of the look is clear until the first reading.
    if found >= 3 && ratio >= 4.5 && (look.palette[15][3] == 0 || ratio > contrast(look.text, look.back)) {
        (look.text, look.back) = (text, back);
        (look.palette[12], look.palette[15]) = (back, text);
    }
}

/// Takes the box round the floor menu's list from video memory while its foot and sides stand in plane A: a corner
/// (tile $1EE), the foot ($1EF) and a side ($1EB), with their colours from palette line 0. The banners break the box's
/// head, so the foot is turned over for it. The clearest reading of the colours is kept.
pub fn border(v: &Vdp, look: &mut Look) {
    // A plane 64 cells wide.
    if v.reg[1] & 0x40 == 0 || v.reg[16] & 3 != 1 {
        return;
    }
    let base = usize::from(v.reg[2] & 0x38) << 10;
    // Flips and tile.
    let cell = |x: usize, y: usize| {
        let at = base + (y * 64 + x) * 2;
        u16::from_be_bytes([v.vram[at & 0xffff], v.vram[(at + 1) & 0xffff]]) & 0x1fff
    };
    // The box is 19 cells wide, round either wing's list.
    let stands = |x: usize| {
        [cell(x, 23), cell(x + 1, 23), cell(x + 18, 23), cell(x, 12), cell(x + 18, 13)] == [0x1ee, 0x1ef, 0x9ee, 0x1eb, 0x9eb]
    };
    if !(0..=45).any(stands) {
        return;
    }
    let tile = |n: usize| -> [[u8; 8]; 8] {
        std::array::from_fn(|y| std::array::from_fn(|x| v.vram[n * 32 + y * 4 + x / 2] >> (4 - x % 2 * 4) & 15))
    };
    let (corner, foot, side) = (tile(0x1ee), tile(0x1ef), tile(0x1eb));
    let blue = [corner, foot, side].iter().flatten().flatten().all(|n| matches!(n, 1 | 4..=6));
    let straight = foot.iter().all(|row| *row == [row[0]; 8]) && side.iter().all(|row| *row == side[0]);
    let (light, ground) = (colour(v.cram[1]), colour(v.cram[4]));
    let ratio = contrast(light, ground);
    let worse = look.palette[1][3] != 0 && ratio <= contrast(look.palette[1], look.palette[4]);
    if !blue || !straight || ratio < 4.5 || worse {
        return;
    }
    for n in [1, 4, 5, 6] {
        look.palette[n] = colour(v.cram[n]);
    }
    for y in 0..8 {
        for x in 0..8 {
            let mut put = |col: usize, row: usize, dot| look.frame[(row * 8 + y) * 24 + col * 8 + x] = dot;
            put(0, 0, corner[7 - y][x]);
            put(1, 0, foot[7 - y][x]);
            put(2, 0, corner[7 - y][7 - x]);
            put(0, 1, side[y][x]);
            put(2, 1, side[y][7 - x]);
            put(0, 2, corner[y][x]);
            put(1, 2, foot[y][x]);
            put(2, 2, corner[y][7 - x]);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn letters_from_made_up_tiles() {
        let mut rom = vec![0; FIRST + (LETTER_A + 26) * STEP];
        for n in 0..LETTER_A + 26 {
            let at = FIRST + n * STEP;
            // A face dot in the second row of the top left tile, and the number of the letter in the third.
            (rom[at + 4], rom[at + 8]) = (0xfc, 0xd0 + [0, 13, 14][n / 16]);
            rom[at + 10..at + 12].copy_from_slice(&[[0, 0xd0, 0xe0, 0xf0][n % 16 / 4], [0, 0xd0, 0xe0, 0xf0][n % 4]]);
        }
        // O as nothing.
        let zero = rom[FIRST..FIRST + 128].to_vec();
        rom[FIRST + (LETTER_A + 14) * STEP..][..128].copy_from_slice(&zero);
        let look = letters(&rom).unwrap();
        let of = |c| look.wide.iter().find(|l| l.0 == c).unwrap().1;
        assert_eq!((of('A')[5], of('a')[5], of('.')[14]), (0x8000, 0x8000, 0x8000));
        assert!(read(&rom).is_none(), "not the known code");
        rom[FIRST + 2 * STEP..][..128].fill(0);
        assert!(letters(&rom).is_none());
    }

    #[test]
    fn colours_only_while_the_letters_show() {
        let mut rom = vec![0; FIRST + STEP];
        rom[FIRST] = 0xcc;
        let mut look = letters_stand_in();
        let mut v = Box::new(Vdp::new(false));
        (v.reg[1], v.reg[5], v.cram[60], v.cram[63]) = (0x40, 0x10, 0x008, 0x0ce);
        v.vram[32] = 0xcc;
        // Three sprites of tile 1 in palette line 3, linked in turn.
        for (i, link) in [1, 2, 0].into_iter().enumerate() {
            v.vram[0x2000 + i * 8 + 2..][..4].copy_from_slice(&[5, link, 0x60, 1]);
        }
        v.vram[0x2000 + 2 * 8 + 4] = 0;
        ink(&v, &rom, &mut look);
        assert_eq!(look.text, [255; 4], "two are not enough");
        v.vram[0x2000 + 2 * 8 + 4] = 0x60;
        ink(&v, &rom, &mut look);
        assert_eq!((look.text, look.back), (colour(0x0ce), colour(0x008)));
    }

    #[test]
    fn letters_stand_at_twice_their_size_on_the_handheld() {
        use mdpages::Game;
        // Letters two tiles high: a font of 20 screen pixels shows one pixel for each dot of the game, 40 shows two.
        for size in <crate::pages::Pages as Game>::STYLE.letters {
            assert!((8.13 * size / 10.0).floor() >= 4.0);
        }
        assert!(!STYLE.contains("--gs-small"), "it would fall back to the game's own size");
    }

    fn letters_stand_in() -> Look {
        Look {
            text: [255; 4], back: [0, 0, 0, 255], palette: [[0; 4]; 16], frame: vec![0; 24 * 24], accents: Vec::new(),
            letters: Vec::new(), wide: Vec::new(), tall: true, slant: [0; 8],
        }
    }

    #[test]
    fn border_from_made_up_tiles() {
        let mut look = letters_stand_in();
        let mut v = Box::new(Vdp::new(false));
        (v.reg[1], v.reg[2], v.reg[16], v.cram[1], v.cram[4]) = (0x40, 0x20, 1, 0xeee, 0x822);
        v.vram[0x1ee * 32..][..32].fill(0x44);
        v.vram[0x1ee * 32 + 28] = 0x54;
        v.vram[0x1ef * 32..][..32].fill(0x66);
        v.vram[0x1eb * 32..][..32].fill(0x44);
        border(&v, &mut look);
        assert!(look.frame.iter().all(|&n| n == 0), "no box in the plane");
        for (x, y, cell) in [(20, 23, 0x01eeu16), (21, 23, 0x21ef), (38, 23, 0x09ee), (20, 12, 0x01eb), (38, 13, 0x09eb)] {
            v.vram[0x8000 + (y * 64 + x) * 2..][..2].copy_from_slice(&cell.to_be_bytes());
        }
        border(&v, &mut look);
        // The one marked dot of the corner, in all four corners.
        let at = |x: usize, y: usize| look.frame[y * 24 + x];
        assert_eq!((at(0, 23), at(23, 23), at(0, 0), at(23, 0)), (5, 5, 5, 5));
        assert_eq!((at(8, 0), at(8, 23), at(0, 8), at(12, 12)), (6, 6, 4, 0));
        assert_eq!(look.palette[4], colour(0x822));
    }
}
