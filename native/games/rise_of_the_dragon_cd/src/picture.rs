// SPDX-License-Identifier: GPL-3.0-only
//! The console's own picture, without the date box while the page on a second screen shows the same date and time.

use mdengine::game::Game;
use mdengine::genesis::Mem;
use mdengine::renderer::{sprite_table, word, Image, Renderer};
use mdengine::vdp::Vdp;
use widescreen::{Asked, Picture, Spot};

use crate::look::FIGURES;

/// The one part of the status display, as `Asked::status_below` counts it: the date and the time.
pub const DATE: u8 = 1;
/// The tile of a space in the box: blank and white.
const SPACE: i32 = 0x7ff;
/// The box's top, as the sprite table counts.
const TOP: i32 = 16 + 128;
/// Dots from one character to the next. The last space stands closer, at the end of the box.
const STEP: i32 = 5;

pub struct OwnPicture {
    console: Renderer,
    below: u8,
}

impl Default for OwnPicture {
    fn default() -> Self {
        OwnPicture { console: Renderer::new(), below: 0 }
    }
}

impl Picture for OwnPicture {
    fn ask(&mut self, asked: Asked) {
        self.below = asked.status_below;
        self.console.ask(asked);
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        self.console.spot(x, y)
    }
}

impl Game for OwnPicture {
    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        if y == 0 {
            let out = if self.below & DATE != 0 { date_box(vdp) } else { Vec::new() };
            self.console.leave_out(&out);
        }
        self.console.render_line(vdp, mem, y);
    }

    fn image(&self) -> Image<'_> {
        self.console.image()
    }
}

/// The character a sprite of the box shows.
fn letter(&[_, y, size, attr]: &[i32; 4]) -> Option<char> {
    // One cell, in front, in palette line 3, not flipped.
    if y != TOP || size != 0 || attr & 0xf800 != 0xe000 {
        return None;
    }
    match attr & 0x7ff {
        SPACE => Some(' '),
        tile => "0123456789/:".chars().nth(usize::try_from(tile - i32::from(FIGURES)).ok()?),
    }
}

/// Whether this is a date and a time, as "7/31 12:01".
fn is_date(text: &str) -> bool {
    let two = |text: &str, between: char| {
        let number = |n: &str| (1..=2).contains(&n.len()) && n.bytes().all(|b| b.is_ascii_digit());
        text.split_once(between).is_some_and(|(a, b)| number(a) && number(b))
    };
    text.trim().split_once(' ').is_some_and(|(date, time)| two(date, '/') && two(time.trim_start(), ':'))
}

/// The sprites of the date box, X, Y, size and attribute as the table has them: characters that follow each other in the
/// list and on the screen and make a date and a time. Empty when they are not all there.
pub fn date_box(vdp: &Vdp) -> Vec<[i32; 4]> {
    let (table, most) = (sprite_table(vdp, vdp.h40()), if vdp.h40() { 80 } else { 64 });
    let (mut run, mut text) = (Vec::<[i32; 4]>::new(), String::new());
    let mut index = 0;
    for _ in 0..most {
        let (head, at) = (vdp.sprite_head(index), table + index * 8);
        let sprite = [word(vdp, at + 6) & 0x1ff, (head >> 16 & 0x1ff) as i32, (head >> 8 & 0xff) as i32, word(vdp, at + 4)];
        let letter = letter(&sprite);
        let follows = run.last().is_none_or(|before| (1..=STEP).contains(&(sprite[0] - before[0])));
        if letter.is_none() || !follows {
            if is_date(&text) {
                return run;
            }
            run.clear();
            text.clear();
        }
        if let Some(letter) = letter {
            run.push(sprite);
            text.push(letter);
        }
        index = (head & 0x7f) as i32;
        if index == 0 || index >= most {
            break;
        }
    }
    if is_date(&text) { run } else { Vec::new() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdengine::genesis::{Genesis, Settings};

    /// A pointer, the box with `text` and its closing space, and the figure's icon.
    fn put(vdp: &mut Vdp, text: &str) {
        for (n, value) in [(0, 4), (1, 0x44), (2, 0x30), (4, 7), (5, 0x78), (12, 0x81), (13, 0x3f), (16, 1)] {
            vdp.reg[n] = value;
        }
        let tile = |c: char| "0123456789/:".find(c).map_or(SPACE, |n| i32::from(FIGURES) + n as i32);
        let mut all = vec![[160, 112, 5, 0x599]];
        all.extend(text.chars().enumerate().map(|(n, c)| [250 + STEP * n as i32, 16, 0, tile(c)]));
        all.push([247 + STEP * text.len() as i32, 16, 0, SPACE]);
        all.push([280, 168, 11, 0x56e]);
        let last = all.len() - 1;
        for (n, [x, y, size, tile]) in all.into_iter().enumerate() {
            let link = if n == last { 0 } else { n as i32 + 1 };
            for (i, word) in [y + 128, size << 8 | link, 0xe000 | tile, x + 128].into_iter().enumerate() {
                vdp.put(0xf000 + (n * 8 + i * 2) as u32, word as u16);
            }
        }
        let table = vdp.vram[0xf000..0xf400].to_vec();
        vdp.sat.copy_from_slice(&table);
    }

    #[test]
    fn only_a_whole_date_is_the_box() {
        let mut vdp = Vdp::new(false);
        let mut found = |text: &str| {
            put(&mut vdp, text);
            date_box(&vdp).len()
        };
        assert_eq!(["7/31 12:01", "8/1 9:05", "10/12 23:59"].map(&mut found), [11, 9, 12]);
        assert_eq!(["7/31", "12:01", "7/31 12", "7/31 12:", "7:31 12:01", ""].map(&mut found), [0; 6]);
        // Another height, or a piece of another palette line.
        for (at, change) in [(0xf000 + 8 + 1, 8), (0xf000 + 3 * 8 + 4, 0x20)] {
            put(&mut vdp, "7/31 12:01");
            vdp.vram[at] ^= change;
            let table = vdp.vram[0xf000..0xf400].to_vec();
            vdp.sat.copy_from_slice(&table);
            assert!(date_box(&vdp).is_empty());
        }
    }

    #[test]
    fn the_box_goes_and_comes_back_and_all_else_stays() {
        let mut rom = vec![0; 0x1000];
        rom[..8].copy_from_slice(&[0x00, 0xff, 0xe0, 0x00, 0, 0, 0x02, 0]);
        // bra to itself
        rom[0x200..0x202].copy_from_slice(&[0x60, 0xfe]);
        let mut m = Genesis::new(rom, Settings::default(), OwnPicture::default());
        let vdp = &mut m.board.vdp;
        put(vdp, "7/31 12:01");
        // Full of colour 1: the pointer, the icon, the figures and the space.
        for tiles in [0x599..0x59d, 0x56e..0x57a, 0x57d..0x589, 0x7ff..0x800] {
            vdp.vram[tiles.start * 32..tiles.end * 32].fill(0x11);
        }
        let mut seen = |below: u8| {
            m.game.ask(Asked { status_below: below, ..Asked::default() });
            m.run_frame();
            let dots = m.game.image().dots;
            let count = |columns: std::ops::Range<usize>, rows: std::ops::Range<usize>| {
                rows.flat_map(|y| columns.clone().map(move |x| y * 320 + x)).filter(|&at| dots[at] == 0x31).count()
            };
            [count(250..305, 16..24), count(160..176, 112..128), count(280..304, 168..200)]
        };
        let whole = [55 * 8, 16 * 16, 24 * 32];
        assert_eq!([0, DATE, 0].map(&mut seen), [whole, [0, whole[1], whole[2]], whole]);
    }
}
