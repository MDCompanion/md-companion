// SPDX-License-Identifier: GPL-3.0-only
//! The black bar at the foot of the game's picture made large, with the game's own figures, capitals and pictures;
//! sentences are in our own small letters.

use super::Ask;
use crate::facts::{ART, COLOURS};
use mdpages::sheet::{width, Rect, Sheet};
use mdpages::ui::Pen;
use mdpages::ui::SMALL_HIGH;
use mdpages::Room;

/// One step off the white of the game's pictures, which keep it where the words take the look's colour.
pub const WHITE: u32 = 0xfffffe;
pub const CYAN: u32 = 0x8fe6ff;
pub const GOLD: u32 = 0xffd84a;
pub const GREEN: u32 = 0x6dff9a;
pub const RED: u32 = 0xff8f7d;
pub const STEEL: u32 = 0x5a6f9e;
const CELL: u32 = 0x0a1020;
/// The height of a button, in millimetres.
pub const BUTTON: f32 = 12.0;

/// The tiles of `Reader::art` where each kind of picture begins.
pub const LETTERS: i32 = 20;
pub const BALLS: i32 = 56;
pub const LIFE: i32 = 58;
pub const ICONS: i32 = 62;
const _: () = assert!(ART.len() == 10);

/// How many screen pixels a pixel of the letters takes, for words and for headings.
pub fn sizes(unit: f32) -> (i32, i32) {
    (((unit * 0.5).round() as i32).max(1), ((unit * 0.62).round() as i32).max(1))
}

pub struct Draw<'s, 'p, 'a> {
    pub s: Sheet<'s, 'p>,
    /// Screen pixels to a millimetre.
    pub unit: f32,
    art: &'a [u8],
    pub word: i32,
    pub head: i32,
    spots: usize,
    /// The page wears the game's look.
    game: bool,
}

impl<'s, 'p, 'a> Draw<'s, 'p, 'a> {
    pub fn new(pen: &'s mut Pen<'p>, room: Room, art: &'a [u8]) -> Self {
        let (word, head) = sizes(room.unit);
        let s = Sheet::inked(pen, [0, CELL, STEEL, WHITE], &[CYAN, GOLD, GREEN, RED], room.look);
        Draw { s, unit: room.unit, art, word, head, spots: 0, game: room.look.is_some() }
    }

    /// So many millimetres in screen pixels.
    pub fn mm(&self, times: f32) -> i32 {
        (self.unit * times).round() as i32
    }

    /// The height of a line of words.
    pub fn line(&self) -> i32 {
        SMALL_HIGH * self.word
    }

    /// Whether `wide` is too narrow for a table in these letters.
    pub fn slim(&self, wide: i32) -> bool {
        let longest = "Never runs out";
        wide * width(longest, 1) < 280 * self.s.width(longest, self.word)
    }

    /// Words from `x`, smaller where they would be wider than `wide`; `side` 1 ends them at `x`, 0.5 centres them on it.
    pub fn words(&mut self, text: &str, x: i32, y: i32, rgb: u32, wide: i32, side: f32) {
        let k = self.s.fitting(text, wide, self.word);
        self.s.text(text, x - (self.s.width(text, k) as f32 * side).round() as i32, y, k, rgb);
    }

    /// Words over as many lines as they need; gives the foot of the last.
    pub fn lines(&mut self, text: &str, x: i32, mut y: i32, rgb: u32, wide: i32) -> i32 {
        for line in self.s.lines(text, self.word, wide) {
            self.words(&line, x, y, rgb, wide, 0.0);
            y += (SMALL_HIGH + 3) * self.word;
        }
        y
    }

    /// The colour of a dot of a tile, 0 to 15.
    fn dot(&self, tile: i32, x: i32, y: i32) -> u8 {
        let two = self.art.get((tile * 32 + y * 4 + (x >> 1)) as usize).copied().unwrap_or(0);
        if x & 1 == 0 {
            two >> 4
        } else {
            two & 15
        }
    }

    /// Tiles as the chip lays them, down and then across, each dot `k` screen pixels. Colour 7 is the bar's own black.
    /// With `one`, only the white of the capitals, in that colour.
    pub fn tiles(&mut self, first: i32, [across, down]: [i32; 2], x: i32, y: i32, k: i32, one: Option<u32>) {
        for c in 0..across * 8 {
            for r in 0..down * 8 {
                let colour = self.dot(first + (c >> 3) * down + (r >> 3), c & 7, r & 7);
                if colour == 7 || colour == 0 || (one.is_some() && colour != 8) {
                    continue;
                }
                self.s.fill([x + c * k, y + r * k, k, k], one.unwrap_or(COLOURS[colour as usize] as u32));
            }
        }
    }

