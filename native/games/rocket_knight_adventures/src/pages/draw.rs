// SPDX-License-Identifier: GPL-3.0-only
//! Status, Moves and Difficulty, in the look of the game's own status bar: its rim, hearts and segments.

use crate::facts::{hits_left, known, Guardian, Release, CRYSTAL, HARM, READY};
use crate::status::Seen;
use mdpages::sheet::{self, part, Rect, Sheet};
use mdpages::ui::{contrast, Look, Pen, SMALL_HIGH};
use shared::pages::UNASSIGNED;

const BACK: u32 = 0x0a0c26;
const PLATE: u32 = 0x1a1e4a;
const GOLD: u32 = 0xffc24a;
const TEXT: u32 = 0xffffff;
const SOFT: u32 = 0xb9d4ff;
const GOOD: u32 = 0x6df09a;
const BAD: u32 = 0xff6a5a;
const EMPTY: u32 = 0x343a70;

/// The status bar's letters, figures, hearts and rim: 64 tiles from this one on, in the first palette.
pub const BAR_TILE: usize = 0x20;
pub const BAR_TILES: usize = 64;
const RIM: [usize; 4] = [0x5c, 0x5d, 0x5e, 0x5f];
const HEARTS: [usize; 2] = [0x52, 0x53];
/// A segment of the charge: lit, half and dark.
const SEGMENTS: [usize; 3] = [0x4f, 0x50, 0x51];

/// The bar's pieces, as the game has shown them.
pub struct Bar {
    pub tiles: Vec<u8>,
    pub colours: [u32; 16],
}

/// Screen pixels a letter pixel, for about Size 4 on a handheld's second screen, less where the page is small.
fn letters(s: &Sheet, unit: f32) -> i32 {
    sheet::letters(unit).min(s.w / 300).min(s.h / 205).max(1)
}

/// The most colourful of the look’s colours that reads on its ground, or its words’ colour.
fn heading(look: &Look) -> u32 {
    let spread = |c: &[u8; 4]| c[..3].iter().max().unwrap_or(&0) - c[..3].iter().min().unwrap_or(&0);
    let own = look.palette.iter().filter(|c| c[3] > 0 && spread(c) >= 64 && contrast(**c, look.back) >= 4.5);
    own.max_by_key(|c| spread(c)).map_or(TEXT, |c| u32::from_be_bytes([0, c[0], c[1], c[2]]))
}

struct Page<'s, 'p, 'b> {
    s: Sheet<'s, 'p>,
    bar: Option<&'b Bar>,
    k: i32,
    pad: i32,
    line: i32,
    /// The game’s letters are worn: they are wider, so some words break in two or are fewer.
    worn: bool,
    /// Headings and what is chosen, and the quieter words: with a look, its own colours.
    head: u32,
    soft: u32,
}

impl<'s, 'p, 'b> Page<'s, 'p, 'b> {
    fn new(pen: &'s mut Pen<'p>, unit: f32, look: Option<&Look>, bar: Option<&'b Bar>) -> Self {
        let head = look.map_or(GOLD, heading);
        // Gold as a line is the look’s line; gold words and the chosen take `head`.
        let s = Sheet::inked(pen, [BACK, PLATE, GOLD, TEXT], &[GOOD, BAD, head], look);
        let k = letters(&s, unit);
        let worn = look.is_some();
        Page { s, bar, k, pad: k * 3, line: SMALL_HIGH * k + k * 3, worn, head, soft: if worn { TEXT } else { SOFT } }
    }

    /// A box of the page; with a look a line goes round it.
    fn plate(&mut self, at: Rect) {
        self.s.fill(at, PLATE);
        if self.worn {
            self.s.frame(at, (self.k >> 1).max(2), GOLD);
        }
    }

    fn text(&mut self, words: &str, x: i32, y: i32, k: i32, rgb: u32) {
        self.s.text(words, x, y, k, rgb);
    }

    /// One line in letters up to `k`, smaller where it would not fit.
    fn say(&mut self, words: &str, x: i32, y: i32, wide: i32, k: i32, rgb: u32) {
        self.s.say(words, x, y, wide, k, rgb);
    }

