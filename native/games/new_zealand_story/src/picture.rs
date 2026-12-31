// SPDX-License-Identifier: GPL-3.0-only
//! What the Map page draws beside and over the maze's picture: the clock, the air, lives and letters, and the marks. Plain
//! boxes of pixels in our own letters, or in the title's once the page has them.

use crate::level::ROUNDS;
use crate::status::{Point, Status, Warp, LETTERS};
use mdpages::map::At;
use mdpages::sheet::{self, Rect, Sheet};
use mdpages::ui::{contrast, Colour, Look, Pen};

const BACK: u32 = 0x10131c;
const INK: u32 = 0x0a0a0a;
const WHITE: u32 = 0xffffff;
const SOFT: u32 = 0xdfe8ff;
const GOLD: u32 = 0xffd84a;
const LATE: u32 = 0xff6a55;
const WATER: u32 = 0x6cc8ff;
const YOU: u32 = 0xf02c20;
const KIWI: u32 = 0x1f9a3c;
const WARP: u32 = 0x9a3cf0;
const HOLLOW: u32 = 0x7f8aa0;
/// The six letters as the game paints them.
const LETTER_COLOURS: [u32; 6] = [0xe81878, 0x2e6a10, 0xc81414, 0xd86a00, 0x5a6474, 0x20242c];
/// The chaser is near: from here the clock is red.
const NEAR: i32 = 30;
/// Rows of one of the small letters.
const HIGH: i32 = 7;

/// Something that takes boxes of pixels and small letters.
trait Paint {
    fn square(&mut self, at: Rect, rgb: u32);
    fn letters(&mut self, words: &str, x: i32, y: i32, k: i32, rgb: u32);
    fn measure(&self, words: &str, k: i32) -> i32;
}

impl Paint for Sheet<'_, '_> {
    fn square(&mut self, at: Rect, rgb: u32) {
        self.fill(at, rgb);
    }

    fn letters(&mut self, words: &str, x: i32, y: i32, k: i32, rgb: u32) {
        self.text(words, x, y, k, rgb);
    }

    fn measure(&self, words: &str, k: i32) -> i32 {
        self.width(words, k)
    }
}

fn colour(rgb: u32) -> [u8; 4] {
    [(rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8, 255]
}

impl Paint for Pen<'_> {
    fn square(&mut self, at: Rect, rgb: u32) {
        let [x, y, w, h] = at.map(|side| side as f32);
        self.fill(x, y, w, h, colour(rgb));
    }

    fn letters(&mut self, words: &str, x: i32, y: i32, k: i32, rgb: u32) {
        self.small(words, x as f32, y as f32, k as f32, colour(rgb));
    }

    fn measure(&self, words: &str, k: i32) -> i32 {
        sheet::width(words, k)
    }
}

fn round(value: f32) -> i32 {
    (value + 0.5).floor() as i32
}

fn disc(p: &mut impl Paint, x: i32, y: i32, r: i32, rgb: u32) {
    for row in -r..=r {
        let half = round(((r * r - row * row) as f32).sqrt());
        p.square([x - half, y + row, half * 2 + 1, 1], rgb);
    }
}

/// The white and dark rings round a disc are each this wide.
fn rim(r: i32) -> i32 {
    round(r as f32 * 0.16).max(1)
}

