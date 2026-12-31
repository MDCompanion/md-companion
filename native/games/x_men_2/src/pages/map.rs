// SPDX-License-Identifier: GPL-3.0-only
//! The page Map: the whole part of the stage with the hero on it and, once asked, what leads on and what has to be done.

use super::{empty, status, tap, Ask, Pages, Seen, Whereabouts, P};
use crate::parts::{goal, Kind, Mark};
use mdpages::map::{At, Folding, Follow, Map, Open};
use mdpages::ui::{Colour, Pen};
use mdpages::{Act, Room};

/// The signs' letters, in layout units.
const LETTER: f32 = 5.2;
/// Pixels of the game across the page when the map opens round the hero: a little under three screens.
const ACROSS: f32 = 900.0;
/// Seconds until a dragged map goes back to the hero.
const HOLD: f64 = 4.0;
/// Layout units for what stands over and under the map.
const WORDS: f32 = 28.0;

const BLACK: Colour = [0, 0, 0, 255];
const SEAM: Colour = [0x4a, 0x43, 0x20, 255];
const HERE: Colour = [0xff, 0xce, 0x39, 255];

/// A sign's colour, what stands in the key's one, and what the key says of it.
fn told(kind: Kind) -> (Colour, &'static str, &'static str) {
    const THING: Colour = [0xff, 0xe2, 0x5b, 255];
    const ITS: Colour = [0x8a, 0xdc, 0xff, 255];
    match kind {
        Kind::Way => ([0x5d, 0xff, 0x8a, 255], ">", "Way on"),
        Kind::Panel => (THING, "A", "Panel"),
        Kind::Door => (ITS, "A", "Its door"),
        Kind::Switch => (THING, "A", "Switch"),
        Kind::Lift => (ITS, "A", "Its lift"),
        Kind::Gate => (THING, "A", "Teleporter"),
        Kind::Arrival => (ITS, "A", "Leads here"),
        Kind::Health => ([255; 4], "1", "Bars of health"),
    }
}

fn signs(pen: &mut Pen, at: &At, marks: &[&Mark], letter: f32, ratio: f32) {
    // Health first, so that ways, panels and doors stand over it.
    let (health, others): (Vec<&Mark>, Vec<&Mark>) = marks.iter().partition(|m| m.kind == Kind::Health);
    for m in health.into_iter().chain(others) {
        let size = letter * if m.kind == Kind::Health { 0.8 } else { 1.0 };
        let (edge, thick, radius) = (0.75 * size, 2.0 * ratio, 0.72 * size);
        let [x, y] = at.to([m.x as f32, m.y as f32]);
        if x < -edge || y < -edge || x > pen.width + edge || y > pen.height + edge {
            continue;
        }
        // A sign at the map's rim is kept whole on the page.
        let (x, y) = (x.min(pen.width - edge).max(edge), y.min(pen.height - edge).max(edge));
        pen.circle(x, y, radius + thick / 2.0, radius + thick / 2.0, BLACK);
        pen.circle(x, y, radius - thick / 2.0, radius - thick / 2.0, told(m.kind).0);
        let size = size.round();
        let long = pen.width_of(m.sign, size);
        pen.text(m.sign, x - long / 2.0, y + size * 0.36, size, BLACK);
    }
}

fn hero(pen: &mut Pen, at: &At, place: &Whereabouts, ratio: f32) {
    at.frame(pen, [place.screen_x, place.screen_y, 320, 224].map(|n| n as f32), 1.5 * ratio, [255; 4]);
    let Some([x, y]) = at.target.map(|t| at.to(t)) else { return };
    // A ring, so that the hero shows on dark and light ground and is not hidden.
    for (colour, thick) in [(BLACK, 8.0 * ratio), (HERE, 4.0 * ratio)] {
        pen.circle(x, y, 14.0 * ratio + thick / 2.0, thick, colour);
    }
}

fn key(p: &mut P, marks: &[&Mark]) {
    p.el("div", &["xm-key"], |p| {
        for kind in Kind::ALL.into_iter().filter(|kind| marks.iter().any(|m| m.kind == *kind)) {
            p.el("span", &["item"], |p| {
                let (_, sign, words) = told(kind);
                p.say("b", &[kind.name()], sign);
                p.say("span", &[], words);
            });
        }
    });
}

impl Pages {
    pub(super) fn map<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, room: Room<'a>) {
        let Some(place) = &v.at else { return empty(p, "Enter a stage to see the current section.") };
        let made = self.land.picture().filter(|made| made.key.split('#').next() == Some(place.stage));
        let Some(made) = made else { return empty(p, "Drawing the stage…") };
        let near = room.width / ACROSS;
        // A part no larger than the page is on it whole as it is.
        let (width, height) = (made.land.width() as f32, made.land.height() as f32);
        let small = near <= (room.width / width).min((room.height - WORDS * room.unit) / height);
        let whole = self.whole && !small;
        // The whole part has room for what leads on, not for all the health in it.
        let marks: Vec<&Mark> = v.marks.iter().filter(|m| !whole || m.kind != Kind::Health).collect();
        p.el("div", &["xm-map"], |p| {
            p.say("div", &["caption"], place.stage);
            p.el("div", &["stats"], |p| {
                p.say("span", &[], &format!("Health {}", v.status.health));
                status::health(p, &v.status);
                if v.status.meter >= 0 {
                    p.say("span", &[], "Power");
                    status::meter(p, &v.status);
                }
            });
            let drawn = marks.clone();
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let open = if whole || small { Open::Fit } else { Open::At(near) };
                let fold = if whole { Folding::Always } else { Folding::No };
                let here = [place.x as f32, place.y as f32];
                let map = Map { follow: Follow::After(HOLD), fold, seam: SEAM, ..Map::new(&made.key, &made.land, Some(here), open) };
                self.view.draw(pen, room.now, &map, |pen, at| {
                    if v.shown.marks {
                        signs(pen, at, &drawn, LETTER * room.unit, room.ratio);
                    }
                    hero(pen, at, place, room.ratio);
                });
            });
            p.el("div", &["words"], |p| {
                p.el("div", &["taps"], |p| {
                    tap(p, if v.shown.marks { "Hide ways" } else { "Show ways" }, v.shown.marks, Ask::Ways);
                    if !small {
                        tap(p, if whole { "Near me" } else { "Whole map" }, false, Ask::Whole);
                    }
                });
                if v.shown.marks {
                    key(p, &marks);
                    if let Some(words) = goal(place.stage) {
                        p.say("div", &["goal"], words);
                    }
                }
                v.guardians.iter().for_each(|g| status::foe(p, g));
            });
        });
    }
}
