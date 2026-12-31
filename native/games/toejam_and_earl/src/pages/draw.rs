// SPDX-License-Identifier: GPL-3.0-only
//! The pages of words: presents, status, Earthlings and food. Two players stand side by side.

use super::read::{self, Bag, Kind, Level, Near, Seen, Stats};
use super::tables::{Luck, FOLK, FOODS, PRESENTS, RANK_NAMES};
use super::{land, Ask, Pages, P};
use mdpages::ui::{when, Own};
use mdpages::{Act, Room};

pub const PLAYERS: [&str; 2] = ["ToeJam", "Earl"];

pub fn level_name(level: i32) -> String {
    match level {
        0 => "Secret Level 0".into(),
        26 => "Funkotron".into(),
        _ => format!("Level {level}"),
    }
}

fn luck_class(luck: Luck) -> &'static str {
    match luck {
        Luck::Good => "gain",
        Luck::Bad => "loss",
        Luck::Mixed => "mixed",
    }
}

fn text(p: &mut P, classes: &[&str], words: &str) {
    p.say("div", &[&["text"], classes].concat(), words);
}

/// A name on the left and a figure on the right, or below when they do not fit beside each other.
fn pair(p: &mut P, name: &str, figure: &str, colour: &str, figure_colour: &str) {
    p.el("div", &["pair"], |p| {
        p.say("span", &["own", colour], name);
        if !figure.is_empty() {
            p.say("span", &["figure", figure_colour], figure);
        }
    });
}

fn heading(p: &mut P, player: usize, right: &str) {
    p.el("div", &["pair"], |p| {
        p.say("span", &["head", when(player == 0, "one"), when(player == 1, "two")], PLAYERS[player]);
        p.say("span", &["figure", "orange"], right);
    });
}

fn section(p: &mut P, words: &str) {
    p.say("div", &["own", "orange", "section"], words);
}

/// One part for each, side by side.
fn beside<'a, T>(p: &mut P<'a>, list: &[T], mut draw: impl FnMut(&mut P<'a>, &T)) {
    p.el("div", &["beside"], |p| {
        for one in list {
            p.el("div", &["strip"], |p| draw(p, one));
        }
    });
}

fn wrapping(p: &mut P, room: &Room, look: Option<i32>) {
    if let Some(picture) = look.and_then(|look| room.picture(&land::wrap_name(look))) {
        let side = (land::WRAP_SIDE as f32 * (room.ratio * 2.0).round()).max(1.0);
        p.picture(&["wrap"], picture, side, side);
    }
}

fn bag(p: &mut P, room: &Room, bag: &Bag, together: bool, action: &str) {
    heading(p, bag.player, &format!("{} of 16 held", bag.used));
    if bag.items.is_empty() {
        text(p, &[], "No presents held");
    }
    let told = |id: Option<i32>, inside: Option<i32>, mystery: bool| id.or(inside).or(mystery.then_some(26));
    for it in &bag.items {
        let Some(id) = told(it.id, it.inside, it.mystery) else { continue };
        let facts = &PRESENTS[id as usize];
        let figure = [(it.count > 1).then(|| format!("x{}", it.count)), (it.seconds != 0).then(|| format!("{} s", it.seconds))];
        let figure = figure.into_iter().flatten().collect::<Vec<_>>().join(", ");
        p.el("div", &["entry"], |p| {
            wrapping(p, room, it.look);
            p.el("div", &["inner"], |p| {
                pair(p, read::present_name(id, together), &figure, luck_class(facts.luck), "");
                let lead = match facts.luck {
                    Luck::Good => "",
                    Luck::Bad => "Bad. ",
                    Luck::Mixed => "Good or bad. ",
                };
                // The present that joins two players lifts a single one a level.
                let what = if id == 12 && !together { "Up one level, if you have been higher" } else { facts.what };
                text(p, &[], &format!("{lead}{}", what.replace("{A}", action)));
            });
        });
    }
    let unknown: Vec<_> = bag.items.iter().filter(|it| told(it.id, it.inside, it.mystery).is_none()).collect();
    if unknown.is_empty() {
        return;
    }
    section(p, "Not known yet");
    // Only their wrappings and how many: what they can be stands under the list.
    p.el("div", &["wraps"], |p| {
        for it in unknown {
            p.el("div", &["held"], |p| {
                wrapping(p, room, it.look);
                if it.count > 1 {
                    p.say("span", &["text"], &format!("x{}", it.count));
                }
            });
        }
    });
}

