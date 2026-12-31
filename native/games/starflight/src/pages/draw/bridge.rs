// SPDX-License-Identifier: GPL-3.0-only
//! The Bridge: the view outside over the crew's stations, and at each station who is there, how they are, and every order
//! they can be given. The game has these behind a list of stations and a list of orders. In the starport's corridor its five
//! doors stand there instead.

use super::pictures::window;
use super::style::{button, is_big, pic, press, whole, P};
use crate::numbers::mu;
use crate::orders::{Door, DOORS, ORDERS};
use crate::pages::sight::{many, Moment, Sight};
use crate::pages::Ask;
use mdpages::ui::when;
use mdpages::Act;
use serde_json::json;

const STATIONS: [&str; 5] = ["Science", "Navigator", "Engineer", "Comms", "Doctor"];

pub fn order(id: &str) -> Ask {
    Ask::Do(json!({ "kind": "order", "id": id }))
}

fn door(p: &mut P, s: &Sight, d: &'static Door) {
    let state = s.state();
    let ship = state.and_then(|s| s.ship.as_ref());
    let news = match d.id {
        "operations" => "Notices and orders".into(),
        "personnel" => match state.map_or(0, |s| s.crew.len()) {
            0 => "No crew yet".into(),
            n => many(n, "crew member"),
        },
        "shipyard" => match ship.map_or(0, |x| x.engine_class) {
            0 => "Name and fit the ship".into(),
            n => format!("Engines class {n}"),
        },
        "trade" => match state.and_then(|s| s.trade.as_ref()).map_or(0, |t| t.value) {
            0 => "Buy and sell".into(),
            n => format!("Hold: {} MU", mu(n)),
        },
        _ => ship.map_or("To the ship".into(), |x| format!("To the ship, fuel {:.1}", x.fuel)),
    };
    let off = s.seen.pilot.doors;
    let ask = Ask::Do(json!({ "kind": "door", "id": d.id, "fast": s.options.walks_fast }));
    let ask = if off.is_empty() { ask } else { Ask::Why(off) };
    p.button(&["card door", d.id, when(!off.is_empty(), "faint")], Act::Do(ask), |p| {
        if d.id == "dock" {
            pic(p, s, "ship4", [32.0, 32.0], whole(s, 25.0, 32.0), &[]);
        } else {
            let wide = s.known.art.as_ref().and_then(|a| a.emblems.iter().find(|e| e.0 == d.id)).map_or(30, |e| e.1.width);
            pic(p, s, d.id, [wide as f32, 24.0], whole(s, 18.0, 24.0), &[]);
        }
        p.el("span", &["sign"], |p| {
            p.say("b", &["h"], if d.id == "shipyard" { "Ship config" } else { d.label });
            p.say("span", &["dim"], &news);
        });
    });
}

fn corridor(p: &mut P, s: &Sight) {
    let is_tall = s.room.height > s.room.width * 1.1;
    p.el("div", &["doors"], |p| {
        for row in DOORS.chunks(if is_tall { 2 } else { 3 }) {
            p.el("div", &["doorrow"], |p| row.iter().for_each(|d| door(p, s, d)));
        }
    });
    p.el("div", &["row foot"], |p| {
        p.say("span", &["grow dim"], "Tap a door to walk there");
        press(p, &[], Ask::Walks, if s.options.walks_fast { "Walk: fast" } else { "Walk: normal" });
    });
}

/// One station: who is at it and how they are on the left, its orders on the right.
fn station(p: &mut P, s: &Sight, n: usize, waits: bool) {
    let post = s.state().and_then(|s| Some((s, *s.posts.get(n)?)));
    let who = post.and_then(|(s, slot)| s.crew.iter().find(|c| c.slot == slot));
    p.el("div", &["station"], |p| {
        p.el("div", &["who"], |p| {
            let Some(who) = who else {
                p.say("b", &["h"], STATIONS[n]);
                return p.say("b", &["bad"], "Nobody here");
            };
            p.el("div", &["row"], |p| {
                p.say("b", &["h grow"], STATIONS[n]);
                p.say("b", &[if who.vitality < 50 { "bad" } else { "ok" }], &format!("{}%", who.vitality));
            });
            p.el("div", &["row"], |p| {
                p.say("span", &["cut grow dim"], &s.name(&who.name));
                p.say("span", &["dim"], "Skill");
                p.say("b", &[], &who.skills.0[n].to_string());
            });
        });
        p.el("div", &["orders", when(waits, "faint")], |p| {
            let offs = &s.seen.pilot.orders;
            for (o, off) in ORDERS.iter().zip(offs).filter(|o| o.0.station == n) {
                button(p, &[], off, order(o.id), |p| p.text(o.label));
            }
        });
    });
}

pub fn bridge<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let pilot = &s.seen.pilot;
    if s.state().is_none_or(|s| s.ship.is_none()) {
        return p.say("p", &["dim"], "Start a game to see your crew.");
    }
    if pilot.known && (pilot.in_corridor || pilot.going.is_some()) {
        return corridor(p, &s);
    }
    // One reason that holds for every order is said once.
    let one = pilot.orders.first().filter(|first| pilot.orders.iter().all(|o| o == *first)).copied().unwrap_or("");
    let note = match s.moment() {
        _ if !pilot.known => "Orders unavailable for this version".into(),
        Moment::Surface | Moment::Starport => "Give orders in flight".into(),
        _ if !one.is_empty() && one != "busy" => format!("Orders wait: {one}"),
        _ => String::new(),
    };
    if !is_big(&s) {
        p.el("div", &["frame window"], |p| {
            p.el("div", &["stage"], |p| {
                p.drawing(&["own"], move |pen| window(pen, &s));
                if !note.is_empty() {
                    p.say("span", &["spot lead"], &note);
                }
            });
        });
    } else if !note.is_empty() {
        p.say("p", &["lead"], &note);
    }
    p.el("div", &["stations"], |p| (0..5).for_each(|n| station(p, &s, n, !one.is_empty())));
}
