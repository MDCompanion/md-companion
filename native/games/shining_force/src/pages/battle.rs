// SPDX-License-Identifier: GPL-3.0-only
//! The Battle page: the field in the game's own pictures with where each side can go and strike, and beside it who acts, who
//! is aimed at, and what a blow or a spell would do.

use super::map::unit_name;
use super::style::{line, span, P};
use super::{figure_name, Sight};
use crate::field::{Battle, Field, Span, UnitFacts};
use crate::story::win_words;
use crate::units::Combatant;
use mdpages::ui::{Colour, Own, Pen, PictureId};

const GOLD: Colour = [0xff, 0xe0, 0x86, 255];
const WHITE: Colour = [255; 4];
const BLACK: Colour = [0, 0, 0, 255];
/// Where a foe can strike or go, and where none can.
const RISKY: Colour = [0xff, 0x6a, 0x50, 255];
const SAFE: Colour = [0x82, 0xc8, 0xff, 255];
/// The foes whose fall ends the battle.
const LEADER: Colour = [0xff, 0x50, 0xff, 255];

const ILLS: [(i32, &str); 8] = [
    (1, "Poisoned"),
    (2, "Asleep"),
    (0x30, "Confused"),
    (0xc0, "Silenced"),
    (0x300, "Quick"),
    (0xc00, "Slow"),
    (0x3000, "Boosted"),
    (0xc000, "Shielded"),
];

