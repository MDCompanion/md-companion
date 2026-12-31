// SPDX-License-Identifier: GPL-3.0-only
//! The game's own look: the white capitals and figures of the fighters' names, the gold and red of the bar over a fight
//! and the white frame of its health bars. All is read from the video chip while the names stand on the screen; anything
//! that does not fit leaves the app's look.

use mdpages::console::{colour, tile};
use mdpages::ui::{contrast, Look};

/// The tile of A. The other capitals follow, then 0 to 9.
const FONT: usize = 1561;
const GLYPHS: usize = 36;
/// The palette line of the yin-yang and the round marks of the bar over a fight, and in it the gold, the red and a grey.
const BAR: usize = 1;
const GOLD: usize = 10;
const RED: usize = 15;
const GREY: usize = 5;
const WHITE: [u8; 4] = [238, 238, 238, 255];
const BLACK: [u8; 4] = [0, 0, 0, 255];
/// Fewer lit dots than this are not a whole letter or figure.
const FEWEST: u32 = 6;

/// Signs the font lacks, drawn by the app in strokes two dots wide; they are not the game's.
const OUR_SIGNS: [(char, [u8; 8]); 6] = [
    ('.', [0, 0, 0, 0, 0, 0x18, 0x18, 0]),
    ('-', [0, 0, 0, 0x3c, 0x3c, 0, 0, 0]),
    ('\'', [0x18, 0x18, 0x30, 0, 0, 0, 0, 0]),
    ('’', [0x18, 0x18, 0x30, 0, 0, 0, 0, 0]),
    ('>', [0x60, 0x30, 0x18, 0x0c, 0x18, 0x30, 0x60, 0]),
    ('?', [0x3c, 0x66, 0x0c, 0x18, 0x18, 0, 0x18, 0]),
];

/// The palette line with which the screen's tables name the font's tiles most, if they do at all.
fn line_of_names(vram: &[u8], reg: &[u8]) -> Option<usize> {
    let r = |n: usize| usize::from(reg.get(n).copied().unwrap_or(0));
    let mut seen = [0; 4];
    // Planes A and B and the window, each as far as 64 by 32 cells.
    for table in [(r(2) & 0x38) << 10, (r(4) & 7) << 13, (r(3) & 0x3e) << 10] {
        for two in vram.get(table..).unwrap_or_default().chunks_exact(2).take(64 * 32) {
            let entry = u16::from_be_bytes([two[0], two[1]]);
            if (FONT..FONT + GLYPHS).contains(&usize::from(entry & 0x7ff)) {
                seen[usize::from(entry >> 13 & 3)] += 1;
            }
        }
    }
    // A name has at least three letters.
    (0..4).filter(|&n| seen[n] >= 3).max_by_key(|&n| seen[n])
}

pub fn live(vram: &[u8], cram: &[u16; 64], reg: &[u8]) -> Option<Look> {
    if vram.len() < (FONT + GLYPHS) * 32 {
        return None;
    }
    let line = &cram[line_of_names(vram, reg)? * 16..][..16];
    let mut letters = Vec::new();
    for (n, letter) in ('A'..='Z').chain('0'..='9').enumerate() {
        let mut rows = [0u8; 16];
        for (i, &dot) in tile(vram, (FONT + n) as u16).iter().enumerate() {
            if dot == 0 {
                continue;
            }
            let shade = colour(line[usize::from(dot)]);
            if shade == WHITE {
                rows[i / 8] |= 0x80 >> (i % 8);
            } else if contrast(WHITE, shade) < 4.5 {
                // Beside the white of a letter there is only its dark edge.
                return None;
            }
        }
        if rows.iter().map(|row| row.count_ones()).sum::<u32>() < FEWEST {
            return None;
        }
        letters.push((letter, rows));
    }
    letters.extend(OUR_SIGNS.map(|(sign, eight)| (sign, std::array::from_fn(|i| if i < 8 { eight[i] } else { 0 }))));

    let [gold, red, grey] = [GOLD, RED, GREY].map(|n| colour(cram[BAR * 16 + n]));
    let is_gold = gold[0] >= 204 && (136..=204).contains(&gold[1]) && gold[2] <= 68;
    let is_red = red[0] >= 204 && red[1] <= 68 && red[2] <= 68;
    if !is_gold || !is_red || contrast(grey, BLACK) < 4.5 {
        return None;
    }

    let mut palette = [[0; 4]; 16];
    palette[1] = WHITE;
    // As round a health bar: a white line one dot in from the edge, its corners left out.
    let frame = (0..24 * 24)
        .map(|i| {
            let (x, y) = (i % 24, i / 24);
            let (across, down) = (x.min(23 - x), y.min(23 - y));
            u8::from(across.min(down) == 1 && across.max(down) > 1)
        })
        .collect();
    // The last is no colour: it asks for figures set as close as the capitals.
    let accents = [("gold", gold), ("red", red), ("far", grey), ("close-figures", WHITE)].map(|(name, c)| (name.to_string(), c)).to_vec();
    Some(Look { text: WHITE, back: BLACK, palette, frame, accents, letters, wide: Vec::new(), tall: false, slant: [0; 8] })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_look_needs_names_on_the_screen_and_whole_letters() {
        let mut vram = vec![0; 0x10000];
        // Every glyph a white bar (colour 13) over a black edge (colour 14).
        for n in 0..GLYPHS {
            vram[(FONT + n) * 32..][..8].copy_from_slice(&[0xdd, 0xdd, 0xdd, 0xdd, 0xee, 0, 0, 0]);
        }
        let mut cram = [0; 64];
        (cram[16 + 13], cram[16 + GOLD], cram[16 + RED], cram[16 + GREY]) = (0x0eee, 0x00ae, 0x022e, 0x0888);
        let mut reg = [0; 24];
        reg[2] = 0x30;
        assert!(live(&vram, &cram, &reg).is_none(), "no name on the screen");
        // Three letters in plane A, in palette line 1.
        for cell in 0..3 {
            vram[0xc000 + 2 * cell..][..2].copy_from_slice(&(0x2000 | FONT as u16).to_be_bytes());
        }
        let look = live(&vram, &cram, &reg).unwrap();
        assert_eq!((look.text, look.back, look.frame.len()), (WHITE, BLACK, 576));
        assert!(look.accents.iter().any(|a| a.0 == "close-figures"));
        assert_eq!(look.letters.iter().find(|l| l.0 == '9').unwrap().1[..3], [0xff, 0, 0]);
        vram[(FONT + 1) * 32..][..32].fill(0);
        assert!(live(&vram, &cram, &reg).is_none(), "a letter is missing");
    }
}
