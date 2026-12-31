// SPDX-License-Identifier: GPL-3.0-only
//! A planet's surface: the ground round the vehicle in the game's own tiles, with how far the fuel goes there and back to the
//! ship, what stands on it in its own pictures, and the ore. Beside it the way back, the cargo and what the planet's elements
//! sell for.

use super::map::buttons;
use super::pictures::{there_and_back, write, Align};
use super::style::{dot, is_big, level, patch, pic, press, whole, P};
use crate::numbers::{mu, round};
use crate::pages::desk::Chart;
use crate::pages::sight::{bearing, compass, ink, Hurry, Sight, SQUARE_DEGREES, VEHICLE_BURN};
use crate::pages::Ask;
use crate::point::Point;
use crate::surface::{Surface, SCALE};
use mdpages::map::{At, Follow, Map, MapView, Open};
use mdpages::ui::{when, Colour, Pen};
use mdpages::Act;

/// How much nearer than the whole planet the map opens: a tank takes the vehicle about a seventh of the way round.
const NEAR: f32 = 2.6;
const DARK: Colour = [0x05, 0x07, 0x0b, 255];
const SITES: [&str; 5] = ["", "Ruins with a message", "Pyramid", "Artifact", "Lost gear"];

pub fn stage<'a>(p: &mut P<'a>, s: Sight<'a>, ground: &'a MapView) {
    let Some((view, land)) = s.seen.surface.as_ref().zip(s.land) else { return };
    p.grip(&["own"], Act::Do(Ask::Surface), move |pen| {
        let near = |p: Point| [p.x as f32 / SCALE as f32, p.y as f32 / SCALE as f32];
        let map = Map { follow: Follow::After(6.0), round: true, ..Map::new(&view.key, land, Some(near(view.vehicle.0)), Open::Cover(NEAR)) };
        ground.draw(pen, s.room.now, &map, |pen, at| {
            // The planet goes round: everything on it stands once in every copy of it in sight.
            let wide = land.width() as f32 * at.scale[0];
            let left = at.to([0.0, 0.0])[0].rem_euclid(wide) - wide;
            let mut shift = left - at.to([0.0, 0.0])[0];
            while at.to([0.0, 0.0])[0] + shift < pen.width {
                marks(pen, &s, view, at, shift);
                shift += wide;
            }
        });
    });
    p.say("b", &["spot place"], &view.place());
}

