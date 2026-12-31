// SPDX-License-Identifier: GPL-3.0-only
//! Pages drawn in plain pixels: boxes, frames and text in the small built-in font, all on whole screen pixels. `k` is the
//! scale of the font: screen pixels to one of its pixels.

use mdui::{contrast, small_width, Colour, Look, Pen, PictureId, SMALL_HIGH};

/// Left, top, width and height.
pub type Rect = [i32; 4];

pub struct Sheet<'s, 'p> {
    pen: &'s mut Pen<'p>,
    pub w: i32,
    pub h: i32,
    game: Option<GameLetters>,
    /// Colours the page asks for, each with the one it gets instead.
    inks: Vec<(u32, u32)>,
}

/// The game's own letters, which a sheet made with `dressed` writes in.
struct GameLetters {
    /// Width of each ASCII character with the space after it, in the game's pixels.
    wide: [f32; 128],
    em: f32,
    /// Extra tracking after the last letter, absent in fonts with their own advances.
    trailing: f32,
    /// Height of the capitals, and how far their foot is below the baseline.
    high: i32,
    foot: i32,
    /// Words may run off the sheet, as what they name does.
    off: bool,
}

impl GameLetters {
    fn new(pen: &mut Pen, look: &Look) -> Option<GameLetters> {
        let (rows, baseline) = if look.wide.is_empty() {
            let (_, rows) = look.letters.iter().find(|l| l.0 == 'H')?;
            (rows.map(u16::from), if look.tall { 8 } else { 7 })
        } else {
            let (_, rows, _) = look.wide.iter().find(|l| l.0 == 'H')?;
            (*rows, 16)
        };
        let top = rows.iter().position(|&row| row != 0)? as i32;
        let end = rows.iter().rposition(|&row| row != 0)? as i32 + 1;
        let em = look.em();
        let wide = std::array::from_fn(|c| pen.width_of(char::from(c as u8).encode_utf8(&mut [0; 4]), em));
        let trailing = if look.wide.is_empty() { 1.0 } else { 0.0 };
        Some(GameLetters { wide, em, trailing, high: end - top, foot: end - baseline, off: false })
    }

    /// Screen pixels to one of the game's, where the capitals are as high as the small font's at the scale `k`.
    fn dot(&self, k: i32) -> i32 {
        part(k, SMALL_HIGH as f32 / self.high as f32).max(1)
    }

    fn width(&self, words: &str, k: i32) -> i32 {
        let one = |c: char| self.wide.get(c as usize).copied().unwrap_or(self.em);
        ((words.chars().map(one).sum::<f32>() - self.trailing).max(0.0) * self.dot(k) as f32).ceil() as i32
    }
}

/// 0xRRGGBB.
fn solid(rgb: u32) -> Colour {
    [(rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8, 255]
}

/// What a look has for a page's own ground, plate, line and words. Of the colours it means something by, those that
/// would not read on the new ground become the words' colour. Colours not named stay.
fn inks(look: &Look, [back, plate, line, words]: [u32; 4], meant: &[u32]) -> Vec<(u32, u32)> {
    let rgb = |c: Colour| u32::from_be_bytes([0, c[0], c[1], c[2]]);
    let reads = |c: Colour, on: Colour| contrast(c, on) >= 4.5;
    let (ground, text) = (look.back, look.text);
    // A step from the ground towards another colour, in sixteenths.
    let towards = |to: Colour, n: u16| -> Colour {
        std::array::from_fn(|i| ((u16::from(ground[i]) * (16 - n) + u16::from(to[i]) * n) / 16) as u8)
    };
    let (kept, lost): (Vec<u32>, Vec<u32>) = meant.iter().partition(|&&c| reads(solid(c), ground));
    // The look's colours on which the words read and that stand off the ground.
    let stands = |c: &Colour| c[3] > 0 && reads(text, *c) && contrast(*c, ground) >= 1.3;
    let own = || look.palette.iter().copied().filter(stands);
    let off = |a: &Colour, b: &Colour| contrast(*a, ground).total_cmp(&contrast(*b, ground));
    // The plate is the quietest of them on which the kept colours read too, or a grey.
    let holds = |band: &Colour| reads(text, *band) && kept.iter().all(|&c| reads(solid(c), *band));
    let greys = [towards(text, 3), towards(text, 2)];
    let band = own().filter(holds).min_by(off).or_else(|| greys.into_iter().find(holds)).unwrap_or(ground);
    // The line is also filled behind words, in buttons: the strongest of them, or the strongest grey they still read on.
    let grey = || (1..=8).rev().map(|n| towards(text, n)).find(|&c| reads(text, c));
    let edge = own().max_by(off).or_else(grey).unwrap_or(ground);
    let mut out = vec![(back, rgb(ground)), (plate, rgb(band)), (line, rgb(edge)), (words, rgb(text))];
    out.extend(lost.into_iter().map(|c| (c, rgb(text))));
    out
}

/// The `k` for text about 4 layout units high; a unit is `unit` pixels.
pub fn letters(unit: f32) -> i32 {
    ((unit * 0.52).round() as i32).max(1)
}

/// The height of a line of text.
pub fn step(k: i32) -> i32 {
    SMALL_HIGH * k + part(k, 2.5)
}

/// `k` times this, rounded.
pub fn part(k: i32, times: f32) -> i32 {
    (k as f32 * times).round() as i32
}

pub fn width(words: &str, k: i32) -> i32 {
    small_width(words) * k
}

/// The largest scale, up to `most`, at which the words fit into `wide`.
pub fn fitting(words: &str, wide: i32, most: i32) -> i32 {
    (wide / small_width(words).max(1)).min(most).max(1)
}

pub fn lines(words: &str, k: i32, wide: i32) -> Vec<String> {
    wrapped(words, |line| width(line, k) <= wide)
}

fn wrapped(words: &str, fits: impl Fn(&str) -> bool) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for word in words.split(' ') {
        let longer = out.last().map(|last| format!("{last} {word}")).filter(|line| fits(line));
        match longer {
            Some(line) => *out.last_mut().expect("there was a last one") = line,
            None => out.push(word.to_string()),
        }
    }
    out
}

