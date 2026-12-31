// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the land in the pictures of the game's own MAP screen, dark where the party has not been near, with the
//! towns, the pin and the goal. It goes with the party until it is dragged; a pinch makes it larger or smaller.

use super::{button, Ask, P};
use crate::journey::{bearing, Do, Journey};
use crate::land::{cover, written, HIGH, PLACES, WIDE};
use crate::panels::{Cells, Point};
use mdpages::ui::{Colour, Gesture, Land, Pen, Unseen};
use mdpages::{Act, Room};
use shared::zoom::{moved, Plan, Zoom};
use std::cell::Cell;
use std::sync::Arc;

const BACK: Colour = [0x0e, 0x19, 0x20, 255];
/// Over the land not seen.
const DARK: Colour = [0, 0, 0, 205];
const LINES: Colour = [0x19, 0x2b, 0x35, 255];
const TRAIL: Colour = [0x42, 0x97, 0x7c, 255];
const TOWN: Colour = [255; 4];
const PLACE: Colour = [0xff, 0xd0, 0x78, 255];
const GOAL: Colour = [0xff, 0x50, 0x50, 255];
const PIN: Colour = [0xff, 0xc0, 0x5e, 255];
const BLACK: Colour = [0, 0, 0, 255];

/// The height of the pages' plain letters in pixels; the game's own come in whole steps.
pub fn letters(room: &Room) -> f32 {
    let size = room.unit * 5.2;
    if room.look.is_some() { (size / 10.0).floor().max(1.0) * 10.0 } else { size }
}

/// What the map shows.
#[derive(Clone, Copy, PartialEq)]
enum Shown {
    Whole,
    /// As near as it opens, round the party.
    Near,
    /// As it was pinched or dragged.
    At(Zoom),
}

pub struct Chart {
    ratio: f32,
    shown: Shown,
    /// Pixels a square as it opens, and the size of the map, both of the last showing.
    near: Cell<f32>,
    room: Cell<[f32; 2]>,
    cover: Option<(Cells, Arc<Unseen>)>,
}

impl Chart {
    pub fn new(ratio: f32) -> Chart {
        Chart { ratio, shown: Shown::Near, near: Cell::new(24.0), room: Cell::new([1.0; 2]), cover: None }
    }

    /// Lifts the dark from what was seen from these squares.
    pub fn uncover(&mut self, cells: &Cells) {
        if self.cover.as_ref().is_none_or(|(had, _)| !Arc::ptr_eq(&had.0, &cells.0)) {
            self.cover = cover(&cells.0).map(|cover| (cells.clone(), cover));
        }
    }

    pub fn whole(&mut self) {
        self.shown = Shown::Whole;
    }

    pub fn follow(&mut self) {
        self.shown = match self.shown {
            Shown::At(zoom) => Shown::At(Zoom { centre: None, ..zoom }),
            _ => Shown::Near,
        };
    }

