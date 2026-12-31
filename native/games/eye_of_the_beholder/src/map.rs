// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: a floor as the party has seen it. North is up.

use crate::floor::{side, spot, Layout};
use crate::record::{Seen, FLOORS};
use crate::watch::Watch;
use crate::{Ask, Here};
use mdpages::crawl::{CrawlView, Plain};
use mdpages::ui::{Colour, Page, Pen};
use mdpages::{Act, Room};

type P<'a> = Page<'a, Act<Ask>>;

const PAPER: Colour = [10, 14, 29, 255];
const LINE: Colour = [29, 39, 65, 255];
const WALKED: Colour = [58, 109, 170, 255];
const WALL: Colour = [226, 232, 246, 255];
/// What only the full map shows.
const UNSEEN: Colour = [44, 34, 66, 255];
const UNSEEN_DOT: Colour = [128, 104, 178, 255];
const UNSEEN_WALL: Colour = [128, 104, 178, 255];
const DOOR: Colour = [240, 176, 76, 255];
const LETTER: Colour = [255, 255, 255, 255];
const PARTY: Colour = [255, 218, 107, 255];

#[derive(Default)]
pub struct Map {
    pub chart: CrawlView,
    /// Another floor than the party's, from 0.
    other: Option<usize>,
    /// The player asked for the full map.
    pub full: bool,
    pub layout: Layout,
}

/// The letter of each thing on the map, and what it is called. A door has its colour.
const SIDES: [(u32, &str, &str); 7] = [
    (side::UP, "U", "stairs up"),
    (side::DOWN, "D", "stairs down"),
    (side::LOCK, "L", "lock"),
    (side::EXAMINE, "?", "something to examine"),
    (side::ALCOVE, "A", "alcove"),
    (side::SWITCH, "S", "switch"),
    (side::SECRET, "X", "false wall"),
];
const SPOTS: [(u32, &str, &str); 8] = [
    (spot::UP, "U", "stairs up"),
    (spot::DOWN, "D", "stairs down"),
    (spot::PLATE, "P", "floor plate"),
    (spot::LEAVES, "E", "leads to another level"),
    (spot::MOVES, "M", "moves the party"),
    (spot::TURNS, "R", "turns the party"),
    (spot::TRAP, "T", "trap"),
    (spot::TRIGGER, "H", "hidden trigger"),
];

fn letter(of: &[(u32, &'static str, &'static str)], what: u32) -> Option<&'static str> {
    of.iter().find(|m| m.0 == what).map(|m| m.1)
}

/// The floors to choose from: those the party knows and the one it is on.
fn floors(watch: &Watch, here: Option<&Here>) -> Vec<usize> {
    let own = here.map(|h| h.level as usize - 1);
    (0..FLOORS).filter(|&f| own == Some(f) || watch.record.floors().knows(f)).collect()
}

impl Map {
    pub fn new(full: bool) -> Self {
        Self { full, ..Self::default() }
    }

    /// The party went to another floor, or another party is there: the map goes with it, and the layout is read anew.
    pub fn moved_on(&mut self) {
        self.other = None;
        self.layout = Layout::default();
    }

    /// Of the squares of the party's floor that can be stood on, how many it has walked.
    fn walked(&self, squares: &[Seen]) -> Option<(usize, usize)> {
        let open = || self.layout.squares.iter().zip(squares).filter(|(whole, _)| whole.0 != 0);
        let all = open().count();
        (all > 0).then(|| (open().filter(|(_, seen)| seen.walked()).count(), all))
    }

    /// The next known floor down, or up; none for the party's own.
    pub fn look(&mut self, step: Option<isize>, watch: &Watch, here: Option<&Here>) {
        self.other = step.and_then(|step| {
            let all = floors(watch, here);
            let at = all.iter().position(|&f| Some(f) == self.floor(watch, here))?;
            all.get(at.checked_add_signed(step)?).copied()
        });
        if self.other == here.map(|h| h.level as usize - 1) {
            self.other = None;
        }
    }

    fn floor(&self, watch: &Watch, here: Option<&Here>) -> Option<usize> {
        let known = floors(watch, here);
        let own = here.map(|h| h.level as usize - 1);
        self.other.filter(|f| known.contains(f)).or(own).or(known.last().copied())
    }