/// Everything over the ground, on the copy of the planet that lies `shift` pixels to the right.
fn marks(pen: &mut Pen, s: &Sight, m: &Surface, at: &At, shift: f32) {
    let u = dot(s);
    let place = |x: f32, y: f32| {
        let [x, y] = at.to([x / SCALE as f32, y / SCALE as f32]);
        [(x + shift).round(), y.round()]
    };
    let spot = |p: Point| place(p.x as f32, p.y as f32);
    // Pixels to one of the world.
    let k = at.scale[0] / SCALE as f32;
    if s.options.ore_map {
        let side = (32.0 * k).ceil().max(2.0);
        let along = m.world / 32;
        for o in m.ore.iter().filter(|o| m.elements.get(o.slot).is_none_or(|e| !s.desk.ore_off.contains(e))) {
            let [x, y] = place((o.cell % along * 32) as f32, (o.cell / along * 32) as f32);
            if x + side > 0.0 && x < pen.width && y + side > 0.0 && y < pen.height {
                // Stronger where a dig is likelier to work.
                let [r, g, b, _] = ink::ORE[o.slot];
                pen.fill(x, y, side, side, [r, g, b, ((0.35 + 0.6 * o.chance as f32 / 15.0) * 255.0) as u8]);
            }
        }
    }
    let (vehicle, heading) = m.vehicle;
    let [vx, vy] = spot(vehicle);
    let (east, south) = m.apart(vehicle, m.ship);
    let home = [vx + east as f32 * k, vy + south as f32 * k];
    let fuel = s.state().and_then(|s| s.vehicle.as_ref()).map_or(0.0, |v| v.fuel);
    let sum = (fuel / m.burn.unwrap_or(VEHICLE_BURN)) as f32 * 32.0 * k;
    there_and_back(pen, [vx, vy], home, sum, u, None);
    if sum > (home[0] - vx).hypot(home[1] - vy) {
        write(pen, "Round trip", [(vx + home[0]) / 2.0, (vy + home[1]) / 2.0 - sum / 2.0], ink::OK, Align::Middle, true, u);
    }
    for &d in &m.deposits {
        let [x, y] = spot(d);
        let mut square = |r: f32, colour| pen.fill(x - r, y - r, r * 2.0, r * 2.0, colour);
        square(11.0 * u, DARK);
        square(8.0 * u, [0xe3, 0xb3, 0x41, 255]);
    }
    let ring = |pen: &mut Pen, [x, y]: [f32; 2], r: f32, colour: Colour| {
        pen.circle(x, y, r, 0.0, [0, 0, 0, 153]);
        pen.circle(x, y, r, 3.0 * u, colour);
    };
    let picture = |pen: &mut Pen, name: &str, [x, y]: [f32; 2], side: f32| {
        if let Some(picture) = s.room.picture(name) {
            pen.picture(picture, x - side / 2.0, y - side / 2.0, side, side);
        }
    };
    for says in [false, true] {
        for t in m.sites.iter().filter(|t| t.says == says) {
            let side = 16.0 * if says { (3.0 * u).round().max(1.0) } else { u.round().max(1.0) };
            if says {
                ring(pen, spot(t.at), side * 0.72, ink::LEAD);
            }
            picture(pen, &format!("site{}", t.kind), spot(t.at), side);
        }
    }
    let side = 32.0 * (2.0 * u).round().max(1.0);
    ring(pen, spot(m.ship), side * 0.5, ink::WHITE);
    picture(pen, "ship0", spot(m.ship), side);
    let r = 22.0 * u;
    let mut pointer = |grow: f32, colour: Colour| {
        let (sin, cos) = (heading as f32).to_radians().sin_cos();
        let corner = |x: f32, y: f32| [vx + x * cos - y * sin, vy + x * sin + y * cos];
        let (w, tip, foot, notch) = (r * 0.72 + grow, -r - grow * 1.6, r * 0.8 + grow, r * 0.42 + grow);
        pen.polygon(&[corner(0.0, tip), corner(w, foot), corner(0.0, notch), corner(-w, foot)], colour);
    };
    pointer(3.5 * u, DARK);
    pointer(0.0, [0x7d, 0xff, 0x9a, 255]);
}

/// The needle of a compass, turned so many degrees.
fn needle(p: &mut P, degrees: f64) {
    p.ornament(&["needle"], move |pen| {
        let half = pen.width / 2.0;
        let (sin, cos) = (degrees as f32).to_radians().sin_cos();
        let corner = |x: f32, y: f32| {
            let (x, y) = ((x - 0.5) * pen.width, (y - 0.5) * pen.height);
            [half + x * cos - y * sin, half + x * sin + y * cos]
        };
        let shaft = [corner(0.36, 0.46), corner(0.64, 0.46), corner(0.64, 1.0), corner(0.36, 1.0)];
        let head = [corner(0.5, 0.0), corner(0.95, 0.48), corner(0.05, 0.48)];
        pen.polygon(&shaft, ink::PLACE);
        pen.polygon(&head, ink::PLACE);
    });
}

pub fn side(p: &mut P, s: &Sight, all: &[Chart]) {
    let Some(m) = &s.seen.surface else { return };
    p.el("div", &["scroll gap"], |p| {
        way_back(p, s);
        if let Some(car) = s.state().and_then(|s| s.vehicle.as_ref()) {
            let is_full = car.room > 0.0 && car.cargo >= car.room;
            p.el("div", &["card"], |p| {
                p.el("div", &["row"], |p| {
                    p.say("b", &["grow"], "Cargo");
                    let words = if is_full { "Full".into() } else { format!("{:.1} of {}", car.cargo, car.room) };
                    p.say("b", &[when(is_full, "bad")], &words);
                });
                level(p, car.cargo / if car.room > 0.0 { car.room } else { 1.0 } * 100.0, if is_full { "bad" } else { "plain" });
            });
        }
        sites(p, s, m);
        if s.options.ore_map {
            ore(p, s, m);
        }
    });
    p.el("div", &["row acts", when(is_big(s), "seg")], |p| {
        press(p, &[], Ask::Whole, if s.desk.whole { "Near" } else { "All" });
        if all.len() > 1 {
            buttons(p, all, Chart::Surface);
        }
    });
}

