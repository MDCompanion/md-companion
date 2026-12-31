// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Shadowrun: Map (in the Matrix what its screen shows), Goals, Status, Taxi, Log, People, Shops and
//! Runners. `views.rs` reads what they show.

mod deck;
mod goals;
mod map;
mod matrix;
mod people;
mod runs;
mod shops;
mod style;
mod worn;

use crate::areamap::{Art, DOTS};
use crate::display::Display;
use crate::guide::{Counter, Screen};
use crate::offer::Offer;
use crate::party::Picture;
use crate::views::{Action, Reader, Views, HOUSE, RENT};
use mdpages::console::colour;
use mdpages::explored::Cells;
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Land, Look, Page, Unseen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style, Wanted};
use shared::follow::Follow;
use shared::goals::Group;
use shared::watched::Watched;
use shared::View;
use std::cell::Cell;
use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;
use std::sync::Arc;
use widescreen::Machine;
use worn::Worn;

/// What can be pressed.
#[derive(Clone, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Back to the player's character.
    Centre,
    /// Whether the map goes back to the party as it walks.
    Track,
    /// Each of these three wants a second press.
    NewMap,
    ClearLog,
    ResetGoals,
    /// A list goes to its next page, or back.
    Turn(Rows, i32),
    Member(usize),
    /// A district on the taxi's map, by its area.
    Stop(i32),
    /// The log's history, instead of the job in hand.
    History,
    Contacts(bool),
    Clue(i32),
    Shop(i32),
    Section(usize),
    /// Everything the shop sells, or the item at the counter.
    Stock(bool),
    Goals(bool),
    /// Opens or closes a goal, or the list of those done.
    Goal(&'static str),
    Done(bool),
    Hint(&'static str, bool),
    Tick(&'static str, bool),
}

/// The lists that have pages of their own.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Rows {
    Places,
    Runs,
    Contacts,
    Stock,
}

pub type P<'a> = Page<'a, Act<Ask>>;

/// Names in `Kept`.
const TRACK: &str = "track";
const GOALS: &str = "goals";
/// Seconds in which the second press must follow.
const ARMED: f64 = 4.0;
/// Frames for which a new goal is told on the map.
const FRESH: u64 = 3600;

/// What was made from the area's view, and is made again when that changes.
#[derive(Default)]
struct Laid {
    art: Rc<Art>,
    land: Option<Arc<Land>>,
    seen: Option<Cells>,
    unseen: Option<Arc<Unseen>>,
}

/// The shop's page.
#[derive(Default)]
struct Choice {
    shop: Option<i32>,
    section: usize,
    /// The whole list is shown though something is at the counter; moving the game's cursor ends that.
    all: bool,
}

pub struct Pages {
    watched: Watched<Reader>,
    /// The views as they were when they last changed.
    last: Option<Views>,
    worn: Worn,
    frame: u64,
    /// The time of the last page written, in seconds.
    now: Cell<f64>,
    differs: bool,
    view: MapView,
    laid: Laid,
    track: bool,
    goals_on: bool,
    /// What was pressed once and wants a second press, and when.
    armed: Option<(Ask, f64)>,
    turned: BTreeMap<Rows, usize>,
    /// The member on show, until the player chooses another in the game: that one.
    member: usize,
    chosen: usize,
    stop: Option<i32>,
    history: bool,
    contacts: Option<bool>,
    /// The clue on show, and how many there were.
    clue: usize,
    clues: usize,
    choice: Choice,
    /// The counter as it was before the shop began to draw the next item.
    counter: Option<Counter>,
    offer: Option<Offer>,
    display: Option<Display>,
    open: BTreeSet<&'static str>,
    goal: Option<&'static str>,
    /// Whether the list of those done is open; None until it was pressed: closed on a low screen.
    done: Option<bool>,
    /// The goals open before; None before a game is under way.
    known: Option<BTreeSet<&'static str>>,
    fresh: Option<(&'static str, u64)>,
}

/// What a page is drawn from.
#[derive(Clone, Copy)]
pub struct Sight<'a> {
    pages: &'a Pages,
    v: &'a Views,
    room: Room<'a>,
}

impl Sight<'_> {
    /// Under this width a page is a column beside the game.
    fn narrow(&self) -> bool {
        self.room.units() < 100.0
    }

    /// A handheld's screen, not a window on a desk.
    fn low(&self) -> bool {
        self.room.height < 120.0 * self.room.unit
    }

    /// The words of a button that wants a second press.
    fn twice(&self, ask: Ask, words: &'static str) -> &'static str {
        let armed = self.pages.armed.as_ref().is_some_and(|(a, at)| *a == ask && self.room.now - at < ARMED);
        if armed { "Press again" } else { words }
    }
}

impl Pages {
    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.worn = Worn::from_rom(rom);
        self
    }

    /// `ratio` is that of the screen.
    pub fn new(kept: &Kept, ratio: f32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            last: None,
            worn: Worn::default(),
            frame: 0,
            now: Cell::new(0.0),
            differs: true,
            view: MapView::new(ratio),
            laid: Laid::default(),
            track: kept.is_on(TRACK, true),
            goals_on: kept.is_on(GOALS, true),
            armed: None,
            turned: BTreeMap::new(),
            member: 0,
            chosen: 0,
            stop: None,
            history: false,
            contacts: None,
            clue: 0,
            clues: 0,
            choice: Choice::default(),
            counter: None,
            offer: None,
            display: None,
            open: BTreeSet::new(),
            goal: None,
            done: None,
            known: None,
            fresh: None,
        }
    }

    pub fn watched(&self) -> &Watched<Reader> {
        &self.watched
    }

    pub fn follow(&mut self) -> &mut dyn Follow {
        &mut self.watched.view
    }

    /// Whether this is the second press.
    fn second(&mut self, ask: Ask) -> bool {
        let now = self.now.get();
        let second = self.armed.take().is_some_and(|(a, at)| a == ask && now - at < ARMED);
        if !second {
            self.armed = Some((ask, now));
        }
        second
    }

    /// Follows the game after a reading.
    fn look(&mut self) {
        let Some(v) = self.watched.seen() else { return };
        if !Rc::ptr_eq(&self.laid.art, &v.map.art) {
            self.laid.art = v.map.art.clone();
            self.laid.land = land(&v.map.art).map(Arc::new);
        }
        if self.laid.seen != v.map.seen {
            self.laid.seen = v.map.seen.clone();
            let unseen = |cells: &Cells| Unseen::new(cells.width, cells.seen.iter().copied()).map(Arc::new);
            self.laid.unseen = v.map.seen.as_ref().and_then(unseen);
        }
        // The goals.
        let goal = v.goals.current.as_ref().map(|g| g.id);
        if goal != self.goal {
            self.goal = goal;
            self.open.extend(goal);
        }
        let known = v.goals.on.then(|| v.goals.goals.iter().map(|g| g.id).collect::<BTreeSet<_>>());
        let new = v.goals.goals.iter().find(|g| !g.is_done() && self.known.as_ref().is_some_and(|known| !known.contains(g.id)));
        if let Some(new) = new.filter(|_| self.goals_on) {
            self.fresh = Some((new.title, self.frame));
        }
        self.fresh = self.fresh.filter(|_| known.is_some());
        self.known = known;
        // The latest clue.
        if v.notebook.clues.len() != self.clues {
            self.clues = v.notebook.clues.len();
            self.contacts = Some(false);
            self.clue = self.clues.saturating_sub(1);
        }
        let Some(guide) = &v.guide else { return };
        if guide.selected != self.chosen {
            (self.chosen, self.member) = (guide.selected, guide.selected);
        }
        if guide.drawing {
            return;
        }
        let at = |counter: &Option<Counter>, offer: &Option<Offer>| {
            (counter.map(|c| (c.shop, c.section, c.row)), offer.as_ref().map(|o| (o.name.clone(), o.buyer.clone())))
        };
        if at(&guide.counter, &guide.offer) != at(&self.counter, &self.offer) {
            self.choice.all = false;
            if let Some(counter) = guide.counter {
                (self.choice.shop, self.choice.section) = (Some(counter.shop), counter.section.max(0) as usize);
                self.turned.remove(&Rows::Stock);
            }
        }
        (self.counter, self.offer, self.display) = (guide.counter, guide.offer.clone(), v.display.clone());
    }
}

