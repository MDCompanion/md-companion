// SPDX-License-Identifier: GPL-3.0-only
//! The pages of words and figures: Status, Weapons with the morphs, Guardian and Points.

use super::draw::*;
use crate::facts::*;
use crate::status::{Asked, Guardian, Status, TvSet};
use mdpages::sheet::Rect;

fn clock(seconds: i32) -> String {
    format!("{}:{:02}", seconds / 60, seconds % 60)
}

/// What is left of the weapon in hand.
fn left_of(s: &Status) -> String {
    match s.weapon {
        0 => "Never runs out".into(),
        5 => format!("{} s left", (s.shots + 119) / 120),
        _ => format!("{} {} left", s.shots, if s.shots == 1 { "shot" } else { "shots" }),
    }
}

pub fn status(p: &mut Draw, s: &Status) {
    let (pad, gap) = (p.mm(1.6), p.mm(1.1));
    let w = p.s.w - 2 * pad;
    let title = format!("Day {}  {}", s.day + 1, DAY_NAMES[s.day as usize]);
    p.title(&title, pad, pad, GOLD, w * 76 / 100);
    p.words(["Lame", "Wicked", "Insane"][s.level as usize], pad + w, pad, CYAN, w / 5, 1.0);
    let top = pad + 8 * p.head + gap;
    let h = (p.s.h - top - pad - 4 * gap) / 5;
    let half = (w - gap) / 2;
    let (inner, unit) = (p.mm(1.3), p.unit);
    let up = p.line() + (unit * 1.3 * 1.8).round() as i32;
    let cell = |p: &mut Draw, row: i32, col: i32, label: &str, wide: i32, rim: u32| -> Rect {
        let [x, y] = [pad + col * (half + gap), top + row * (h + gap)];
        p.cell([x, y, wide, h], rim);
        p.words(label, x + inner, y + inner, CYAN, wide - 2 * inner, 0.0);
        [x + inner, y + up, wide - 2 * inner, h - up - inner]
    };
    let figure = |p: &mut Draw, [x, y, w, h]: Rect, text: &str| {
        let k = Draw::fits(text, w, h);
        p.number(text, x, y, k);
    };
    // "12 of 203" and how far along that is.
    let share = |p: &mut Draw, [x, y, w, h]: Rect, n: i32, of: i32| {
        let k = Draw::fits(&of.to_string(), w * 2 / 5, h);
        let at = x + p.number(&n.to_string(), x, y, k) + p.mm(1.8);
        let low = y + 16 * k - p.line() - k;
        p.words(&format!("of {of}"), at, low, WHITE, w * 2 / 5, 0.0);
        p.bar([x + w * 7 / 10, y + 5 * k, w * 3 / 10, 6 * k], n as f32 / of.max(1) as f32, CYAN);
    };
    let low = s.energy * 4 <= s.full || s.energy <= 1;
    let [ex, ey, ew, eh] = cell(p, 0, 0, &format!("Energy {} of {}", s.energy, s.full), w, if low { RED } else { STEEL });
    let ball = (eh / 8).min(ew / (9 * s.full.max(4))).max(1);
    for i in 0..s.full {
        p.tiles(BALLS + i32::from(i < s.energy), [1, 1], ex + i * 9 * ball, ey + (eh - 8 * ball) / 2, ball, None);
    }
    let time = cell(p, 1, 0, "Time left", half, if s.seconds < 30 { RED } else { STEEL });
    figure(p, time, &clock(s.seconds));
    let score = cell(p, 1, 1, "Score", half, STEEL);
    figure(p, score, &s.score.to_string());
    let [lx, ly, lw, lh] = cell(p, 2, 0, "Lives in hand", half, STEEL);
    let k = Draw::fits("9", lw, lh);
    p.tiles(LIFE, [2, 2], lx, ly, k, None);
    p.number(&s.lives.to_string(), lx + 19 * k, ly, k);
    let next = cell(p, 2, 1, "Next life at", half, STEEL);
    figure(p, next, &s.next_life.to_string());
    for (col, label, n, of) in [(0, "Photons", s.photons, s.photons_of), (1, "TV sets opened", s.sets, s.sets_of)] {
        let at = cell(p, 3, col, label, half, STEEL);
        if of != 0 {
            share(p, at, n, of);
        } else {
            p.words("None on this day", at[0], top + 3 * (h + gap) + h / 2, WHITE, half - 2 * inner, 0.0);
        }
    }
    let [mx, my, mw, mh] = cell(p, 4, 0, "Multiplier", half, if s.times_left != 0 { GOLD } else { STEEL });
    let k = Draw::fits("10", mw * 2 / 5, mh);
    let colour = if s.times_left != 0 { GOLD } else { WHITE };
    let mut x = mx;
    p.title_at("x", &mut x, my + 5 * k, colour, mw, k);
    let end = mx + 8 * k + p.number(&s.times.to_string(), mx + 8 * k, my, k) + p.mm(3.0);
    if s.times_left != 0 {
        p.words(&format!("{} s left", s.times_left), end, my + p.mm(1.0), WHITE, mx + mw - end, 0.0);
        let bar = [end, my + p.line() + p.mm(2.6), mx + mw - end, p.mm(3.0)];
        p.bar(bar, s.times_left as f32 / 40.0, GOLD);
    }
    let [gx, gy, gw, gh] = cell(p, 4, 1, "In hand", half, STEEL);
    let k = (gh / 16).max(1);
    p.tiles(ICONS + s.weapon * 4, [2, 2], gx, gy, k, None);
    let right = gx + 19 * k;
    let y = gy + p.mm(1.0);
    p.words(WEAPONS[s.weapon as usize].name, right, y, WHITE, gx + gw - right, 0.0);
    p.words(&left_of(s), right, y + p.line() + 4 * p.word, GOLD, gx + gw - right, 0.0);
}