impl<'s, 'p> Sheet<'s, 'p> {
    /// A drawing on top of what the pen has drawn already.
    pub fn over(pen: &'s mut Pen<'p>) -> Sheet<'s, 'p> {
        let (w, h) = (pen.width as i32, pen.height as i32);
        Sheet { pen, w, h, game: None, inks: Vec::new() }
    }

    /// A drawing over the pen's whole box, on a background of one colour.
    pub fn new(pen: &'s mut Pen<'p>, back: u32) -> Sheet<'s, 'p> {
        let (w, h) = (pen.width as i32, pen.height as i32);
        let mut sheet = Sheet { pen, w, h, game: None, inks: Vec::new() };
        sheet.fill([0, 0, w, h], back);
        sheet
    }

    /// The same in the letters of the look the page wears, if it wears one. They are wider than the small font: the
    /// drawing then has to measure with `width`, `fitting` and `lines` of the sheet itself.
    pub fn dressed(pen: &'s mut Pen<'p>, back: u32, look: Option<&Look>) -> Sheet<'s, 'p> {
        let game = look.and_then(|look| GameLetters::new(pen, look));
        Sheet { game, ..Sheet::new(pen, back) }
    }

    /// Dressed, and in the look's colours too: `own` are the page's ground, plate, line and words, `meant` the colours it
    /// means something by. Without a look it is drawn as `new` draws.
    pub fn inked(pen: &'s mut Pen<'p>, own: [u32; 4], meant: &[u32], look: Option<&Look>) -> Sheet<'s, 'p> {
        let inks = look.map_or_else(Vec::new, |look| inks(look, own, meant));
        let game = look.and_then(|look| GameLetters::new(pen, look));
        let (w, h) = (pen.width as i32, pen.height as i32);
        let mut sheet = Sheet { pen, w, h, game, inks };
        sheet.fill([0, 0, w, h], own[0]);
        sheet
    }

    fn ink(&self, rgb: u32) -> u32 {
        self.inks.iter().find(|pair| pair.0 == rgb).map_or(rgb, |pair| pair.1)
    }

    /// The same on top of what the pen has drawn already, for the names on a map: they run off its edge with their places.
    pub fn dressed_over(pen: &'s mut Pen<'p>, look: Option<&Look>) -> Sheet<'s, 'p> {
        let game = look.and_then(|look| GameLetters::new(pen, look)).map(|game| GameLetters { off: true, ..game });
        Sheet { game, ..Sheet::over(pen) }
    }

    /// As the functions of these names, in the letters of this sheet.
    pub fn width(&self, words: &str, k: i32) -> i32 {
        self.game.as_ref().map_or_else(|| width(words, k), |game| game.width(words, k))
    }

    pub fn fitting(&self, words: &str, wide: i32, most: i32) -> i32 {
        if self.game.is_none() {
            return fitting(words, wide, most);
        }
        (1..=most).rev().find(|&k| self.width(words, k) <= wide).unwrap_or(1)
    }

    pub fn lines(&self, words: &str, k: i32, wide: i32) -> Vec<String> {
        wrapped(words, |line| self.width(line, k) <= wide)
    }

    pub fn fill(&mut self, at: Rect, rgb: u32) {
        let [x, y, w, h] = at.map(|side| side as f32);
        if w > 0.0 && h > 0.0 {
            let colour = solid(self.ink(rgb));
            self.pen.fill(x, y, w, h, colour);
        }
    }

    /// A picture made on the shelf, stretched to a box.
    pub fn picture(&mut self, picture: PictureId, at: Rect) {
        let [x, y, w, h] = at.map(|side| side as f32);
        self.pen.picture(picture, x, y, w, h);
    }

