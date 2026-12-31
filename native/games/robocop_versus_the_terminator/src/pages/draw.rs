// SPDX-License-Identifier: GPL-3.0-only
//! The Weapons page, drawn pixel by pixel: health and lives; the two guns, or all eight side by side; the gun that lies
//! in the picture.

use crate::status::{Gun, Status, MARK};
use mdpages::sheet::{step, Rect, Sheet};
use mdpages::ui::{Colour, Look, Pen, SMALL_HIGH};

const BACK: u32 = 0x10131c;
const WHITE: u32 = 0xffffff;
const SOFT: u32 = 0xcfe0ff;
const BLUE: u32 = 0x9fd0ff;
const GOLD: u32 = 0xffd27a;
const GREEN: u32 = 0x6dff9a;
const RED: u32 = 0xff9a7a;
const BAR: u32 = 0x263a66;
/// The rims of the gun in hand and of the spare; the first also fills the health bar.
const IN_HAND: u32 = 0xf4b13e;
const SPARE: u32 = 0x4a6cb0;

/// Where words stand from their place: after it, centred on it, ending at it.
const AFTER: f32 = 0.0;
const CENTRED: f32 = 0.5;
const BEFORE: f32 = 1.0;

fn tenth(n: f64) -> String {
    if n >= 10.0 { n.round() } else { n }.to_string()
}

struct Page<'s, 'p, 'm> {
    s: Sheet<'s, 'p>,
    marks: &'m [Vec<Option<u32>>],
    /// A millimetre in screen pixels, and the letters' sizes: words, and names and figures.
    unit: f32,
    word: i32,
    head: i32,
    /// In the game's look: its background, its green and its white.
    game: Option<[u32; 3]>,
}

