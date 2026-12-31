// SPDX-License-Identifier: GPL-3.0-only
//! The pages that are written: Status, Goals, Gear, Life Stocks and the shop. `Writer::fit` tries each until everything on
//! it finds room.

use super::map::shade;
use super::Guide;
use crate::status::{FoeRow, GearRow, GearView, RoomView, Shop, StockArea, StocksView};
use crate::story::{Place, WayView};
use crate::view::{LandViews, Story};
use mdpages::ui::{thousands, Colour};
use shared::writer::{Para, Writer, GAIN, GOLD, LOSS, SKY};

type W<'w, 'p, 'a> = &'w mut Writer<'p, 'a>;

const WHITE: Colour = [255; 4];
const BLACK: Colour = [0, 0, 0, 255];

fn count(n: impl ToString + PartialEq<i32>, one: &str) -> String {
    let s = if n == 1 { "" } else { "s" };
    format!("{} {one}{s}", n.to_string())
}

/// From the top of a heading's letters to where smaller ones on the same line begin.
pub fn beside(p: &Writer) -> f32 {
    ((p.head() - p.body()) * 1.1).round()
}

/// Keep the figures aligned. A long name takes its own line instead of running into a price or heart count.
fn row(p: W, words: [&str; 4], ends: [f32; 4], colours: [Option<Colour>; 4]) -> bool {
    let gap = p.body() * 0.42;
    let widths = words.map(|s| p.measure(s));
    let mut fits = true;
    if p.y + p.line() > p.height() {
        return false;
    }
    if widths[0] + gap > ends[1] - widths[1] {
        fits = p.para(words[0], Para { colour: colours[0], ..Para::default() });
        if p.y + p.line() > p.height() {
            return false;
        }
    } else {
        p.text(words[0], 0.0, p.y, colours[0]);
    }
    let y = p.y;
    for i in 1..4 {
        fits &= ends[i] - widths[i] >= ends[i - 1] + gap;
        p.right(words[i], ends[i], y, colours[i]);
    }
    p.y += p.line();
    fits
}

/// What is worn, by name.
fn worn(gear: &GearView) -> String {
    let rows = gear.groups.iter().flat_map(|g| &g.rows);
    rows.filter(|r| r.worn).map(|r| &r.name[..]).collect::<Vec<_>>().join(", ")
}

pub fn status(p: W, v: &LandViews, room: &RoomView) -> bool {
    let mut fits = p.heading("Nigel");
    p.gap(0.3);
    let half = p.width() / 2.0 + p.body() * 0.5;
    let pair = |p: W, x: f32, label: &str, words: &str, colour: Option<Colour>| {
        let y = p.y;
        let at = p.text(&format!("{label} "), x, y, Some(GOLD));
        p.text(words, at, y, colour) <= if x == 0.0 { half - p.body() * 0.4 } else { p.width() }
    };
    let low = (room.health * 4 <= room.max).then_some(LOSS);
    fits &= pair(p, 0.0, "Health", &format!("{} / {}", room.health, room.max), low);
    fits &= pair(p, half, "Gold", &thousands(room.gold), None);
    p.y += p.line();
    fits &= pair(p, 0.0, "Room", &room.room.to_string(), None);
    fits &= pair(p, half, "Position", &format!("{}, {}", room.x, room.y), None);
    p.y += p.line();
    if let Some(eke) = v.eke {
        fits &= pair(p, 0.0, "EkeEke", &eke.left.to_string(), (eke.left == 0).then_some(LOSS));
        let heals = (eke.heals * 10.0 + 0.5).floor() / 10.0;
        let y = p.y;
        fits &= p.text(&format!("{heals} hearts each"), half, y, None) <= p.width();
        p.y += p.line();
    }
    if let Some(words) = v.gear.as_ref().map(worn).filter(|w| !w.is_empty()) {
        fits &= p.say(&words);
    }
    if let Some(way) = room.guide.as_ref().filter(|_| crate::tables::WAYPOINTS.get(room.room).is_some() || v.guide.is_some_and(|g| g.how)) {
        fits &= p.say_in(&way.hint, SKY);
    }
    if let Some(foes) = v.foes.as_ref().filter(|f| !f.is_empty()) {
        p.gap(0.4);
        let wide = p.width() - p.body() * 0.3;
        let ends = [0.0, wide * 0.6, wide * 0.8, wide];
        fits &= row(p, ["Foes here", "hearts", "blows", "harm"], ends, [Some(GOLD); 4]);
        for FoeRow { name, count, left, blows, harm } in foes {
            let name = if *count > 1 { format!("{name} x{count}") } else { name.to_string() };
            fits &= row(p, [&name, left, blows, harm], ends, [None; 4]);
        }
        fits &= p.say("Blows count hits before the bar fills. Harm is the most hearts one hit can cost you.");
    }
    fits
}

