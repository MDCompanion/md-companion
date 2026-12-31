// SPDX-License-Identifier: GPL-3.0-only
//! Reads what the pages show, every few frames, and keeps what the game does not: the parts of the areas seen, the runs
//! taken, where contacts were met and the player's ticks on goals. Each is one record for all playthroughs.

use crate::areamap::{doors, size, stamp, stamp_text, Art, Door};
use crate::display::Display;
use crate::goals::{goals_view, GoalsView, STORY};
use crate::guide::Guide;
use crate::map::{camera, is_loaded, number, FIELD_WIDTH, SCREEN_HEIGHT};
use crate::names::{district, place};
use crate::notebook::{Book, Notebook, NotebookView};
use crate::objects::{X, Y};
use crate::party::*;
use crate::runs::{is_carrying, LogView, Run, RunLog, RunView, Taxi};
use crate::shops::{districts, shops, Shop, ShopsView};
use mdpages::explored::{cells_shown, Cells, Explored};
use shared::serde_json::{json, Value};
use shared::follow::{Around, Follow, Frame, Records};
use shared::goals::Ticks;
use shared::{Bytes, View};
use std::rc::Rc;
use widescreen::Machine;

/// The area of the first district's street, of the fixer's club, the motel and the house of the first ambush.
pub const REDMOND: i32 = 2;
pub const JUMP_HOUSE: i32 = 13;
pub const LANTERN: i32 = 19;
pub const HOUSE: i32 = 52;
/// Pixels, across plus down, from a way in within which the party is taken to go in.
const DOOR_NEAR: i32 = 48;
/// What the lockbox costs.
pub const RENT: i64 = 250;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub x: i32,
    pub y: i32,
}
say::fields!(Spot { x, y });

/// A way in or out, or a terminal, that has been seen.
#[derive(Clone, Debug, PartialEq)]
pub struct Mark {
    pub x: i32,
    pub y: i32,
    pub kind: &'static str,
    /// The place behind it, as the game names it.
    pub name: String,
    /// The run in hand goes there next. It is shown even where not yet seen.
    pub goal: Option<bool>,
    pub shop: Option<&'static str>,
}
say::fields!(Mark { x, y, kind, name, goal, shop });

impl Mark {
    pub fn is_terminal(&self) -> bool {
        self.kind == "terminal"
    }
}

/// The way to a door in a straight line, which says nothing of the streets between.
#[derive(Clone, Debug, PartialEq)]
pub struct Bearing {
    pub name: String,
    pub direction: &'static str,
    /// Eighths of a turn from north.
    pub octant: i32,
    /// It is the run's.
    pub run: bool,
}
say::fields!(Bearing { name, direction, octant, run });

