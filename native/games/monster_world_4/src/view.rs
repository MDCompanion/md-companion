// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read every few frames, with what the player has seen, ticked and asked for.

use crate::compare::Choice;
use crate::doors::{Doors, Entered};
use crate::goals::{is, GOALS, PLACES};
use crate::names::Names;
use crate::rooms::{name_from, room_name};
use crate::scripts::{insides, AreaLeft, By, Chest, Plans, WayOut};
use crate::status::{Bag, Room};
use mdpages::explored::{Cells, Explored, Rect};
use shared::goals::{current, goals, GoalView, Ticks};
use shared::pages::PictureShown;
use shared::View;
use widescreen::Machine;

/// From here on the areas are the dungeons: where a door leads is part of the riddle there.
const FIRST_DUNGEON: i32 = 12;
/// Frames for which the last room stays on the map while the game is between two. A door takes about a hundred.
const HOLD: u64 = 600;
/// Central Square is two rooms for the game, before and after the fight with the Queen.
const SQUARE: i32 = 1 << 16 | 8;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub x: i32,
    pub y: i32,
}
say::fields!(Spot { x, y });

/// A way out, at Asha's place there in pixels of the room.
#[derive(Clone, Debug, PartialEq)]
pub struct Way {
    pub mark: String,
    pub x: i32,
    pub y: i32,
    /// Where it leads; none while the player has neither been there nor asked.
    pub name: Option<String>,
    /// The game does not let her through yet.
    pub shut: bool,
}
say::fields!(Way { mark, x, y, name, shut });

/// A chest still shut, and what is in it.
#[derive(Clone, Debug, PartialEq)]
pub struct Thing {
    pub mark: String,
    pub x: i32,
    pub y: i32,
    pub text: String,
}
say::fields!(Thing { mark, x, y, text });

/// Where the next step of the story is, in this room.
#[derive(Clone, Debug, PartialEq)]
pub struct Next {
    pub x: i32,
    pub y: i32,
    pub title: &'static str,
}
say::fields!(Next { x, y, title });

/// What the player has chosen to be shown: ground not seen yet; chests, and where every door leads.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Shown {
    pub land: bool,
    pub secrets: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct MapView {
    pub name: String,
    pub room: Room,
    pub shown: Shown,
    /// The room's blocks the player has seen.
    pub seen: Option<Cells>,
    /// Where Asha came into this room, while that is known for certain.
    pub door: Option<Spot>,
    pub ways: Vec<Way>,
    pub things: Vec<Thing>,
    pub next: Option<Next>,
}

