// SPDX-License-Identifier: GPL-3.0-only
//! The console's picture with the 32X's laid over or under it, dot by dot.
//!
//! An image has a palette of 256 colours for each row, and the 32X can show 32768. The colours a row uses are gathered in
//! a palette, which the next rows go on using until it is full.

use crate::bus::WIDTH;
use mdengine::game::Game;
use mdengine::genesis::Mem;
use mdengine::renderer::{Image, Palette, Renderer, PAD};
use mdengine::vdp::Vdp;
use widescreen::{Asked, Picture as Shown, Spot};

/// What a dot shows: one of the 32X's colours, or from here on one of the console's.
const CONSOLE: u16 = 0x8000;
const KEYS: usize = 0x8000 + 256;
const COLOURS: usize = 256;

pub struct Picture {
    console: Renderer,
    /// For each dot of the console's picture, whether a plane or a sprite covers the backdrop there.
    covered: Vec<bool>,
    dots: Vec<u8>,
    rows: Vec<u8>,
    colours: Colours,
}

/// The palettes of a frame. The last one is being filled.
struct Colours {
    palettes: Vec<Palette>,
    used: usize,
    /// Which of the console's palettes the last one takes colours from.
    console: u8,
    /// Where a key is in the last palette: its number there, and above that `round` as it was then.
    places: Vec<u32>,
    round: u32,
}

/// 5 bits a channel to 8.
fn colour(v: u16) -> u32 {
    let full = |shift: u16| ((v >> shift & 31) as u32 * 255 + 15) / 31;
    0xff00_0000 | full(10) << 16 | full(5) << 8 | full(0)
}

impl Colours {
    fn new() -> Colours {
        Colours { palettes: Vec::new(), used: 0, console: 0, places: vec![0; KEYS], round: 0 }
    }

    fn begin_palette(&mut self, console: u8) {
        self.palettes.push([0xff00_0000; COLOURS]);
        (self.used, self.console) = (0, console);
        self.round = self.round.wrapping_add(COLOURS as u32);
        if self.round == 0 {
            self.places.fill(0);
            self.round = COLOURS as u32;
        }
    }

    /// Draws a row; `theirs` is the console's palette for it. False when the palette became full.
    fn try_row(&mut self, keys: &[u16], theirs: &Palette, out: &mut [u8]) -> bool {
        let Some(palette) = self.palettes.last_mut() else { return false };
        for (&key, dot) in keys.iter().zip(out) {
            let place = &mut self.places[key as usize];
            if *place & !0xff != self.round {
                if self.used == COLOURS {
                    return false;
                }
                *place = self.round | self.used as u32;
                palette[self.used] = if key < CONSOLE { colour(key) } else { theirs[(key - CONSOLE) as usize] };
                self.used += 1;
            }
            *dot = *place as u8;
        }
        true
    }

    fn row(&mut self, keys: &[u16], console: u8, theirs: &Palette, out: &mut [u8]) -> u8 {
        let fits = self.console == console && self.try_row(keys, theirs, out);
        if !fits {
            self.begin_palette(console);
            if !self.try_row(keys, theirs, out) {
                self.squeeze(keys, theirs, out);
            }
        }
        (self.palettes.len() - 1) as u8
    }

    /// shortcut: a row of 320 dots with more than 256 different colours shows the nearest of the first 256 for the rest. Give
    /// `Image` dots of 16 bits when a cartridge is found where that can be seen.
    #[cold]
    fn squeeze(&mut self, keys: &[u16], theirs: &Palette, out: &mut [u8]) {
        let Some(palette) = self.palettes.last() else { return };
        for (&key, dot) in keys.iter().zip(out) {
            let place = self.places[key as usize];
            *dot = if place & !0xff == self.round {
                place as u8
            } else {
                let wanted = if key < CONSOLE { colour(key) } else { theirs[(key - CONSOLE) as usize] };
                let far = |c: &u32| c.to_le_bytes().iter().zip(wanted.to_le_bytes()).map(|(a, b)| a.abs_diff(b) as u32).sum::<u32>();
                (0..COLOURS).min_by_key(|&n| far(&palette[n])).unwrap_or(0) as u8
            };
        }
    }
}

impl Default for Picture {
    fn default() -> Self {
        Picture { console: Renderer::new(), covered: Vec::new(), dots: Vec::new(), rows: Vec::new(), colours: Colours::new() }
    }
}