/// A title letter placed on a disc: the disc's radius, the pixels to one of its dots and the middle of its ink in dots.
/// The letter is as high as the app's at the scale `k`, or no less than three quarters of that, with a dot of room to the
/// disc's edge. The disc grows from `r` for it, to `most` at the largest; None where that is not enough.
fn fit(rows: &[u8], k: i32, r: i32, most: i32) -> Option<(i32, i32, [f32; 2])> {
    let lit = || {
        rows.iter().enumerate().flat_map(|(y, &bits)| {
            (0u32..8).filter(move |x| bits & (0x80u8 >> x) != 0).map(move |x| [x as f32, y as f32])
        })
    };
    let [left, top] = lit().reduce(|a, b| [a[0].min(b[0]), a[1].min(b[1])])?;
    let [right, foot] = lit().reduce(|a, b| [a[0].max(b[0]), a[1].max(b[1])])?;
    let mid = [(left + right + 1.0) / 2.0, (top + foot + 1.0) / 2.0];
    // From the middle to the farthest corner of a lit dot.
    let corner = |[x, y]: [f32; 2]| ((x + 0.5 - mid[0]).abs() + 0.5).hypot((y + 0.5 - mid[1]).abs() + 0.5);
    let far = lit().map(corner).fold(0.0, f32::max);
    let high = (foot - top) as i32 + 1;
    let want = round((HIGH * k) as f32 / high as f32).max(1);
    let dots = (1..=want).rev().take_while(|d| 4 * d * high >= 3 * HIGH * k);
    dots.map(|d| (r.max((d as f32 * (far + 1.0)).ceil() as i32), d, mid)).find(|&(wide, ..)| wide <= r.max(most))
}

/// The title's white, or its ground's colour, whichever reads on the disc.
fn ink(text: Colour, back: Colour, disc: Colour) -> Option<Colour> {
    [text, back].into_iter().find(|&c| contrast(c, disc) >= 4.5)
}

/// How far a disc may grow: half the free room to the nearest other mark, each given by its middle and outer radius.
fn most(at: [f32; 2], r: i32, others: &[([f32; 2], i32)]) -> i32 {
    let gap = others
        .iter()
        .map(|&(o, wide)| ((o[0] - at[0]).hypot(o[1] - at[1]), wide))
        .filter(|&(apart, _)| apart >= 1.0)
        .map(|(apart, wide)| apart - (r + 2 * rim(r) + wide) as f32)
        .fold(f32::MAX, f32::min);
    // The rings grow with the disc.
    r.saturating_add((gap.max(0.0) / 2.0 / 1.32) as i32)
}

/// A disc with a letter on it, or none, in a white rim. `r` in pixels.
fn mark(p: &mut impl Paint, [x, y]: [f32; 2], r: f32, rgb: u32, letter: &str) {
    let (x, y, r) = (round(x), round(y), round(r));
    let k = round(r as f32 * 1.3 / HIGH as f32).max(1);
    rings(p, x, y, r, rgb);
    if !letter.is_empty() {
        p.letters(letter, x - p.measure(letter, k) / 2, y - 7 * k / 2, k, WHITE);
    }
}

fn rings(p: &mut impl Paint, x: i32, y: i32, r: i32, rgb: u32) {
    let rim = rim(r);
    disc(p, x, y, r + rim * 2, INK);
    disc(p, x, y, r + rim, WHITE);
    disc(p, x, y, r, rgb);
}

/// The same on the maze, in the title's letter where the page has it and it can be read there. Returns the disc's radius.
fn map_mark(
    p: &mut Pen,
    at: [f32; 2],
    r: f32,
    rgb: u32,
    letter: &str,
    look: Option<&Look>,
    others: &[([f32; 2], i32)],
) -> i32 {
    let r = round(r);
    let title = look.and_then(|look| {
        let c = letter.chars().next()?;
        let (_, rows) = look.letters.iter().find(|l| l.0 == c)?;
        let ink = ink(look.text, look.back, colour(rgb))?;
        let k = round(r as f32 * 1.3 / HIGH as f32).max(1);
        Some((rows, ink, fit(rows, k, r, most(at, r, others))?))
    });
    let Some((rows, ink, (r, d, mid))) = title else {
        mark(p, at, r as f32, rgb, letter);
        return r;
    };
    let (x, y) = (round(at[0]), round(at[1]));
    rings(p, x, y, r, rgb);
    // The middle of the disc is the middle of its middle pixel.
    let [left, top] = [(x, mid[0]), (y, mid[1])].map(|(c, m)| round(c as f32 + 0.5 - m * d as f32));
    for (row, &bits) in rows.iter().enumerate() {
        for col in (0..8).filter(|col| bits & (0x80u8 >> col) != 0) {
            let [x, y, side] = [left + col * d, top + row as i32 * d, d].map(|v| v as f32);
            p.fill(x, y, side, side, ink);
        }
    }
    r
}

