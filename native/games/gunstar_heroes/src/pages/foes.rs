// SPDX-License-Identifier: GPL-3.0-only
//! The Guardian page and the board of the dice palace, in plain pixels.

use super::arms::{button, dressed, share, units, BAND, GOOD, LINE, TEXT, YELLOW};
use crate::guardians::{Guardian, Palace, SQUARES};
use crate::status::Seen;
use crate::weapons::name_of;
use mdpages::sheet::{letters, part, step, Rect};
use mdpages::ui::{thousands, Look, Pen, SMALL_HIGH};

/// Its one action shows and hides how the guardian is beaten.
pub fn guardian(pen: &mut Pen, g: &Guardian, v: &Seen, show: bool, unit: f32, look: Option<&Look>) {
    let s = &mut dressed(pen, look);
    let k = letters(unit);
    let pad = units(unit, 2.0);
    let wide = s.w - 2 * pad;
    let mut y = pad;
    let head = s.fitting(g.name, wide, part(k, 2.2));
    s.text(g.name, pad, y, head, YELLOW);
    y += step(head);
    if let Some(form) = &g.form {
        s.text(&format!("Form {} of {}", form.number, form.of), pad, y, part(k, 1.3), TEXT);
        y += step(part(k, 1.3));
    }
    y += pad;
    let number = thousands(g.strength);
    // Half a pixel of a letter may be left over beside "left".
    let beside = ((wide as f32 - s.width("left", k) as f32 * 1.5) / (s.width(&number, 1) + 3) as f32) as i32;
    let big = (k * 6).min(share(s.h, 0.27) / SMALL_HIGH).min(beside);
    let low = g.full.is_some_and(|full| g.strength * 4 <= full);
    let said = part(k, 1.5);
    s.text(&number, pad, y, big, if low { GOOD } else { TEXT });
    let base = SMALL_HIGH as f32 * (big as f32 - k as f32 * 1.5);
    s.text("left", pad + s.width(&number, big) + 3 * big, (y as f32 + base).round() as i32, said, TEXT);
    y += SMALL_HIGH * big + pad;
    if let Some(full) = g.full {
        let bar = [pad, y, wide, units(unit, 6.0)];
        s.fill(bar, BAND);
        let left = f64::from(wide) * f64::from(g.strength.min(full)) / f64::from(full);
        s.fill([pad, y, left.round() as i32, bar[3]], if low { GOOD } else { YELLOW });
        s.frame(bar, (k >> 1).max(2), LINE);
        y += bar[3] + pad;
    }
    let shot = v.arms.as_ref().and_then(|a| a.hand.shot());
    if let Some((shot, harm)) = shot.and_then(|n| Some((n, v.figures.get(n)?.near))).filter(|(_, harm)| *harm != 0) {
        let seconds = (f64::from(g.strength) / f64::from(harm)).round().max(1.0);
        y = s.write(&format!("{}: about {seconds} seconds of hits.", name_of(shot)), pad, y, wide, k, TEXT) + pad;
    }
    if g.how.is_empty() {
        return;
    }
    let high = units(unit, 13.0);
    let at = [pad, s.h - pad - high, wide, high];
    let said = part(k, 1.25);
    button(s, at, &[if show { "Hide how to beat it" } else { "Show how to beat it" }], said, show, look.is_some());
    s.spot(0, at);
    // With many words the letters give way before the words do.
    if show {
        let long = s.lines(g.how, said, wide).len() as i32 * step(said);
        s.write(g.how, pad, y, wide, if y + long > at[1] { k } else { said }, GOOD);
    }
}

/// The colour of a square and the word on it, by its kind.
fn kind(kind: &str) -> (u32, &'static [&'static str]) {
    match kind {
        "start" => (0x3a4a6a, &["Start"]),
        "fight" => (0xa83a1c, &["Fight"]),
        "items" => (0x1f7a34, &["Item"]),
        "bare" => (0x8a3a8a, &["No", "gun"]),
        "back" => (0x4a4a4a, &["Back"]),
        _ => (0x1c3f9a, &["Boss"]),
    }
}

