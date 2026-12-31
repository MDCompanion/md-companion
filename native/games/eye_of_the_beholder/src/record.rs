// SPDX-License-Identifier: GPL-3.0-only
//! What each party has seen of the floors, in the order it was seen.
//!
//! A stretch of play is a `Run`. It knows which run it carries on from and how much of that run had happened by then. An
//! item is only ever added at the end of a run of this session, so a `Point` (a run and a number of its items) always
//! means the same map. Every saved state and rewind state carries the point it was made at in its name, and every save of
//! the game is kept here with its point. Going back is going to a point; what came later stays with its own run.
//!
//! Nothing is guessed: where one save may belong to several points, the new run begins with what all of them agree on,
//! where none is known it begins with nothing, and `partial` says that something may be missing.

use std::fmt::Write;

pub const FLOORS: usize = 12;
pub const SQUARES: usize = 1024;
/// The oldest saves are forgotten beyond this; a restore of one begins an incomplete map.
const SAVES: usize = 2000;

/// What the player has seen of one square: a kind of `Side` for each of its four sides, and the `Spot` it is. Zero in any
/// of them: not known.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Seen(pub u32);

impl Seen {
    pub fn side(self, way: usize) -> u32 {
        self.0 >> (4 * way) & 15
    }

    pub fn spot(self) -> u32 {
        self.0 >> 16 & 15
    }

    pub fn walked(self) -> bool {
        self.0 >> 20 & 1 != 0
    }

    pub fn with_side(self, way: usize, side: u32) -> Self {
        Self(self.0 & !(15 << (4 * way)) | side << (4 * way))
    }

    pub fn with_spot(self, spot: u32) -> Self {
        Self(self.0 & !(15 << 16) | spot << 16)
    }

    pub fn on_foot(self) -> Self {
        Self(self.0 | 1 << 20)
    }

    /// What was known, and over it what is known now.
    pub fn over(self, before: Self) -> Self {
        let fields = (0..5).map(|n| 15 << (4 * n)).chain([1 << 20]);
        Self(fields.map(|f| if self.0 & f != 0 { self.0 & f } else { before.0 & f }).sum())
    }

    /// What both say.
    fn agreed(self, other: Self) -> Self {
        let fields = (0..5).map(|n| 15 << (4 * n)).chain([1 << 20]);
        Self(fields.map(|f| if self.0 & f == other.0 & f { self.0 & f } else { 0 }).sum())
    }
}

/// `Seen` above the floor (from 0) and the square, as one number.
type Item = u64;

fn item(floor: usize, square: usize, seen: Seen) -> Item {
    u64::from(seen.0) << 14 | (floor << 10 | square) as u64
}

fn parts(item: Item) -> (usize, Seen) {
    ((item & 0x3fff) as usize, Seen((item >> 14) as u32))
}

/// Every floor's squares.
#[derive(Clone, PartialEq)]
pub struct Floors(Vec<Seen>);

impl Default for Floors {
    fn default() -> Self {
        Self(vec![Seen::default(); FLOORS * SQUARES])
    }
}

impl Floors {
    pub fn floor(&self, floor: usize) -> &[Seen] {
        &self.0[floor * SQUARES..(floor + 1) * SQUARES]
    }

    pub fn knows(&self, floor: usize) -> bool {
        self.floor(floor).iter().any(|s| s.0 != 0)
    }

    fn add(&mut self, item: Item) {
        let (at, seen) = parts(item);
        self.0[at] = seen.over(self.0[at]);
    }
}

/// A run and how many of its items had happened.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub run: u64,
    pub items: usize,
}

struct Run {
    id: u64,
    after: Option<Point>,
    /// Something from before this run may be missing.
    partial: bool,
    items: Vec<Item>,
}

/// A save of the game: the mark `watch` gave it.
#[derive(Clone, Copy, PartialEq)]
struct Save {
    mark: u64,
    at: Option<Point>,
    partial: bool,
}

/// The first line of the file. Every other line is a run (its name, the point it follows, whether it is partial, its items) or
/// a save (its mark, its point, whether that is partial); all numbers are hexadecimal.
const HEAD: &str = "eye-of-the-beholder map 1";

fn hex(word: &str) -> Option<u64> {
    u64::from_str_radix(word, 16).ok()
}

/// A point as `<run>.<items>`; "-" is none.
pub fn point_in(word: &str) -> Option<Option<Point>> {
    if word == "-" {
        return Some(None);
    }
    let (run, items) = word.split_once('.')?;
    Some(Some(Point { run: hex(run)?, items: hex(items)? as usize }))
}

pub fn point_word(point: Option<Point>) -> String {
    point.map_or("-".into(), |p| format!("{:x}.{:x}", p.run, p.items))
}

#[derive(Default)]
pub struct Record {
    runs: Vec<Run>,
    saves: Vec<Save>,
    /// The runs before this one are from earlier sessions. States made then may know more items of them than the file
    /// does, so nothing is ever added to them.
    ours: usize,
    /// Where play is now; none: a map with nothing in it yet.
    at: Option<Point>,
    partial: bool,
    now: Floors,
}