/// The room Nigel is in with the numbered places of a puzzle on it.
fn spots(p: W, room: &RoomView, spots: &[Place], top: f32, height: f32) {
    if p.trial {
        return;
    }
    let cells: Vec<_> = room.cells().collect();
    let edge = |of: fn(&(i32, i32, i32)) -> i32| (cells.iter().map(of).min().unwrap_or(0), cells.iter().map(of).max().unwrap_or(0));
    let ((left, right), (high, low)) = (edge(|c| 2 * (c.0 - c.1)), edge(|c| c.0 + c.1));
    let (left, right, high, low) = ((left - 2) as f32, (right + 2) as f32, high as f32, (low + 2) as f32);
    let k = (p.width() / (right - left)).min(height / (low - high));
    let middle = p.width() / 2.0;
    let at = |x: f32, y: f32| [middle + (2.0 * (x - y) - (left + right) / 2.0) * k, top + height / 2.0 + (x + y - (high + low) / 2.0) * k];
    for &(x, y, level) in &cells {
        let (x, y) = (x as f32, y as f32);
        let corners = [at(x, y), at(x + 1.0, y), at(x + 1.0, y + 1.0), at(x, y + 1.0)];
        p.pen.polygon(&corners, shade(170.0, 0.36, 0.24 + level as f32 * 0.03));
    }
    let [a, b] = at(room.x as f32 + 0.5, room.y as f32 + 0.5);
    let body = p.body();
    p.fill(a - body * 0.25, b - body * 0.25, body * 0.5, body * 0.5, WHITE);
    for s in spots {
        let [a, b] = at(s.x as f32 + 0.5, s.y as f32 + 0.5);
        let words = p.measure(&s.label);
        let wide = (words + body * 0.4).max(body * 0.9);
        p.fill(a - wide / 2.0, b - body * 0.65, wide, body * 1.3, GOLD);
        p.text(&s.label, a - words / 2.0, b - body * 0.55, Some(BLACK));
    }
}

