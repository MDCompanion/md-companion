// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the place walked through, as far as it was seen, in the game's own tiles; in a battle a plain board of the
//! field with the order of turns, and what its colours mean.

use super::style::{button, span, P};
use super::{Ask, Sight};
use crate::field::{Field, Span};
use crate::ground::SQUARE;
use crate::units::Combatant;
use mdpages::map::{Follow, Map, Open};
use mdpages::ui::{Colour, Own, Pen};
use mdpages::Act;

const GOLD: Colour = [0xff, 0xe0, 0x86, 255];
const DARK: Colour = [0x24, 0x18, 0x20, 255];
const OURS: Colour = [0x78, 0xd7, 0xff, 255];
const FOE: Colour = [0xff, 0x93, 0x7b, 255];

pub fn unit_name(s: Sight, u: &Combatant) -> String {
    if u.enemy {
        return s.tables.classes.get(u.class_id as usize).cloned().unwrap_or_else(|| format!("Foe {}", u.entity + 1));
    }
    s.v.members.iter().find(|m| m.id == u.entity).map_or("Ally".into(), |m| m.name.clone())
}

fn slot_name(s: Sight, f: &Field, slot: i32) -> String {
    f.unit(slot).map_or(String::new(), |u| unit_name(s, u))
}

/// "Now Max, then Goblin, Luke" for the rest of the round; None before the round is known.
pub fn turn_line(s: Sight, f: &Field, most: usize) -> Option<String> {
    let names: Vec<String> = f.turns.iter().take(most).map(|&slot| slot_name(s, f, slot)).collect();
    let (now, next) = names.split_first()?;
    let more = if f.turns.len() > most { ", ..." } else { "" };
    Some(if next.is_empty() { format!("Now {now}, last this round") } else { format!("Now {now}, then {}{more}", next.join(", ")) })
}

/// What the blow under the cursor would do, and the foe's own on its turn.
pub fn forecast_lines(s: Sight, f: &Field) -> Vec<String> {
    let Some(c) = &f.forecast else { return Vec::new() };
    let line = |lead: &str, from: i32, to: i32, hit: Span| {
        let hp = f.unit(to).map_or(0, |u| u.hp);
        let left = [(hp - hit[1]).max(0), (hp - hit[0]).max(0)];
        let end = if left[1] > 0 { format!("{} HP left", span(left)) } else { "defeated".into() };
        format!("{lead}: {} on {}: {} damage, {end}", slot_name(s, f, from), slot_name(s, f, to), span(hit))
    };
    vec![line("Attack", c.attacker, c.target, c.hit), line("On its own turn", c.target, c.attacker, c.answer)]
}

pub fn summary(f: &Field) -> String {
    let foes = f.units.iter().filter(|u| u.enemy).count();
    format!("{} allies, {foes} foes", f.units.len() - foes)
}

/// The unit under the cursor, or the land effect of an empty square.
pub fn cursor_line(s: Sight, f: &Field) -> String {
    let land = f.land.get((f.y * f.width + f.x) as usize).filter(|&&land| land >= 0).map_or(String::new(), |land| format!(", land {land}%"));
    match f.units.iter().find(|u| (u.x, u.y) == (f.x, f.y)) {
        None => format!("Cursor ({}, {}){land}", f.x, f.y),
        Some(u) => format!("{}: HP {}/{}, AT {} DF {} MV {}{land}", unit_name(s, u), u.hp, u.max_hp, u.attack, u.defence, u.r#move),
    }
}

/// What the board's colours mean, each in its colour.
pub fn key(p: &mut P, s: Sight, f: &Field) {
    p.say("div", &["ours"], "Blue circles: the Force");
    p.say("div", &["foes"], "Red squares: foes");
    p.say("div", &["gold"], &format!("Gold: the cursor ({}, {})", f.x, f.y));
    if let Some(reach) = &f.reach {
        p.say("div", &["ways"], &format!("Blue squares: where {} can stop", slot_name(s, f, reach.slot)));
    }
    p.say("div", &["land"], "Green: land effect 15%, bright green 30%");
    p.say("div", &["shut"], "Brown: no way through");
}

/// The colours of a square by its land effect, two for the checks of the board.
fn ground(land: i32) -> [Colour; 2] {
    match land {
        15 => [[0x2b, 0x58, 0x38, 255], [0x31, 0x61, 0x3f, 255]],
        30 => [[0x4a, 0x8a, 0x3c, 255], [0x52, 0x93, 0x42, 255]],
        -1 => [[0x4a, 0x3d, 0x33, 255], [0x43, 0x37, 0x2e, 255]],
        _ => [[0x1c, 0x2a, 0x38, 255], [0x26, 0x37, 0x46, 255]],
    }
}

/// The field in squares of whole pixels within `room`. `full`: all of it, larger, with the order of turns; otherwise as far as
/// the units stand.
pub fn board<'a>(p: &mut P<'a>, f: &'a Field, room: [f32; 2], unit: f32, full: bool) {
    let end = |length: i32, cursor: i32, at: fn(&Combatant) -> i32| {
        let all = if full && length <= 64 { length - 2 } else { 0 };
        f.units.iter().map(at).fold(cursor.max(all), i32::max) + 2
    };
    let (columns, rows) = (end(f.width, f.x, |u| u.x), end(f.height, f.y, |u| u.y));
    let most = if full { 10.0 } else { 6.0 } * unit;
    let side = (room[0] / columns as f32).min(room[1] / rows as f32).min(most).floor().max(1.0);
    let own = Own { width: Some(columns as f32 * side), height: Some(rows as f32 * side), ..Own::default() };
    p.sized("div", &["field"], own, |p| p.drawing(&[], move |pen| squares(pen, f, [columns, rows], side, full)));
}

