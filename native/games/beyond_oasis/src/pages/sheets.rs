// SPDX-License-Identifier: GPL-3.0-only
//! The written pages: the foes in the room, the weapons with their moves, and the spirits' gems. Each returns whether all
//! of it found room.

use super::area::SPIRIT_COLOURS;
use crate::guide::{ArmsView, FoesView, GemsView, Guide};
use crate::status::SPIRITS;
use mdpages::ui::Colour;
use shared::writer::{Para, Writer, GAIN, GOLD, LOSS, SKY};

/// Words in columns: the first from the left edge, the others ending at theirs. False when there is no room for them.
fn row(p: &mut Writer, words: [&str; 4], ends: [f32; 3], colour: Option<Colour>) -> bool {
    if p.y + p.body() > p.height() {
        return false;
    }
    let y = p.y;
    p.text(words[0], 0.0, y, colour);
    words[1..].iter().zip(ends).for_each(|(words, end)| p.right(words, end, y, colour));
    p.y += p.line();
    true
}

pub fn foes(p: &mut Writer, v: &FoesView, guide: Guide) -> bool {
    let mut fits = p.say_in(&format!("In hand: {}, takes {} a hit", v.weapon, v.harm), GOLD);
    let low = v.hp * 4 <= v.hp_max;
    fits &= p.para(&format!("Ali: {} of {} health", v.hp, v.hp_max), Para { colour: low.then_some(LOSS), ..Para::default() });
    p.gap(0.5);
    let big = v.rows.iter().position(|r| r.guardian);
    if let Some(big) = big.map(|i| &v.rows[i]) {
        let (y, wide, head) = (p.y, p.width(), p.head());
        p.sized(big.name, 0.0, y, None, head);
        let words = format!("{} of {}", big.hp, big.most);
        let long = p.measure_head(&words);
        p.sized(&words, wide - long, y, Some(GOLD), head);
        p.y += (head * 1.3).round();
        let (y, high) = (p.y, p.body() * 1.1);
        p.fill(0.0, y, wide, high, [0x3a, 0x10, 0x10, 255]);
        p.fill(0.0, y, wide * (big.hp as f32 / big.most as f32).clamp(0.0, 1.0), high, [0xe0, 0x40, 0x40, 255]);
        p.y += high + p.body() * 0.35;
        let harm = if big.harm.is_empty() { String::new() } else { format!(". One of its hits takes up to {}", big.harm) };
        fits &= p.say(&format!("{} hits to go{harm}", big.blows));
        p.gap(0.4);
    }
    if let Some(how) = v.how {
        if guide.boss {
            how.iter().for_each(|words| fits &= p.say_in(words, GAIN));
        } else {
            fits &= p.say_in("Show how: how this guardian is beaten.", SKY);
        }
        p.gap(0.4);
    }
    if v.rows.is_empty() {
        fits &= p.say("No foes in this room.");
    }
    let rest: Vec<_> = v.rows.iter().enumerate().filter(|(i, _)| Some(*i) != big).map(|(_, r)| r).collect();
    if !rest.is_empty() {
        let ends = [0.58, 0.78, 1.0].map(|share| p.width() * share);
        fits &= row(p, ["Foes here", "health", "hits", "harm"], ends, Some(GOLD));
        for r in rest {
            let name = if r.count > 1 { format!("{} x{}", r.name, r.count) } else { r.name.into() };
            let harm = if r.harm.is_empty() { "?" } else { &r.harm };
            fits &= row(p, [&name, &format!("{}/{}", r.hp, r.most), &r.blows, harm], ends, None);
        }
        p.gap(0.3);
        fits &= p.say("Hits: yours to beat one. Harm: one plain hit of its.");
    }
    fits
}

