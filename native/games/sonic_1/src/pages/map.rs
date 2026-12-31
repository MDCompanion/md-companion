// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the act in the game's own art, with the rings, monitors, lamp posts, the giant ring and the end on it. Extra
//! lives and shields, which are easily missed, are left out.

use super::{art, figures, Sight, LOW_AIR, NO_ACT, P, STEP};
use crate::act::{ActMap, Kind, Mark, RINGS_FOR_STAGE};
use mdpages::map::{At, Follow, Map, Open, Point};
use mdpages::ui::{when, Colour, Land, Pen};
use mdpages::Act;
use std::sync::Arc;

/// Pixels of the act across the page as it opens: under four screens.
const ACROSS: f32 = 1200.0;
/// The marks' letters, in layout units.
const LETTER: f32 = 5.0;
/// Seconds until the map goes back to Sonic.
const HOLD: f64 = 3.0;

const BLACK: Colour = [0, 0, 0, 255];
const WHITE: Colour = [255; 4];
const GOLD: Colour = [0xff, 0xe1, 0x3e, 255];
const RING_EDGE: Colour = [0x3a, 0x26, 0, 255];
/// The giant ring while Sonic holds the rings for it.
const STAGE: Colour = [0xff, 0x9c, 0xf0, 255];
/// A lamp post passed, and the giant ring while rings are missing.
const USED: Colour = [0x8d, 0x97, 0xaa, 255];
const END: Colour = [0x5d, 0xff, 0x8a, 255];
const SONIC_EDGE: Colour = [0, 0x15, 0x3a, 255];
const WATER: Colour = [40, 130, 255, 77];
const SURFACE: Colour = [0x9a, 0xd4, 0xff, 255];

/// Where a sign may go when its own place is taken: beside, above, below, then the corners.
const SIDES: [Point; 8] = [[1.0, 0.0], [-1.0, 0.0], [0.0, -1.0], [0.0, 1.0], [1.0, -1.0], [-1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]];

/// The picture under the marks, and how the act's places lie on it.
#[derive(Clone, Copy)]
struct Under<'a> {
    land: &'a Arc<Land>,
    /// Pixels of the act to one of the picture, and the act's y of its first row.
    step: f32,
    top: f32,
}

impl Under<'_> {
    fn place(&self, x: i32, y: i32) -> Point {
        let (wide, high) = (self.land.width() as f32, self.land.height() as f32);
        [(x as f32 / self.step).clamp(0.0, wide), ((y as f32 - self.top) / self.step).clamp(0.0, high)]
    }
}

/// The places taken by signs, each with half its size. Signs that would cover each other stand side by side.
#[derive(Default)]
struct Taken(Vec<(Point, f32)>);

impl Taken {
    fn is_free(&self, [x, y]: Point, r: f32) -> bool {
        self.0.iter().all(|&([ox, oy], other)| (ox - x).abs() >= other + r || (oy - y).abs() >= other + r)
    }

    fn free(&mut self, [x, y]: Point, r: f32) -> Point {
        let away = |n: i32| SIDES.map(|[dx, dy]| [x + dx * n as f32 * r / 3.0, y + dy * n as f32 * r / 3.0]);
        let mut places = std::iter::once([x, y]).chain((1..24).flat_map(away));
        let at = places.find(|&at| self.is_free(at, r)).unwrap_or(away(23)[7]);
        self.0.push((at, r));
        at
    }
}

fn water(pen: &mut Pen, at: &At, m: &ActMap, under: Under) {
    let Some(y) = m.water else { return };
    let (wide, high) = (under.land.width() as f32, under.land.height() as f32);
    let [_, first] = under.place(0, y);
    if first >= high {
        return;
    }
    let line = (2.0 * at.scale[1] / under.step).round().max(2.0);
    for [x, y, w, h] in at.parts([0.0, first, wide, high - first]) {
        pen.fill(x, y, w, h, WATER);
        pen.fill(x, y, w, line, SURFACE);
    }
}