    /// The tile of a capital or a small figure, the first column its white dots use and how many they span.
    fn capital(&self, letter: char) -> Option<(i32, i32, i32)> {
        let n = match letter {
            '0'..='9' => 26 + letter as i32 - '0' as i32,
            'A'..='Z' => letter as i32 - 'A' as i32,
            _ => return None,
        };
        let used = |c: &i32| (0..8).any(|r| self.dot(LETTERS + n, *c, r) == 8);
        let left = (0..8).find(used).unwrap_or(8);
        let right = (0..8).rev().find(used).unwrap_or(0);
        Some((LETTERS + n, left, right - left + 1))
    }

    /// A heading in the game's own capitals.
    pub fn title(&mut self, text: &str, mut x: i32, y: i32, rgb: u32, wide: i32) {
        self.title_at(text, &mut x, y, rgb, wide, self.head);
    }

    /// The same with letters of this size; `x` moves past them.
    pub fn title_at(&mut self, text: &str, x: &mut i32, y: i32, rgb: u32, wide: i32, mut k: i32) {
        let parts: Vec<_> = text
            .to_uppercase()
            .chars()
            .map(|letter| {
                let own = self.capital(letter);
                let long = match own {
                    Some((_, _, long)) => long,
                    None if letter == ' ' => 3,
                    None => self.s.width(&letter.to_string(), 1),
                };
                (letter, own, long)
            })
            .collect();
        let all: i32 = parts.iter().map(|&(_, _, long)| long + 1).sum::<i32>() - 1;
        k = (wide / all.max(1)).min(k).max(1);
        for (letter, own, long) in parts {
            match own {
                Some((tile, left, _)) => self.tiles(tile, [1, 1], *x - left * k, y, k, Some(rgb)),
                None => self.s.text(&letter.to_string(), *x, y, k, rgb),
            }
            *x += (long + 1) * k;
        }
    }

    /// The width of a number in the bar's own figures.
    pub fn number_width(text: &str, k: i32) -> i32 {
        text.chars().map(|c| if c.is_ascii_digit() { 9 * k } else { 4 * k }).sum::<i32>() - k
    }

    /// A number in the bar's own figures; ":" and "," between them. Gives its width.
    pub fn number(&mut self, text: &str, mut x: i32, y: i32, k: i32) -> i32 {
        for letter in text.chars() {
            if let Some(n) = letter.to_digit(10) {
                self.tiles(n as i32 * 2, [1, 2], x, y, k, None);
                x += 9 * k;
            } else {
                for &r in if letter == ':' { &[4, 10][..] } else { &[13] } {
                    self.s.fill([x + k, y + r * k, 2 * k, 2 * k], 0xffffff);
                }
                x += 4 * k;
            }
        }
        Self::number_width(text, k)
    }

    /// The largest whole size at which a number fits.
    pub fn fits(text: &str, wide: i32, high: i32) -> i32 {
        let mut k = (high / 16).max(1);
        while k > 1 && Self::number_width(text, k) > wide {
            k -= 1;
        }
        k
    }

    pub fn cell(&mut self, at: Rect, rim: u32) {
        self.boxed(at, rim, CELL);
    }

    fn boxed(&mut self, at: Rect, rim: u32, back: u32) {
        let thick = self.mm(0.3).max(2);
        self.s.fill(at, back);
        self.s.frame(at, thick, rim);
    }

    pub fn bar(&mut self, [x, y, w, h]: Rect, part: f32, rgb: u32) {
        if self.game {
            self.s.frame([x, y, w, h], 2, STEEL);
        } else {
            self.s.fill([x, y, w, h], 0x26324e);
        }
        self.s.fill([x, y, (w as f32 * part.clamp(0.0, 1.0)).round() as i32, h], rgb);
    }

    /// A row of buttons, each a word or two and whether it is on. They are spots 0, 1 ... of the board.
    pub fn row(&mut self, [x, y, w, h]: Rect, all: &[(&str, bool)]) {
        let gap = self.unit * 1.2;
        let each = (w as f32 - gap * (all.len() - 1) as f32) / all.len() as f32;
        for (i, &(text, on)) in all.iter().enumerate() {
            let at = [x + (i as f32 * (each + gap)).round() as i32, y, each.round() as i32, h];
            let (off, back) = if self.game { (STEEL, CELL) } else { (CYAN, if on { 0x0e3a22 } else { 0x16294e }) };
            self.boxed(at, if on { GREEN } else { off }, back);
            let y = at[1] + (at[3] - self.line()) / 2;
            self.words(text, at[0] + at[2] / 2, y, if on { GREEN } else { WHITE }, at[2] - self.mm(2.0), 0.5);
            self.s.spot(self.spots, at);
            self.spots += 1;
        }
    }
}

/// A row of buttons on the board, in this order.
pub fn actions(all: &[Ask]) -> impl Iterator<Item = mdpages::Act<Ask>> + '_ {
    all.iter().map(|&ask| mdpages::Act::Do(ask))
}