pub fn arms(p: &mut Writer, v: &ArmsView, [a, b, c, _]: &[String; 4]) -> bool {
    let short = |harm: &str| harm.replace(" to ", "-");
    let mut fits = true;
    let (body, wide) = (p.body(), p.width());
    let half = wide / 2.0 + body * 0.5;
    let end = wide / 2.0 - body * 0.5;
    let top = p.y;
    let widest = v.rows.iter().map(|r| p.measure(&short(&r.harm))).fold(0.0, f32::max);
    let uses_end = (end * 0.76).min(end - widest - body * 0.3);
    p.text("Weapon", 0.0, top, Some(GOLD));
    p.right("uses", uses_end, top, Some(GOLD));
    p.right("harm", end, top, Some(GOLD));
    p.y += p.line();
    for r in &v.rows {
        let colour = if r.in_hand { Some(GOLD) } else { (!r.held).then_some(SKY) };
        let uses = match r.uses {
            _ if !r.held => "none".into(),
            Some(uses) => uses.to_string(),
            None if r.id == 1 => String::new(),
            None => "endless".into(),
        };
        let y = p.y;
        p.text(&r.name, 0.0, y, colour);
        p.right(&uses, uses_end, y, colour);
        p.right(&short(&r.harm), end, y, colour);
        p.y += p.line();
    }
    let left = p.y;
    p.y = top;
    p.text(if v.moves.is_empty() { "No moves with this" } else { "Moves" }, half, top, Some(GOLD));
    if !v.moves.is_empty() {
        p.right("harm", wide, top, Some(GOLD));
    }
    p.y += p.line();
    for m in &v.moves {
        let press = m.press.replace("{A}", a).replace("{B}", b).replace("{C}", c);
        let harm = short(&m.harm);
        let mut y = p.y;
        let mut harm_at = y;
        if half + p.measure(&format!("{press}: {} {harm}", m.does)) <= wide {
            let x = p.text(&format!("{press}: "), half, y, Some(SKY));
            p.text(m.does, x, y, None);
        } else {
            fits &= p.para(&press, Para { x: half, colour: Some(SKY), ..Para::default() });
            y = p.y;
            let end = p.text(m.does, half, y, None);
            // Beside the presses where it finds no room beside the words.
            if end + p.measure(&harm) + body * 0.3 <= wide {
                harm_at = y;
            }
        }
        p.right(&harm, wide, harm_at, None);
        p.y = y + p.line();
    }
    p.y = left.max(p.y) + body * 0.3;
    if let Some(near) = &v.near {
        let uses = match near.uses {
            0 => String::new(),
            255 => ", endless".into(),
            uses => format!(", {uses} uses"),
        };
        fits &= p.say_in(&format!("Lying here: {}{uses}. A hit takes {} now, {} with it.", near.name, near.now, near.harm), GAIN);
    }
    let bonus = if v.bonus > 0 { format!(", +{} harm", v.bonus) } else { String::new() };
    let more = v.next.as_ref().map_or(String::new(), |next| format!(" At {}: knife and swords +{}.", next.at, next.bonus));
    fits & p.say_in(&format!("Hearts: {} of 200{bonus}.{more}", v.hearts), GOLD)
}

/// A gem in its spirit's colour, as wide as `step` allows.
fn gem(p: &mut Writer, x: f32, y: f32, step: f32, spirit: usize) {
    let (body, side) = (p.body(), (p.body() * 0.64).min(step * 0.8));
    p.fill(x, y + body * 0.08, side, side, SPIRIT_COLOURS[spirit]);
}

/// `tight`: with its lines close together, so that the letters can stay large.
pub fn gems(p: &mut Writer, v: &GemsView, guide: Guide, tight: bool) -> bool {
    if tight {
        p.letters.line = 1.02;
    }
    if guide.gems { gems_left(p, v) } else { gems_held(p, v) }
}

fn gems_held(p: &mut Writer, v: &GemsView) -> bool {
    let mut fits = true;
    let (body, head, wide) = (p.body(), p.head(), p.width());
    for (i, r) in v.rows.iter().enumerate() {
        let y = p.y;
        gem(p, 0.0, y + head * 0.1, body, i);
        p.sized(r.spirit, body, y, None, head);
        let words = format!("{} of 15", r.count);
        let long = p.measure_head(&words);
        p.sized(&words, wide - long, y, Some(GOLD), head);
        p.y += (head * 1.25).round();
        let (y, each) = (p.y, wide / 15.0);
        for n in 0..15 {
            let colour = if n < r.count { SPIRIT_COLOURS[i] } else { [0x33, 0x30, 0x3d, 255] };
            p.fill(n as f32 * each + 2.0, y, each - 4.0, body * 0.5, colour);
        }
        p.y += body * 0.8;
        let mut next = r.next.clone();
        if let Some(first) = next.get_mut(..1) {
            first.make_ascii_uppercase();
            next.insert_str(0, ". ");
        }
        fits &= p.say(&format!("{}{next}.", r.now));
        p.gap(0.45);
    }
    fits &= p.say_in("Each gem also gives 5 spirit points.", GOLD);
    fits & p.say_in("Show where: the gems not taken yet, by place.", SKY)
}

fn gems_left(p: &mut Writer, v: &GemsView) -> bool {
    let mut fits = p.say_in(&format!("{} of {} known gems taken", v.found, v.total), GOLD);
    if let Some(short) = &v.short {
        fits &= p.say(short);
    }
    if let Some(nearest) = &v.nearest {
        fits &= p.say_in(&nearest.join(" "), GAIN);
    }
    p.gap(0.4);
    let (body, line) = (p.body(), p.line());
    let column = p.width() / 2.0 + body * 0.5;
    let tall = v.left.len().div_ceil(2);
    let top = p.y;
    for (i, l) in v.left.iter().enumerate() {
        let x = if i < tall { 0.0 } else { column };
        let y = top + (i % tall) as f32 * line;
        let end = p.text(l.area, x, y, None);
        let right = x + p.width() / 2.0 - body * 0.5;
        let step = (body * 0.85).min((right - end) / l.kinds.len() as f32);
        for (n, &kind) in l.kinds.iter().enumerate() {
            gem(p, right - (l.kinds.len() - n) as f32 * step, y, step, kind as usize);
        }
    }
    p.y = top + tall as f32 * line + body * 0.3;
    fits &= p.y <= p.height();
    let [blue, red, violet, green] = SPIRITS;
    fits & p.say(&format!("Blue {blue}, red {red}, violet {violet}, green {green}. Pink on the Area page."))
}