    pub fn page<'a>(&'a self, watch: &'a Watch, here: Option<&'a Here>, room: Room<'a>, p: &mut P<'a>) {
        let wide = room.width >= room.height * 1.15;
        p.el("div", &["eye", "map", if wide { "wide" } else { "tall" }], |p| {
            let Some(floor) = self.floor(watch, here) else {
                p.text("The map starts when the party walks in the dungeon.");
                return notices(watch, p);
            };
            let own = here;
            let here = here.filter(|h| h.level as usize - 1 == floor);
            p.el("div", &["chart"], |p| {
                p.grip(&[], Act::Do(Ask::Map), move |pen| self.draw(pen, watch, floor, here));
            });
            p.el("div", &["side"], |p| {
                p.say("h3", &[], &format!("Level {}", floor + 1));
                match (here, own) {
                    (Some(h), _) => {
                        p.say("div", &[], &format!("Facing {}", h.facing));
                        if let Some((walked, all)) = self.walked(watch.record.floors().floor(floor)) {
                            p.say("div", &[], &format!("Walked {walked} of {all} open squares"));
                        }
                    }
                    (None, Some(own)) => p.say("div", &[], &format!("Your party is on level {}.", own.level)),
                    _ => {}
                }
                let all = floors(watch, own);
                if all.len() > 1 {
                    let at = all.iter().position(|&f| f == floor);
                    p.el("div", &["keys"], |p| {
                        for (words, step, on) in [("▲ Up", -1, at != Some(0)), ("▼ Down", 1, at != Some(all.len() - 1))] {
                            if on {
                                p.button(&[], Act::Do(Ask::Floor(Some(step))), |p| p.text(words));
                            } else {
                                p.el("button", &["off"], |p| p.text(words));
                            }
                        }
                        if here.is_none() {
                            p.button(&[], Act::Do(Ask::Floor(None)), |p| p.text("Party"));
                        }
                    });
                }
                p.el("div", &["keys"], |p| {
                    p.button(&[], Act::Do(Ask::Full), |p| p.text(if self.full { "Full map: On" } else { "Full map: Off" }));
                });
                if self.full && here.is_none() {
                    p.say("div", &[], "The full map shows only the level your party is on.");
                }
                for words in self.key(watch, floor, here.is_some()) {
                    p.say("div", &[], &words);
                }
                let focus = watch.walk.located(floor);
                if let Some(item) = focus {
                    p.say("div", &[], &format!("Pink outline, {} last seen at ({}, {})", item.name, item.square % 32, item.square / 32));
                    if let Some(at) = watch.position() {
                        if at == (floor, item.square) {
                            p.say("div", &[], "At the recorded spot. Check the ground.");
                        } else if watch.walk.trail(at, (floor, item.square)).is_none() {
                            p.say("div", &[], "No continuous trail to this spot.");
                        }
                    }
                    p.button(&[], Act::Do(Ask::StopLocating), |p| p.text("Stop locating"));
                }
                for item in watch.walk.finds.iter().rev().filter(|i| i.level == floor + 1 && Some(*i) != focus) {
                    p.say("div", &[], &format!("Pink, last seen: {} ({}, {})", item.name,
                        item.square % 32, item.square / 32));
                }
                if watch.walk.steps.iter().any(|&(f, _)| f == floor) {
                    p.say("div", &[], "Mint dots: recent steps. Brightest last.");
                    if let Some((f, n)) = watch.walk.goal(floor) {
                        if let Some(path) = watch.position().and_then(|at| watch.walk.trail(at, (f, n))) {
                            p.say("div", &[], &format!("Gold dots to ({}, {}), {} past steps. Doors can change.", n % 32, n / 32, path.len() - 1));
                        }
                    }
                }
                for &(_, e) in watch.walk.links.iter().rev().filter(|(f, _)| *f == floor) {
                    let what = match e.spot {
                        spot::UP | spot::DOWN => "Stairs",
                        spot::TRAP => "Trap",
                        _ => "Crossing",
                    };
                    p.say("div", &[], &format!("{what} ({}, {}) → L{} ({}, {})",
                        e.from % 32, e.from / 32, e.floor + 1, e.to % 32, e.to / 32));
                }
                notices(watch, p);
            });
        });
    }

    /// What the letters on this floor mean.
    fn key(&self, watch: &Watch, floor: usize, own: bool) -> Vec<String> {
        let whole = if own && self.full { &self.layout.squares[..] } else { &[] };
        let shown: Vec<Seen> = watch.record.floors().floor(floor).iter().chain(whole).copied().filter(|s| s.0 != 0).collect();
        let has_side = |what| shown.iter().any(|s| (0..4).any(|way| s.side(way) == what));
        let has_spot = |what| shown.iter().any(|s| s.spot() == what);
        let mut key: Vec<String> = Vec::new();
        if has_side(side::DOOR) || has_spot(spot::DOOR) {
            key.push("Orange: door".into());
        }
        let marks = SIDES.iter().map(|m| (m, has_side(m.0))).chain(SPOTS.iter().map(|m| (m, has_spot(m.0))));
        for ((_, letter, name), _) in marks.filter(|m| m.1) {
            let words = format!("{letter}: {name}");
            if !key.contains(&words) {
                key.push(words);
            }
        }
        key
    }

    fn draw(&self, pen: &mut Pen, watch: &Watch, floor: usize, here: Option<&Here>) {
        let place = here.map(|h| [h.square % 32, h.square / 32]);
        let focus = watch.walk.located(floor);
        let key = match focus {
            Some(item) => format!("level {floor} item {}", item.square),
            None => format!("level {floor}"),
        };
        let plain = Plain { key: &key, size: [32, 32], party: place, turn: 0, track: true, whole: here.is_none() || focus.is_some(), paper: PAPER };
        self.chart.draw_own(pen, &plain, |pen, corner, cell| {
            for i in 0..=32 {
                let offset = i as f32 * cell;
                pen.fill(corner[0] + offset, corner[1], 1.0, 32.0 * cell, LINE);
                pen.fill(corner[0], corner[1] + offset, 32.0 * cell, 1.0, LINE);
            }
            let squares = watch.record.floors().floor(floor);
            if here.is_some() && self.full {
                for (n, &whole) in self.layout.squares.iter().enumerate().filter(|(n, s)| s.0 != 0 && !squares[*n].walked()) {
                    let [x, y] = [n % 32, n / 32].map(|i| i as f32 * cell);
                    unseen(pen, [corner[0] + x, corner[1] + y], cell, whole);
                }
                // On an explored square the full map adds what was not seen there.
                for (n, &whole) in self.layout.squares.iter().enumerate().filter(|(_, s)| s.0 != 0) {
                    let [x, y] = [n % 32, n / 32].map(|i| i as f32 * cell);
                    letters(pen, [corner[0] + x, corner[1] + y], cell, whole);
                }
            }
            // A side may lie on the square beside it, so the squares go first.
            for paint in [square, sides, letters] {
                for (n, &seen) in squares.iter().enumerate().filter(|(_, s)| s.0 != 0) {
                    let [x, y] = [n % 32, n / 32].map(|i| i as f32 * cell);
                    paint(pen, [corner[0] + x, corner[1] + y], cell, seen);
                }
            }
            for &((f, n), done) in &watch.walk.journal.marks {
                if f == floor && !done {
                    let [x, y] = [n % 32, n / 32].map(|a| a as f32 * cell);
                    pen.fill(corner[0] + x + cell * 0.65, corner[1] + y + cell * 0.15,
                        cell * 0.2, cell * 0.2, [255, 219, 89, 255]);
                }
            }
            for item in watch.walk.finds.iter().filter(|i| i.level == floor + 1) {
                let [x, y] = [item.square % 32, item.square / 32].map(|a| a as f32 * cell);
                if cell >= 6.0 {
                    pen.fill(corner[0] + x + cell * 0.6, corner[1] + y + cell * 0.7,
                        cell * 0.23, cell * 0.13, [255, 171, 226, 255]);
                }
            }
            for (index, &(f, n)) in watch.walk.steps.iter().enumerate().rev().take(32).rev() {
                if f != floor || !squares[n].walked() || cell < 5.0 {
                    continue;
                }
                let age = watch.walk.steps.len() - 1 - index;
                let size = (cell * 0.17).max(1.0);
                let green = 255 - 4 * age.min(31) as u8;
                pen.fill(corner[0] + (n % 32) as f32 * cell + cell * 0.2,
                    corner[1] + (n / 32) as f32 * cell + cell * 0.2,
                    size, size, [93, green, 175, 255]);
            }
            if let Some(item) = focus.filter(|i| squares[i.square].walked()) {
                let [x, y] = [item.square % 32, item.square / 32].map(|a| a as f32 * cell);
                pen.edge(corner[0] + x, corner[1] + y, cell, cell, (cell * 0.12).max(1.0), [255, 171, 226, 255]);
            }
            if let Some(goal) = watch.walk.goal(floor) {
                if let Some(path) = watch.position().and_then(|at| watch.walk.trail(at, goal)) {
                    for n in path.into_iter().skip(1).filter(|&n| squares[n].walked()) {
                        pen.fill(corner[0] + (n % 32) as f32 * cell + cell * 0.2,
                            corner[1] + (n / 32) as f32 * cell + cell * 0.2,
                            (cell * 0.23).max(1.0), (cell * 0.23).max(1.0), [255, 219, 89, 255]);
                    }
                }
            }
            if let Some(h) = here {
                arrow(pen, place.unwrap_or_default().map(|i| (i as f32 + 0.5) * cell), corner, cell, h.way);
            }
        });
    }
}