fn way_back(p: &mut P, s: &Sight) {
    let Some(back) = s.way_back() else { return };
    p.el("div", &["card"], |p| {
        if back.squares < 1.0 {
            return p.el("div", &["row"], |p| {
                pic(p, s, "ship0", [32.0, 32.0], whole(s, 8.0, 32.0), &[]);
                p.say("b", &["h ok"], "At the ship");
            });
        }
        p.el("div", &["row"], |p| {
            needle(p, back.bearing);
            p.say("b", &["f"], &round(back.squares * SQUARE_DEGREES).to_string());
            p.say("span", &["grow"], &format!("degrees {} to the ship", compass(back.bearing)));
        });
        let (name, colour) = match back.is {
            Hurry::No => ("ok", ink::OK),
            Hurry::Soon => ("lead", ink::LEAD),
            Hurry::Now => ("bad", ink::BAD),
        };
        let words = if back.is == Hurry::Now { "Turn back now".into() } else { format!("{}% gets you back", round(back.needs).min(999)) };
        p.say("b", &["h", name], &words);
        // The fuel left, with a mark where the way back begins to be too long.
        let shares = [back.left, back.needs].map(|n| n.clamp(0.0, 100.0) as f32 / 100.0);
        p.ornament(&["fuelbar"], move |pen| {
            let (w, h) = (pen.width, pen.height);
            pen.fill(0.0, h * 0.17, w, h * 0.66, [160, 176, 255, 41]);
            pen.fill(0.0, h * 0.17, w * shares[0], h * 0.66, colour);
            pen.fill(w * shares[1], 0.0, h * 0.17, h, ink::WHITE);
        });
    });
}

/// The places with something to read or to take, the nearest to the vehicle first.
fn sites(p: &mut P, s: &Sight, m: &Surface) {
    let mut found: Vec<(i32, i32, f64)> = m.sites.iter().filter(|t| t.says).map(|t| {
        let (east, south) = m.apart(m.vehicle.0, t.at);
        (round(east.hypot(south) / 32.0 * SQUARE_DEGREES), t.kind, bearing(east, south))
    }).collect();
    found.sort_by_key(|f| f.0);
    if found.is_empty() {
        return;
    }
    p.say("div", &["label"], "Worth a visit");
    for &(away, kind, degrees) in found.iter().take(3) {
        p.el("div", &["card row"], |p| {
            pic(p, s, &format!("site{kind}"), [16.0, 16.0], whole(s, 7.0, 16.0), &[]);
            p.say("b", &["grow lead"], SITES.get(kind as usize).copied().unwrap_or("Site"));
            p.say("b", &[], &away.to_string());
            needle(p, degrees);
        });
    }
}

/// The planet's elements, the dearest first; a tap takes one off the map or puts it back.
fn ore(p: &mut P, s: &Sight, m: &Surface) {
    let first = |slot: usize| m.elements.iter().position(|e| *e == m.elements[slot]) == Some(slot);
    let mut all: Vec<_> = (0..m.elements.len()).filter(|&n| first(n)).map(|n| (m.elements[n], n, s.element(m.elements[n]))).collect();
    all.sort_by_key(|x| std::cmp::Reverse(x.2.price.unwrap_or(0)));
    if all.is_empty() {
        return;
    }
    p.say("div", &["label"], "Ore, MU each");
    // The game counts digs by the place within a 256-pixel square, not by the square: which marks are empty cannot be read.
    p.say("p", &[], "Spots already dug out may still show.");
    p.el("div", &["ores"], |p| {
        for (e, slot, element) in all {
            p.button(&["card ore", when(s.desk.ore_off.contains(&e), "faint")], Act::Do(Ask::Ore(e)), |p| {
                patch(p, "strip", ink::ORE[slot]);
                p.say("b", &["cut"], element.name);
                p.say("span", &["lead"], &element.price.map_or(String::new(), mu));
            });
        }
    });
}