fn unit_lines(p: &mut P, s: Sight, u: &Combatant) {
    p.say("h3", &[if u.enemy { "bad" } else { "" }], &unit_name(s, u));
    let magic = if u.max_mp > 0 { format!("MP {}", u.mp) } else { String::new() };
    line(p, "span", (&format!("HP {}/{}", u.hp, u.max_hp), ""), (&magic, ""));
    line(p, "span", (&format!("AT {}  DF {}", u.attack, u.defence), ""), (&format!("MV {}", u.r#move), ""));
    let ills: Vec<&str> = ILLS.iter().filter(|(bits, _)| u.status & bits != 0).map(|(_, word)| *word).collect();
    if !ills.is_empty() {
        p.say("p", &["gold"], &ills.join(", "));
    }
}

/// "A blow: 6-8 ... 4-6 left", green for a foe that falls and red for one of ours.
fn does(p: &mut P, what: &str, to: &Combatant, hit: Span) {
    let left = [(to.hp - hit[1]).max(0), (to.hp - hit[0]).max(0)];
    let end = if left[1] == 0 {
        ("falls", if to.enemy { "good" } else { "bad" })
    } else if left[0] == 0 {
        ("may fall", "gold")
    } else {
        (&*format!("{} left", span(left)), "gold")
    };
    line(p, "span", (&format!("{what}: {}", span(hit)), ""), end);
}

fn aim(p: &mut P, s: Sight, f: &Field, b: &Battle, me: Option<&Combatant>, to: &Combatant, facts: &UnitFacts) {
    unit_lines(p, s, to);
    if let Some((me, c)) = me.zip(f.forecast.as_ref()) {
        does(p, "A blow", to, c.hit);
        if me.critical > 0 || facts.dodges > 3 {
            let double = if me.critical > 0 { format!("Double {}%", me.critical) } else { String::new() };
            let dodges = if facts.dodges > 3 { format!("Dodges {}%", facts.dodges) } else { String::new() };
            line(p, "span", (&double, ""), (&dodges, "bad"));
        }
    }
    for cast in &b.spells {
        let name = format!("{} {}", cast.name, cast.level);
        if cast.heals {
            line(p, "span", (&name, ""), (&format!("+{}", span(cast.does)), "good"));
        } else if facts.shielded {
            line(p, "span", (&name, ""), ("shielded", "bad"));
        } else {
            does(p, &name, to, cast.does);
        }
        if !cast.can {
            p.say("p", &["bad"], &format!("Needs {} MP", cast.cost));
        }
    }
    if !to.enemy {
        return;
    }
    if !facts.weak.is_empty() {
        p.say("p", &["good"], &format!("Weak to {}", facts.weak.join(", ")));
    }
    if !facts.resists.is_empty() {
        p.say("p", &[], &format!("Resists {}", facts.resists.join(", ")));
    }
    let reach = facts.reach;
    if reach.far > 1 {
        let from = if reach.near == reach.far { String::new() } else { format!("{} to ", reach.near) };
        p.say("p", &[], &format!("Strikes {from}{} away", reach.far));
    }
    if let Some(c) = &f.forecast {
        line(p, "span", ("Its own blow", ""), (&span(c.answer), "bad"));
    }
}

/// Which foes could strike the square under the cursor, those alike in one line.
fn threats(p: &mut P, s: Sight, f: &Field, b: &Battle) {
    if b.threats.is_empty() {
        return p.say("p", &["good"], "No foe can strike here.");
    }
    p.say("p", &["bad"], "Can strike here:");
    let mut seen: Vec<(String, String, i32)> = Vec::new();
    for t in &b.threats {
        let name = f.unit(t.slot).map_or(String::new(), |u| unit_name(s, u));
        let hit = if t.far { "magic".into() } else { span(t.hit) };
        match seen.iter_mut().find(|(n, h, _)| (n, h) == (&name, &hit)) {
            Some((.., count)) => *count += 1,
            None => seen.push((name, hit, 1)),
        }
    }
    for (name, hit, count) in &seen {
        line(p, "span", (&if *count > 1 { format!("{name} x{count}") } else { name.clone() }, ""), (hit, "bad"));
    }
    let blows: Vec<i32> = b.threats.iter().filter(|t| !t.far).map(|t| t.hit[1]).collect();
    if blows.len() > 1 {
        line(p, "span", ("All of them", ""), (&format!("up to {}", blows.iter().sum::<i32>()), "bad"));
    }
}

fn told(p: &mut P, s: Sight, f: &Field) {
    let win = win_words(s.v.place.map_or(0, |place| place.battle));
    let Some(b) = &f.battle else { return p.say("p", &[], &win) };
    let of = |facts: &Option<UnitFacts>| facts.as_ref().and_then(|facts| f.unit(facts.slot));
    let (me, other) = (of(&b.acting), of(&b.aimed));
    if me.is_none() && other.is_none() {
        p.say("p", &[], "Nobody's turn yet.");
        return p.say("p", &["gold"], &win);
    }
    if let Some(me) = me {
        unit_lines(p, s, me);
    }
    if let Some((to, facts)) = other.zip(b.aimed.as_ref()) {
        return aim(p, s, f, b, me, to, facts);
    }
    if me.is_some_and(|me| !me.enemy) {
        threats(p, s, f, b);
    }
    p.say("p", &["gold"], &win);
}

/// What the page's colours mean, those on it now.
fn key(p: &mut P, f: &Field) {
    let Some(b) = &f.battle else { return };
    if b.foe.is_some() {
        p.say("p", &["risky"], "It can go here");
        p.say("p", &["strike"], "It can strike here");
    } else if f.reach.is_some() {
        p.say("p", &["risky"], "A foe can strike");
        p.say("p", &["safe"], "Out of their reach");
    }
    if b.aimed.is_some() {
        return;
    }
    if !b.leaders.is_empty() {
        p.say("p", &["leader"], "Victory target");
    }
    if !b.ways_out.is_empty() {
        p.say("p", &["white"], "Max can leave here");
    }
}

/// The part of the field shown, in squares of `side` pixels.
#[derive(Clone, Copy)]
struct Part {
    side: f32,
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

/// All of the field where its squares stay big enough, otherwise what is round the cursor.
fn part(f: &Field, width: f32, height: f32) -> Part {
    let side = (width / f.width as f32).min(height / f.height as f32).floor().clamp(36.0, 60.0);
    let (w, h) = (f.width.min((width / side) as i32), f.height.min((height / side) as i32));
    let from = |at: i32, shown: i32, all: i32| (at - shown / 2).min(all - shown).max(0);
    Part { side, x: from(f.x, w, f.width), y: from(f.y, h, f.height), w, h }
}

fn draw(pen: &mut Pen, s: Sight, f: &Field, part: Part, figures: &[Option<PictureId>]) {
    let Part { side, x: left, y: top, w, h } = part;
    pen.fill(0.0, 0.0, w as f32 * side, h as f32 * side, [0x1c, 0x2a, 0x38, 255]);
    let at = |x: i32, y: i32| {
        let inside = (left..left + w).contains(&x) && (top..top + h).contains(&y);
        inside.then_some(((x - left) as f32 * side, (y - top) as f32 * side))
    };
    if let Some(ground) = &s.pages.reader.ground {
        let whole = [-left as f32 * side, -top as f32 * side, f.width as f32 * side, f.height as f32 * side];
        pen.within([0.0, 0.0, w as f32 * side, h as f32 * side], |pen| pen.land(&ground.land, None, whole, BLACK));
    }
    let tint = |pen: &mut Pen, (x, y): (f32, f32), fill: Colour, edge: Colour| {
        pen.fill(x, y, side, side, fill);
        pen.edge(x + 1.0, y + 1.0, side - 2.0, side - 2.0, 1.0, edge);
    };
    let battle = f.battle.as_ref();
    for (x, y) in (top..top + h).flat_map(|y| (left..left + w).map(move |x| (x, y))) {
        let (i, Some(place)) = ((y * f.width + x) as usize, at(x, y)) else { continue };
        if let Some(foe) = battle.and_then(|b| b.foe.as_ref()) {
            match foe[i] {
                0 => {}
                n if n & 1 != 0 => tint(pen, place, [255, 60, 30, 107], RISKY),
                _ => tint(pen, place, [255, 150, 60, 66], [255, 150, 60, 128]),
            }
        } else if f.reach.as_ref().is_some_and(|r| r.squares.get(i).is_some_and(|b| b & 2 != 0)) {
            let risky = battle.and_then(|b| b.risk.as_ref()).is_some_and(|risk| risk[i] != 0);
            let (fill, edge) = if risky { ([255, 60, 30, 87], RISKY) } else { ([70, 150, 255, 97], SAFE) };
            tint(pen, place, fill, edge);
        }
    }
    let ways = battle.into_iter().flat_map(|b| &b.ways_out).map(|&(x, y)| (x, y, WHITE));
    let chests = s.v.chests.iter().filter(|c| s.pages.secrets && !c.open).map(|c| (c.x, c.y, GOLD));
    for (x, y, colour) in ways.chain(chests) {
        if let Some((x, y)) = at(x, y) {
            let (from, size) = (side * 0.25, side * 0.5);
            pen.fill(x + from, y + from, size, size, BLACK);
            pen.fill(x + from + 2.0, y + from + 2.0, size - 4.0, size - 4.0, colour);
        }
    }
    for u in &f.units {
        let Some((x, y)) = at(u.x, u.y) else { continue };
        pen.fill(x, y, side, side, if u.enemy { [225, 60, 20, 153] } else { [20, 90, 235, 153] });
        if let Some(Some(figure)) = figures.get(u.slot as usize) {
            pen.picture(*figure, x, y, side, side);
        }
        let high = (side / 8.0).round().max(4.0);
        let share = if u.max_hp > 0 { u.hp as f32 / u.max_hp as f32 } else { 0.0 };
        let colour = if share <= 0.25 { [0xff, 0x5a, 0x4a, 255] } else if share <= 0.5 { [0xee, 0xcc, 0x44, 255] } else { [0x56, 0xd3, 0x64, 255] };
        pen.fill(x, y + side - high, side, high, BLACK);
        pen.fill(x + 1.0, y + side - high + 1.0, ((side - 2.0) * share).round().max(1.0), high - 2.0, colour);
    }
    let thick = (side / 14.0).round().max(2.0);
    let leaders = battle.into_iter().flat_map(|b| &b.leaders).filter_map(|&slot| f.unit(slot)).map(|u| (u.x, u.y, LEADER));
    for (x, y, colour) in leaders.chain([(f.x, f.y, WHITE)]) {
        if let Some((x, y)) = at(x, y) {
            pen.edge(x, y, side, side, thick, colour);
        }
    }
}

pub fn battle<'a>(p: &mut P<'a>, s: Sight<'a>) {
    p.el("div", &["sf1 page two"], |p| {
        let Some(f) = &s.v.field else {
            return p.say("p", &[], "The field, the two who meet and what a blow would do show here in a battle.");
        };
        let reader = &s.pages.reader;
        let figures: Vec<_> = (0..reader.figures.len()).map(|slot| s.room.picture(&figure_name(reader.set, slot))).collect();
        let part = part(f, s.room.width * 0.56, s.room.height);
        let own = Own { width: Some(part.w as f32 * part.side), height: Some(part.h as f32 * part.side), ..Own::default() };
        p.el("div", &["ground"], |p| p.sized("div", &["field"], own, |p| p.drawing(&[], move |pen| draw(pen, s, f, part, &figures))));
        p.el("div", &["told"], |p| {
            told(p, s, f);
            key(p, f);
        });
    });
}