    /// One of the bar's 8 x 8 pieces, by its number in the game's video memory, `k` screen pixels a dot.
    fn piece(&mut self, number: usize, x: i32, y: i32, k: i32, mirrored: bool) {
        let Some(bar) = self.bar else { return };
        for row in 0..8 {
            for col in 0..8 {
                let two = bar.tiles.get((number - BAR_TILE) * 32 + row * 4 + col / 2).copied().unwrap_or(0);
                let colour = bar.colours[usize::from(if col % 2 == 1 { two & 15 } else { two >> 4 })];
                let across = if mirrored { 7 - col } else { col } as i32;
                self.s.fill([x + across * k, y + row as i32 * k, k, k], colour);
            }
        }
    }

    /// The rim along the page's top, or a gold line until the game has shown its own. Gives its height.
    fn rim(&mut self) -> i32 {
        let k = (self.k >> 1).max(1);
        if self.bar.is_none() {
            self.s.fill([0, k * 3, self.s.w, k * 2], GOLD);
        } else {
            for (i, x) in (0..self.s.w).step_by(8 * k as usize).enumerate() {
                self.piece(RIM[i & 3], x, 0, k, false);
            }
        }
        k * 8
    }

    /// The eight hearts, as the game counts them.
    fn hearts(&mut self, health: i32, x: i32, y: i32, k: i32) {
        let halves = if health <= 0 { 0 } else { ((health - 1) >> 2) + 1 };
        for i in 0..16 {
            if self.bar.is_some() {
                self.piece(HEARTS[usize::from(i >= halves)], x + i * 8 * k, y, k, i & 1 == 1);
            } else {
                self.s.fill([x + i * 8 * k, y + k, 7 * k, 6 * k], if i < halves { BAD } else if self.worn { PLATE } else { EMPTY });
            }
        }
    }

    /// The sixteen segments of the charge.
    fn charge(&mut self, charge: i32, x: i32, y: i32, k: i32) {
        let halves = if charge >= 63 { 32 } else { charge >> 1 };
        for i in 0..16 {
            let lit = halves - i * 2;
            if self.bar.is_some() {
                self.piece(SEGMENTS[(2 - lit.clamp(0, 2)) as usize], x + i * 8 * k, y, k, false);
            } else {
                self.s.fill([x + i * 8 * k, y + k, 7 * k, 6 * k], if lit > 0 { self.head } else if self.worn { PLATE } else { EMPTY });
            }
        }
    }
}

fn many(n: i32, one: &str) -> String {
    format!("{n} {one}{}", if n == 1 { "" } else { "s" })
}