/// Smaller and square so an enemy is distinct from the player even without colour.
fn enemy(p: &mut impl Paint, [x, y]: [f32; 2], unit: f32) {
    let (x, y) = (round(x), round(y));
    let half = round(0.8 * unit).max(1);
    let rim = round(0.35 * unit).max(1);
    for (r, colour) in [(half + rim, INK), (half, GOLD)] {
        p.square([x - r, y - r, 2 * r + 1, 2 * r + 1], colour);
    }
}

/// Everything over the maze's picture. `unit` is the page's layout unit in pixels.
/// With the game's letters, `look`, the letters on the discs are the title's.
pub fn marks(p: &mut Pen, to: &At, game: &Status, enemies: &[Point], secrets: bool, look: Option<&Look>, unit: f32) {
    let place = |x: i32, y: i32| to.to([x as f32, y as f32]);
    let you = to.to(to.target.unwrap_or([game.you.x as f32, game.you.y as f32]));
    // Every mark's middle and outer radius, so that none grows over another.
    let wide = |r: f32| round(r * unit) + 2 * rim(round(r * unit));
    let mut all = vec![(you, wide(1.5))];
    all.extend(game.kiwi.map(|kiwi| (place(kiwi.x, kiwi.y), wide(1.9))));
    all.extend(game.shown_warp(secrets).map(|warp| (place(warp.x, warp.y), wide(1.9))));
    if secrets {
        let size = |slot| if game.held.get(slot) == Some(&true) { 1.25 } else { 1.7 };
        all.extend(game.letters.iter().map(|l| (place(l.x, l.y), wide(size(l.slot)))));
    }
    // Keep the player, goal and any requested secrets legible when marks overlap.
    for foe in enemies {
        enemy(p, place(foe.x, foe.y), unit);
    }
    if secrets {
        // Draw duplicates first so a letter still needed for the extra life gets priority.
        for held in [true, false] {
            for letter in &game.letters {
                if game.held.get(letter.slot) != Some(&held) {
                    continue;
                }
                let at = place(letter.x, letter.y);
                if held {
                    let r = map_mark(p, at, 1.25 * unit, BACK, letter.letter, look, &all);
                    // A small tick on the rim keeps the letter legible.
                    let [x, y] = at.map(|v| v + 1.35 * unit * r as f32 / round(1.25 * unit).max(1) as f32);
                    let joint = [x - 0.15 * unit, y + 0.4 * unit];
                    p.circle(x, y, unit, 0.0, colour(INK));
                    p.line([x - 0.6 * unit, y], joint, 0.35 * unit, colour(WHITE));
                    p.line(joint, [x + 0.6 * unit, y - 0.45 * unit], 0.35 * unit, colour(WHITE));
                } else {
                    map_mark(p, at, 1.7 * unit, LETTER_COLOURS[letter.slot], letter.letter, look, &all);
                }
            }
        }
    }
    if let Some(warp) = game.shown_warp(secrets) {
        let from = place(warp.x, warp.y);
        if warp.to == game.round {
            // Dots from the hidden way to where it comes out.
            let out = place(warp.out.x, warp.out.y);
            let apart = [out[0] - from[0], out[1] - from[1]];
            let n = round(apart[0].hypot(apart[1]) / (2.2 * unit)).max(1);
            for i in 1..n {
                let [x, y] = [0, 1].map(|side| round(from[side] + apart[side] * i as f32 / n as f32));
                disc(p, x, y, round(0.6 * unit), INK);
                disc(p, x, y, round(0.42 * unit), WHITE);
            }
            mark(p, out, 1.2 * unit, WARP, "");
        }
        map_mark(p, from, 1.9 * unit, WARP, "W", look, &all);
    }
    if let Some(kiwi) = game.kiwi {
        map_mark(p, place(kiwi.x, kiwi.y), 1.9 * unit, KIWI, "K", look, &all);
    }
    mark(p, you, 1.5 * unit, YOU, "");
}