/// The next goal, the way to it and what to do there, and the puzzle of this room. While an answer stands here `less`
/// leaves out what to do at the goal (1) and the way to it (2).
pub fn goals(p: W, v: &Story, room: Option<&RoomView>, guide: Guide, less: i32) -> bool {
    let mut whole = true;
    // Words set in a little.
    let say = |p: W, words: &str, colour: Option<Colour>| {
        let fits = p.para(words, Para { x: p.body() * 0.7, colour, ..Para::default() });
        p.gap(0.12);
        fits
    };
    let nothing = WayView::default();
    let (now, way) = (&v.now, v.way.as_ref().unwrap_or(&nothing));
    p.say_in(&format!("Next, {} of {} done", now.done, now.total), GOLD);
    p.heading(now.aim);
    p.gap(0.3);
    let help = now.help.as_ref();
    let answer = help.and_then(|h| h.answer.as_deref());
    let answers = guide.answer && (way.whole.is_some() || answer.is_some());
    if guide.how {
        if let Some(key) = v.key {
            whole &= say(p, key, None);
        }
        if less < 2 || !answers {
            whole &= say(p, way.way.as_deref().unwrap_or("Looking for the way."), Some(SKY));
        }
        if less < 1 || !answers {
            for line in now.how {
                whole &= say(p, line, None);
            }
        }
    } else {
        whole &= say(p, "Show how gives directions to your goal.", None);
    }
    if let Some(maze) = way.whole.as_ref().filter(|_| guide.how && guide.answer) {
        p.gap(0.3);
        p.say_in("The whole maze", GOLD);
        whole &= say(p, maze, Some(GAIN));
    }
    if let Some(help) = help {
        p.gap(0.3);
        whole &= p.say_in("This room", GOLD);
        if guide.how || guide.answer {
            whole &= say(p, &help.help, None);
        } else if answer.is_some() {
            whole &= say(p, "Try Show how for a hint or Show answer for the solution.", None);
        } else {
            whole &= say(p, "Choose Show how for a hint.", None);
        }
        if let Some(answer) = answer.filter(|_| guide.answer) {
            whole &= say(p, answer, Some(GAIN));
            if let Some(room) = room.filter(|_| !help.spots.is_empty()) {
                let left = p.height() - p.y - p.body() * 0.3;
                if left < p.body() * 6.0 {
                    whole = false;
                } else {
                    let top = p.y + p.body() * 0.2;
                    spots(p, room, &help.spots, top, left.min(p.body() * 11.0));
                }
            }
        }
    }
    whole
}