/// Draws the status page, with the guardians in a fight; their button is spot 0.
pub fn status(pen: &mut Pen, unit: f32, look: Option<&Look>, bar: Option<&Bar>, v: &Seen, how: bool) {
    let mut p = Page::new(pen, unit, look, bar);
    let (w, high, k, pad, line) = (p.s.w, p.s.h, p.k, p.pad, p.line);
    let Some(h) = v.hero.as_ref() else {
        return p.s.centred("Start a game.", [0, 0, w, high], (high - SMALL_HIGH * k) >> 1, k, TEXT);
    };
    let mut y = p.rim() + pad;
    let fight = !v.guardians.is_empty();
    // In a fight the bars stand beside their words, so that the guardian gets the room; else they fill the page.
    let hk = (if fight { (w as f32 * 0.54 / 128.0) as i32 } else { (w - pad * 2) / 128 }).max(1);
    let hits = hits_left(h.health, h.difficulty);
    let ready = h.charge >= READY;
    let down = match () {
        _ if h.health <= 0 => "Life lost".to_string(),
        _ if hits <= 1 && p.worn => "Next hit ends it".to_string(),
        _ if hits <= 1 => "The next hit ends it".to_string(),
        _ => format!("Down after {hits} hits"),
    };
    let beside = |p: &mut Page, y: &mut i32, words: &str, rgb: u32| {
        let x = if fight { pad * 2 + 128 * hk + pad } else { pad };
        let n = p.s.fitting(words, p.s.w - x - pad, part(k, 1.25));
        p.text(words, x, if fight { *y + ((8 * hk - SMALL_HIGH * n) >> 1) } else { *y + 8 * hk + k }, n, rgb);
        *y += 8 * hk + pad + if fight { 0 } else { SMALL_HIGH * n + k };
    };
    p.hearts(h.health, pad, y, hk);
    beside(&mut p, &mut y, &down, if hits <= 1 { BAD } else { TEXT });
    p.charge(h.charge, pad, y, hk);
    beside(&mut p, &mut y, if ready { "Rocket ready" } else { "Rocket" }, if ready { GOOD } else { TEXT });
    if !fight {
        y += pad;
    }
    // Four figures side by side, each under its name.
    let shares = if p.worn { [0.23, 0.26, 0.23, 0.28] } else { [0.24, 0.23, 0.24, 0.29] };
    let figures = [
        ("Spare lives", h.lives.to_string()),
        ("Continues", h.credits.to_string()),
        ("Score", h.score.to_string()),
        ("Next life at", h.next_life.to_string()),
    ];
    let mut names = Vec::new();
    for ((name, _), share) in figures.iter().zip(shares) {
        let cell = ((w - pad) as f32 * share) as i32;
        names.push((cell, if p.worn { p.s.lines(name, k, cell - pad * 2) } else { vec![name.to_string()] }));
    }
    let rows = names.iter().map(|(_, said)| said.len() as i32).max().unwrap_or(1);
    let large = if fight { k * 2 } else { k * 3 };
    let mut x = pad;
    let tall = line * rows + SMALL_HIGH * large + pad * 2;
    for ((_, n), (cell, said)) in figures.iter().zip(&names) {
        let cell = *cell;
        p.plate([x, y, cell - pad, tall]);
        let plate = [x, y, cell - pad, tall];
        let top = y + pad + (((rows - said.len() as i32) * line) >> 1);
        for (l, name) in (0..).zip(said) {
            p.s.centred(name, plate, top + l * line, p.s.fitting(name, cell - pad * 2, k), p.soft);
        }
        let nk = p.s.fitting(n, cell - pad * 3, large);
        p.s.centred(n, plate, y + pad + line * rows + ((SMALL_HIGH * (large - nk)) >> 1), nk, TEXT);
        x += cell;
    }
    y += tall + pad;
    if let Some(encounter) = v.encounter {
        let name = encounter.name;
        let note = match encounter.duel_points {
            Some(1) => format!("{name} duel   One hit left"),
            Some(n) => format!("{name} duel   {} to {n} hits left", (n + 1) / 2),
            None => format!("{name}'s strength is unknown"),
        };
        p.say(&note, pad, y, w - pad * 2, k, p.head);
        y += line + pad;
        if !fight && encounter.duel_points.is_some_and(|n| n > 1) {
            p.say("Hits count twice as he rises.", pad, y, w - pad * 2, k, TEXT);
            y += line + pad;
        }
    }
    // Keep room for the measured bars when another target is present.
    if v.encounter.is_none() || (!fight && y + line <= high) {
        let need = h.next_life.saturating_sub(h.score).div_ceil(CRYSTAL) as i32;
        let words = if p.worn {
            format!("Next life: {} of {CRYSTAL} points", many(need, "crystal"))
        } else {
            format!("{} of {CRYSTAL} points would bring the next life", many(need, "crystal"))
        };
        p.say(&words, pad, y, w - pad * 2, k, TEXT);
        y += line + pad;
    }
    let rest = [0, y, w, high - y];
    if fight {
        return fighting(&mut p, &v.guardians, how, rest);
    }
    if v.encounter.is_some() || rest[3] < line * 2 {
        return;
    }
    p.plate([pad, y, w - pad * 2, rest[3] - pad]);
    let calm = p.s.lines("Only some guardians have a strength bar.", k, w - pad * 6);
    let top = y + ((rest[3] - pad - line * calm.len() as i32) >> 1);
    for (i, words) in (0..).zip(&calm) {
        p.s.centred(words, rest, top + i * line, k, p.soft);
    }
}

/// A real guardian; the rest are enemies that stand a few blows.
pub fn great(g: &Guardian) -> bool {
    known(g.kind).is_some() || g.full >= 64
}

fn name_of(g: &Guardian) -> &'static str {
    known(g.kind).map_or(if great(g) { "Guardian" } else { "Strong enemy" }, |(name, _)| name)
}