fn squares(pen: &mut Pen, f: &Field, [columns, rows]: [i32; 2], side: f32, full: bool) {
    let at = |n: i32| n as f32 * side;
    for (x, y) in (0..rows).flat_map(|y| (0..columns).map(move |x| (x, y))) {
        let inside = x < f.width && y < f.height;
        let i = (y * f.width + x) as usize;
        let land = f.land.get(i).copied().filter(|_| inside).unwrap_or(0);
        pen.fill(at(x), at(y), side, side, ground(land)[(x + y) as usize % 2]);
        if f.reach.as_ref().is_some_and(|r| x < f.width && r.squares.get(i).is_some_and(|b| b & 2 != 0)) {
            pen.fill(at(x) + 1.0, at(y) + 1.0, side - 2.0, side - 2.0, [96, 150, 255, 140]);
        }
    }
    // On the whole board they fill their squares, to carry their numbers.
    let edge = if full { 0.02 } else { 0.15 } * side;
    for u in &f.units {
        if u.enemy {
            pen.fill(at(u.x) + edge, at(u.y) + edge, side - 2.0 * edge, side - 2.0 * edge, FOE);
        } else {
            pen.circle(at(u.x) + side / 2.0, at(u.y) + side / 2.0, side * if full { 0.5 } else { 0.39 }, 0.0, OURS);
        }
    }
    if full && side >= 9.0 {
        for (n, u) in (1..=9).zip(f.turns.iter().filter_map(|&slot| f.unit(slot))) {
            let (words, size) = (n.to_string(), (side * 1.1).round());
            let wide = pen.width_of(&words, size);
            pen.text(&words, at(u.x) + (side - wide) / 2.0, at(u.y) + side * 0.5 + size * 0.36, size, [0x10, 0x18, 0x20, 255]);
        }
    }
    pen.edge(at(f.x), at(f.y), side, side, (side / 10.0).round().max(1.0), GOLD);
}

fn battlefield<'a>(p: &mut P<'a>, s: Sight<'a>, f: &'a Field) {
    p.el("div", &["sf1 page two"], |p| {
        p.el("div", &["ground"], |p| board(p, f, [s.room.width * 0.532, s.room.height * 0.988], s.room.unit, true));
        p.el("div", &["told"], |p| {
            p.say("b", &[], &f.objective.map_or_else(|| summary(f), String::from));
            let forecast = forecast_lines(s, f);
            forecast.iter().for_each(|words| p.say("div", &[], words));
            p.say("div", &[], &cursor_line(s, f));
            if let Some(turns) = turn_line(s, f, usize::MAX) {
                p.say("div", &[], &turns);
                p.say("div", &[], "Numbers: turn order this round, 1 acts now");
            }
            key(p, s, f);
            if !forecast.is_empty() {
                p.say("div", &[], "Damage as the game rolls it (80% to 100%); a critical hit does twice as much, a dodge none. Nobody strikes back.");
            }
        });
    });
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>) {
    if let Some(f) = &s.v.field {
        return battlefield(p, s, f);
    }
    let reader = &s.pages.reader;
    let Some((town, unseen)) = reader.town.as_ref().zip(reader.unseen.as_ref()) else {
        return p.el("div", &["sf1"], |p| p.say("div", &[], "Waiting for the map."));
    };
    let middle = |x: i32, y: i32| [x, y].map(|n| (n * SQUARE + SQUARE / 2) as f32);
    let me = middle(reader.leader.0, reader.leader.1);
    let closed = s.v.chests.iter().filter(|c| s.pages.secrets && !c.open);
    let chests: Vec<[f32; 2]> = closed.map(|c| middle(c.x, c.y)).collect();
    let (view, room) = (&s.pages.view, s.room);
    p.el("div", &["sf1"], |p| {
        p.el("div", &["pick"], |p| {
            button(p, "", Ask::Centre, "Centre");
            button(p, "", Ask::Fit, "Fit");
        });
        p.el("div", &["view"], |p| {
            p.grip(&[], Act::Do(Ask::Map), move |pen| {
                let place = town.key.split(' ').next().unwrap_or("");
                let map = Map { unseen: Some(unseen), follow: Follow::Never, ..Map::new(place, &town.land, Some(me), Open::Fit) };
                view.draw(pen, room.now, &map, |pen, at| {
                    let scale = at.scale[0];
                    for &chest in &chests {
                        let [x, y] = at.to(chest);
                        let half = (scale * 8.0).max(5.0 * room.ratio);
                        pen.fill(x - half - 2.0, y - half - 2.0, 2.0 * half + 4.0, 2.0 * half + 4.0, [0, 0, 0, 255]);
                        pen.fill(x - half, y - half, 2.0 * half, 2.0 * half, [0xff, 0xb0, 0x20, 255]);
                    }
                    let Some([x, y]) = at.target.map(|t| at.to(t)) else { return };
                    let radius = (scale * 9.0).max(6.0 * room.ratio);
                    pen.circle(x, y, radius, 0.0, GOLD);
                    pen.circle(x, y, radius + room.ratio, 2.0 * room.ratio, DARK);
                });
            });
        });
    });
}