    /// How the map is being looked at, in words.
    pub fn view(&self) -> &'static str {
        match self.shown {
            Shown::Whole => "Overview",
            Shown::At(Zoom { centre: Some(_), .. }) => "Where dragged",
            _ => "Following",
        }
    }

    fn zoom(&self) -> Option<Zoom> {
        match self.shown {
            Shown::Whole => None,
            Shown::Near => Some(Zoom { cell: self.near.get(), centre: None }),
            Shown::At(zoom) => Some(zoom),
        }
    }

    /// How the map lies in its window. A place is the middle of its square.
    fn plan(&self, v: &Journey, zoom: Option<Zoom>) -> Plan {
        let [w, h] = self.room.get();
        let party = v.party.map_or([0.0; 2], |at| [at.x as f32, at.y as f32]);
        let last = [WIDE, HIGH].map(|side| side as f32 - 0.5);
        match (zoom, v.bounds) {
            (Some(Zoom { cell, centre }), _) => {
                let [x, y] = centre.unwrap_or(party);
                Plan { cell, centre: if v.land { [x.clamp(-0.5, last[0]), y.clamp(-0.5, last[1])] } else { [x, y] }, zoomed: true }
            }
            (None, Some(b)) if !v.land => {
                // The trail alone, with room at the edges for the party's ring and the pin.
                let fit = |room: f32, from: i32, to: i32| (room - 24.0).max(1.0) / (1 + to - from) as f32;
                let cell = fit(w, b.x0, b.x1).min(fit(h, b.y0, b.y1)).min(48.0).min(self.near.get());
                Plan { cell, centre: [(b.x0 + b.x1) as f32 / 2.0, (b.y0 + b.y1) as f32 / 2.0], zoomed: false }
            }
            _ => Plan { cell: (w / WIDE as f32).min(h / HIGH as f32), centre: last.map(|end| (end - 0.5) / 2.0), zoomed: false },
        }
    }

    pub fn moved(&mut self, v: &Journey, gesture: Gesture) {
        let had = self.zoom();
        let zoom = moved(|zoom| self.plan(v, zoom), had, self.room.get(), gesture);
        self.shown = match zoom {
            None => Shown::Whole,
            // A pinch alone does not take the map from the party.
            Some(z) if gesture.zoom != 1.0 && had.is_none_or(|had| had.centre.is_none()) => Shown::At(Zoom { centre: None, ..z }),
            Some(z) => Shown::At(z),
        };
    }

    pub fn page<'a>(&'a self, p: &mut P<'a>, v: &'a Journey, land: Option<&'a Arc<Land>>, room: Room<'a>) {
        let (Some(party), Some(s)) = (v.party, v.status) else { return p.text("Start or load a game.") };
        let near = if v.town.is_empty() { String::new() } else { format!("Near {} · ", v.town) };
        let mut note = format!("{near}{} {}", written(party.x), written(party.y));
        for (what, at) in [("pin", v.pin), ("goal", v.goal_spot())] {
            if let Some(at) = at {
                note += &format!("  ·  To {what}: {}", bearing(party, at));
            }
        }
        p.say("div", &[], &note);
        p.el("div", &["stock"], |p| {
            for (name, n) in [("Gold", s.gold), ("Health", s.health), ("Food", s.food), ("Water", s.water)] {
                p.say("span", &[], &format!("{name} {n}"));
            }
        });
        p.el("div", &["bar", "tight"], |p| {
            button(p, "Follow", Ask::Follow, false);
            button(p, "Overview", Ask::Overview, false);
            button(p, "Pin here", Ask::Do(Do::Pin), false);
            if v.pin.is_some() {
                button(p, "Clear pin", Ask::Do(Do::Clear), false);
            }
            if v.land {
                button(p, "Names", Ask::Do(Do::Names), v.names);
            }
        });
        self.near.set((room.unit * 5.0).round().clamp(8.0, 48.0));
        let size = letters(&room);
        p.el("div", &["chart"], |p| p.grip(&[], Act::Do(Ask::Map), move |pen| self.draw(pen, v, land, size)));
    }

    fn draw(&self, pen: &mut Pen, v: &Journey, land: Option<&Arc<Land>>, size: f32) {
        self.room.set([pen.width.max(1.0), pen.height.max(1.0)]);
        let Plan { cell, centre, .. } = self.plan(v, self.zoom());
        let (w, h) = (pen.width, pen.height);
        let to = |x: f32, y: f32| [(w / 2.0 + (x - centre[0]) * cell).round(), (h / 2.0 + (y - centre[1]) * cell).round()];
        let spot = |at: Point| to(at.x as f32, at.y as f32);
        pen.fill(0.0, 0.0, w, h, BACK);
        if let Some(land) = land {
            let [x, y] = to(-0.5, -0.5);
            pen.land(land, self.cover.as_ref().map(|c| &c.1), [x, y, WIDE as f32 * cell, HIGH as f32 * cell], DARK);
            if v.names {
                names(pen, v.party.map(spot), cell, size, to);
            }
        } else {
            trail(pen, v, cell, to);
        }
        let mut mark = |[x, y]: [f32; 2], r: f32, colour| pen.fill(x - r, y - r, 2.0 * r, 2.0 * r, colour);
        let half = (cell * 0.3).round();
        if let Some(goal) = v.goal_spot().map(spot) {
            mark(goal, half.max(5.0), BLACK);
            mark(goal, (half - 3.0).max(3.0), GOAL);
        }
        if let Some(pin) = v.pin.map(spot) {
            mark(pin, half.max(5.0), PIN);
        }
        if let Some([x, y]) = v.party.map(spot) {
            let thick = (3.0 * self.ratio.max(1.0)).round();
            pen.circle(x, y, (cell * 0.5).max(8.0) + thick / 2.0, thick, [255; 4]);
        }
    }
}