fn fighting(p: &mut Page, all: &[Guardian], how: bool, [_, by, bw, bh]: Rect) {
    let (k, pad, line) = (p.k, p.pad, p.line);
    let answer = known(all[0].kind).map(|(_, how)| how);
    let foot = if answer.is_some() { line + pad * 2 } else { 0 };
    // The answer goes over the lower half, so that the strength stays in sight.
    let said = answer.filter(|_| how).map_or_else(Vec::new, |words| p.s.lines(words, k, bw - pad * 4));
    let below = if said.is_empty() { 0 } else { said.len() as i32 * line + pad };
    let room = bh - foot - below;
    let shown = &all[..all.len().min(if !said.is_empty() && all.len() > 1 { 1 } else { 3 })];
    let each = room / shown.len() as i32;
    for (i, g) in (0..).zip(shown) {
        let y = by + i * each;
        p.plate([pad, y, bw - pad * 2, each - pad]);
        let n = part(k, if shown.len() > 1 || each < line * 5 { 1.25 } else { 2.25 });
        let count = format!("{} of {}", g.left, g.full);
        let cw = p.s.width(&count, n);
        let name = name_of(g);
        let nk = p.s.fitting(name, bw - cw - pad * 6, k);
        p.text(name, pad * 2, y + pad + (((n - nk) * SMALL_HIGH) >> 1), nk, p.head);
        p.text(&count, bw - pad * 2 - cw, y + pad, n, TEXT);
        let top = y + pad * 2 + SMALL_HIGH * n;
        let lines = match shown.len() {
            1 => 2,
            2 => 1,
            _ => 0,
        };
        let thick = (k * 32).min(each - pad * 2 - (top - y) - lines * line).max(k * 3);
        let bar = [pad * 2, top, bw - pad * 4, thick];
        p.s.fill(bar, if p.worn { BACK } else { EMPTY });
        p.s.fill([pad * 2, top, (bw - pad * 4) * g.left / g.full.max(1), thick], BAD);
        if p.worn {
            p.s.frame(bar, (k >> 1).max(2), GOLD);
        }
        if lines < 1 {
            continue;
        }
        // What it still needs, in the blows a player strikes.
        let blows = |harm: i32| (g.left + harm - 1) / harm;
        let burst = if p.worn { "burst" } else { "rocket burst" };
        let still = format!("Still {} or {}", many(blows(HARM[1]), burst), many(blows(HARM[0]), "sword blow"));
        p.say(&still, pad * 2, top + thick + k * 3, bw - pad * 4, k, TEXT);
        if lines < 2 {
            continue;
        }
        let y = top + thick + k * 3 + line;
        p.text(if g.open { "Can be hurt now" } else { "Cannot be hurt now" }, pad * 2, y, k, if g.open { GOOD } else { p.soft });
        if g.blow != 0 {
            let said = if p.worn { "Last" } else { "The last" };
            let last = format!("{said} blow took {}", g.blow);
            p.text(&last, bw - pad * 2 - p.s.width(&last, k), y, k, TEXT);
        }
    }
    if answer.is_none() {
        return;
    }
    for (i, words) in (0..).zip(&said) {
        p.text(words, pad * 2, by + room + pad + i * line, k, TEXT);
    }
    let label = "How to beat it";
    let button = [pad, by + bh - foot, p.s.width(label, k) + pad * 4, foot - pad];
    let off = if p.worn { BACK } else { EMPTY };
    p.s.fill(button, if how { PLATE } else { off });
    let (thick, edge) = if how && p.worn { (k, p.head) } else { ((k >> 1).max(2), GOLD) };
    p.s.frame(button, thick, edge);
    p.s.centred(if how { "Hide this" } else { label }, button, button[1] + ((button[3] - SMALL_HIGH * k) >> 1), k, TEXT);
    p.s.spot(0, button);
}