fn clock(seconds: i32) -> String {
    format!("{}:{:02}", seconds / 60, seconds % 60)
}

/// The game's own name of a round ($9E24, shown as "READY ROUND 1-1"); the last is the final one.
fn name(number: i32) -> Option<String> {
    (number < ROUNDS - 1).then(|| format!("{}-{}", number / 4 + 1, number % 4 + 1))
}

fn title(game: &Status) -> String {
    name(game.round).map_or_else(|| "Final round".into(), |name| format!("Round {name}"))
}

/// What the hidden way is, in words.
fn warp_words(warp: &Warp, round: i32) -> String {
    let out = if warp.to == round {
        "the dot".into()
    } else {
        name(warp.to).map_or_else(|| "the final round".into(), |name| format!("round {name}"))
    };
    match warp.shots {
        0 => format!("Walk into W: it leads to {out}"),
        1 => format!("Shoot W 1 time: a way to {out}"),
        shots => format!("Shoot W {shots} times: a way to {out}"),
    }
}

/// How wide the words' column is beside a maze of `maze` pixels on a page of `w` by `h`: what the maze leaves, and never
/// too little.
pub fn words_width(w: f32, h: f32, maze: [usize; 2], unit: f32) -> f32 {
    let beside = w - (h * maze[0] as f32 / maze[1].max(1) as f32).ceil();
    (unit * 48.0 + 0.5).floor().max(beside)
}

/// The next place of words that run down a column.
struct Column {
    x: i32,
    y: i32,
    wide: i32,
    gap: i32,
}

impl Column {
    fn words(&mut self, s: &mut Sheet, words: &str, k: i32, rgb: u32) {
        for line in s.lines(words, k, self.wide) {
            s.say(&line, self.x, self.y, self.wide, k, rgb);
            self.y += HIGH * k + self.gap;
        }
    }

    /// A name at the left and a figure at the right of one line.
    fn figure(&mut self, s: &mut Sheet, name: &str, [small, large]: [i32; 2], rgb: u32, figure: (&str, u32)) {
        s.text(name, self.x, self.y + (large - small) * HIGH, small, rgb);
        s.text(figure.0, self.x + self.wide - s.width(figure.0, large), self.y, large, figure.1);
    }
}