    /// A line round the inside of a box.
    pub fn frame(&mut self, [x, y, w, h]: Rect, thick: i32, rgb: u32) {
        for side in [[x, y, w, thick], [x, y + h - thick, w, thick], [x, y, thick, h], [x + w - thick, y, thick, h]] {
            self.fill(side, rgb);
        }
    }

    pub fn text(&mut self, words: &str, x: i32, y: i32, k: i32, rgb: u32) {
        let colour = solid(self.ink(rgb));
        let Some(game) = &self.game else {
            return self.pen.small(words, x as f32, y as f32, k as f32, colour);
        };
        // The wider letters never run off the sheet.
        let dot = game.dot(if game.off { k } else { self.fitting(words, self.w - x, k) });
        let foot = y + ((SMALL_HIGH * k + game.high * dot) >> 1);
        let (top, em) = ((foot - game.foot * dot) as f32, game.em * dot as f32);
        self.pen.text(words, x as f32, top, em, colour);
    }

    pub fn centred(&mut self, words: &str, [x, _, w, _]: Rect, y: i32, k: i32, rgb: u32) {
        // The scale of the small font is the caller's care.
        let fits = if self.game.is_some() { self.fitting(words, w, k) } else { k };
        self.text(words, x + ((w - self.width(words, fits)) >> 1), y + (((k - fits) * SMALL_HIGH) >> 1), fits, rgb);
    }

    /// One line, at a smaller scale where it would not fit into `wide`.
    pub fn say(&mut self, words: &str, x: i32, y: i32, wide: i32, k: i32, rgb: u32) {
        self.text(words, x, y, self.fitting(words, wide, k), rgb);
    }

    /// Writes on as many lines as it takes, and gives the height at which the next one goes.
    pub fn write(&mut self, words: &str, x: i32, mut y: i32, wide: i32, k: i32, rgb: u32) -> i32 {
        for line in self.lines(words, k, wide) {
            self.text(&line, x, y, k, rgb);
            y += step(k);
        }
        y
    }

    /// Where the action of this number is pressed, on a `Page::board`.
    pub fn spot(&mut self, number: usize, at: Rect) {
        self.pen.spot(number, at.map(|side| side as f32));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdui::{Screen, Ui};
    use std::cell::Cell;

    #[test]
    fn a_dressed_sheet_measures_and_draws_the_games_letters() {
        let letters = vec![('H', std::array::from_fn(|row| if row < 7 { 0xfe } else { 0 }))];
        let look = Look { text: [255; 4], back: [0, 0, 0, 255], palette: [[0; 4]; 16], frame: vec![0; 24 * 24], accents: Vec::new(), letters, wide: Vec::new(), tall: false, slant: [0; 8] };
        let screen = Screen { width: 100.0, height: 50.0, unit: 1.0, ratio: 1.0 };
        // Five pixels wide in the small font, seven in the game's.
        for (worn, measured, drawn) in [(None, (22, 2, 2), 10.0), (Some(&look), (30, 1, 2), 14.0)] {
            let seen = Cell::new((0, 0, 0));
            let mut ui: Ui<()> = Ui::new(screen, Some(look.clone()), &[".board { width: 100px; height: 50px; }"], (1.0, 1.0, "")).unwrap();
            ui.show(|p| {
                p.el("div", &["look"], |p| {
                    p.board(&["board"], [], |pen| {
                        let mut s = Sheet::dressed(pen, 0, worn);
                        seen.set((s.width("HH", 2), s.fitting("HH", 25, 3), s.lines("HH HH", 1, 20).len()));
                        s.text("H", 3, 4, 2, 0xff0000);
                    });
                });
            });
            assert_eq!(seen.get(), measured);
            let red: Vec<_> = ui.list().shapes.iter().filter(|s| s.colour == [255, 0, 0, 255]).map(|s| [s.to[2], s.to[3]]).collect();
            assert_eq!(red, [[drawn, 14.0]]);
        }
    }

    #[test]
    fn a_look_gives_its_colours_and_keeps_those_that_still_read() {
        let mut palette = [[0; 4]; 16];
        palette[1] = [0, 0, 160, 255];
        let look = Look { text: [255; 4], back: [0, 0, 0, 255], palette, frame: Vec::new(), accents: Vec::new(), letters: Vec::new(), wide: Vec::new(), tall: false, slant: [0; 8] };
        // Ground, plate, line and words; then yellow reads on black and stays, dark grey does not.
        let got = inks(&look, [1, 2, 3, 4], &[0xffff00, 0x404040]);
        assert_eq!(got, [(1, 0), (2, 0x0000a0), (3, 0x0000a0), (4, 0xffffff), (0x404040, 0xffffff)]);
        // No colour of its own to stand on: greys.
        let bare = Look { palette: [[0; 4]; 16], ..look };
        assert_eq!(inks(&bare, [1, 2, 3, 4], &[])[1..3], [(2, 0x2f2f2f), (3, 0x6f6f6f)]);
    }
}
