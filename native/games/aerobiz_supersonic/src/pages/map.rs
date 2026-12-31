// SPDX-License-Identifier: GPL-3.0-only
//! The Region page: every airline's routes within a region and the player's slots, on the game's own map.

use super::{picker, plural, slot_counts, Ask, Pages, P};
use crate::panels::{cities_of, Views, REGIONS};
use mdpages::map::{At, Follow, Map, Open, Point};
use mdpages::ui::{Colour, Pen};
use mdpages::{Act, Room};

const AIRLINE_COLOURS: [Colour; 4] =
    [[0x8f, 0xc8, 0xff, 255], [0xf2, 0xd4, 0x88, 255], [0xc9, 0xa0, 0xff, 255], [0xff, 0x9f, 0x5a, 255]];
const CLASSES: [&str; 4] = ["a0", "a1", "a2", "a3"];
const BLACK: Colour = [0, 0, 0, 255];
const CITY: Colour = [0xf2, 0xf4, 0xf8, 255];

pub fn region<'a>(p: &mut P<'a>, pages: &'a Pages, v: &'a Views, region: usize, room: Room<'a>) {
    picker(p, REGIONS.iter().zip(0..).map(|(name, n)| (name.to_string(), Ask::Region(n), usize::from(n) == region)));
    let picture = pages.picture.as_ref().filter(|picture| picture.0 == region);
    let Some(land) = picture.map(|p| &p.2).or(pages.blank.as_ref()) else { return };
    let key = picture.map_or_else(|| "blank".to_string(), |p| format!("{region}:{}", p.1));
    p.grip(&["map"], Act::Do(Ask::Map), move |pen| {
        let shown = Map { follow: Follow::Never, ..Map::new(&key, land, None, Open::Fit) };
        pages.map.draw(pen, room.now, &shown, |pen, at| marks(pen, at, v, region));
    });
    p.el("div", &["key"], |p| {
        let here = |c: i32| cities_of(region).any(|city| city == c);
        for (a, class) in v.airlines.iter().zip(CLASSES) {
            let routes = a.routes.iter().filter(|r| here(r.from) || here(r.to)).count() as i32;
            let (held, used) = a.slots.iter().filter(|s| here(s.city)).fold((0, 0), |t, s| (t.0 + s.held, t.1 + s.used));
            let line = format!("{}: {}, {used} of {held} slots used", a.name, plural(routes, "route"));
            p.say("div", &[class], &line);
        }
    });
    if let Some(me) = v.player() {
        let mut note = format!("Numbers show unused slots {} holds. Tap a city for details.", me.name);
        if picture.is_none() {
            note.push_str(" The map appears when the game shows this region.");
        }
        p.say("div", &["note"], &note);
    }
}

/// Routes with both ends in the region, the cities, and the player's unused slots. Lengths are the map's own dots.
fn marks(pen: &mut Pen, at: &At, v: &Views, region: usize) {
    let dot = at.scale[0];
    let cities: Vec<i32> = cities_of(region).collect();
    // A marker's spot is its sprite's top left; its middle is 4 dots in.
    let middle = |c: i32| -> Option<Point> {
        let spot = v.points.get(c as usize)?;
        Some(at.to([(spot[0] + 4) as f32, (spot[1] + 4) as f32]))
    };
    for (a, colour) in v.airlines.iter().zip(AIRLINE_COLOURS) {
        for r in a.routes.iter().filter(|r| cities.contains(&r.from) && cities.contains(&r.to)) {
            if let (Some(from), Some(to)) = (middle(r.from), middle(r.to)) {
                pen.line(from, to, 1.5 * dot, colour);
            }
        }
    }
    let me = v.airlines.iter().position(|a| a.human).unwrap_or(0);
    for &c in &cities {
        let Some([x, y]) = middle(c) else { continue };
        let home = v.airlines.iter().position(|a| a.home == c);
        let radius = if home.is_some() { 3.5 } else { 2.5 } * dot;
        pen.circle(x, y, radius + dot / 2.0, 0.0, BLACK);
        pen.circle(x, y, radius - dot / 2.0, 0.0, home.map_or(CITY, |n| AIRLINE_COLOURS[n]));
        // The game's own map marks a city with the slots the player holds there and has not used.
        let Some((held, unused)) = v.airlines.get(me).and_then(|a| slot_counts(a, c)) else { continue };
        if held == 0 {
            continue;
        }
        let (words, size) = (unused.to_string(), 8.0 * dot);
        let wide = pen.width_of(&words, size);
        let (left, base) = (x - wide / 2.0, y + 11.0 * dot);
        pen.fill(left - dot, base - size * 0.8, wide + 2.0 * dot, size, BLACK);
        pen.text(&words, left, base, size, AIRLINE_COLOURS[me]);
    }
}