impl Page<'_, '_, '_> {
    fn mm(&self, times: f32) -> i32 {
        (self.unit * times).round() as i32
    }

    /// The colour that stands for one of the app's own in the game's look. Red keeps its meaning.
    fn ink(&self, rgb: u32) -> u32 {
        let Some([_, green, white]) = self.game else { return rgb };
        match rgb {
            WHITE | GOLD | IN_HAND => white,
            SOFT | BLUE | GREEN | SPARE => green,
            _ => rgb,
        }
    }

    /// Words at `x`, smaller where they would be wider than `wide`.
    fn words(&mut self, text: &str, x: i32, y: i32, k: i32, rgb: u32, wide: i32, side: f32) {
        let k = self.s.fitting(text, wide, k);
        let rgb = self.ink(rgb);
        self.s.text(text, x - (self.s.width(text, k) as f32 * side).round() as i32, y, k, rgb);
    }

    /// A gun's mark, its middle at a place.
    fn mark(&mut self, id: i32, x: i32, y: i32, size: i32) {
        let k = (size / MARK).max(1);
        let (left, top) = (x - k * MARK / 2, y - k * MARK / 2);
        let marks = self.marks;
        for (i, rgb) in (0..).zip(&marks[id as usize]) {
            if let Some(rgb) = rgb {
                self.s.fill([left + i % MARK * k, top + i / MARK * k, k, k], *rgb);
            }
        }
    }

    fn outlined(&mut self, at: Rect, back: u32, rim: u32) {
        let (back, rim) = (self.game.map_or(back, |g| g[0]), self.ink(rim));
        self.s.fill(at, back);
        self.s.frame(at, self.mm(0.35).max(2), rim);
    }

    fn card(&mut self, [x, y, w, h]: Rect, g: &Gun, tag: &str, in_hand: bool) {
        self.outlined([x, y, w, h], if in_hand { 0x33240a } else { 0x0d1730 }, if in_hand { IN_HAND } else { SPARE });
        let (word, head) = (self.word, self.head);
        let inner = self.mm(2.0);
        let size = (h * 42 / 100).min(self.mm(15.0));
        let low = SMALL_HIGH * (word + head) + self.mm(3.4);
        self.mark(g.id, x + inner + size / 2, y + (h - low) / 2, size);
        let left = x + inner + size + self.mm(1.5);
        let wide = x + w - inner - left;
        let top = y + (h - low - SMALL_HIGH * (word + head) - inner) / 2;
        // The game's letters are wider: the tag takes what it needs and the name the rest.
        let (name_wide, tag_wide) = match self.game {
            Some(_) => {
                let tag_wide = self.s.width(tag, word).min(wide * 2 / 3);
                (wide - tag_wide - inner, tag_wide)
            }
            None => (wide * 45 / 100, wide / 2),
        };
        self.words(g.name, left, top, head, WHITE, name_wide, AFTER);
        let tagged = top + SMALL_HIGH * (head - word) / 2;
        self.words(tag, x + w - inner, tagged, word, if in_hand { GOLD } else { BLUE }, tag_wide, BEFORE);
        self.words(g.does, left, top + SMALL_HIGH * head + inner, word, SOFT, wide, AFTER);
        let third = (w - 2 * inner) / 3;
        let hit = if g.balls > 1 { format!("{} each", g.hit) } else { g.hit.to_string() };
        let names = if self.game.is_some() { ["Shots/s", "Damage/s"] } else { ["Shots a second", "Damage a second"] };
        let figures = [("Hit", hit), (names[0], tenth(g.speed)), (names[1], tenth(g.damage))];
        let foot = y + h - low;
        for (i, (name, value)) in (0..).zip(figures) {
            let middle = x + inner + third * i + third / 2;
            let room = third - self.mm(1.0);
            self.words(name, middle, foot, word, SOFT, room, CENTRED);
            self.words(&value, middle, foot + SMALL_HIGH * word + self.mm(1.6), head, WHITE, room, CENTRED);
        }
    }

    fn list(&mut self, [x, y, w, h]: Rect, all: &[Gun], game: &Status) {
        let word = self.word;
        let row = h as f32 / (all.len() as f32 + 1.1);
        let header = if self.game.is_some() { w * 21 / 100 } else { w / 5 };
        let columns = [x + w * 56 / 100, x + w * 76 / 100, x + w - self.mm(1.0)];
        let down = |rows: f32| y + (row * rows) as i32;
        let place = |line: usize| down(line as f32 + 0.1) + ((row - (SMALL_HIGH * word) as f32) / 2.0) as i32;
        self.words(&format!("Holding {}", game.hand.name), x, y, word, GOLD, w * if self.game.is_some() { 47 } else { 42 } / 100, AFTER);
        for (i, name) in ["Hit", "Shots", "Damage"].into_iter().enumerate() {
            self.words(name, columns[i], y, word, BLUE, header, BEFORE);
            if i > 0 {
                self.words("a second", columns[i], y + (SMALL_HIGH + 2) * word, word, BLUE, header, BEFORE);
            }
        }
        for (i, g) in all.iter().enumerate() {
            let mine = match g.id {
                id if id == game.hand.id => GOLD,
                id if id == game.other.id => BLUE,
                _ => WHITE,
            };
            if mine != WHITE {
                self.outlined([x, down(i as f32 + 1.1), w, row as i32], 0x0d1730, mine);
            }
            self.mark(g.id, x + self.mm(4.5), down(i as f32 + 1.6), ((row * 0.8) as i32).min(self.mm(7.0)));
            self.words(g.name, x + self.mm(9.0), place(i + 1), word, mine, w * 36 / 100, AFTER);
            let hit = if g.balls > 1 { format!("{} x {}", g.balls, g.hit) } else { g.hit.to_string() };
            for (column, value) in columns.into_iter().zip([hit, tenth(g.speed), tenth(g.damage)]) {
                self.words(&value, column, place(i + 1), word, mine, w * 18 / 100, BEFORE);
            }
        }
    }
}