/// The moves, with the buttons as the player has them. `rocket` is the app's second sword button, which may have none.
pub fn moves(pen: &mut Pen, unit: f32, look: Option<&Look>, bar: Option<&Bar>, sword: &str, jump: &str, rocket: &str) {
    let (rocket, why) = if rocket == UNASSIGNED { (sword, "Charges while you jump") } else { (rocket, "The sword button once more") };
    let [light, heavy, spin] = HARM.map(|harm| harm.to_string());
    // The same in fewer words for the game’s wider letters.
    let [aimed, round, flick, flies] = if look.is_some() {
        [
            format!("Hold {sword}, aim, let go"),
            format!("Hold {sword}, let go, no direction"),
            "Flick right stick".into(),
            "Charges, flies where you point".into(),
        ]
    } else {
        [
            format!("Hold {sword}, hold a direction, let go"),
            format!("Hold {sword}, let go with no direction"),
            "Push the right stick, let it go".into(),
            "Charges, then flies where you pointed".into(),
        ]
    };
    let list = [
        ("Sword", format!("Tap {sword}"), "A wave flies on from the blade".to_string(), light),
        ("Rocket burst", aimed, "Once the bar is full. Eight ways".into(), heavy.clone()),
        ("Spin", round, "Clears small enemies round you".into(), spin),
        ("Burst by stick", flick, flies, heavy),
        ("Charge and jump", format!("Hold {rocket}, jump with {jump}"), why.into(), String::new()),
        ("Too long", "Half a minute with a full bar".into(), "The pack blows up and stuns you".into(), String::new()),
    ];
    let mut p = Page::new(pen, unit, look, bar);
    let (w, high, k, pad) = (p.s.w, p.s.h, p.k, p.pad);
    let rim = p.rim();
    let head = rim + pad + SMALL_HIGH * k + pad;
    let wide = p.s.width("Harm", k) + pad * 2;
    p.text("Move and buttons", pad * 2, rim + pad, k, p.soft);
    p.text("Harm", w - wide, rim + pad, k, p.soft);
    let each = (high - head) / list.len() as i32;
    for (i, (name, press, does, harm)) in (0..).zip(&list) {
        let y = head + i * each;
        p.plate([pad, y, w - pad * 2, each - k * 2]);
        let inside = w - pad * 3 - wide;
        let at = pad * 2 + p.s.width(name, k) + 6 * k;
        let room = if harm.is_empty() { w - pad * 3 } else { inside } - at;
        // A long button name: in the game’s wider letters the line then breaks after its comma.
        let (first, rest) = match press.split_once(", ").filter(|_| p.worn && p.s.width(press, k) > room) {
            Some((cut, rest)) => (&press[..=cut.len()], Some(rest)),
            None => (press.as_str(), None),
        };
        let lines = 2 + i32::from(rest.is_some());
        let gap = ((each - k * 2 - SMALL_HIGH * k * lines) / (lines + 1)).max(k);
        let line = |n: i32| y + gap * (n + 1) + SMALL_HIGH * k * n;
        p.text(name, pad * 2, line(0), k, p.head);
        p.say(first, at, line(0), room, k, TEXT);
        if let Some(rest) = rest {
            p.say(rest, pad * 2, line(1), inside, k, TEXT);
        }
        p.say(does, pad * 2, line(lines - 1), inside, k, p.soft);
        if !harm.is_empty() {
            let n = part(k, 1.75);
            let x = w - wide + ((p.s.width("Harm", k) - p.s.width(harm, n)) >> 1);
            p.text(harm, x, y + ((each - k * 2 - SMALL_HIGH * n) >> 1), n, TEXT);
        }
    }
}