impl Record {
    /// None: this is not a record that this version can read.
    pub fn read(text: &str) -> Option<Self> {
        let mut lines = text.lines();
        lines.next().filter(|&l| l == HEAD)?;
        let mut read = Self::default();
        for line in lines {
            let words: Vec<&str> = line.split(' ').collect();
            let [kind, name, at, partial, items @ ..] = &words[..] else { return None };
            let (name, at, partial) = (hex(name)?, point_in(at)?, *partial == "1");
            // A run follows an earlier one, so a chain always ends.
            if at.is_some_and(|p| read.run(p.run).is_none_or(|r| p.items > r.items.len())) {
                return None;
            }
            match *kind {
                "run" if read.run(name).is_none() => {
                    let items: Vec<Item> = items.iter().map(|i| hex(i)).collect::<Option<_>>()?;
                    if items.iter().any(|&i| parts(i).0 >= FLOORS * SQUARES || i >> 35 != 0) {
                        return None;
                    }
                    read.runs.push(Run { id: name, after: at, partial, items });
                }
                "save" if items.is_empty() => read.saves.push(Save { mark: name, at, partial }),
                _ => return None,
            }
        }
        read.ours = read.runs.len();
        Some(read)
    }

    pub fn text(&self) -> String {
        let mut text = format!("{HEAD}\n");
        for r in &self.runs {
            let _ = write!(text, "run {:x} {} {}", r.id, point_word(r.after), u8::from(r.partial));
            r.items.iter().for_each(|i| {
                let _ = write!(text, " {i:x}");
            });
            text.push('\n');
        }
        for s in &self.saves {
            let _ = writeln!(text, "save {:x} {} {}", s.mark, point_word(s.at), u8::from(s.partial));
        }
        text
    }

    pub fn floors(&self) -> &Floors {
        &self.now
    }

    pub fn is_partial(&self) -> bool {
        self.partial
    }

    pub fn at(&self) -> Option<Point> {
        self.at
    }

    fn run(&self, id: u64) -> Option<&Run> {
        self.runs.iter().rev().find(|r| r.id == id)
    }

    fn floors_at(&self, point: Option<Point>) -> Floors {
        let (mut chain, mut next) = (Vec::new(), point);
        while let Some((p, run)) = next.and_then(|p| Some((p, self.run(p.run)?))) {
            chain.push(&run.items[..p.items.min(run.items.len())]);
            next = run.after;
        }
        let mut floors = Floors::default();
        chain.iter().rev().flat_map(|items| items.iter()).for_each(|&i| floors.add(i));
        floors
    }

    /// A map with nothing in it: a new party, or, `partial`, play that this record knows nothing of.
    pub fn begin(&mut self, partial: bool) {
        (self.at, self.partial, self.now) = (None, partial, Floors::default());
    }

    /// Play goes on from a point that a state was made at.
    pub fn go(&mut self, point: Option<Point>, partial: bool) {
        self.begin(partial);
        let Some(p) = point else { return };
        let Some(run) = self.run(p.run) else { return self.partial = true };
        // The program was closed before the last items were stored.
        let items = p.items.min(run.items.len());
        self.partial |= run.partial || items < p.items;
        self.at = Some(Point { items, ..p });
        self.now = self.floors_at(self.at);
    }

    /// The game wrote a save.
    pub fn saved(&mut self, mark: u64) {
        let save = Save { mark, at: self.at, partial: self.partial };
        if self.saves.contains(&save) {
            return;
        }
        self.saves.push(save);
        let over = self.saves.len().saturating_sub(SAVES);
        self.saves.drain(..over);
    }

    /// The game went back to a save. `id` makes the name of a new run.
    pub fn restored(&mut self, mark: u64, id: impl FnOnce() -> u64) {
        let found: Vec<Save> = self.saves.iter().filter(|s| s.mark == mark).copied().collect();
        let Some((first, others)) = found.split_first() else { return self.begin(true) };
        if others.is_empty() {
            return self.go(first.at, first.partial);
        }
        let mut agreed = self.floors_at(first.at);
        for other in others {
            let floors = self.floors_at(other.at);
            agreed.0.iter_mut().zip(&floors.0).for_each(|(a, &b)| *a = a.agreed(b));
        }
        self.begin(true);
        let known = agreed.0.iter().enumerate().filter(|(_, s)| s.0 != 0);
        let items: Vec<Item> = known.map(|(at, &s)| item(at / SQUARES, at % SQUARES, s)).collect();
        if !items.is_empty() {
            self.new_run(items, id);
            self.now = agreed;
        }
    }

    fn new_run(&mut self, items: Vec<Item>, id: impl FnOnce() -> u64) {
        let mut id = id();
        while self.run(id).is_some() {
            id = id.wrapping_add(1);
        }
        let end = Point { run: id, items: items.len() };
        self.runs.push(Run { id, after: self.at, partial: self.partial, items });
        self.at = Some(end);
    }

    /// Adds what was seen of a square. False: it was known. `id` makes the name of a new run.
    pub fn see(&mut self, floor: usize, square: usize, seen: Seen, id: impl FnOnce() -> u64) -> bool {
        let known = self.now.0[floor * SQUARES + square];
        if seen.over(known) == known {
            return false;
        }
        let item = item(floor, square, seen);
        self.now.add(item);
        let end = self.at.and_then(|p| {
            let n = self.runs.iter().rposition(|r| r.id == p.run)?;
            (n >= self.ours && self.runs[n].items.len() == p.items).then_some(n)
        });
        match (end, &mut self.at) {
            (Some(n), Some(at)) => {
                self.runs[n].items.push(item);
                at.items += 1;
            }
            _ => self.new_run(vec![item], id),
        }
        true
    }
}