/// A morph's text with the buttons as the player has them.
fn use_of(text: &str, shoot: &str) -> String {
    let mut out: String = text.split('|').map(|part| match part {
        "shoot" => shoot,
        "sides" => "left and right",
        "all ways" => "all four ways",
        own => own,
    })
    .collect();
    if let Some(first) = out.get_mut(..1) {
        first.make_ascii_uppercase();
    }
    out
}

/// The row of buttons under the pages, and where it begins.
fn foot(p: &Draw) -> Rect {
    let (pad, high) = (p.mm(1.6), p.mm(BUTTON));
    [pad, p.s.h - pad - high, p.s.w - 2 * pad, high]
}

/// `shoot` is the button that fires, as the player has it.
pub fn weapons(p: &mut Draw, s: &Status, near: Option<&TvSet>, asked: Asked, shoot: &str) {
    let (pad, gap) = (p.mm(1.6), p.mm(1.1));
    let [_, low, w, _] = foot(p);
    let morphs = s.form != 0 || asked.morphs;
    let buttons = [(if morphs { "Weapons" } else { "Morphs" }, false), (if asked.sets { "TV sets on" } else { "TV sets off" }, asked.sets)];
    let at = foot(p);
    p.row(at, &buttons);
    let line = p.line();
    // Under the list: the weapon in hand, and the TV set close by.
    let high = 2 * line + p.mm(4.2);
    let top = low - gap - high;
    let swap = near.filter(|t| t.kind == "weapon" || t.kind == "form");
    p.cell([pad, top, w, high], if near.is_some() { GREEN } else { GOLD });
    let (tx, tw) = (pad + p.mm(1.5), w - p.mm(3.0));
    let (y1, y2) = (top + p.mm(1.4), top + p.mm(2.6) + line);
    let held = &WEAPONS[s.weapon as usize];
    if let Some(near) = near {
        p.words(&format!("TV set close by: {}", near.text), tx, y1, GREEN, tw, 0.0);
        let then = &WEAPONS[near.weapon as usize];
        let text = match near.kind {
            "weapon" if near.weapon == s.weapon => format!("{} full again: {}", held.name, then.lasts),
            "weapon" => format!("Hits {} to {}. {}, then the Blaster.", held.harm, then.harm, then.lasts),
            _ if swap.is_some() => FORMS.iter().find(|f| f.name == near.tag).map_or("", |f| f.opens).into(),
            _ => "Eight shots open a set.".into(),
        };
        p.words(&text, tx, y2, WHITE, tw, 0.0);
    } else if s.form != 0 {
        let name = FORMS.iter().find(|f| f.id == s.form).map_or("", |f| f.name);
        p.words(&format!("You are the {name}: {} s left", s.form_left), tx, y1, GOLD, tw, 0.0);
        p.bar([tx, y2, tw, line], s.form_left as f32 / 15.0, GOLD);
    } else {
        p.words(&format!("{}: {}", held.name, left_of(s)), tx, y1, GOLD, tw, 0.0);
        p.words(held.does, tx, y2, WHITE, tw, 0.0);
    }
    let room = top - gap - pad;
    // A narrow column has no room for a table: each thing takes lines of its own.
    let slim = p.slim(w);
    let unit = p.mm(1.0);
    if morphs {
        let row = room as f32 / FORMS.len() as f32;
        for (i, f) in FORMS.iter().enumerate() {
            let [x, y, h] = [pad, (pad as f32 + i as f32 * row).round() as i32, (row - 2.0) as i32];
            let tagged = swap.is_some_and(|t| t.tag == f.name);
            let colour = if f.id == s.form { GOLD } else if tagged { GREEN } else { WHITE };
            if colour == WHITE {
                p.s.fill([x, y + h, w, 2], STEEL);
            } else {
                p.cell([x, y, w, h], colour);
            }
            if slim {
                p.title(f.name, x + unit, y + unit, colour, w / 2);
                p.words(f.lasts, x + w - unit, y + unit, CYAN, w * 2 / 5, 1.0);
                let under = y + unit + 10 * p.head;
                let under = p.lines(&use_of(f.r#use, shoot), x + unit, under, colour, w - 2 * unit);
                if under + line < y + h {
                    p.words(f.opens, x + unit, under, CYAN, w - 2 * unit, 0.0);
                }
                continue;
            }
            let middle = y + (h - 7 * p.head) / 2;
            p.title(f.name, x + unit, middle, colour, p.mm(23.0));
            let (tx, wide) = (x + p.mm(26.0), w - p.mm(27.0));
            let ty = y + (h - 2 * line - unit) / 2;
            p.words(&use_of(f.r#use, shoot), tx, ty, colour, wide, 0.0);
            p.words(&format!("{}. {}", f.lasts, f.opens), tx, ty + line + unit, CYAN, wide, 0.0);
        }
        return;
    }
    let cols = [0.075, 0.27, 0.44, 0.625, 0.81].map(|c| pad + (c * w as f32).round() as i32);
    if !slim {
        for (i, name) in ["", "Hits", "Shots a s", "Reach", "Comes with"].iter().enumerate() {
            p.words(name, cols[i], pad, CYAN, w * 18 / 100, 0.0);
        }
    }
    let from = pad + line + unit;
    let row = (top - gap - from) as f32 / WEAPONS.len() as f32;
    for (i, g) in WEAPONS.iter().enumerate() {
        let [x, y, h] = [pad, (from as f32 + i as f32 * row).round() as i32, (row - 2.0) as i32];
        let tagged = swap.is_some_and(|t| t.kind == "weapon" && t.weapon == i as i32);
        let colour = if i as i32 == s.weapon { GOLD } else if tagged { GREEN } else { WHITE };
        if colour == WHITE {
            p.s.fill([x, y + h, w, 2], STEEL);
        } else {
            p.cell([x, y, w, h], colour);
        }
        let room = (h as f32 * 0.85).min(w as f32 * if slim { 0.12 } else { 0.065 });
        let k = (room as i32 / 16).max(1);
        p.tiles(ICONS + i as i32 * 4, [2, 2], x + p.mm(0.7), y + (h - 16 * k) / 2, k, None);
        if slim {
            let (tx, ty) = (x + w * 14 / 100, y + (h - 2 * line - p.mm(1.5)) / 2);
            p.words(g.name, tx, ty, colour, w * 45 / 100, 0.0);
            p.words(g.lasts, x + w - unit, ty, colour, w * 38 / 100, 1.0);
            let more = format!("Hits {}, {}, {}", g.harm, g.rate, g.reach.to_lowercase());
            let under = ty + line + p.mm(1.5);
            p.words(&more, tx, under, CYAN, w * 85 / 100 - unit, 0.0);
            continue;
        }
        let ty = y + (h - line) / 2;
        for (n, text) in [g.name, g.harm, g.rate, g.reach, g.lasts].iter().enumerate() {
            let next = cols.get(n + 1).copied().unwrap_or(pad + w);
            p.words(text, cols[n], ty, colour, next - cols[n] - unit, 0.0);
        }
    }
}

/// What the weapon in hand still has to do.
fn shots_for(s: &Status, g: &Guardian) -> String {
    let name = WEAPONS[s.weapon as usize].name;
    let hits = format!("{} {}", g.left, if g.left == 1 { "hit" } else { "hits" });
    match s.weapon {
        3 => format!("{name}: {hits}, about {} s on it", ((g.left + 14) / 15).max(1)),
        4 => {
            let after = if g.tip.contains("Orb") && g.left > 1 { (g.left >> 1) - 1 } else { g.left - 1 };
            format!("{name}: {} to {after}", g.left)
        }
        5 => format!("{name}: {hits}, by touching it"),
        1 => format!("{name}: {hits}, {} s held", ((g.left + 9) / 10).max(1)),
        _ => format!("{name}: {} {}", g.left, if g.left == 1 { "shot that hits" } else { "shots that hit" }),
    }
}

/// Whether the page has a button: while a guardian is up, and on a day that ends with one.
pub fn guardian_button(s: &Status, g: Option<&Guardian>) -> bool {
    g.is_some() || GUARDIANS.get(s.day).is_some()
}

pub fn guardian(p: &mut Draw, s: &Status, g: Option<&Guardian>, beat: bool) {
    let pad = p.mm(1.6);
    let at = foot(p);
    let [_, low, w, _] = at;
    let all = GUARDIANS.get(s.day).map_or(&[][..], |all| *all);
    let step = (mdpages::ui::SMALL_HIGH + 5) * p.word;
    let Some(g) = g else {
        p.title("Guardian", pad, pad, GOLD, w);
        let why = if all.is_empty() { "No guardian ends this day: look for the way out." } else { "Its strength shows here when you meet it." };
        let top = pad + 12 * p.head;
        let mut y = p.lines(why, pad, top, WHITE, w);
        if all.is_empty() {
            return;
        }
        p.row(at, &[(if beat { "Hide the guardian" } else { "Show the guardian" }, beat)]);
        if !beat {
            return;
        }
        for one in all {
            y += p.mm(2.0);
            p.title(one.name, pad, y, RED, w * 7 / 10);
            p.words(&format!("{} hits", one.full[s.level as usize]), pad + w, y, WHITE, w * 3 / 10, 1.0);
            let under = y + 11 * p.head;
            y = p.lines(one.tip, pad, under, WHITE, w);
        }
        return;
    };
    p.title(g.name, pad, pad, RED, w);
    let top = pad + 12 * p.head;
    let lines = if !beat { 1.2 } else if p.slim(w) { 7.4 } else { 4.4 };
    let high = low - top - (lines * step as f32) as i32 - 2 * step - p.mm(5.0);
    let k = Draw::fits(&g.full.to_string(), w * 55 / 100, high);
    let wide = p.number(&g.left.to_string(), pad, top, k);
    let (x, under) = (pad + wide + p.mm(2.0), top + 16 * k);
    p.words("hits left", x, under - (2.6 * step as f32) as i32, WHITE, w - wide, 0.0);
    p.words(&format!("of {}", g.full), x, under - (1.3 * step as f32) as i32, WHITE, w - wide, 0.0);
    let mut y = under + p.mm(2.0);
    let colour = if g.left * 4 <= g.full { RED } else { GOLD };
    p.bar([pad, y, w, p.mm(4.5)], g.left as f32 / g.full as f32, colour);
    y += p.mm(6.5);
    p.words(&shots_for(s, g), pad, y, GOLD, w, 0.0);
    if beat {
        y += step;
        let (open, colour) = if g.open { ("Shots do harm now.", GREEN) } else { ("Shots do nothing now.", RED) };
        p.words(open, pad, y, colour, w, 0.0);
        p.lines(g.tip, pad, y + step, WHITE, w);
    }
    p.row(at, &[(if beat { "Hide how to beat it" } else { "How to beat it" }, beat)]);
}

/// The tally as it would be if the day ended now ($17774): what it is for, the points, and what would bring more.
fn tally(s: &Status) -> Vec<(&'static str, u32, String)> {
    let mut lines = vec![("The day", DAY_POINTS[s.day as usize] as u32, String::new())];
    if s.day == 15 {
        lines.push(("Lives", (s.lives + 1) as u32 * 1000, "1000 each".into()));
    }
    if s.photons_of == 0 && s.sets_of == 0 {
        return lines;
    }
    let share = |n: i32, of: i32| if n >= of { 15000 } else { (n * 100 / of) as u32 * 100 };
    let none = s.photons == 0;
    let photons = if none { 20000 } else { share(s.photons, s.photons_of) };
    lines.push(("Time left", (s.seconds / 60 * 1000 + s.seconds % 60 * 10) as u32, "1000 a minute".into()));
    lines.push(("TV sets", share(s.sets, s.sets_of), "All: 15000".into()));
    lines.push(("Photons", photons, if none { "One taken: 0" } else { "All: 15000" }.into()));
    lines.push(("No shot fired", if s.fired { 0 } else { 50000 }, if s.fired { "Fired" } else { "Do not shoot" }.into()));
    lines
}

pub fn points(p: &mut Draw, s: &Status, more: bool) {
    let (pad, gap) = (p.mm(1.6), p.mm(1.1));
    let at = foot(p);
    let [_, low, w, _] = at;
    let line = p.line();
    let need = s.next_life.saturating_sub(s.score);
    let high = line * 2 + p.mm(5.0);
    p.cell([pad, pad, w, high], GOLD);
    let k = Draw::fits(&need.to_string(), w * 2 / 5, high - p.mm(2.4));
    let x = pad + p.mm(1.5);
    let end = x + p.number(&need.to_string(), x, pad + (high - 16 * k) / 2, k) + p.mm(2.0);
    let photons = need.div_ceil(10 * s.times as u32);
    let room = pad + w - end - p.mm(1.0);
    p.words("points to the next life", end, pad + p.mm(1.7), WHITE, room, 0.0);
    let mut how = format!("{photons} {}", if photons == 1 { "photon" } else { "photons" });
    if s.times > 1 {
        how += &format!(" at x{}", s.times);
    }
    p.words(&how, end, pad + p.mm(3.2) + line, GOLD, room, 0.0);
    let lines = tally(s);
    let mut y = pad + high + p.mm(2.0);
    p.title("If the day ended now", pad, y, CYAN, w);
    y += 8 * p.head + gap;
    let row = (p.unit * 11.0).min((low - gap - y) as f32 / (lines.len() + 1) as f32);
    let together = ("Together", lines.iter().map(|l| l.1).sum(), if s.photons_of != 0 { "No multiplier".into() } else { String::new() });
    let count = lines.len();
    for (i, (name, n, extra)) in lines.into_iter().chain([together]).enumerate() {
        let colour = if i == count { GOLD } else { WHITE };
        let top = y + (i as f32 * row).round() as i32;
        let middle = top + (row as i32 - line) / 2;
        p.s.fill([pad, top + row as i32 - 2, w, 2], STEEL);
        p.words(name, pad, middle, colour, w * 36 / 100, 0.0);
        let text = n.to_string();
        let size = ((row as i32 - 6) / 16).min(p.word).max(1);
        let x = pad + w * 6 / 10 - Draw::number_width(&text, size);
        p.number(&text, x, top + (row as i32 - 16 * size) / 2, size);
        if more {
            p.words(&extra, pad + w * 64 / 100, middle, GREEN, w * 36 / 100, 0.0);
        }
    }
    p.row(at, &[(if more { "Hide what brings more" } else { "What brings more" }, more)]);
}