/// A sign in a circle.
fn sign(pen: &mut Pen, [x, y]: Point, words: &str, letter: f32, edge: f32, fill: Colour) {
    let radius = 0.72 * letter;
    pen.circle(x, y, radius + edge / 2.0, 0.0, BLACK);
    pen.circle(x, y, radius - edge / 2.0, 0.0, fill);
    written(pen, [x, y], words, letter);
}

/// Black letters with their middle at this point.
fn written(pen: &mut Pen, [x, y]: Point, words: &str, letter: f32) {
    let long = pen.width_of(words, letter);
    pen.text(words, x - long / 2.0, y + letter * 0.36, letter, BLACK);
}

/// A plate with a word, its foot in the middle at this point.
fn plate(pen: &mut Pen, [x, y]: Point, words: &str, letter: f32, edge: f32, fill: Colour) {
    let (w, h) = (2.4 * letter, 1.2 * letter);
    pen.fill(x - w / 2.0 - edge, y - h - edge, w + 2.0 * edge, h + 2.0 * edge, BLACK);
    pen.fill(x - w / 2.0, y - h, w, h, fill);
    written(pen, [x, y - h / 2.0], words, letter);
}

fn marks(pen: &mut Pen, at: &At, s: &Sight, m: &ActMap, under: Under) {
    let ratio = s.room.ratio;
    // Screen pixels to one of the act.
    let scale = at.scale[0] / under.step;
    let is_far = scale < 0.5;
    let letter = (LETTER * s.room.unit * if is_far { 0.7 } else { 1.0 }).round();
    let around = 60.0 * ratio;
    let (wide, high) = (pen.width, pen.height);
    let is_near = |[x, y]: Point| x > -around && y > -around && x < wide + around && y < high + around;
    let place = |x, y| Some(at.to(under.place(x, y))).filter(|&p| is_near(p));
    let radius = (2.0 * ratio).max(6.0 * scale);
    let thick = (radius / 3.0).max(1.0);
    for [x, y] in m.rings.chunks_exact(2).filter_map(|ring| place(ring[0], ring[1])) {
        if radius >= 4.0 {
            pen.circle(x, y, radius + thick / 2.0, 0.0, RING_EDGE);
            pen.circle(x, y, radius - thick / 2.0, 0.0, GOLD);
        } else {
            pen.circle(x, y, radius, 0.0, GOLD);
        }
    }
    let mut taken = Taken::default();
    let mut shown: Vec<&Mark> = m.marks.iter().filter(|mark| !mark.secret).collect();
    shown.sort_by_key(|mark| mark.kind);
    let edge = 2.0 * ratio;
    for mark in shown {
        let Some(p) = place(mark.x, mark.y) else { continue };
        match mark.kind {
            Kind::Post => {
                let colour = if mark.used { USED } else { GOLD };
                sign(pen, taken.free(p, 0.8 * letter), &mark.n.to_string(), letter, edge, colour);
            }
            Kind::GiantRing => {
                let ready = s.views.hunt.as_ref().is_some_and(|h| h.rings >= RINGS_FOR_STAGE);
                sign(pen, taken.free(p, 0.9 * letter), "50", letter, edge, if ready { STAGE } else { USED });
            }
            Kind::End => {
                let [x, y] = taken.free([p[0], p[1] - 0.6 * letter], 1.2 * letter);
                plate(pen, [x, y + 0.6 * letter], "END", letter, edge, END);
            }
            Kind::Monitor => {
                let side = 16.0 * (letter / 16.0).round().max(1.0);
                let edge = (3.0 * ratio).round().max(2.0);
                let [x, y] = taken.free(p, side / 2.0 + edge).map(|n| (n - side / 2.0).round());
                pen.fill(x - edge, y - edge, side + 2.0 * edge, side + 2.0 * edge, WHITE);
                pen.fill(x, y, side, side, BLACK);
                let picture = s.pages.art.chunks(&m.key).and_then(|chunks| s.room.picture(&art::sign(chunks, mark.n)));
                if let Some(picture) = picture {
                    pen.picture(picture, x, y, side, side);
                }
            }
        }
    }
    if let Some(act) = &s.views.act {
        let [left, first] = under.place(act.camera_x, act.camera_y);
        let [right, last] = under.place(act.camera_x + 320, act.camera_y + 224);
        if left < right && first < last {
            at.frame(pen, [left, first, right - left, last - first], 2.0 * ratio.round().max(1.0), WHITE);
        }
    }
    // Sonic is a ring, so that nothing under it is lost.
    if let Some([x, y]) = at.target.map(|t| at.to(t)) {
        for (colour, thick) in [(SONIC_EDGE, 8.0 * ratio), (WHITE, 4.0 * ratio)] {
            pen.circle(x, y, 0.6 * letter + thick / 2.0, thick, colour);
        }
    }
}

