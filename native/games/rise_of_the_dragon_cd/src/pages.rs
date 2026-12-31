// SPDX-License-Identifier: GPL-3.0-only
//! The pages Case, Things and Places. Each begins with the clock and the next deadline.

use mdpages::ui::Page;
use mdpages::Act;

use crate::look::Art;
use crate::now::{Link, Now, Place};
use crate::story::{minutes, words, PLACES, THINGS, WORN};

type P<'a> = Page<'a, Act<Link>>;

pub const SHEET: &str = "
    .rise { display: flex; flex-direction: column; height: 100%; font-size: calc(4 * var(--mm)); line-height: 1.2; color: #e4f5ea; }
    .rise .pair { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: calc(1 * var(--mm)); }
    .rise .strip { flex: none; padding-bottom: calc(0.4 * var(--mm)); border-bottom: 2px solid #3f7d63; }
    .rise .strip b { flex: none; font-size: calc(5 * var(--mm)); font-weight: bold; color: #ffe670; white-space: nowrap; }
    .rise .trip { margin: calc(0.6 * var(--mm)) 0; padding-left: calc(1.5 * var(--mm)); border-left: 2px solid #3f7d63; }
    .rise .soon { color: #ff9c8c; font-weight: bold; }
    .rise .list { flex: 1 1 0; min-height: 0; overflow-y: auto; padding-right: calc(2 * var(--mm)); }
    .rise h3 { margin: calc(0.8 * var(--mm)) 0 0; font-weight: bold; font-size: calc(4 * var(--mm)); color: #7fe0b0; }
    .rise .line { padding: calc(0.3 * var(--mm)) 0; border-bottom: 2px solid #1f4436; }
    .rise .when { color: #ffe670; }
    .rise .warn { color: #ffb45e; font-weight: bold; }
    .rise .chips { display: flex; flex-wrap: wrap; gap: calc(1 * var(--mm)); padding: calc(0.4 * var(--mm)) 0; }
    .rise .chips > * { padding: calc(0.3 * var(--mm)) calc(1.5 * var(--mm)); border: 2px solid #3f7d63; border-radius: calc(1.5 * var(--mm)); background: #12291f; }
    .rise .chips .on { background: #1f5a42; border-color: #7fe0b0; font-weight: bold; }
    .rise .row { display: flex; justify-content: space-between; gap: calc(3 * var(--mm)); }
    .rise .subject { flex: 1 1 0; min-width: 0; }
    .rise button { flex: none; align-self: center; min-height: calc(10 * var(--mm)); padding: 0 calc(2 * var(--mm)); border: 2px solid #7fe0b0; border-radius: calc(1.5 * var(--mm)); background: #1f5a42; color: #e4f5ea; }
    .rise .name { font-weight: bold; }
    .rise .start { font-size: calc(5 * var(--mm)); }
    .rise .date { flex: none; width: calc(42 * var(--mm)); height: calc(6 * var(--mm)); }
";

/// The game's look: its white on the black round its picture, the greens of its icon and the icon's frame.
/// Sizes are the look's own two, whole multiples of the dots of the game's letters.
pub const LOOK: &str = "
    .look .rise, .look .rise * { font-size: var(--gs-body); line-height: 1.2; }
    .look .rise { color: var(--gs-text); }
    .look .rise .strip { border-color: var(--gs-teal); }
    .look .rise .strip b { font-size: var(--gs-head); color: var(--gs-green); }
    .look .rise .strip .soon { color: #ff9c8c; }
    .look .rise h3 { color: var(--gs-green); }
    .look .rise .when { color: var(--gs-green); }
    .look .rise .line { border-color: var(--gs-teal); }
    .look .rise .trip { border-color: var(--gs-teal); }
    .look .rise .start { font-size: var(--gs-head); }
    .look .rise .chips .on { background: var(--gs-back); border-color: var(--gs-green); }
    .look .rise .chips > * { background: var(--gs-back); border-color: var(--gs-teal); }
    .look .rise button { background: var(--gs-back); color: var(--gs-text); border-color: var(--gs-green); border-radius: 0; }
";

fn hour(at: u32) -> String {
    format!("{:02}:{:02}", minutes(at) / 60, minutes(at) % 60)
}

/// The date as the game writes it, and the time.
fn moment(at: u32) -> String {
    format!("{:x}/{:x} {}", at >> 24, at >> 16 & 0xff, hour(at))
}

fn span(minutes: i32) -> String {
    match (minutes / 60, minutes % 60) {
        (0, m) => format!("{m} min"),
        (h, 0) => format!("{h} h"),
        (h, m) => format!("{h} h {m} min"),
    }
}

/// The strip at the top, then what `inside` writes.
pub fn page(p: &mut P, now: Option<&Now>, art: Option<&Art>, inside: impl FnOnce(&mut P, &Now)) {
    p.el("div", &["rise"], |p| {
        let Some(now) = now else {
            p.text("This page fills when your case begins.");
            return;
        };
        p.el("div", &["strip", "pair"], |p| {
            match art {
                Some(art) => date(p, art, moment(now.clock)),
                None => p.say("b", &[], &moment(now.clock)),
            }
            if let Some(d) = &now.deadline {
                let at = d.at.map_or(String::new(), |at| format!(" {}", hour(at)));
                let left = if d.left < 0 { "you are late".into() } else { format!("{} left", span(d.left)) };
                p.say("span", if d.left < 60 { &["soon"] } else { &[] }, &format!("{}{at}: {left}", d.what));
            }
        });
        p.el("div", &["list"], |p| inside(p, now));
    });
}

/// The date as the game shows it: its own figures, five dots apart, on a white box.
fn date(p: &mut P, art: &Art, words: String) {
    let (figures, ink) = (art.figures, art.ink);
    p.drawing(&["date"], move |pen| {
        let dots = 5 * words.len() + 5;
        let dot = (pen.height / 8.0).min(pen.width / dots as f32).floor().max(1.0);
        pen.fill(0.0, 0.0, dot * dots as f32, dot * 8.0, [238, 238, 238, 255]);
        for (at, letter) in words.chars().enumerate() {
            let n = match letter {
                '0'..='9' => letter as usize - '0' as usize,
                '/' => 10,
                ':' => 11,
                _ => continue,
            };
            for (y, row) in figures[n].iter().enumerate() {
                for x in (0..8).filter(|x| row & (0x80 >> x) != 0) {
                    pen.fill((at * 5 + x) as f32 * dot, y as f32 * dot, dot, dot, ink);
                }
            }
        }
    });
}

fn linked_line(p: &mut P, now: &Now, text: &str, link: Option<Link>) {
    let Some(link) = link.filter(|&link| now.destination(link).is_some()) else {
        return p.say("div", &["line"], text);
    };
    p.el("div", &["line", "row"], |p| {
        p.say("span", &["subject"], text);
        p.button(&[], Act::Do(link), |p| p.text("View place"));
    });
}

pub fn case(p: &mut P, now: &Now, todo: bool, dates: bool) {
    // Only draw attention to items already in the player's possession.
    if let Some(t) = now.held {
        p.say("div", &["line", "warn"], &format!("Still on the pointer · {}", THINGS[t]));
    }
    let loose: Vec<_> = now.carried.iter().filter(|(t, _)| WORN.contains(t) && !now.worn.contains(t))
        .map(|&(t, _)| THINGS[t]).collect();
    if !loose.is_empty() {
        p.say("div", &["line", "warn"], &format!("Packed, not worn · {}", loose.join(", ")));
    }
    for (heading, todo, dates) in [("Appointments and messages", false, dates), ("Still to do", todo, false)] {
        let mut lines = now.to_do(todo, dates).peekable();
        if lines.peek().is_some() {
            p.say("h3", &[], heading);
            for (station, line) in lines {
                linked_line(p, now, line, station.map(|s| Link::Lead(s, line)));
            }
        }
    }
    if !now.learned.is_empty() {
        p.say("h3", &[], "What you learned");
        for &(event, at) in &now.learned {
            p.el("div", &["line"], |p| {
                p.say("span", &["when"], &format!("{}  ", moment(at)));
                p.text(&words(event));
            });
        }
    }
    if !now.known.is_empty() || !now.shown.is_empty() {
        p.say("h3", &[], "What you know, in no order");
        for &event in &now.known {
            p.say("div", &["line"], &words(event));
        }
        if !now.shown.is_empty() {
            p.say("div", &["line"], &format!("Shown to Karyn: {}.", now.shown.join(", ")));
        }
    }
    if now.learned.is_empty() && now.known.is_empty() && now.shown.is_empty() {
        p.say("div", &["line", "start"], "Clues appear here as you learn them. Files groups related evidence.");
        // Nothing learned yet: where he is and where he can go, as Places has them.
        if let Some((place, _)) = now.here.filter(|_| !now.on_map) {
            p.say("div", &["line", "start"], &format!("You are at: {}", PLACES[place]));
        }
        let others: Vec<_> = now.places.iter().filter(|place| !place.here).map(|place| place.name).collect();
        if !others.is_empty() {
            p.say("h3", &[], "On your map");
            p.say("div", &["line", "start"], &others.join(" · "));
        }
    }
}

fn location(now: &Now, id: usize) -> Option<String> {
    if now.held == Some(id) {
        Some("on the pointer".into())
    } else if now.carried.iter().any(|&(t, _)| t == id) {
        Some("carrying".into())
    } else {
        let mut matches = now.left.iter().filter(|(t, _, _)| *t == id);
        let (_, room, _) = matches.next()?;
        matches.next().is_none().then(|| format!("left in {room}"))
    }
}

/// Read only facts already released to Case. An event still waiting for
/// its scene must not reveal a name, object, time or destination here.
pub fn files(p: &mut P, now: &Now, todo: bool) {
    // Event indices follow the stable saved log order. A document may
    // connect two investigations, e.g. the tape and the mayor.
    const FILES: &[(&str, &[usize])] = &[
        ("Chandra and the mayor", &[8, 24, 25]),
        ("Chen Lu", &[11, 12, 14]),
        ("Karyn · Records", &[13, 14, 15, 16, 32]),
        ("Karyn · Personal", &[19, 20, 21, 26]),
        ("The warehouse", &[23, 31]),
        ("The reservoir", &[17]),
        ("Qwong", &[14, 18]),
        ("Deng Hwang", &[22, 32]),
        ("Videophone", &[8, 9, 10, 22, 27, 28, 29]),
        ("Transport", &[30]),
    ];
    let mut any = false;
    for &(heading, events) in FILES {
        let known = |id: usize| now.learned.iter().any(|&(i, _)| i == id) || now.known.contains(&id);
        if !events.iter().copied().any(known) { continue; }
        any = true;
        p.say("h3", &[], heading);
        for &(event, at) in &now.learned {
            if events.contains(&event) {
                p.el("div", &["line"], |p| {
                    p.say("span", &["when"], &format!("{} · ", moment(at)));
                    p.text(&words(event));
                });
            }
        }
        for &event in &now.known {
            if events.contains(&event) {
                p.say("div", &["line"], &format!("Time unknown · {}", words(event)));
            }
        }
        // Link only objects named by a released event and independently
        // present in the current inventory or the room's left-item list.
        for (event, id) in [(8, 9), (13, 10), (14, 7), (15, 17), (16, 18), (25, 18), (31, 8)] {
            if events.contains(&event) && known(event) {
                if let Some(place) = location(now, id) {
                    p.say("div", &["when"], &format!("{} · {place}", THINGS[id]));
                }
            }
        }
    }
    if !now.shown.is_empty() {
        p.say("h3", &[], "Shown to Karyn");
        for &name in &now.shown {
            let Some(id) = THINGS.iter().position(|&label| label == name) else { continue };
            let where_now = location(now, id).unwrap_or_else(|| "location unknown".into());
            p.say("div", &["line"], &format!("{name} · {where_now}"));
        }
    } else if !any {
        let more = if todo { " Check Case for outstanding tasks." } else { "" };
        p.text(&format!("Your files open when you discover a lead.{more}"));
    }
}

pub fn things(p: &mut P, now: &Now) {
    let chips = |p: &mut P, title: &str, things: &[usize], none: Option<&str>| {
        if things.is_empty() && none.is_none() {
            return;
        }
        p.say("h3", &[], title);
        p.el("div", &["chips"], |p| {
            things.iter().for_each(|&t| p.say("div", &["on"], THINGS[t]));
            if let (true, Some(none)) = (things.is_empty(), none) {
                p.say("div", &["warn"], none);
            }
        });
    };
    if let Some(held) = now.held {
        p.say("h3", &[], "On the pointer");
        p.say("div", &["line", "warn"], &format!("{}: not put away yet", THINGS[held]));
    }
    chips(p, "Wearing", &now.worn, Some("No clothes on"));
    chips(p, "Ready in your hand", &now.ready, None);
    p.say("h3", &[], "Carrying");
    p.el("div", &["chips"], |p| {
        if now.carried.is_empty() {
            p.say("div", &[], "Nothing");
        }
        for &(thing, count) in &now.carried {
            let clothes = WORN.contains(&thing);
            let more = if count > 1 { format!(" x{count}") } else { String::new() };
            let tag = if clothes { ", not worn" } else if now.shown.contains(&THINGS[thing]) { " · shown to Karyn" } else { "" };
            p.say("div", if clothes { &["warn"] } else { &[] }, &format!("{}{more}{tag}", THINGS[thing]));
        }
    });
    if !now.left.is_empty() {
        p.say("h3", &[], "Left behind");
        for (thing, room, station) in &now.left {
            let link = station.map(|station| Link::Left { station, thing: *thing });
            linked_line(p, now, &format!("{}: {room}", THINGS[*thing]), link);
        }
    }
}

pub fn places(p: &mut P, now: &Now, places: &[Place], todo: bool, dates: bool) {
    let here = match now.here {
        _ if now.on_map => "the map".into(),
        Some((place, room)) if room != PLACES[place] => format!("{}, {}", PLACES[place], room.to_lowercase()),
        Some((place, _)) => PLACES[place].into(),
        None => "shown at the next room".into(),
    };
    p.say("div", &["line", "name"], &format!("You are at: {here}"));
    if let Some(at) = now.hovercar {
        let words = if now.flying { "You are flying the hovercar.".into() } else { format!("The hovercar stands at: {}.", PLACES[at]) };
        p.say("div", &["line"], &words);
    }
    p.say("h3", &[], if places.len() == 1 { "On your map" } else { "Places on your map" });
    for place in places {
        p.el("div", &["line"], |p| {
            p.el("div", &["pair"], |p| {
                p.say("span", &["name"], place.name);
                if place.here {
                    return p.say("span", &["when"], "here");
                }
                if place.unseen {
                    p.say("span", &[], "not seen yet");
                }
            });
            // Only join a lead to a known station. Meeting someone once
            // does not establish where to find them next.
            for (station, line) in now.to_do(todo, dates) {
                if station == Some(place.station) {
                    p.say("div", &[], line);
                }
            }
            for &(id, _, station) in &now.left {
                if station == Some(place.station) && now.left_at(id) == station {
                    p.say("div", &["when"], &format!("Left here · {}", THINGS[id]));
                }
            }
            for &(fly, duration, caution, margin) in &place.trips {
                let mode = if fly { "Hovercar" } else { "Em-Way" };
                let sum = minutes(now.clock) + duration;
                let day = if sum >= 1440 { " next day" } else { "" };
                let arrival = format!("~{:02}:{:02}{day}", (sum / 60) % 24, sum % 60);
                p.el("div", &["trip"], |p| {
                    p.el("div", &["pair"], |p| {
                        p.say("span", &[], &format!("{mode} · {}", span(duration)));
                        p.say("span", &["when"], &arrival);
                    });
                    if let Some(why) = caution {
                        p.say("div", &["warn"], why);
                    }
                    if let Some((spare, what)) = margin {
                        p.say("div", &[], &format!("about {} {what}", span(spare)));
                    }
                });
            }
            if let [(false, rail, ..), (true, car, ..)] = place.trips.as_slice() {
                let difference = rail - car;
                if difference == 0 {
                    p.say("div", &[], "Both trips took the same time.");
                } else {
                    let quicker = if difference > 0 { "Hovercar" } else { "Em-Way" };
                    p.say("div", &[], &format!("{quicker} took {} less.", span(difference.abs())));
                }
            }
        });
    }
    if places.iter().all(|p| p.trips.is_empty()) {
        p.say("div", &["line"], "A trip's minutes are noted here once you have made it.");
    } else {
        p.say("div", &["line"], "Estimates use recorded trips from here, leaving now. Check transport availability.");
    }
}