impl Picture {
    /// Notes where the console's planes and sprites are on line `y`, just drawn.
    fn note_covered(&mut self, vdp: &Vdp, y: usize) {
        let r = &self.console;
        let width = r.out_width as usize;
        let row = &mut self.covered[y * width..][..width];
        if vdp.reg[1] & 0x40 == 0 {
            row.fill(false);
            return;
        }
        let layers = r.plane_a[PAD..].iter().zip(&r.plane_b[PAD..]).zip(&r.sprites[PAD..]);
        for (covered, ((a, b), s)) in row.iter_mut().zip(layers) {
            *covered = (a | b | s) & 15 != 0;
        }
        if vdp.reg[0] & 0x20 != 0 {
            row[..8].fill(false);
        }
    }
}

impl Game for Picture {
    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        self.console.changed = false;
        self.console.render_line(vdp, mem, y);
        let (width, height) = (self.console.out_width as usize, self.console.out_height as usize);
        let y = y as usize;
        if y == 0 {
            self.covered.resize(width * height, false);
            self.dots.resize(width * height, 0);
            self.rows.resize(height, 0);
            self.colours.palettes.clear();
            self.colours.begin_palette(self.console.rows[0]);
        }
        // A line that is the same as in the last frame was not drawn again.
        if self.console.changed {
            self.note_covered(vdp, y);
        }
        let row = y * width..(y + 1) * width;
        let own = &self.console.dots[row.clone()];
        let mut line = [0; WIDTH];
        let mut keys = [0; WIDTH];
        let keys = &mut keys[..width];
        match mem.addon().and_then(|addon| addon.line(y, &mut line)) {
            None => keys.iter_mut().zip(own).for_each(|(key, dot)| *key = CONSOLE | *dot as u16),
            Some(front) => {
                if width < WIDTH {
                    // The console's narrower mode fills the same width of the screen.
                    line = std::array::from_fn(|x| line[(x * WIDTH / width).min(WIDTH - 1)]);
                }
                let dots = own.iter().zip(&self.covered[row.clone()]);
                for ((key, v), (dot, covered)) in keys.iter_mut().zip(line).zip(dots) {
                    let shows = !covered || (v & CONSOLE != 0) != front;
                    *key = if shows { v & 0x7fff } else { CONSOLE | *dot as u16 };
                }
            }
        }
        let console = self.console.rows[y];
        let theirs = &self.console.palettes[console as usize];
        self.rows[y] = self.colours.row(keys, console, theirs, &mut self.dots[row]);
    }

    fn image(&self) -> Image<'_> {
        let palettes = &self.colours.palettes;
        // Before the first line there is only the console's picture.
        if palettes.is_empty() {
            return self.console.image();
        }
        Image {
            width: self.console.out_width as usize,
            height: self.console.out_height as usize,
            dots: &self.dots,
            second: &[],
            rows: &self.rows,
            palettes,
            changed: true,
        }
    }
}

impl Shown for Picture {
    fn ask(&mut self, asked: Asked) {
        Shown::ask(&mut self.console, asked);
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        self.console.spot(x, y)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rows_share_a_palette_until_it_is_full() {
        let mut colours = Colours::new();
        colours.begin_palette(0);
        let mut theirs = [0; COLOURS];
        theirs[5] = 0xff12_3456;
        let mut draw = |keys: &[u16], console: u8| {
            let mut out = vec![0; keys.len()];
            let row = colours.row(keys, console, &theirs, &mut out);
            (row, out.iter().map(|&dot| colours.palettes[row as usize][dot as usize]).collect::<Vec<_>>())
        };
        // Red, blue, and the console's colour 5.
        assert_eq!(draw(&[0x001f, 0x7c00, CONSOLE | 5], 0), (0, vec![0xff00_00ff, 0xffff_0000, 0xff12_3456]));
        let many: Vec<u16> = (0..254).map(|n| 100 + n).collect();
        let wanted: Vec<u32> = many.iter().map(|&v| colour(v)).collect();
        assert_eq!(draw(&many, 0), (1, wanted.clone()), "the first palette has room for 253");
        assert_eq!(draw(&many[..9], 0), (1, wanted[..9].to_vec()));
        assert_eq!(draw(&[CONSOLE | 5], 1), (2, vec![0xff12_3456]), "the console's colours changed");
        // More than a palette holds: the last ones get their nearest.
        let (row, shown) = draw(&(0..300).collect::<Vec<u16>>(), 1);
        assert!(row == 3 && shown[..256].iter().zip(0..).all(|(c, v)| *c == colour(v)));
        assert!(shown[256..].iter().zip(256..).all(|(c, v)| (c & 0xff).abs_diff(colour(v) & 0xff) <= 9));
    }
}