pub fn gear(p: W, v: &GearView, guide: Guide) -> bool {
    if guide.gear {
        p.say_in("Still to find, the next one first", GOLD);
        p.gap(0.2);
        if v.missing.is_empty() {
            return p.say_in("You have it all.", GAIN);
        }
        for m in &v.missing {
            // As many as fit whole: the rest move up as these are found.
            if !p.say(&format!("{}: {}.", m.name, m.r#where)) {
                break;
            }
            p.gap(0.12);
        }
        return true;
    }
    let half = p.width() / 2.0 + p.body() * 0.6;
    let wide = p.width() / 2.0 - p.body() * 0.6;
    let mut y = 0.0;
    let mut fits = true;
    for two in v.groups.chunks(2) {
        let (from, mut foot) = (y, y);
        for (i, group) in two.iter().enumerate() {
            let x = i as f32 * half;
            y = from;
            let head = p.head();
            let end = p.sized(group.title, x, y, None, head);
            if !group.note.is_empty() && end + p.body() + p.measure(group.note) <= x + wide {
                let y = y + beside(p);
                p.right(group.note, x + wide, y, Some(GOLD));
            }
            y += (p.head() * 1.25).round();
            for r in &group.rows {
                let colour = if r.worn { Some(GOLD) } else if r.has { None } else { Some(SKY) };
                let end = p.text(&r.name, x, y, colour);
                fits &= end + p.measure(r.figure) + p.body() * 0.4 <= x + wide;
                let figure = match r.dir {
                    1 if r.has => Some(GAIN),
                    -1 if r.has => Some(LOSS),
                    _ => colour,
                };
                p.right(r.figure, x + wide, y, figure);
                y += p.line();
            }
            foot = y.max(foot);
        }
        y = foot + p.body() * 0.3;
    }
    p.y = y;
    fits &= p.say("Gold is worn. White is in your bag. Blue is still to find.");
    for group in &v.groups {
        let now = group.rows.iter().find(|r| r.worn);
        let best: Option<&GearRow> = group.rows.iter().rfind(|r| r.has && r.dir > 0);
        if let (Some(now), Some(best)) = (now, best) {
            fits &= p.say_in(&format!("{}: {} now, {} after.", best.name, now.figure, best.figure), GAIN);
        }
    }
    p.say(&format!("A plain blow takes hearts: {} now, {} with four more Life Stocks.", v.blow[0], v.blow[1])) && fits
}

/// Rows of two columns, filled from top to bottom: what stands left and right in each, and its colour.
fn columns(p: W, rows: &[(String, String, Option<Colour>)]) -> bool {
    let half = p.width() / 2.0 + p.body() * 0.6;
    let wide = p.width() / 2.0 - p.body() * 0.6;
    let tall = rows.len().div_ceil(2);
    let mut fits = true;
    for (i, (left, right, colour)) in rows.iter().enumerate() {
        let x = if i < tall { 0.0 } else { half };
        let y = p.y + (i % tall) as f32 * p.line();
        let end = p.text(left, x, y, *colour);
        fits &= end + p.measure(right) + p.body() * 0.4 <= x + wide;
        p.right(right, x + wide, y, *colour);
    }
    p.y += tall as f32 * p.line();
    fits && p.y <= p.height()
}

pub fn life(p: W, v: &StocksView, here: Option<&str>, way: Option<&WayView>, guide: Guide) -> bool {
    let head = p.head();
    let end = p.sized("Life Stocks ", 0.0, 0.0, None, head);
    let y = beside(p);
    p.text(&format!("{} of {} found", v.found, v.total), end, y, Some(GOLD));
    p.y = (p.head() * 1.25).round();
    let mut fits = true;
    if guide.life {
        match v.areas.iter().find(|a| Some(a.name) == here) {
            None => drop(p.say("None lies in this place.")),
            Some(a) if a.found == a.total => drop(p.say("You have all of them here.")),
            Some(a) => {
                p.say(&format!("{} left here, pink on the Area page. The nearest:", count(a.total - a.found, "Life Stock")));
                p.say_in(way.and_then(|w| w.way.as_deref()).unwrap_or("Looking for the way."), SKY);
                fits = p.say("Some come only after work in their room, or need gear found later.");
            }
        }
        p.gap(0.3);
        p.say_in("For sale", GOLD);
        let shop = |s: &crate::status::StockShop| {
            let words = if s.sold { "bought".into() } else { format!("{} gold", thousands(s.price)) };
            (s.place.to_string(), words, s.sold.then_some(GAIN))
        };
        fits &= columns(p, &v.shops.iter().map(shop).collect::<Vec<_>>());
        return p.say("Kelketo stands by the way to Destel, Greedly by the way to the lake.") && fits;
    }
    p.say_in("In chests", GOLD);
    let open: Vec<&StockArea> = v.areas.iter().filter(|a| a.found < a.total).collect();
    let area = |a: &&StockArea| (a.name.to_string(), format!("{} of {}", a.found, a.total), (Some(a.name) == here).then_some(SKY));
    fits &= columns(p, &open.iter().map(area).collect::<Vec<_>>());
    let done = (v.areas.len() - open.len()) as i32;
    if done > 0 {
        fits &= p.say_in(&format!("All found in {}.", count(done, "place")), GAIN);
    }
    fits
}

pub fn shop(p: W, v: &Shop) -> bool {
    let head = p.head();
    let end = p.sized("For sale ", 0.0, 0.0, None, head);
    let y = beside(p);
    p.text(&format!("you have {} gold", thousands(v.gold)), end, y, Some(GOLD));
    p.y = (p.head() * 1.3).round();
    let wide = p.width() - p.body() * 0.3;
    let ends = [0.0, wide * 0.54, wide * 0.72, wide];
    let mut fits = row(p, ["", "have", "price", "gold after"], ends, [Some(GOLD); 4]);
    p.gap(0.16);
    for r in &v.rows {
        let short = r.after < 0;
        let after = if short { format!("{} short", thousands(-r.after)) } else { thousands(r.after) };
        let colours = [Some(GOLD), None, short.then_some(LOSS), Some(if short { LOSS } else { GAIN })];
        fits &= row(p, [&r.name, &r.held, &thousands(r.price), &after], ends, colours);
        fits &= p.para(&r.does, Para { x: p.body() * 0.7, ..Para::default() });
        p.gap(0.2);
    }
    fits
}