/// What each sign means.
fn key(p: &mut P, s: &Sight, m: &ActMap) {
    let mut line = |colour: &str, sign: &str, words: &str| {
        p.el("span", &["line"], |p| {
            p.say("b", &[colour, when(sign.is_empty(), "dot")], sign);
            p.say("span", &[], words);
        });
    };
    let has = |kind: Kind| m.marks.iter().any(|mark| mark.kind == kind);
    line("ring", "", "Ring");
    if has(Kind::Post) {
        line("ring", "1", "Lamp post");
    }
    if let Some(h) = s.views.hunt.as_ref().filter(|_| has(Kind::GiantRing)) {
        let short = RINGS_FOR_STAGE - h.rings;
        let words = if short > 0 { format!("Special stage: {short} more") } else { "Special stage: ready".into() };
        line(if short > 0 { "used" } else { "stage" }, "50", &words);
    }
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let v = s.views;
    let art = v.map.as_ref().and_then(|m| s.pages.art.ground(&m.key)).map(|g| Under { land: &g.land, step: 1.0, top: g.top as f32 });
    let floors = || s.pages.floors.as_ref().map(|(_, land)| Under { land, step: STEP, top: 0.0 });
    let (Some(act), Some(under)) = (&v.act, art.or_else(floors)) else {
        return match &v.stage {
            Some(stage) => figures::in_stage(p, stage),
            None => p.el("div", &["s1"], |p| p.say("div", &[], NO_ACT)),
        };
    };
    p.el("div", &["s1 act"], |p| {
        p.el("div", &["top"], |p| {
            p.say("h3", &[], &act.name);
            match (act.air, &v.boss, &v.hunt) {
                (Some(air), ..) if air <= LOW_AIR => p.say("span", &["low"], &format!("Low air {air} s")),
                (Some(air), ..) => p.say("span", &[], &format!("Air {air} s")),
                (None, Some(boss), _) => p.say("span", &[], &figures::hits(boss)),
                (None, None, Some(hunt)) => p.say("span", &[], &format!("{} rings left", hunt.lying)),
                (None, None, None) => {}
            }
        });
        p.grip(&["map"], Act::Do(()), move |pen| {
            let open = Open::At(pen.width / ACROSS * under.step);
            let key = format!("{} {}", act.name, under.step);
            // A game that is about running: the map returns to Sonic by itself, whether he moves or not.
            let map = Map { follow: Follow::After(HOLD), ..Map::new(&key, under.land, Some(under.place(act.x, act.y)), open) };
            s.pages.view.draw(pen, s.room.now, &map, |pen, at| {
                let nothing = ActMap { key: String::new(), top: 0, width: 0, height: 0, rings: Vec::new(), marks: Vec::new(), water: None };
                let m = v.map.as_ref().unwrap_or(&nothing);
                water(pen, at, m, under);
                marks(pen, at, &s, m, under);
            });
        });
        if let Some(m) = &v.map {
            p.el("div", &["key"], |p| key(p, &s, m));
        }
    });
}
