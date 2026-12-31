// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the room in the game's own art, folded into rows so that all of it is as large as the page allows, with the
//! ways out by letter and name under it, and after a tap what its chests hold and where every door leads.

use super::{Ask, Sight, P};
use crate::view::{MapView, Way};
use mdpages::map::{At, Follow, Folding, Map, Open, Point};
use mdpages::signs::{star, star_in, tick_in};
use mdpages::ui::{when, Colour, Pen};
use mdpages::Act;

/// The letters on the map, in layout units.
const LETTER: f32 = 5.2;
/// How high a mark stands over its place, in its own radii.
const POST: f32 = 2.4;
/// Seconds until the map goes back to Asha.
const HOLD: f64 = 4.0;
const SEAM: Colour = [0x6f, 0x86, 0xb8, 255];
const WHITE: Colour = [255; 4];
const BLACK: Colour = [0, 0, 0, 255];
const DOOR: Colour = [0xff, 0xcf, 0x61, 255];
const ASHA: Colour = [0xff, 0x4a, 0x3d, 255];

/// What a mark stands for, with its style on the page.
#[derive(Clone, Copy, PartialEq)]
enum Look {
    Way,
    Shut,
    Chest,
    Next,
}

impl Look {
    fn class(self) -> &'static str {
        ["", "shut", "chest", "next"][self as usize]
    }

    fn colour(self) -> Colour {
        [[0x8b, 0xe0, 0xff, 255], [0xff, 0x9a, 0x7a, 255], [0xff, 0xcf, 0x4a, 255], [0x7d, 0xff, 0x8a, 255]][self as usize]
    }
}

/// Instead of a letter, a star for the story's next step and a tick for nothing left.
const STAR: &str = "★";
const TICK: &str = "✓";

/// The way out at which the story's next step is.
fn next_way(v: &MapView) -> Option<&Way> {
    let next = v.next.as_ref()?;
    v.ways.iter().find(|w| (w.x - next.x).abs() < 16 && (w.y - next.y).abs() < 24)
}

fn look_of(v: &MapView, way: &Way) -> Look {
    if next_way(v) == Some(way) {
        Look::Next
    } else if way.shut {
        Look::Shut
    } else {
        Look::Way
    }
}

struct Line<'a> {
    marks: Vec<&'a str>,
    look: Look,
    words: String,
}

/// The words under the map.
fn key_lines(v: &MapView) -> Vec<Line<'_>> {
    let mut lines: Vec<Line> = Vec::new();
    if let Some(next) = &v.next {
        let at = next_way(v).map_or(String::new(), |way| format!(": {}", way.mark));
        lines.push(Line { marks: vec![STAR], look: Look::Next, words: format!("{}{at}", next.title) });
    }
    for w in &v.ways {
        let look = look_of(v, w);
        let words = format!("{}{}", w.name.as_deref().unwrap_or("Not seen yet"), if w.shut { " (shut)" } else { "" });
        // Doors into the same room share a line.
        match lines.iter_mut().find(|l| l.look == look && l.words == words) {
            Some(same) => same.marks.push(&w.mark),
            None => lines.push(Line { marks: vec![&w.mark], look, words }),
        }
    }
    lines.extend(v.things.iter().map(|t| Line { marks: vec![&t.mark], look: Look::Chest, words: t.text.clone() }));
    if v.shown.secrets && v.things.is_empty() {
        lines.push(Line { marks: vec![TICK], look: Look::Chest, words: "No chest left here".into() });
    }
    lines
}

/// Draws marks on posts, each beside those that are there already and whole on the page.
struct Marks {
    letter: f32,
    ratio: f32,
    placed: Vec<Point>,
}