fn notices(watch: &Watch, p: &mut P) {
    if watch.locked {
        p.say("div", &["warn"], "The stored map could not be read, so nothing is stored now.");
    }
    if watch.record.is_partial() {
        p.say("div", &["warn"], "Some of what this party has seen may be missing.");
    }
}

fn square(pen: &mut Pen, [x, y]: [f32; 2], cell: f32, seen: Seen) {
    if seen.walked() {
        pen.fill(x, y, cell, cell, WALKED);
    }
    if seen.spot() == spot::DOOR {
        doorway(pen, [x, y], cell);
    }
}

fn doorway(pen: &mut Pen, [x, y]: [f32; 2], cell: f32) {
    let edge = (cell * 0.3).round();
    pen.fill(x + edge, y + edge, cell - 2.0 * edge, cell - 2.0 * edge, DOOR);
}

/// A square of the full map alone: dark, with a dot in it and thin walls.
fn unseen(pen: &mut Pen, [x, y]: [f32; 2], cell: f32, whole: Seen) {
    pen.fill(x, y, cell, cell, UNSEEN);
    let dot = (cell * 0.14).round().max(1.0);
    let middle = ((cell - dot) / 2.0).round();
    pen.fill(x + middle, y + middle, dot, dot, UNSEEN_DOT);
    if whole.spot() == spot::DOOR {
        doorway(pen, [x, y], cell);
    }
    for way in (0..4).filter(|&way| !matches!(whole.side(way), 0 | side::OPEN | side::DOOR | side::UP | side::DOWN)) {
        bar(pen, [x, y], cell, way, 0.05, UNSEEN_WALL);
    }
}