/// The words beside the maze. A sheet wider than high has them in two columns.
/// With the game's letters, `look`, the plain words take their colour and the ground is theirs.
pub fn words(s: &mut Sheet, game: &Status, secrets: bool, look: Option<&Look>, unit: f32) {
    let rgb = |[r, g, b, _]: Colour| u32::from(r) << 16 | u32::from(g) << 8 | u32::from(b);
    let (back, ink, soft) = look.map_or((BACK, WHITE, SOFT), |l| (rgb(l.back), rgb(l.text), rgb(l.text)));
    s.fill([0, 0, s.w, s.h], back);
    let word = round(unit * 0.56).max(1);
    let head = round(unit * 0.8).max(1);
    let big = round(unit * 1.7).max(2);
    let pad = round(unit * 1.4);
    let gap = round(unit * 1.1);
    let two = s.w > s.h;
    let wide = (if two { s.w >> 1 } else { s.w }) - pad * 2;
    let mut c = Column { x: pad, y: pad, wide, gap };
    let title = title(game);
    let k = if look.is_some() { s.fitting(&title, wide, head) } else { head };
    c.words(s, &title, k, ink);
    c.y += gap;
    if game.seconds > 0 {
        c.words(s, "Chaser in", word, GOLD);
        c.words(s, &clock(game.seconds), big, if game.seconds <= NEAR { LATE } else { ink });
    } else {
        c.words(s, "The chaser is here!", head, LATE);
    }
    // Air only while some is missing; its room stays, so that nothing below jumps.
    let air_at = c.y + gap;
    if let Some(air) = game.air {
        c.y = air_at;
        c.figure(s, "Air", [word, big], WATER, (&air.to_string(), if air <= 5 { LATE } else { WATER }));
    }
    c.y = air_at + HIGH * big + gap * 2;
    if two {
        c.x += s.w >> 1;
        c.y = pad;
    }
    c.figure(s, "Lives", [word, head], soft, (&game.lives.to_string(), ink));
    c.y += HIGH * head + gap * 2;
    // The six letters: the player's in their colours, the others hollow.
    let each = wide / 6;
    let r = round(unit * 2.0).min((each as f32 * 0.42).floor() as i32);
    for (i, letter) in LETTERS.iter().enumerate() {
        let at = c.x + each * i as i32 + (each >> 1);
        if game.held.get(i) == Some(&true) {
            mark(s, [at as f32, (c.y + r) as f32], r as f32 * 0.86, LETTER_COLOURS[i], letter);
        } else {
            disc(s, at, c.y + r, r, HOLLOW);
            disc(s, at, c.y + r, r - round(unit * 0.25).max(2), back);
            let k = round(r as f32 * 1.1 / HIGH as f32).max(1);
            s.letters(letter, at - s.measure(letter, k) / 2, c.y + r - 7 * k / 2, k, soft);
        }
    }
    c.y += r * 2 + gap * 2;
    let second = if game.kiwi.is_some() { (KIWI, "K", "Kiwi to free") } else { (WARP, "W", "The way out") };
    for (rgb, letter, text) in [(YOU, "", "You"), second] {
        let q = round(unit * 1.8);
        mark(s, [(c.x + round(q as f32 * 1.4)) as f32, (c.y + q) as f32], q as f32, rgb, letter);
        let x = c.x + round(q as f32 * 3.4);
        let y = c.y + q - ((HIGH * word) >> 1);
        let right = c.x + wide;
        let lines = s.lines(text, word, if look.is_some() { right - x } else { i32::MAX });
        for (n, line) in lines.iter().enumerate() {
            let y = y + n as i32 * (HIGH * word + gap);
            if look.is_some() {
                s.say(line, x, y, right - x, word, soft);
            } else {
                s.text(line, x, y, word, soft);
            }
        }
        // Share the player's line, leaving the same room below for air and directions.
        if rgb == YOU {
            let right = c.x + wide;
            let space = right - x - s.width(&lines[0], word) - 3 * q;
            let label = if s.width("Enemy", word) <= space { "Enemy" } else { "Foe" };
            let width = s.width(label, word);
            if width <= space {
                enemy(s, [(right - width - q) as f32, (c.y + q) as f32], unit);
                s.text(label, right - width, y, word, soft);
            }
        }
        c.y += (q * 2).max(lines.len() as i32 * (HIGH * word + gap) - gap) + gap;
    }
    c.y += gap >> 1;
    if let Some(warp) = game.shown_warp(secrets) {
        c.words(s, &warp_words(warp, game.round), word, soft);
    } else {
        c.words(s, "All six letters: a life", word, soft);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_title_letter_keeps_room_or_leaves_the_apps() {
        // A made-up square of 7 x 7 dots.
        let rows = [0xfe, 0x82, 0x82, 0x82, 0x82, 0x82, 0xfe, 0];
        assert_eq!(fit(&rows, 2, 13, 13), Some((13, 2, [3.5, 3.5])));
        // The disc grows for it where there is room, else the letter takes no smaller scale than three quarters.
        assert_eq!(fit(&rows, 2, 10, 12), Some((12, 2, [3.5, 3.5])));
        assert_eq!(fit(&rows, 2, 10, 10), None);
        assert_eq!(fit(&[0; 8], 2, 13, 13), None);
        let [white, black, green] = [0xffffff, 0x000000, 0x1f9a3c].map(colour);
        assert_eq!((ink(white, black, green), ink(white, white, green)), (Some(black), None));
        assert_eq!(most([0.0, 0.0], 10, &[([0.0, 0.0], 14)]), i32::MAX);
        assert_eq!(most([0.0, 0.0], 10, &[([20.0, 0.0], 14)]), 10);
    }
}
