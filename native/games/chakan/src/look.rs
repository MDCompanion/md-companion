// SPDX-License-Identifier: GPL-3.0-only
//! Two rows of title-menu lettering. The game draws these directly over the artwork, without a window.

use mdengine::renderer::{h_scroll_row, word, PLANE_CELLS};
use mdengine::vdp::Vdp;
use mdpages::console::colour;
use mdpages::gamestyle::{read, StyleFacts};
use mdpages::ui::{contrast, Look};

const FIRST: usize = 998;
const LOWER: usize = 37;

// The last three pairs are the end of the menu pointer and a two-cell emblem, not digits.
fn character(code: usize) -> Option<char> {
    match code {
        1..=26 => Some((b'A' + code as u8 - 1) as char),
        27..=34 => Some([',', '.', '!', '?', '“', '”', ';', '-'][code - 27]),
        _ => None,
    }
}

const FACTS: StyleFacts = StyleFacts {
    lower_tile: Some(LOWER),
    text: 1,
    back: 0,
    capitals: true,
    frame: Some([0; 9]),
    frame_line: Some(3),
    ..StyleFacts::new(FIRST - 1, 34, character)
};

/// Plane B at the menu. Account for scrolling before checking the two halves of a letter.
fn cell(v: &Vdp, x: i32, y: i32) -> i32 {
    let r = &v.reg;
    let width = PLANE_CELLS[(r[16] & 3) as usize];
    let height = PLANE_CELLS[((r[16] >> 4) & 3) as usize];
    let row = h_scroll_row((r[11] & 3) as i32, y);
    let scroll = word(v, ((r[13] & 63) as i32) * 1024 + row * 4 + 2);
    let column = if r[11] & 4 == 0 { 0 } else { x as usize / 16 };
    let tx = ((x - scroll) >> 3) & (width - 1);
    let ty = ((y + i32::from(v.vsram[2 * column + 1])) >> 3) & (height - 1);
    word(v, (r[4] & 7) as i32 * 8192 + 2 * (ty * width + tx))
}

pub fn title(v: &Vdp) -> Option<Look> {
    if v.reg[1] & 0x40 == 0 || v.reg[12] & 15 != 1 {
        return None;
    }
    // Separate landmarks on both labels. Never interpret level art occupying these tiles as type.
    for (x, letter) in [(96, b'A'), (144, b'M'), (216, b'T'), (248, b'S')] {
        let top = 0xe000 | (FIRST as i32 + i32::from(letter - b'A'));
        if cell(v, x, 176) != top || cell(v, x, 184) != top + LOWER as i32 {
            return None;
        }
    }
    let mut look = read(&FACTS, v)?;
    // Use the menu's dark artwork behind the type, not the transparent swatch of the lettering.
    look.back = colour(v.cram[8]);
    look.frame.fill(0);
    // Reject fades and partial uploads, even if the menu cells are already in place.
    let [red, green, blue, _] = look.text;
    let intact = look.letters.iter().all(|(_, rows)| rows.iter().any(|&row| row != 0));
    (intact && green == blue && green > red && contrast(look.text, look.back) >= 4.5).then_some(look)
}