/// A bar along side `way` of a square.
fn bar(pen: &mut Pen, [x, y]: [f32; 2], cell: f32, way: usize, part: f32, colour: Colour) {
    let thick = (cell * part).round().max(1.0);
    let far = cell - thick;
    let [dx, dy, w, h] = [[0.0, 0.0, cell, thick], [far, 0.0, thick, cell], [0.0, far, cell, thick], [0.0, 0.0, thick, cell]][way];
    pen.fill(x + dx, y + dy, w, h, colour);
}

fn sides(pen: &mut Pen, at: [f32; 2], cell: f32, seen: Seen) {
    for way in 0..4 {
        match seen.side(way) {
            0 | side::OPEN | side::UP | side::DOWN => {}
            side::DOOR => bar(pen, at, cell, way, 0.24, DOOR),
            _ => bar(pen, at, cell, way, 0.12, WALL),
        }
    }
}

fn write(pen: &mut Pen, [x, y]: [f32; 2], cell: f32, letter: &str) {
    let size = cell * 0.9;
    let width = pen.width_of(letter, size);
    pen.text(letter, x + (cell - width) / 2.0, y + cell * 0.5 + size * 0.35, size, LETTER);
}

/// What is on a wall stands on the wall's own square, which is empty.
fn letters(pen: &mut Pen, [x, y]: [f32; 2], cell: f32, seen: Seen) {
    if let Some(letter) = letter(&SPOTS, seen.spot()) {
        write(pen, [x, y], cell, letter);
    }
    for way in 0..4 {
        if let Some(letter) = letter(&SIDES, seen.side(way)) {
            let [dx, dy] = [[0.0, -cell], [cell, 0.0], [0.0, cell], [-cell, 0.0]][way];
            write(pen, [x + dx, y + dy], cell, letter);
        }
    }
}

fn arrow(pen: &mut Pen, [x, y]: [f32; 2], corner: [f32; 2], cell: f32, way: usize) {
    let shape = [[0.0, -0.4], [0.32, 0.34], [0.0, 0.18], [-0.32, 0.34]];
    let turned = shape.map(|[a, b]| [[a, b], [-b, a], [-a, -b], [b, -a]][way]);
    pen.polygon(&turned.map(|[a, b]| [corner[0] + x + cell * a, corner[1] + y + cell * b]), PARTY);
}