fn presents(p: &mut P, room: &Room, s: &Seen, action: &str) {
    let together = s.bags.len() > 1;
    beside(p, &s.bags, |p, one| bag(p, room, one, together, action));
    let u = &s.unknown;
    if u.names.iter().any(|(_, names)| !names.is_empty()) {
        pair(p, "Unknown kinds", &format!("{} of 26 kinds known", s.known), "orange", "orange");
        text(p, &[], &format!(
            "About {}% good and {}% bad overall. These odds don't apply to Level 1's first four presents.",
            u.good, u.bad
        ));
        for (luck, names) in u.names.iter().filter(|(_, names)| !names.is_empty()) {
            let word = match luck {
                Luck::Good => "good",
                Luck::Bad => "bad",
                Luck::Mixed => "good or bad",
            };
            text(p, &[luck_class(*luck)], &format!("{} {word}: {}", names.len(), names.join(", ")));
        }
    }
    text(p, &[], "The wise man names one for 2 bucks. Mailboxes sell presents for 3 to 5 bucks");
    text(p, &[], "Each present you open: +2 points");
}

/// What is left to win: where the nearest missing piece is from where the players stand.
fn goal(s: &Seen) -> String {
    let left = 10 - s.found;
    if left <= 0 {
        return "Every piece found: the ship is whole.".into();
    }
    let here: Vec<i32> = s.stats.iter().map(|p| p.level).filter(|l| s.pieces.contains(l)).collect();
    if let Some(&first) = here.first() {
        let both = here.len() > 1 && here[0] != here[1];
        return format!("A piece is on {}.", if both { "both your levels".into() } else { level_name(first) });
    }
    let from = s.stats.iter().map(|p| p.level).filter(|&l| l > 0).min().unwrap_or(99);
    let next = s.pieces.iter().find(|&&l| l > from).or(s.pieces.last()).copied().unwrap_or(0);
    format!("{left} to find. Next one up: {}.", level_name(next))
}

fn player(p: &mut P, s: &Stats) {
    heading(p, s.player, &level_name(s.level));
    let low = s.health * 4 <= s.max;
    pair(p, "Health", &format!("{} of {}", s.health, s.max), "orange", when(low, "loss"));
    p.el("div", &["bar", when(low, "low")], |p| {
        p.sized("div", &["fill"], Own::percent(s.health as f32 * 100.0 / s.max.max(1) as f32), |_| {});
    });
    p.el("div", &["pair"], |p| {
        for (name, figure) in [("Lives", s.lives), ("Bucks", s.bucks)] {
            p.el("span", &["half"], |p| {
                p.say("span", &["own", "orange"], name);
                p.say("span", &["figure"], &figure.to_string());
            });
        }
    });
    pair(p, "Rank", &format!("{}, {} of {}", read::rank_name(s.rank), s.rank, RANK_NAMES.len()), "orange", "");
    pair(p, "Points", &s.points.to_string(), "orange", "");
    match s.next {
        Some(next) => {
            text(p, &[], &format!("{} more to be a {}", (next - s.points).max(0), read::rank_name(s.rank + 1)));
            let life = if read::rank_gives_life(s.rank) { ", and one more life" } else { "" };
            text(p, &["gain"], &format!("Then health goes up to {}{life}", s.max + 4));
        }
        None => text(p, &["gain"], "Top rank"),
    }
    if let Some((name, seconds)) = s.active {
        let left = if seconds != 0 { format!(", {seconds} s") } else { String::new() };
        text(p, &[], &format!("In use: {name}{left}"));
    }
}

const WAY_TO_ZERO: [&str; 4] = [
    "On Level 1, in the bottom left corner, an island has a hole in its middle. Drop in.",
    "Rocket skates, Icarus wings or an innertube take you over the water.",
    "There: a hot tub that fills your health, and lemonade for one more life.",
    "Walk off its edge and you land on the highest level you have reached.",
];