/// The board's places, column and row: eight along the top, two down the right side, eight back along the bottom, the
/// start on the left.
fn place(i: i32) -> [i32; 2] {
    match i {
        0 => [0, 1],
        1..=8 => [i - 1, 0],
        9 | 10 => [7, i - 8],
        _ => [18 - i, 3],
    }
}

/// Its actions are the button at the foot, then the squares.
pub fn palace(pen: &mut Pen, p: &Palace, names: bool, picked: Option<usize>, unit: f32, look: Option<&Look>) {
    let s = &mut dressed(pen, look);
    let k = letters(unit);
    // The wider letters need the room between the squares.
    let pad = if look.is_some() { 2 } else { units(unit, 0.8) };
    let margin = if look.is_some() { 0 } else { 2 * letters(unit) };
    let foot = [0, s.h - units(unit, 12.0), s.w, units(unit, 12.0)];
    // Three lines of words stay free under the board.
    let board = foot[1] - step(k) * 4 - pad * 2;
    let (w, h) = ((s.w + pad) / 8 - pad, (board + pad) / 4 - pad);
    for (i, square) in (0..).zip(&p.squares) {
        let [column, row] = place(i);
        let at: Rect = [column * (w + pad), row * (h + pad), w, h];
        let [x, y, ..] = at;
        let (fill, short) = kind(square.kind);
        s.fill(at, if square.done { BAND } else { fill });
        // What the next throw can reach.
        if i > p.here && i <= p.here + 6 {
            s.frame(at, k.max(3), YELLOW);
        }
        if i == p.here {
            s.frame(at, part(k, 1.6).max(4), TEXT);
            s.fill([x, y, w, step(k) + k], TEXT);
            s.centred("You", at, y + k, s.fitting("You", w - margin, k), 0);
        } else {
            s.centred(&i.to_string(), at, y + 2 * k, k, TEXT);
        }
        let words = if square.done { &["Done"] } else if names { square.on } else { short };
        let top = y + step(k) + k + ((h - step(k) - k - words.len() as i32 * step(k)) >> 1);
        for (n, word) in (0..).zip(words) {
            s.centred(word, at, top + n * step(k), s.fitting(word, w - margin, k), if square.done { GOOD } else { TEXT });
        }
        if picked == Some(i as usize) {
            s.frame([x - 2, y - 2, w + 4, h + 4], k.max(3), GOOD);
        }
        s.spot(1 + i as usize, at);
    }
    // The middle of the board, as in the palace, is for words.
    let middle = [w + pad, 0, 6 * (w + pad), 0];
    let last = p.here >= SQUARES - 1;
    let said = s.lines(if last { "The last square." } else { "A throw takes you 1 to 6 on: the squares framed yellow." }, k, share(middle[2], 0.8));
    for (i, line) in said.iter().enumerate() {
        let off = ((i as f32 - said.len() as f32 / 2.0) * step(k) as f32 + 0.5).floor() as i32;
        s.centred(line, middle, 2 * h + pad + (pad >> 1) + off, k, YELLOW);
    }
    let n = picked.unwrap_or(p.here as usize);
    let about = &p.squares[n];
    let y = board + pad;
    if names {
        let number = if n > 0 { format!("{n}  ") } else { String::new() };
        s.text(&format!("{number}{}{}", about.name, if about.done { ", done" } else { "" }), 0, y, k, YELLOW);
        s.write(about.how, 0, y + step(k), s.w, k, TEXT);
    } else {
        s.write("Red: a fight. Green: a weapon and vitality. Done: nothing is left there.", 0, y, s.w, k, TEXT);
    }
    button(s, foot, &[if names { "Hide what waits" } else { "Show what waits on each square" }], k, names, look.is_some());
    s.spot(0, foot);
}