impl Marks {
    fn put(&mut self, pen: &mut Pen, at: &At, place: [i32; 2], mark: &str, colour: Colour) {
        let radius = self.letter * 0.68;
        let [x, y] = at.to(place.map(|v| v as f32));
        let post = radius * POST;
        // At the top of the page it hangs.
        let cy = if y > post + radius { y - post } else { y + post };
        let inside = |x: f32| x.min(pen.width - radius).max(radius);
        let is_free = |x: &f32| self.placed.iter().all(|m| (m[0] - x).hypot(m[1] - cy) > 1.9 * radius);
        let cx = [0.0, 2.0, -2.0, 4.0, -4.0].map(|n| inside(x + n * radius)).into_iter().find(is_free).unwrap_or(inside(x));
        self.placed.push([cx, cy]);
        pen.line([x, y], [cx, cy], 4.0 * self.ratio, colour);
        let edge = 1.5 * self.ratio;
        pen.circle(cx, cy, radius + edge / 2.0, 0.0, BLACK);
        pen.circle(cx, cy, radius - edge / 2.0, 0.0, colour);
        if mark == STAR {
            return star(pen, [cx, cy], radius * 0.8, BLACK);
        }
        let wide = pen.width_of(mark, self.letter);
        pen.text(mark, cx - wide / 2.0, cy + self.letter * 0.36, self.letter, BLACK);
    }
}

fn marks(pen: &mut Pen, at: &At, v: &MapView, letter: f32, ratio: f32) {
    let r = &v.room;
    // What the game's own screen shows now, and the doorway Asha came in by.
    at.frame(pen, [r.left.max(0) as f32, r.top.max(0) as f32, 256.0, 224.0], 2.0 * ratio, WHITE);
    if let Some(door) = v.door {
        at.frame(pen, [door.x as f32 - 12.0, door.y as f32 - 16.0, 24.0, 32.0], 3.0 * ratio, DOOR);
    }
    let mut marks = Marks { letter, ratio, placed: Vec::new() };
    for w in &v.ways {
        marks.put(pen, at, [w.x, w.y], &w.mark, look_of(v, w).colour());
    }
    for t in &v.things {
        marks.put(pen, at, [t.x, t.y], &t.mark, Look::Chest.colour());
    }
    if let Some(next) = v.next.as_ref().filter(|_| next_way(v).is_none()) {
        marks.put(pen, at, [next.x, next.y], STAR, Look::Next.colour());
    }
    let Some([x, y]) = at.target.map(|target| at.to(target)) else { return };
    for (colour, thick) in [(BLACK, 7.0 * ratio), (ASHA, 4.0 * ratio)] {
        pen.circle(x, y, letter * 0.6 + thick / 2.0, thick, colour);
    }
}

/// The words of the button for chests and doors, on two pages.
pub fn secret_words(shown: bool) -> &'static str {
    if shown { "Hide chests and doors" } else { "Show chests and doors" }
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a MapView) {
    let Sight { pages, room, .. } = s;
    let changing = pages.watched.view.changing_rooms();
    p.el("div", &["mw4m"], |p| {
        p.el("div", &["top"], |p| {
            p.say("b", &[], if changing { "Changing rooms…" } else { &v.name });
            p.button(&[], Act::Do(Ask::Centre), |p| p.text("Centre"));
            p.button(&[], Act::Do(Ask::Fit), |p| p.text("Fit"));
        });
        match pages.art.of(&v.room) {
            None => p.el("div", &["room"], |p| p.say("div", &[], "Drawing the room…")),
            Some(picture) => p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let here = [v.room.x as f32, v.room.y as f32];
                let unseen = pages.unseen.as_ref().filter(|_| !v.shown.land);
                let map = Map { follow: Follow::After(HOLD), fold: Folding::Always, seam: SEAM, unseen, ..Map::new(&picture.key, &picture.land, Some(here), Open::Fit) };
                pages.view.draw(pen, room.now, &map, |pen, at| {
                    if !changing {
                        marks(pen, at, v, (LETTER * room.unit).round(), room.ratio);
                    }
                });
            }),
        }
        p.el("div", &["under"], |p| {
            p.el("div", &["taps"], |p| {
                let land = if v.shown.land { "Hide unseen land" } else { "Show unseen land" };
                p.button(&[when(v.shown.land, "on")], Act::Do(Ask::Land), |p| p.text(land));
                p.button(&[when(v.shown.secrets, "on")], Act::Do(Ask::Secrets), |p| p.text(secret_words(v.shown.secrets)));
            });
            if changing {
                return;
            }
            p.el("div", &["key"], |p| {
                for line in key_lines(v) {
                    p.el("span", &["line"], |p| {
                        for mark in line.marks {
                            p.el("b", &["mark", line.look.class()], |p| match mark {
                                STAR => p.ornament(&[], star_in),
                                TICK => p.ornament(&[], tick_in),
                                letter => p.text(letter),
                            });
                        }
                        p.say("span", &[], &line.words);
                    });
                }
            });
        });
    });
}