/// Only the squares stood on, over a grid: for a cartridge whose land is laid out otherwise.
fn trail(pen: &mut Pen, v: &Journey, cell: f32, to: impl Fn(f32, f32) -> [f32; 2]) {
    if cell >= 12.0 {
        let [x, y] = to(-0.5, -0.5);
        let along = |from: f32, long: f32| (0..=(long / cell) as i32).map(move |i| (from.rem_euclid(cell) + i as f32 * cell).round());
        along(x, pen.width).for_each(|x| pen.fill(x, 0.0, 1.0, pen.height, LINES));
        along(y, pen.height).for_each(|y| pen.fill(0.0, y, pen.width, 1.0, LINES));
    }
    let side = (cell - 1.0).max(1.0);
    for at in v.cells.0.chunks_exact(2) {
        let [x, y] = to(at[0] as f32 - 0.5, at[1] as f32 - 0.5);
        pen.fill(x, y, side, side, TRAIL);
    }
}

/// The towns, and the other places once the look is near enough to tell them apart, each named where there is room.
fn names(pen: &mut Pen, party: Option<[f32; 2]>, cell: f32, size: f32, to: impl Fn(f32, f32) -> [f32; 2]) {
    let mut taken: Vec<[f32; 4]> = party.iter().map(|[x, y]| [x - 14.0, y - 14.0, 28.0, 28.0]).collect();
    let high = (size * 0.9).round();
    let r = (size / 8.0).round().max(4.0);
    let (w, h) = (pen.width, pen.height);
    for place in PLACES.iter().filter(|p| p.town || cell >= 6.0) {
        let [x, y] = to(place.x as f32, place.y as f32);
        if x < 0.0 || y < 0.0 || x > w || y > h {
            continue;
        }
        let colour = if place.town { TOWN } else { PLACE };
        pen.fill(x - r - 2.0, y - r - 2.0, 2.0 * r + 4.0, 2.0 * r + 4.0, BLACK);
        pen.fill(x - r, y - r, 2.0 * r, 2.0 * r, colour);
        let wide = pen.width_of(place.name, size).ceil() + 2.0 * r;
        let beside = [
            [x + r + 4.0, y - high / 2.0],
            [x - r - 4.0 - wide, y - high / 2.0],
            [x - wide / 2.0, y - r - 4.0 - high],
            [x - wide / 2.0, y + r + 4.0],
        ];
        let is_free = |[l, t]: &[f32; 2]| {
            let inside = *l >= 0.0 && *t >= 0.0 && l + wide <= w && t + high <= h;
            inside && !taken.iter().any(|[a, b, c, d]| *l < a + c && l + wide > *a && *t < b + d && t + high > *b)
        };
        let Some([l, t]) = beside.into_iter().find(is_free).map(|spot| spot.map(f32::round)) else { continue };
        taken.push([l, t, wide, high]);
        pen.fill(l, t, wide, high, BLACK);
        pen.text(place.name, l + r, t + (size * 0.8).round(), size, colour);
    }
}