fn status(p: &mut P, s: &Seen, zero: bool) {
    // What was asked for comes first, where the press is answered in sight.
    if zero {
        section(p, "The way to Level 0");
        for words in WAY_TO_ZERO {
            text(p, &[], words);
        }
    }
    pair(p, "Ship pieces", &format!("{} of 10", s.found), "orange", "");
    p.el("div", &["ship"], |p| {
        for i in 0..10usize {
            match (i as usize).checked_sub(s.found as usize).and_then(|n| s.pieces.get(n)) {
                None => p.el("div", &["piece", "found"], |_| {}),
                Some(&level) => {
                    let here = s.stats.iter().any(|p| p.level == level);
                    p.say("div", &["piece", when(here, "here")], &level.to_string());
                }
            }
        }
    });
    text(p, &[], &goal(s));
    beside(p, &s.stats, player);
    if s.stats.iter().any(|p| p.next.is_some()) {
        text(p, &["orange"], "Points: +1 for each new part of a map, +2 for each present opened");
    }
}

fn near(p: &mut P, near: &[Near]) {
    for n in near.iter().filter(|n| n.coming).take(2) {
        let from = match n.side.as_str() {
            "up" => "above".into(),
            "down" => "below".into(),
            side => format!("the {side}"),
        };
        p.say("div", &["text", "danger"], &format!("{} comes from {from}!", FOLK[n.kind as usize].name));
    }
    if near.is_empty() {
        text(p, &[], "Nobody near you");
    }
    for n in near.iter().take(4) {
        let harm = if n.touches > 0 { format!(", -{}", n.harm) } else { String::new() };
        let colour = when(n.friend, "gain");
        pair(p, FOLK[n.kind as usize].name, &format!("{}{harm}", n.side), colour, when(n.touches > 0, "loss"));
        match n.touches {
            1 => text(p, &["note", "loss"], "The next touch costs a life"),
            2 | 3 => text(p, &["note", "loss"], &format!("{} touches cost a life", n.touches)),
            _ => {}
        }
    }
}

fn kind(p: &mut P, k: &Kind, wide: bool) {
    let name = FOLK[k.kind as usize].name;
    let tomatoes = match k.hits {
        _ if k.friend => String::new(),
        0 => "no hit".into(),
        1 => "1 hit".into(),
        n => format!("{n} hits"),
    };
    let colour = when(k.friend, "gain");
    let harm = if k.harm != 0 { format!("-{}", k.harm) } else { String::new() };
    let count = if k.count > 1 { format!("x{}", k.count) } else { String::new() };
    if wide {
        p.el("div", &["kind"], |p| {
            p.el("span", &["who"], |p| {
                p.say("span", &["own", colour], name);
                if !count.is_empty() {
                    p.say("span", &["figure"], &count);
                }
            });
            p.say("span", &["column", "loss"], &harm);
            p.say("span", &["column"], &tomatoes);
        });
    } else {
        let figure = [count, harm, tomatoes].into_iter().filter(|w| !w.is_empty()).collect::<Vec<_>>().join(", ");
        pair(p, name, &figure, colour, when(k.harm != 0, "loss"));
    }
    text(p, &["note"], k.what);
}

fn folk_list(p: &mut P, l: &Level, wide: bool, title: &str) {
    p.el("div", &["kind"], |p| {
        p.say("span", &["who", "own", "orange"], title);
        if wide && l.kinds.iter().any(|k| !k.friend) {
            p.say("span", &["column", "own", "orange"], "Touch");
            p.say("span", &["column", "own", "orange"], "Tomato");
        }
    });
    // The game sets a level's Earthlings down one by one in the seconds after a player arrives.
    if l.kinds.is_empty() {
        let none = if l.level > 1 && l.level < 26 { "They are not here yet" } else { "No Earthlings live here" };
        text(p, &[], none);
    }
    for k in &l.kinds {
        kind(p, k, wide);
    }
}