/// The four steps of difficulty beside each other: what the game changes from one to the next, the same in every
/// release.
pub fn difficulty(pen: &mut Pen, unit: f32, look: Option<&Look>, bar: Option<&Bar>, r: &Release, now: i32) {
    let mut p = Page::new(pen, unit, look, bar);
    let (w, high, k, pad, line) = (p.s.w, p.s.h, p.k, p.pad, p.line);
    let top = p.rim() + pad;
    let rows: [(&str, [&str; 4]); 5] = [
        ("Lives", ["3", "2", "1", "1"]),
        ("Continues", ["5", "3", "1", "0"]),
        ("Hits on you", ["As usual", "As usual", "Half more", "One hit"]),
        ("Guardians", ["75%", "100%", "125%", "125%"]),
        ("The end", [if r.short { "Cut short" } else { "Whole" }, "Whole", "Whole", "Whole"]),
    ];
    let offer = if r.offered == 4 {
        "Its menu offers all four.".to_string()
    } else {
        format!("Its menu offers {} and {}. The other two need a code.", r.steps[0], r.steps[1])
    };
    let names = if r.name == "US" {
        "Its Easy is the European and Japanese Hard."
    } else {
        "The US release calls these Children, Easy, Normal and Hard."
    };
    let mut notes = vec![format!("This is the {} release. {offer}", r.name), names.to_string()];
    if r.short {
        notes.push(format!("{} stops before the last fight.", r.steps[0]));
    }
    let notes: Vec<String> = notes.iter().flat_map(|note| p.s.lines(note, k, w - pad * 4)).collect();
    let first = rows.iter().map(|row| p.s.width(row.0, k)).max().unwrap_or(0) + pad * 3;
    let wide = (w - first - pad) / 4;
    let foot = notes.len() as i32 * line + pad;
    let head = line * 2 + pad;
    let each = (high - top - head - foot) / rows.len() as i32;
    for (i, step) in (0..).zip(r.steps) {
        let column = [first + i * wide, top, wide - k, head + each * rows.len() as i32 - k];
        if p.worn {
            p.plate(column);
        } else {
            p.s.fill(column, if i == now { 0x4a3a00 } else { PLATE });
        }
        let words = p.s.lines(step, k, wide - pad);
        let half = if words.len() == 1 { line >> 1 } else { 0 };
        for (l, word) in (0..).zip(&words) {
            p.s.centred(word, column, top + pad + l * line + half, p.s.fitting(word, wide - k * 2, k), p.head);
        }
        for (n, (_, values)) in (0..).zip(&rows) {
            let value = values[i as usize];
            let number = value.bytes().all(|b| b.is_ascii_digit());
            let most = if number { part(k, 1.75) } else { k };
            let said = if p.worn { p.s.lines(value, most, wide - pad * 2) } else { vec![value.to_string()] };
            let above = (said.len() as i32 - 1) * line;
            for (l, value) in (0..).zip(&said) {
                let f = p.s.fitting(value, wide - pad * 2, most);
                let y = top + head + n * each + ((each - above - SMALL_HIGH * f) >> 1) + l * line;
                p.s.centred(value, column, y, f, if i == now { TEXT } else { p.soft });
            }
        }
        if i == now {
            let (thick, edge) = if p.worn { (k + 2, p.head) } else { ((k >> 1).max(2), GOLD) };
            p.s.frame(column, thick, edge);
        }
    }
    for (n, (name, _)) in (0..).zip(&rows) {
        p.text(name, pad, top + head + n * each + ((each - SMALL_HIGH * k) >> 1), k, TEXT);
    }
    for (i, words) in (0..).zip(&notes) {
        p.text(words, pad, high - foot + pad + i * line, k, TEXT);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::facts::{Hero, RELEASES};
    use mdpages::ui::{Screen, Ui};

    /// Made-up letters six dots square, so that a line in Size 4 is thirty screen pixels high.
    #[test]
    fn no_line_of_the_game_look_is_small_on_the_second_screen() {
        let rows = |bits: u8| -> [u8; 16] { std::array::from_fn(|row| if (1..7).contains(&row) { bits } else { 0 }) };
        // The game’s I is narrower than its other letters.
        let letters: Vec<_> = ('A'..='Z').chain('a'..='z').chain('0'..='9').chain(['.', ',']).map(|c| (c, rows(if c == 'I' || c == 'i' { 0x3c } else { 0x7e }))).collect();
        let mut palette = [[0; 4]; 16];
        palette[1] = [255, 194, 74, 255];
        let look = Look { text: [255; 4], back: [0, 0, 0, 255], palette, frame: vec![0; 24 * 24], accents: Vec::new(), letters, wide: Vec::new(), tall: false, slant: [0; 8] };
        let screen = Screen { width: 1280.0, height: 960.0, unit: 8.0, ratio: 1.0 };
        let hero = Hero { health: 8, charge: 0, lives: 3, credits: 5, score: 123_400, next_life: 150_000, difficulty: 0, sword: "A", jump: "B" };
        let lake = Guardian { id: 1, kind: 0x5a, left: 100, full: 200, open: false, blow: 12 };
        let calm = Seen { release: 0, hero: Some(hero), ..Seen::default() };
        let fight = Seen { guardians: vec![lake], ..calm.clone() };
        let (look, calm, fight) = (&look, &calm, &fight);
        // The last: Moves with long made-up button names.
        for page in 0..5 {
            let mut ui: Ui<()> = Ui::new(screen, Some(look.clone()), &[".board { width: 1280px; height: 960px; }"], (1.0, 1.0, "")).unwrap();
            ui.show(|p| {
                p.el("div", &["look"], |p| {
                    p.board(&["board"], [], move |pen| match page {
                        0 => status(pen, 8.0, Some(look), None, calm, false),
                        1 => status(pen, 8.0, Some(look), None, fight, false),
                        2 => moves(pen, 8.0, Some(look), None, "A", "B", "A"),
                        3 => difficulty(pen, 8.0, Some(look), None, &RELEASES[0], 0),
                        _ => moves(pen, 8.0, Some(look), None, "Right Windows", "Left Windows", "Right Windows"),
                    });
                });
            });
            let words = [[255, 255, 255, 255], [0xb9, 0xd4, 0xff, 255]];
            let heights: Vec<_> = ui.list().shapes.iter().filter(|s| words.contains(&s.colour)).map(|s| s.to[3]).collect();
            assert!(!heights.is_empty() && heights.iter().all(|&h| h >= 30.0), "page {page}: {heights:?}");
        }
    }
}