/// The area in its own pixels, a tile for each kind of cell.
fn land(art: &Art) -> Option<Land> {
    let side = 8 / DOTS;
    let tile = |kind: &[[u8; 3]; DOTS * DOTS]| {
        let kind = *kind;
        (0..64).map(move |n| {
            let [r, g, b] = kind[n / 8 / side * DOTS + n % 8 / side].map(|part| part * 17);
            [r, g, b, 255]
        })
    };
    Land::new(art.width, art.cells.clone(), art.kinds.iter().flat_map(tile).collect())
}

/// The name of a picture on the shelf.
fn picture_name(picture: &Picture) -> String {
    format!("picture {:08x}", picture.key)
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [style::BODY, style::HEAD], look: &[style::LOOK] };
    const HIDES_UNSEEN: bool = true;

    fn seen(&self) -> Option<&Cells> {
        self.watched.seen()?.map.seen.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        let jumped = c.frame != self.frame + 1;
        self.frame = c.frame;
        self.worn.after_frame(c, jumped);
        if c.frame % 4 == 3 {
            View::after_frame(&mut self.watched.view, &Machine { rom: c.rom, ram: c.ram, vdp: c.vdp });
        }
        if self.watched.after_frame(c) && self.last.as_ref() != self.watched.seen() {
            self.differs = true;
            self.last = self.watched.seen().cloned();
            self.look();
        }
        if self.fresh.is_some_and(|f| c.frame.abs_diff(f.1) >= FRESH) {
            (self.fresh, self.differs) = (None, true);
        }
    }

    fn look(&self) -> Option<&Look> {
        self.worn.look()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |words: &str| Now::Chosen(words.into());
        let on = |on: bool| chosen(if on { "On" } else { "Off" });
        match key {
            "track" => on(self.track),
            "goals-switch" => on(self.goals_on),
            // Only with something at the counter is there a comparison to turn from.
            "all-stock" if self.counter.is_some() && self.offer.is_some() => {
                chosen(if self.choice.all { "All stock" } else { "Comparison" })
            }
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let v = self.watched.seen();
        let in_matrix = v.and_then(|v| v.guide.as_ref()).is_some_and(|g| g.screen.in_matrix());
        let area = v.map(|v| &v.map).filter(|map| map.on);
        let label = match area {
            _ if in_matrix => Some("Matrix".into()),
            Some(map) if map.name.is_empty() => Some(format!("Area {}", map.area)),
            Some(map) => Some(map.name.clone()),
            None => None,
        };
        let others = [
            ("goals", "Goals"),
            ("status", "Status"),
            ("taxi", "Taxi"),
            ("log", "Log"),
            ("notebook", "People"),
            ("shops", "Shops"),
            ("runners", "Runners"),
        ];
        std::iter::once(Entry::new("map", "Map").label(label)).chain(others.map(|(id, title)| Entry::new(id, title))).collect()
    }

    fn wanted(&self) -> Option<Wanted> {
        let v = self.watched.seen()?;
        let guide = v.guide.as_ref();
        let screen = guide.map_or(Screen::Field, |g| g.screen);
        let page = match screen {
            Screen::Recruit => "runners",
            _ if guide.is_some_and(|g| g.counter.is_some()) => "shops",
            Screen::Fixer if v.run.on => "log",
            Screen::Fixer => "notebook",
            Screen::Terminal => "taxi",
            _ if v.map.area == HOUSE => "status",
            _ => "map",
        };
        Some(Wanted { page, scene: "" })
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        let Some(v) = self.watched.seen() else { return };
        let guide = v.guide.iter();
        let faces = guide.flat_map(|g| g.crew.iter().chain(g.candidate.as_ref().map(|c| &c.member))).filter_map(|who| who.face.as_ref());
        for picture in faces.chain(self.display.as_ref().and_then(|d| d.image.as_ref())) {
            shelf.add(&picture_name(picture), picture.wide * 8, picture.high() * 8, |x, y| colour(picture.pixel(x, y)));
        }
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        self.now.set(room.now);
        let Some(v) = self.watched.seen() else { return };
        let s = Sight { pages: self, v, room };
        let Some(guide) = v.guide.as_ref().filter(|_| !v.party.is_empty()) else {
            return deck::deck(p, s, |p| p.say("div", &[], "Start a game to see this."));
        };
        match id {
            "goals" => goals::goals(p, s),
            "status" => people::status(p, s, guide),
            "taxi" => runs::taxi(p, s, guide),
            "log" => runs::log(p, s, guide),
            "notebook" => people::notebook(p, s, guide),
            "shops" => shops::shops(p, s),
            "runners" => people::runners(p, s, guide),
            _ if guide.screen.in_matrix() => matrix::matrix(p, s, guide),
            _ => map::map(p, s, guide),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.differs = true;
        let act = |pages: &mut Pages, action| pages.watched.view.ask(action);
        match ask {
            Ask::Map => {}
            Ask::Centre => self.view.centre(),
            Ask::Track => {
                self.track = !self.track;
                kept.turn(TRACK, self.track);
            }
            Ask::NewMap | Ask::ClearLog | Ask::ResetGoals => {
                if self.second(ask.clone()) {
                    act(self, match ask {
                        Ask::NewMap => Action::ForgetMap,
                        Ask::ClearLog => Action::ClearLog,
                        _ => Action::ResetGoals,
                    });
                }
            }
            Ask::Turn(rows, to) => drop(self.turned.insert(rows, to as usize)),
            Ask::Member(n) => self.member = n,
            Ask::Stop(area) => {
                self.stop = Some(area);
                self.turned.remove(&Rows::Places);
            }
            Ask::History => self.history = !self.history,
            Ask::Contacts(on) => self.contacts = Some(on),
            Ask::Clue(by) => self.clue = step(self.clue, by, self.clues),
            Ask::Shop(n) => {
                self.choice = Choice { shop: Some(n), section: 0, all: true };
                self.turned.remove(&Rows::Stock);
            }
            Ask::Section(n) => {
                self.choice.section = n;
                self.turned.remove(&Rows::Stock);
            }
            Ask::Stock(all) => {
                self.choice.all = all;
                if let Some(counter) = self.counter.filter(|_| !all) {
                    (self.choice.shop, self.choice.section) = (Some(counter.shop), counter.section.max(0) as usize);
                }
            }
            Ask::Goals(on) => {
                self.goals_on = on;
                kept.turn(GOALS, on);
            }
            Ask::Goal(id) => {
                if !self.open.remove(id) {
                    self.open.insert(id);
                }
            }
            Ask::Done(open) => self.done = Some(open),
            Ask::Hint(goal, shown) => act(self, Action::Hint { goal: goal.into(), shown }),
            Ask::Tick(goal, done) => act(self, Action::Tick { goal: goal.into(), done }),
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn changed(&mut self) -> bool {
        if self.armed.as_ref().is_some_and(|(_, at)| self.now.get() - at >= ARMED) {
            self.armed = None;
            self.differs = true;
        }
        // Until then the page is written now and then, to see the time.
        std::mem::take(&mut self.differs) | self.armed.is_some()
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

/// The next of `count` things, or the one before, round and round.
fn step(at: usize, by: i32, count: usize) -> usize {
    (at as i32 + by).rem_euclid(count.max(1) as i32) as usize
}

/// The rent that is still missing.
fn short_of_rent(v: &Views) -> i64 {
    RENT - v.party.first().map_or(0, |me| me.nuyen)
}

fn group_name(group: Group) -> &'static str {
    match group {
        Group::Start => "Getting started",
        Group::Main => "Main story",
        Group::Side => "Side",
    }
}