/// Draws the page; its one button, spot 0, shows all the guns or goes back to the two.
pub fn weapons(pen: &mut Pen, unit: f32, look: Option<&Look>, game: &Status, all: Option<&[Gun]>, marks: &[Vec<Option<u32>>]) {
    let letters = |times: f32| ((unit * times).round() as i32).max(1);
    let rgb = |[r, g, b, _]: Colour| u32::from_be_bytes([0, r, g, b]);
    let dress = look.map(|look| {
        let white = look.accents.iter().find(|a| a.0 == "title").map_or(look.text, |a| a.1);
        [rgb(look.back), rgb(look.text), rgb(white)]
    });
    let back = dress.map_or(BACK, |d| d[0]);
    let mut p = Page { s: Sheet::dressed(pen, back, look), marks, unit, word: letters(0.5), head: letters(0.8), game: dress };
    let (word, head) = (p.word, p.head);
    let pad = p.mm(1.5);
    let (w, h) = (p.s.w - 2 * pad, p.s.h - 2 * pad);
    // Health and lives.
    let line = SMALL_HIGH * head;
    let small = pad + SMALL_HIGH * (head - word) / 2;
    let low = game.health * 4 <= game.full;
    let lives = format!("Lives {}", game.lives);
    let count = format!("{} of {}", game.health, game.full);
    p.words("Health", pad, small, word, WHITE, w, AFTER);
    let from = pad + p.s.width("Health", word) + p.mm(1.5);
    let lives_at = pad + w - p.s.width(&lives, word);
    let count_at = lives_at - p.mm(3.0) - p.s.width(&count, word);
    p.words(&count, count_at, small, word, if low { RED } else { WHITE }, w, AFTER);
    p.words(&lives, lives_at, small, word, GOLD, w, AFTER);
    let bar = count_at - p.mm(1.5) - from;
    p.s.fill([from, pad, bar, line], BAR);
    if let Some([back, green, _]) = p.game {
        p.s.fill([from, pad, bar, line], back);
        p.s.frame([from, pad, bar, line], 2, green);
    }
    p.s.fill([from, pad, bar * game.health / game.full, line], if low { 0xff5a3c } else { p.ink(IN_HAND) });
    // The foot: what is worth knowing, and the button.
    let text = if all.is_some() { "Your two guns" } else { "All eight guns" };
    let wide = (p.s.width(text, word) + p.mm(4.0)).min(w / 2);
    let tip = w - wide - p.mm(2.0);
    let tips = if game.switch_choice {
        [(format!("This pickup replaces {}.", game.other.name), WHITE), (format!("After a switch it replaces {}.", game.hand.name), SOFT)]
    } else {
        let hint = if game.near.is_some() { "A pickup replaces your spare." } else { "Each new press of fire shoots at once." };
        [("A lost life takes the gun in hand.".to_string(), SOFT), (hint.to_string(), SOFT)]
    };
    // In the game's wider letters a tip takes as many lines as it needs, and the foot grows with them.
    let tips: Vec<(String, u32)> = if p.game.is_some() {
        tips.iter().flat_map(|(words, rgb)| p.s.lines(words, word, tip).into_iter().map(move |line| (line, *rgb))).collect()
    } else {
        tips.into()
    };
    let grown = if p.game.is_some() { tips.len() as i32 * step(word) + p.mm(2.4) } else { 0 };
    let foot = p.mm(12.5).max(grown);
    let button = [pad + w - wide, pad + h - foot, wide, foot];
    let (back, rim) = if all.is_some() { (0x5a3f0c, GOLD) } else { (0x1d3f7a, BLUE) };
    p.outlined(button, back, rim);
    p.words(text, button[0] + wide / 2, button[1] + (foot - SMALL_HIGH * word) / 2, word, WHITE, wide - p.mm(2.0), CENTRED);
    p.s.spot(0, button);
    let first = button[1] + p.mm(1.2);
    let second = button[1] + foot - p.mm(1.2) - SMALL_HIGH * word;
    for (i, (words, rgb)) in (0..).zip(&tips) {
        let at = match p.game {
            Some(_) => first + i * step(word),
            None if i == 0 => first,
            None => second,
        };
        p.words(words, pad, at, word, *rgb, tip, AFTER);
    }
    // The gun in the picture, against the one it would replace.
    let mut end = button[1] - pad;
    if let Some(near) = &game.near {
        let other = &game.other;
        let high = p.mm(if p.game.is_some() { 11.0 } else { 9.0 });
        let top = end - high;
        let colour = match () {
            _ if near.damage > other.damage => GREEN,
            _ if near.damage < other.damage => RED,
            _ => WHITE,
        };
        p.outlined([pad, top, w, high], 0x0c2a18, colour);
        p.mark(near.id, pad + p.mm(5.5), top + high / 2, p.mm(7.5));
        let y = top + (high - SMALL_HIGH * word) / 2;
        let swap = format!("{} -> {}", other.name, near.name);
        let damage = format!("Damage/s {} -> {}", tenth(other.damage), tenth(near.damage));
        let left = pad + p.mm(10.5);
        if p.game.is_some() {
            // One above the other: side by side the game's letters would be too small.
            let room = w - p.mm(12.5);
            p.words(&swap, left, top + p.mm(1.2), word, WHITE, room, AFTER);
            p.words(&damage, left, top + high - p.mm(1.2) - SMALL_HIGH * word, word, colour, room, AFTER);
        } else {
            p.words(&swap, left, y, word, WHITE, w * 42 / 100, AFTER);
            p.words(&damage, pad + w - p.mm(2.0), y, word, colour, w * 2 / 5, BEFORE);
        }
        end = top - pad;
    }
    let y = pad + line + pad;
    let room = [pad, y, w, end - y];
    match all {
        Some(all) => p.list(room, all, game),
        None => {
            let each = (room[3] - pad) / 2;
            p.card([pad, y, w, each], &game.hand, "In hand", true);
            let tag = if game.switch_choice { "Spare" } else { "A new gun replaces it" };
            p.card([pad, y + each + pad, w, each], &game.other, tag, false);
        }
    }
}