fn earthlings(p: &mut P, s: &Seen, action: &str) {
    let f = &s.folk;
    beside(p, &f.near, |p, (player, level, list)| {
        if f.near.len() > 1 {
            heading(p, *player, &level_name(*level));
        }
        near(p, list);
    });
    // What was asked for comes before the long list.
    if let Some(above) = &f.above {
        folk_list(p, above, true, "One level up");
        if !f.helpers.is_empty() {
            let next: Vec<String> = f.helpers.iter().map(|&(kind, l)| format!("{} on {}", FOLK[kind as usize].name, level_name(l))).collect();
            text(p, &["gain"], &format!("Next ones: {}", next.join(", ")));
        }
    }
    if f.levels.len() > 1 {
        beside(p, &f.near, |p, (_, level, _)| {
            if let Some(l) = f.levels.iter().find(|l| l.level == *level) {
                folk_list(p, l, false, "On this level");
            }
        });
    } else if let Some(l) = f.levels.first() {
        folk_list(p, l, true, "On this level");
    }
    if f.levels.iter().any(|l| l.kinds.iter().any(|k| k.kind == read::SANTA)) {
        text(p, &["gain"], &format!("Santa: hold {action} while you walk to sneak. He flies off when he sees or hears you"));
    }
}

fn health(n: i32) -> String {
    if n > 0 { format!("+{n}") } else { n.to_string() }
}

fn food(p: &mut P, s: &Seen, rows: &[(i32, Vec<&str>)]) {
    let players: Vec<(&Stats, &Vec<usize>)> = s.stats.iter().zip(&s.food).collect();
    let value = |i: usize| rows.iter().find(|r| r.1.contains(&FOODS[i])).map_or(0, |r| r.0);
    beside(p, &players, |p, &(who, here)| {
        heading(p, who.player, &level_name(who.level));
        let lack = who.max - who.health;
        pair(p, "Health", &format!("{} of {}", who.health, who.max), "orange", when(lack == 0, "gain"));
        if lack != 0 {
            text(p, &[], &format!("{lack} missing"));
        } else {
            text(p, &["gain"], "Full: food now is wasted");
        }
        section(p, "Seen on this level");
        if here.is_empty() {
            text(p, &[], "No food");
        }
        let mut lying: Vec<(usize, i32)> = here.iter().map(|&i| (i, value(i))).collect();
        lying.sort_by_key(|f| -f.1);
        for (i, n) in lying {
            p.el("div", &["pair"], |p| {
                p.say("span", &["text"], FOODS[i]);
                p.say("span", &["figure", if n > 0 { "gain" } else { "loss" }], &health(n));
            });
        }
    });
    section(p, "What food does");
    for (n, names) in rows {
        p.el("div", &["food"], |p| {
            p.say("span", &["column", if *n > 0 { "gain" } else { "loss" }], &health(*n));
            p.say("span", &["text", "who"], &names.join(", "));
        });
    }
    text(p, &[], "The wizard fills your health for 1 buck, the hot tub on Level 0 for free");
    text(p, &[], "Swimming takes 4 health a second after the first moments");
}

pub fn page<'a>(pages: &'a Pages, id: &str, room: Room<'a>, p: &mut P<'a>) {
    let guide = pages.reader.guide;
    let (wait, ask) = match id {
        "presents" => ("Start a game.", Some((Ask::Inside, guide.inside, "What is inside?", "Hide what is inside"))),
        "status" => ("Start a game.", Some((Ask::Zero, guide.zero, "Where is Level 0?", "Hide Level 0"))),
        "earthlings" => ("Start a game.", Some((Ask::Above, guide.above, "Next level up?", "Hide next level"))),
        _ => ("Start a game to see food effects.", None),
    };
    p.el("div", &["tje"], |p| {
        let Some(s) = &pages.seen else { return p.say("div", &["wait"], wait) };
        let action = &pages.buttons[if s.action == 'C' { 2 } else { 0 }];
        p.el("div", &["room"], |p| match id {
            "presents" => presents(p, &room, s, action),
            "status" => status(p, s, guide.zero),
            "earthlings" => earthlings(p, s, action),
            _ => food(p, s, &pages.food),
        });
        if let Some((ask, on, more, less)) = ask {
            p.el("div", &["controls"], |p| {
                p.button(&[when(on, "on")], Act::Do(ask), |p| p.text(if on { less } else { more }));
            });
        }
    });
}
