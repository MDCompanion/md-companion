// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, worked out again only when the game's memory changed.

use std::collections::BTreeMap;

use mdpages::{Console, Kept};

use crate::story::{early, minutes, rooms_of, Story, BEGUN, CARD_SEEN, CITY_HALL, CLOSED, EVENTS, HOVERCAR, PLACES, THINGS, TRACE, WEAPONS, WORN};
use crate::times::{line, parse, Log, Point, Times, UNKNOWN};

const CLOSES: u32 = 0x1700;
const NOON: u32 = 0x1200;
/// Its number among the places.
const QWONG: usize = 3;
/// Frames that may pass between two readings: far fewer than a minute of the game's clock takes.
const GAP: u64 = 60;
/// Frames that the player must have had the pointer for before a room counts as seen.
const SETTLED: u32 = 20;

/// Minutes of a trip, by hovercar or not, from a place to a place.
type Trips = BTreeMap<(bool, usize, usize), i32>;

#[derive(Clone, PartialEq, Debug)]
pub struct Deadline {
    pub what: &'static str,
    /// Its time on the game's clock.
    pub at: Option<u32>,
    /// Minutes left; below 0 it is over.
    pub left: i32,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Place {
    pub station: usize,
    pub name: &'static str,
    pub here: bool,
    /// The pages saw the case from its beginning, and he has not been there.
    pub unseen: bool,
    /// (by hovercar, minutes, why it would be too late, else the minutes it would leave and before what)
    pub trips: Vec<(bool, i32, Option<&'static str>, Option<(i32, &'static str)>)>,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Now {
    pub clock: u32,
    pub deadline: Option<Deadline>,
    pub held: Option<usize>,
    pub worn: Vec<usize>,
    pub ready: Vec<usize>,
    pub carried: Vec<(usize, i32)>,
    pub left: Vec<(usize, String, Option<usize>)>,
    pub open: Vec<(Option<usize>, &'static str, bool)>,
    /// With the time, the newest first.
    pub learned: Vec<(usize, u32)>,
    /// What happened at a time that nobody saw, in the fixed order of the list of events.
    pub known: Vec<usize>,
    pub shown: Vec<&'static str>,
    pub here: Option<(usize, &'static str)>,
    pub on_map: bool,
    pub flying: bool,
    pub hovercar: Option<usize>,
    pub places: Vec<Place>,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Link {
    Lead(usize, &'static str),
    Left { station: usize, thing: usize },
}

impl Now {
    /// The reminders that the player asked for: unfinished business, and appointments and messages.
    pub fn to_do(&self, todo: bool, dates: bool) -> impl Iterator<Item = (Option<usize>, &'static str)> + '_ {
        self.open.iter().filter(move |l| if l.2 { dates } else { todo }).map(|&(station, line, _)| (station, line))
    }

    // A room record alone is not enough when another copy is in use or lying elsewhere.
    pub fn left_at(&self, id: usize) -> Option<usize> {
        if self.held == Some(id) || self.carried.iter().any(|&(t, _)| t == id)
            || self.worn.contains(&id) || self.ready.contains(&id)
        {
            return None;
        }
        let mut rooms = self.left.iter().filter(|r| r.0 == id);
        let station = rooms.next()?.2?;
        rooms.next().is_none().then_some(station)
    }

    pub fn destination(&self, link: Link) -> Option<&Place> {
        let station = match link {
            Link::Lead(s, line) if self.to_do(true, true).any(|l| l == (Some(s), line)) => s,
            Link::Left { station, thing } if self.left_at(thing) == Some(station) => station,
            _ => return None,
        };
        self.places.iter().find(|p| p.station == station)
    }
}

/// What stands between the last reading that counted and this one.
#[derive(Clone, Copy, Default, PartialEq)]
enum Gap {
    #[default]
    Nothing,
    /// The frames went back within what was watched.
    Rewind,
    /// The play did not go on, or that is not certain.
    Break,
}

#[derive(Default)]
pub struct Watch {
    pub now: Option<Now>,
    pub selection: Option<Link>,
    pub changed: bool,
    times: Times,
    trips: Option<Trips>,
    raw: Vec<u8>,
    way: Vec<u8>,
    /// The last reading that counted; None before the first of a case.
    last: Option<Point>,
    gap: Gap,
    /// The pointer was hidden in the frame before.
    hidden: bool,
    room: String,
    here: Option<(usize, &'static str)>,
    /// What the game has marked but may not have told yet, with the room in which it did, or to which a break
    /// came back; shown in the next room.
    waits: BTreeMap<usize, String>,
    calm: u32,
    arrived: bool,
    frame: u64,
    /// The notes that came with a saved state that was just loaded.
    exact: Option<Log>,
}

impl Watch {
    pub fn state(&self) -> String {
        // Between a break and the next reading the notes are of the play before.
        self.times.now().filter(|_| self.gap == Gap::Nothing).map(line).unwrap_or_default()
    }

    pub fn set_state(&mut self, state: &str) {
        self.exact = parse(state);
        self.gap = Gap::Break;
        self.hidden = false;
        self.clear_view();
    }

    fn clear_view(&mut self) {
        self.selection = None;
        self.changed |= self.now.take().is_some();
    }

    pub fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.read(c.ram, c.frame, kept);
    }

    pub fn read(&mut self, ram: &[u8], frame: u64, kept: &mut Kept) {
        if frame > self.frame + GAP {
            self.gap = Gap::Break;
        } else if frame < self.frame && self.gap == Gap::Nothing {
            self.gap = Gap::Rewind;
        }
        self.frame = frame;
        let Some(story) = Story::read(ram) else {
            (self.gap, self.last) = (Gap::Break, None);
            self.exact = None;
            self.times.end();
            self.clear_view();
            return;
        };
        // The game's own load: out of a menu that hides the pointer, straight to opening a room anew. A planned scene
        // that begins in the inventory does the second without the first.
        let hidden = std::mem::replace(&mut self.hidden, story.pointer_hidden());
        if story.inventory() && story.reopens() && (hidden || self.hidden) {
            (self.gap, self.exact) = (Gap::Break, None);
        }
        if self.gap != Gap::Nothing {
            self.clear_view();
        }
        // The program writes a step in several goes, so one counts only when it has stood for a frame.
        let way = story.way();
        if way != self.way {
            self.way = way;
            return;
        }
        let raw = story.raw().concat();
        if story.room_name() != self.room {
            (self.calm, self.arrived) = (0, false);
        }
        let in_control = story.in_control();
        self.calm = if in_control { self.calm + 1 } else { 0 };
        let arrives = !self.arrived && self.calm >= SETTLED;
        self.arrived |= arrives;
        if raw == self.raw && self.gap == Gap::Nothing && self.now.is_some() && !arrives {
            return;
        }
        self.raw = raw;

        let mut happened = story.happened();
        let gap = std::mem::take(&mut self.gap);
        let goes_on = gap == Gap::Nothing && self.last.as_ref().is_some_and(|last| last.leads_to(&story, &happened));
        if !goes_on {
            // A restore can reopen the same room. Only this reading belongs to the new arrival.
            (self.calm, self.arrived) = (u32::from(in_control), false);
            self.selection = None;
            if gap != Gap::Rewind || !self.times.goes_back(frame, &happened, story.clock) {
                self.times.begin(frame, &story, &happened, self.exact.take());
            }
            self.here = None;
            self.room.clear();
            self.waits.clear();
        }
        self.exact = None;
        self.last = Some(Point::of(&story, &happened));

        let trips = self.trips.get_or_insert_with(|| read_trips(kept.get("trips").unwrap_or("")));
        let room = story.room_name();
        if self.room == "EMAP" && room != "EMAP" {
            if let (Some(from), Some((to, _)), minutes @ 1..=1439) = (story.station(), story.room(), story.trip()) {
                if from != to && trips.insert((story.flying(), from, to), minutes) != Some(minutes) {
                    kept.set("trips", &write_trips(trips));
                }
            }
        }
        if self.room != room {
            self.room = room.into();
        }
        // The room's name changes at once, its clock only when it is there: until then the trip's minutes stand.
        if let Some(here) = story.room().filter(|_| story.trip() == 0) {
            happened[here.0] = true;
            self.here = Some(here);
            self.waits.retain(|_, set| set.as_str() == room);
        }
        happened[CLOSED] = room == "BKINOW";
        happened[CARD_SEEN] = story.has_card();
        if let (true, Some(log)) = (goes_on, self.times.now()) {
            let new = (0..EVENTS).filter(|&i| early(i) && happened[i] && log[i] == 0);
            self.waits.extend(new.map(|i| (i, room.to_string())));
        }
        self.times.follow(frame, &happened, story.clock);
        let log = *self.times.now().unwrap_or(&[0; EVENTS]);
        // A break may have restored the very room in which the game set an early mark, before its scene told of it.
        if !goes_on {
            let here = |i| rooms_of(i).iter().any(|r| *r == room);
            let set = (0..CLOSED).filter(|&i| early(i) && (happened[i] || log[i] != 0) && here(i));
            self.waits.extend(set.map(|i| (i, room.to_string())));
        }
        let now = work_out(&story, &log, trips, self.here, &self.waits, self.arrived);
        self.selection = self.selection.filter(|&link| now.destination(link).is_some());
        self.now = Some(now);
        self.changed = true;
    }
}

fn work_out(story: &Story, log: &Log, trips: &Trips, here: Option<(usize, &'static str)>, waits: &BTreeMap<usize, String>, arrived: bool) -> Now {
    let time = story.clock & 0xffff;
    let to = |at: u32| minutes(at) - minutes(time);
    let told = |event: usize| !waits.contains_key(&event);
    let closes = log[CLOSED] != 0 && told(CLOSED);
    let collar = story.collar().map(|left| Deadline { what: "Karyn's collar", at: None, left });
    let shuts = (closes && (NOON..CLOSES).contains(&time)).then(|| Deadline { what: "City Hall shuts", at: Some(CLOSES), left: to(CLOSES) });
    let deadline = collar.or(shuts);

    let mut carried: Vec<(usize, i32)> = (0..THINGS.len()).map(|t| (t, story.carried(t))).filter(|c| c.1 > 0).collect();
    // Clothes that are carried and not worn come first.
    carried.sort_by_key(|c| (!WORN.contains(&c.0), c.0));
    let visible = |p| story.on_the_map(p) && (p != QWONG || told(TRACE));
    let mut left = story.left(visible);
    if log[CARD_SEEN] != 0 && !story.has_card() {
        left.extend(story.card_slot().map(|slot| (6, slot.into(), None)));
    }

    let happened = story.happened();
    // The case begins at his own place, so going there is no news. A first visit is one only in a case that was seen whole.
    let events: Vec<usize> =
        (1..CLOSED).filter(|&i| happened[i] && told(i) || i < PLACES.len() && log[i] != 0 && log[BEGUN] != 0).collect();
    let mut learned: Vec<(usize, u32)> = events.iter().map(|&i| (i, log[i])).filter(|l| l.1 > UNKNOWN).collect();
    learned.sort_by_key(|&(_, at)| std::cmp::Reverse(at));
    let known = events.into_iter().filter(|&i| log[i] == UNKNOWN).collect();

    let from = if story.on_map() { story.station() } else { here.map(|h| h.0) };
    let places = (0..PLACES.len()).filter(|&p| visible(p)).map(|p| Place {
        name: PLACES[p],
        station: p,
        here: !story.on_map() && here.is_some_and(|h| h.0 == p),
        unseen: log[BEGUN] != 0 && log[p] == 0,
        trips: [false, true].iter().filter_map(|&fly| {
            let minutes = *trips.get(&(fly, from.filter(|&f| f != p)?, p))?;
            let late = match p {
                CITY_HALL if closes && (NOON..CLOSES).contains(&time) && minutes >= to(CLOSES) => Some("shut by then"),
                // Both count minutes of the game's clock. A trip that ends in the very last minute is left without a word.
                _ if story.collar().is_some_and(|left| (0..minutes).contains(&left)) => Some("too late for Karyn's collar"),
                _ => None,
            };
            // The time the trip would leave before the nearer deadline. A warning stands alone.
            let margin = late.is_none().then(|| {
                let shuts = (p == CITY_HALL && closes && (NOON..CLOSES).contains(&time)).then(|| (to(CLOSES) - minutes, "before it shuts"));
                let collar = story.collar().map(|left| (left - minutes, "left on the collar"));
                shuts.into_iter().chain(collar).min_by_key(|m| m.0).filter(|m| m.0 > 0)
            }).flatten();
            Some((fly, minutes, late, margin))
        }).collect(),
    });
    Now {
        clock: story.clock,
        deadline,
        held: story.held(),
        worn: WORN.into_iter().filter(|&t| story.is_on(t)).collect(),
        ready: WEAPONS.into_iter().filter(|&t| story.is_on(t)).collect(),
        carried,
        left,
        open: story.open(arrived),
        learned,
        known,
        shown: story.shown_to_karyn(),
        here,
        on_map: story.on_map(),
        flying: story.flying(),
        hovercar: story.hovercar().filter(|_| told(HOVERCAR)),
        places: places.collect(),
    }
}

fn write_trips(trips: &Trips) -> String {
    trips.iter().map(|(&(fly, from, to), minutes)| format!("{},{from},{to},{minutes}", u8::from(fly))).collect::<Vec<_>>().join(";")
}

fn read_trips(text: &str) -> Trips {
    let trip = |t: &str| {
        let n: Vec<usize> = t.split(',').map(str::parse).collect::<Result<_, _>>().ok()?;
        let &[fly, from, to, minutes] = &n[..] else { return None };
        (fly <= 1 && from != to && from < PLACES.len() && to < PLACES.len() && (1..1440).contains(&minutes))
            .then_some(((fly != 0, from, to), minutes as i32))
    };
    text.split(';').filter_map(trip).collect()
}