fn bearing(me: Spot, to: &Mark) -> Bearing {
    let (x, y) = (to.x - me.x, to.y - me.y);
    let octant = ((f64::from(x).atan2(f64::from(-y)) * 4.0 / std::f64::consts::PI + 0.5).floor() as i32 + 8) % 8;
    let near = x.abs() <= 16 && (-48..=0).contains(&y);
    let name = match &to.name[..] {
        "" if to.is_terminal() => "Blue terminal",
        "" => "Entrance",
        name => name,
    };
    Bearing {
        name: name.into(),
        direction: match octant {
            _ if near => "Walk up",
            n => ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"][n as usize],
        },
        octant: if near { 0 } else { octant },
        run: to.goal.is_some(),
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct AreaView {
    /// False before a game is under way, and while no area is in memory.
    pub on: bool,
    pub area: i32,
    /// The district of a street; for a building the way in the party was nearest to before.
    pub name: String,
    /// In cells of 8 x 8 pixels.
    pub width: usize,
    pub height: usize,
    pub seen: Option<Cells>,
    pub seen_count: usize,
    /// The player's character, then the hired ones.
    pub party: Vec<Spot>,
    pub marks: Vec<Mark>,
    pub art: Rc<Art>,
    /// Changes with the picture.
    pub stamp: String,
}
say::fields!(AreaView { on, area, name, width, height, seen_count, party, marks, stamp });

impl AreaView {
    fn none() -> AreaView {
        AreaView {
            on: false,
            area: -1,
            name: String::new(),
            width: 0,
            height: 0,
            seen: None,
            seen_count: 0,
            party: Vec::new(),
            marks: Vec::new(),
            art: Rc::default(),
            stamp: String::new(),
        }
    }
}

struct Way {
    door: Door,
    name: String,
    shop: Option<&'static str>,
}

/// Follows the party from one area to the next.
#[derive(Default)]
struct Tracker {
    explored: Explored,
    stamp: Option<u32>,
    art: Rc<Art>,
    ways: Vec<Way>,
    /// The street last seen, until another area is entered from it, and the way in the party was nearest to there.
    street: Option<i32>,
    nearest: String,
    /// The area entered from it, and its name.
    inside: Option<(i32, String)>,
}

fn spot(ram: &[u8], member: i32) -> Spot {
    Spot { x: ram.u16(record(member) + X) >> 4, y: ram.u16(record(member) + Y) >> 4 }
}

impl Tracker {
    /// The area as it is now. True when new cells were seen.
    fn observe(&mut self, rom: &[u8], ram: &[u8], shops: &[Shop]) -> (AreaView, bool) {
        if status(ram, 0).is_none() || !is_loaded(ram, rom.len()) {
            // The title, a death or a load: the next area is not entered from the last street.
            (self.street, self.nearest, self.inside) = (None, String::new(), None);
            return (AreaView::none(), false);
        }
        let Some((width, height)) = size(ram) else { return (AreaView::none(), false) };
        let area = number(ram);
        let (x, y) = camera(ram);
        let new = self.explored.mark(area, width, height, cells_shown([x, y], [FIELD_WIDTH, SCREEN_HEIGHT]));
        let stamp = stamp(ram);
        if self.stamp.replace(stamp) != Some(stamp) {
            self.art = Rc::new(Art::read(rom, ram));
            let way = |door: Door| Way {
                name: door.way_in.map_or(String::new(), |n| place(rom, area, n)),
                shop: shops.iter().find(|s| s.district == area && Some(s.place) == door.way_in).map(|s| s.what),
                door,
            };
            self.ways = doors(rom, ram).into_iter().map(way).collect();
        }
        let name = self.name(rom, area, spot(ram, 0));
        let goal = Run::read(ram).map(|run| run.next(is_carrying(ram)));
        let seen = self.explored.map(area);
        let mark = |way: &Way| {
            let Door { x, y, terminal, way_in } = way.door;
            let goal = goal.is_some_and(|(district, place)| district == area && way_in.unwrap_or(-1) == place);
            let shown = goal || seen.is_some_and(|seen| seen.has(x >> 3, y >> 3));
            shown.then(|| Mark {
                x,
                y,
                kind: if terminal { "terminal" } else { "door" },
                name: way.name.clone(),
                goal: goal.then_some(true),
                shop: way.shop,
            })
        };
        let there = |&n: &i32| n == 0 || is_in_use(ram, n) && status(ram, n).is_some();
        let view = AreaView {
            on: true,
            area,
            name,
            width,
            height,
            seen: seen.cloned(),
            seen_count: seen.map_or(0, |seen| seen.seen.iter().filter(|&&cell| cell).count()),
            party: (0..MEMBERS).filter(there).map(|n| spot(ram, n)).collect(),
            marks: self.ways.iter().filter_map(mark).collect(),
            art: self.art.clone(),
            stamp: stamp_text(ram, stamp),
        };
        (view, new)
    }

    fn name(&mut self, rom: &[u8], area: i32, me: Spot) -> String {
        let street = district(rom, area);
        if !street.is_empty() {
            // Only a way in close by: a state loaded from far along the street names nothing.
            let far = |way: &&Way| (way.door.x - me.x).abs() + (way.door.y - me.y).abs();
            let doors = self.ways.iter().filter(|way| !way.door.terminal && far(way) < DOOR_NEAR);
            self.nearest = doors.min_by_key(far).map_or(String::new(), |way| way.name.clone());
            (self.street, self.inside) = (Some(area), None);
            return street;
        }
        match &self.inside {
            Some((inside, name)) if *inside == area => name.clone(),
            _ if self.street.take().is_some() => {
                self.inside = Some((area, self.nearest.clone()));
                self.nearest.clone()
            }
            _ => String::new(),
        }
    }

    /// The run comes first. At the start of the game: the fixer, the motel once the rent is in hand, then the closest
    /// terminal.
    fn destination(&self, map: &AreaView, goal: &str, nuyen: i64, working: bool) -> Option<Bearing> {
        let me = *map.party.first().filter(|_| map.on)?;
        if let Some(mark) = map.marks.iter().find(|m| m.goal.is_some()) {
            return Some(bearing(me, mark));
        }
        if working || map.area != REDMOND {
            return None;
        }
        let far = |way: &&Way| (way.door.x - me.x).abs() + (way.door.y - me.y).abs();
        let way = match goal {
            "start-03" => self.ways.iter().filter(|way| way.door.terminal).min_by_key(far),
            "start-01" | "start-02" => {
                let place = if goal == "start-02" && nuyen >= RENT { 2 } else { 4 };
                self.ways.iter().find(|way| way.door.way_in == Some(place))
            }
            _ => None,
        }?;
        let kind = if way.door.terminal { "terminal" } else { "door" };
        Some(bearing(me, &Mark { x: way.door.x, y: way.door.y, kind, name: way.name.clone(), goal: None, shop: None }))
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Views {
    /// The player's character; None before a game is under way.
    pub status: Option<Status>,
    pub party: Vec<Status>,
    pub map: AreaView,
    pub destination: Option<Bearing>,
    pub guide: Option<Guide>,
    pub display: Option<Display>,
    pub run: RunView,
    pub taxi: Taxi,
    pub log: LogView,
    pub notebook: NotebookView,
    pub shops: ShopsView,
    pub goals: GoalsView,
    pub danger: Danger,
}
say::fields!(Views {
    status, party, map, destination, guide, display, run, taxi, log, notebook, shops, goals, danger,
});

/// What a page asks for.
#[derive(Clone, Debug, PartialEq)]
pub enum Action {
    /// The maps begin anew.
    ForgetMap,
    /// The log and the notes of where contacts were met begin anew.
    ClearLog,
    Tick { goal: String, done: bool },
    Hint { goal: String, shown: bool },
    /// Forgets the ticks and hints.
    ResetGoals,
}

const SEEN: &str = "seen.json";
const RUNS: &str = "runs.json";
const NOTEBOOK: &str = "notebook.json";
const GOALS: &str = "goals.json";

#[derive(Default)]
pub struct Reader {
    records: Option<Records>,
    /// The player's clock.
    now: f64,
    tracker: Tracker,
    log: RunLog,
    notebook: Notebook,
    ticks: Ticks,
    /// Tables in the cartridge.
    pub shops: Vec<Shop>,
    pub districts: Vec<String>,
    book: Book,
    display: Option<Display>,
}

impl Reader {
    fn keep(&mut self, name: &str, record: Value) {
        if let Some(records) = &mut self.records {
            records.keep(name, &record);
        }
    }

    pub fn ask(&mut self, action: Action) {
        match action {
            Action::ForgetMap => {
                self.tracker.explored = Explored::default();
                self.keep(SEEN, json!(self.tracker.explored.write()));
            }
            Action::ClearLog => {
                self.log.forget();
                self.notebook.forget();
                self.keep(RUNS, self.log.record());
                self.keep(NOTEBOOK, self.notebook.record());
            }
            Action::Tick { goal, done } => self.set_ticks(|ticks| ticks.mark(&goal, done)),
            Action::Hint { goal, shown } => self.set_ticks(|ticks| ticks.hint(&goal, shown)),
            Action::ResetGoals => self.set_ticks(|ticks| *ticks = Ticks::default()),
        }
    }

    fn set_ticks(&mut self, change: impl FnOnce(&mut Ticks)) {
        change(&mut self.ticks);
        self.keep(GOALS, self.ticks.record());
    }
}

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Views {
        let status = status(ram, 0);
        let on = status.is_some();
        let (mut map, new) = self.tracker.observe(rom, ram, &self.shops);
        if new {
            self.keep(SEEN, json!(self.tracker.explored.write()));
        }
        let area = map.area;
        // Rooms with one door: named also when nobody was seen going in.
        if let Some(way_in) = [(JUMP_HOUSE, 4), (LANTERN, 5), (HOUSE, 8)].iter().find(|room| room.0 == area).map(|room| room.1) {
            map.name = place(rom, REDMOND, way_in);
            if map.name.is_empty() && area == HOUSE {
                map.name = "Abandoned building".into();
            }
        }
        let run = Run::read(ram).filter(|_| on);
        if let Some(s) = &status {
            if self.log.observe(rom, ram, area, &map.name, (s.nuyen, s.karma.into()), (frame, self.now)) {
                self.keep(RUNS, self.log.record());
            }
            if self.notebook.observe(rom, ram, area, &map.name, frame, self.now) {
                self.keep(NOTEBOOK, self.notebook.record());
            }
        }
        let was_in = |area| self.tracker.explored.map(area).is_some();
        let goals = goals_view(ram, &self.ticks, &was_in);
        let goal = goals.current.as_ref().map_or("", |g| g.id);
        let guide = on.then(|| Guide::read(rom, ram));
        let party = party(ram);
        let street = if district(rom, area).is_empty() { -1 } else { area };
        let story = ram.u32(STORY);
        Views {
            destination: status.as_ref().and_then(|s| self.tracker.destination(&map, goal, s.nuyen, run.is_some())),
            taxi: match &guide {
                Some(guide) => Taxi::read(rom, area, &was_in, story & 1 != 0, guide.visa),
                None => Taxi { here: -1, waiting: true, stops: Vec::new() },
            },
            display: self.display.clone().filter(|d| guide.as_ref().is_some_and(|g| g.screen == d.screen)),
            run: RunView::read(rom, ram, run, self.log.is_taken(), area),
            log: self.log.view(),
            notebook: if on { self.notebook.view(ram, &self.book) } else { NotebookView::default() },
            shops: if on { ShopsView::read(rom, ram, street) } else { ShopsView { on: false, here: -1, negotiation: 0, off: 0.0 } },
            danger: if map.on { Danger::read(ram, &party) } else { Danger::default() },
            goals,
            guide,
            status,
            party,
            map,
        }
    }

    fn after_frame(&mut self, m: &Machine) {
        self.display = Display::read(m);
    }

    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(self)
    }
}

impl Follow for Reader {
    fn open(&mut self, rom: &[u8], now: u64, around: Around) {
        let mut records = Records::new(around.notes);
        *self = Reader {
            now: now as f64,
            tracker: Tracker { explored: Explored::read(records.value(SEEN).as_str().unwrap_or("")), ..Tracker::default() },
            log: RunLog::read(&records.value(RUNS)),
            notebook: Notebook::read(&records.value(NOTEBOOK)),
            ticks: Ticks::read(&records.value(GOALS)),
            shops: shops(rom),
            districts: districts(rom),
            book: Book::read(rom),
            records: Some(records),
            display: None,
        };
    }

    fn after_frame(&mut self, at: Frame) -> Option<String> {
        self.now = at.now as f64;
        let name = self.log.played(at.number, self.now);
        if name.is_some() {
            self.keep(RUNS, self.log.record());
        }
        name
    }

    fn jumped(&mut self, at: Frame, name: &str) {
        self.log.jumped(at.number, name, at.now as f64);
    }

    fn act(&mut self, action: &Value, _now: u64) {
        let goals = &action["goals"];
        let goal = || goals["id"].as_str().unwrap_or("").to_string();
        let action = match (goals["do"].as_str(), goals["done"].as_bool(), goals["show"].as_bool()) {
            _ if action["forget"] == true => Action::ForgetMap,
            _ if action["clearLog"] == true => Action::ClearLog,
            (Some("mark"), Some(done), _) => Action::Tick { goal: goal(), done },
            (Some("hint"), _, Some(shown)) => Action::Hint { goal: goal(), shown },
            (Some("reset"), ..) => Action::ResetGoals,
            _ => return,
        };
        self.ask(action);
    }
}