impl say::Say for MapView {
    fn say(&self, at: &str, out: &mut String) {
        let Room { key, width, height, stride, x, y, left, top, playing } = &self.room;
        let fields: [(&str, &dyn say::Say); 16] = [
            ("name", &self.name), ("key", key), ("width", width), ("height", height), ("stride", stride), ("x", x), ("y", y),
            ("left", left), ("top", top), ("playing", playing), ("land", &self.shown.land), ("secrets", &self.shown.secrets),
            ("door", &self.door), ("ways", &self.ways), ("things", &self.things), ("next", &self.next),
        ];
        say::named(fields.into_iter().map(|(name, field)| (name.into(), field)).collect(), at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Story {
    pub goals: Vec<GoalView>,
    pub current: Option<GoalView>,
    pub done: usize,
    pub total: usize,
}
say::fields!(Story { goals, current, done, total });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Views {
    pub map: Option<MapView>,
    pub bag: Option<Bag>,
    pub goals: Option<Story>,
    /// What the chests of each area still hold, once the player has asked.
    pub chests: Option<Vec<AreaLeft>>,
    pub compare: Option<Choice>,
}
say::fields!(Views { map, bag, goals, chests, compare });

#[derive(Default)]
pub struct Reader {
    names: Option<Names>,
    plans: Plans,
    /// By the rooms' keys, in blocks.
    pub explored: Explored,
    /// `explored` has grown since this was last put back.
    pub grown: bool,
    pub ticks: Ticks,
    pub shown: Shown,
    /// None for the console's own.
    pub picture: Option<PictureShown>,
    doors: Doors,
    entered: Option<Entered>,
    /// When a door began: the map keeps the room Asha is leaving until she is given back to the player.
    left: Option<u64>,
    /// The room of the last look.
    previous: Option<i32>,
    last: Views,
}

/// Asha's place at a way out: before a door, or on the ground beside the edge.
fn place_of(ram: &[u8], r: &Room, w: &WayOut) -> [i32; 2] {
    let solid = |x: i32, y: i32| y >= r.height || r.block(ram, x, y) == 1;
    let half = w.long >> 1;
    let block = |at: i32, size: i32| (at >> 4).clamp(0, size - 1);
    let rows = [block(w.y - half, r.height), block(w.y + half, r.height)];
    let columns = [block(w.x - half, r.width), block(w.x + half, r.width)];
    let side = |x: i32| {
        let ground = |&y: &i32| !solid(x, y) && solid(x, y + 1) && (y == 0 || !solid(x, y - 1));
        [x * 16 + 8, (rows[0]..=rows[1]).find(ground).unwrap_or(rows[1]) * 16]
    };
    let level = |y: i32| {
        let middle = block(w.x, r.width);
        let free = (columns[0]..=columns[1]).filter(|&x| !solid(x, y));
        [free.min_by_key(|x| (x - middle).abs()).unwrap_or(middle) * 16 + 8, y * 16 + 8]
    };
    match w.by {
        By::Door => [w.x, w.y - 16],
        By::Left => side(0),
        By::Right => side(r.width - 1),
        By::Up => level(0),
        By::Down => level(r.height - 1),
    }
}

fn block_seen(seen: Option<&Cells>, r: &Room, [x, y]: [i32; 2]) -> bool {
    seen.is_some_and(|seen| seen.has((x >> 4).min(r.width - 1), (y >> 4).min(r.height - 1)))
}

/// `A` and so on.
fn letter(n: usize) -> String {
    char::from(b'A' + n as u8).to_string()
}

impl Reader {
    /// Another moment was loaded: how Asha came in is known only from a door seen as it happened.
    pub fn jumped(&mut self) {
        (self.doors, self.entered, self.left) = (Doors::default(), None, None);
        self.previous = None;
        self.last = Views::default();
    }

    /// To be called after every frame.
    pub fn watch(&mut self, ram: &[u8]) {
        self.doors.after_frame(ram);
    }

    /// The door watcher runs every frame, before the next read takes over the hold.
    pub(crate) fn changing_rooms(&self) -> bool {
        self.doors.leaving || self.left.is_some()
    }

    fn ways(&mut self, rom: &[u8], ram: &[u8], r: &Room) -> Vec<Way> {
        let plan = self.plans.of(rom, r.key);
        let (open, shut): (Vec<&WayOut>, Vec<&WayOut>) = plan.ways.iter().filter(|w| w.when.may_come(ram)).partition(|w| w.when.hold(ram));
        let same = |a: &WayOut, b: &WayOut| a.by == b.by && (a.x - b.x).abs() < 16 && (a.y - b.y).abs() < 16;
        let shut = shut.into_iter().filter(|w| !open.iter().any(|o| same(o, w))).map(|w| (w, true));
        let all: Vec<(&WayOut, bool)> = open.iter().map(|&w| (w, false)).chain(shut).collect();
        let mut out = Vec::new();
        for (w, shut) in all {
            let at = place_of(ram, r, w);
            if !self.shown.land && !self.shown.secrets && !block_seen(self.explored.map(r.key), r, at) {
                continue;
            }
            let known = r.area() < FIRST_DUNGEON || self.shown.secrets || self.explored.map(w.to).is_some();
            let chests = if self.shown.secrets {
                self.plans.of(rom, w.to).left(ram).iter().filter(|c| c.when.hold(ram)).count()
            } else {
                0
            };
            let holds = match chests {
                0 => String::new(),
                1 => ", a chest".into(),
                n => format!(", {n} chests"),
            };
            let name = known.then(|| name_from(r.key, w.to) + &holds);
            out.push(Way { mark: String::new(), x: at[0], y: at[1], name, shut });
        }
        out.sort_by_key(|w| (w.x, w.y));
        out.iter_mut().enumerate().for_each(|(n, w)| w.mark = letter(n));
        out
    }

    fn things(&mut self, rom: &[u8], ram: &[u8], key: i32) -> Vec<Thing> {
        let plan = self.plans.of(rom, key);
        let Some(names) = &self.names else { return Vec::new() };
        let mut here: Vec<&Chest> = plan.left(ram).into_iter().filter(|c| c.when.hold(ram)).collect();
        here.sort_by_key(|c| (c.x, c.y));
        // Where one chest can hold several things the player picks one of them.
        let inside = |c: &Chest| {
            let mut all: Vec<String> = Vec::new();
            for words in plan.chests.iter().filter(|o| o.flag == c.flag && o.when.hold(ram)).map(|o| insides(names, o)) {
                if !all.contains(&words) {
                    all.push(words);
                }
            }
            all.join(" or ")
        };
        let how = |c: &Chest| if c.roots { ": press Up at the tree" } else if c.hidden { " (hidden)" } else { "" };
        let thing = |(n, c): (usize, &&Chest)| Thing { mark: (n + 1).to_string(), x: c.x, y: c.y - 8, text: inside(c) + how(c) };
        here.iter().enumerate().map(thing).collect()
    }

    fn story(&self, ram: &[u8]) -> Story {
        let goals = goals(GOALS, |mark| is(ram, mark), &self.ticks);
        Story { current: current(&goals).cloned(), done: goals.iter().filter(|g| g.is_done()).count(), total: GOALS.len(), goals }
    }

    fn look(&mut self, rom: &[u8], ram: &[u8], frame: u64) {
        if std::mem::take(&mut self.doors.leaving) {
            self.left = Some(frame);
        }
        if let Some(entered) = self.doors.entered.take() {
            self.entered = Some(entered);
        }
        let names = self.names.get_or_insert_with(|| Names::read(rom));
        self.last.compare = Choice::read(rom, ram, names);
        let room = Room::read(ram);
        if let Some(left) = self.left {
            if !room.is_some_and(|r| r.playing) && frame.saturating_sub(left) <= HOLD {
                self.previous = room.map(|r| r.key);
                return;
            }
            self.left = None;
        }
        let Some((r, bag)) = room.and_then(|r| Some((r, Bag::read(ram, names)?))) else {
            self.last = Views { compare: self.last.compare.take(), ..Views::default() };
            self.previous = None;
            return;
        };
        // One camera can look into two rooms: the new one's blocks are put in before a visit counts.
        if r.playing && self.previous == Some(r.key) {
            let PictureShown { left, top, width, height, .. } = self.picture.unwrap_or(PictureShown { width: 256, ..Default::default() });
            let (x, y) = (r.left - left, r.top - top);
            let shows = Rect { x0: x >> 4, y0: y >> 4, x1: (x + width - 1) >> 4, y1: (y + height - 1) >> 4 };
            self.grown |= self.explored.mark(r.key, r.width as usize, r.height as usize, shows);
        }
        self.previous = Some(r.key);
        // In another room without a door: the way into the last one says nothing about a later return.
        if r.playing {
            self.entered = self.entered.filter(|entered| entered.room == r.key);
        }
        let door = self.entered.filter(|entered| entered.room == r.key).map(|entered| Spot { x: entered.at[0], y: entered.at[1] });
        let story = self.story(ram);
        let next = story.current.as_ref().and_then(|goal| {
            let [area, room, x, y] = *PLACES.get(goal.id)?;
            let place = area << 16 | room;
            (place == r.key || place == SQUARE + 1 && r.key == SQUARE).then_some(Next { x, y: y - 16, title: goal.title })
        });
        let map = MapView {
            name: room_name(r.key),
            room: r,
            shown: self.shown,
            seen: self.explored.map(r.key).cloned(),
            door,
            ways: self.ways(rom, ram, &r),
            things: if self.shown.secrets { self.things(rom, ram, r.key) } else { Vec::new() },
            next,
        };
        self.last = Views {
            map: Some(map),
            bag: Some(bag),
            goals: Some(story),
            chests: self.shown.secrets.then(|| self.plans.chests_left(rom, ram)),
            compare: self.last.compare.take(),
        };
    }
}

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Views {
        self.look(rom, ram, frame);
        self.last.clone()
    }

    fn after_frame(&mut self, m: &Machine) {
        self.watch(m.ram);
    }
}
