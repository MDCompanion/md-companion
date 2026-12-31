// SPDX-License-Identifier: GPL-3.0-only
//! The driving dashboard's left dial and the small digits on the right.
//! The app supplies the words, including those on the shared pages.

use mdpages::gamestyle::StyleFacts;
use mdpages::ui::{contrast, Look};
use mdpages::Console;

// The top, lower sides and foot of the dial. The plain tile between the
// instruments replaces the changing number in the middle.
const FRAME: [u16; 9] = [660, 556, 557, 585, 555, 587, 600, 601, 602];
const LINE: usize = 2;
const ZERO: usize = 650;

pub const FACTS: StyleFacts = StyleFacts {
    text: 6,
    back: 1,
    edges: &[5],
    shadows: &[2, 3],
    frame: Some(FRAME),
    frame_line: Some(LINE),
    still_lines: &[LINE],
    accents: &[("well", LINE, 2), ("rim", LINE, 5)],
    accept: whole,
    // Codes 1 to 10 are the figures 0 to 9, for slot numbers and numbered keys.
    ..StyleFacts::new(ZERO - 1, 10, |code| char::from_digit(code as u32 - 1, 10))
};

/// In the narrow display the dashboard is the window from row 24 down.
/// Check the actual tiles, orientation and palette, ignoring only priority.
pub fn visible(c: &Console) -> bool {
    let r = &c.vdp.reg;
    if r[1] & 0x40 == 0 || r[12] & 0x81 != 0 || r[18] & 0x9f != 0x98 {
        return false;
    }
    let base = usize::from(r[3] & 0x3e) << 10;
    let vram = &c.vdp.vram;
    FRAME.iter().enumerate().all(|(i, &tile)| {
        if i == 4 {
            return true;
        }
        let row = [24usize, 26, 27][i / 3];
        let col = [0usize, 1, 7][i % 3];
        let at = base + 2 * (row * 32 + col);
        let cell = u16::from_be_bytes([vram[at], vram[at + 1]]);
        cell & 0x7fff == ((LINE as u16) << 13 | tile)
    })
}

fn whole(look: &Look) -> bool {
    // The middle must be plain. Keep the bright glint on the bezel for the
    // selected tab, and check both inks against both grounds before caching.
    (8..16).all(|y| look.frame[y * 24 + 8..y * 24 + 16] == [1; 8])
        && look.frame.contains(&7)
        && look.frame.iter().all(|&ink| matches!(ink, 1..=7 | 9 | 15))
        && [look.back, look.palette[2]].into_iter().all(|ground| {
            contrast(look.text, ground) >= 4.5 && contrast(look.palette[7], ground) >= 4.5
        })
        && look.letters.len() == 10
        && look.letters.iter().enumerate().all(|(i, (_, rows))| {
            rows[7] == 0 && !look.letters[..i].iter().any(|(_, earlier)| earlier == rows)
        })
}
