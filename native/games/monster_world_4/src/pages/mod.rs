// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Monster World IV: the room's map, what Asha has, the goals of the story, and at a trader's stands or
//! a heart machine what a purchase changes.

mod art;
mod cards;
mod look;
mod map;
mod style;

use crate::compare::Kind;
use crate::goals::GOALS;
use crate::view::{Reader, Shown, Views};
use art::Art;
use mdpages::beside::Helper;
use mdpages::explored::{Cells, Explored};
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Look, Page, Unseen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::goals::Ticks;
use shared::pages::PictureShown;
use shared::serde_json::{self, Value};
use shared::watched::Watched;
use std::sync::Arc;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Back to Asha.
    Centre,
    /// The whole room.
    Fit,
    /// Land not seen yet.
    Land,
    /// Chests, and where every door leads.
    Secrets,
    Hint(&'static str),
    /// Done, or not after all.
    Tick(&'static str, bool),
}

pub type P<'a> = Page<'a, Act<Ask>>;

/// Names in `Kept`.
const SEEN: &str = "seen";
const TICKS: &str = "goals";
const LAND: &str = "land";
const SECRETS: &str = "secrets";

/// Adds what earlier versions kept.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let mut text = |name: &str| record(name).and_then(|bytes| String::from_utf8(bytes).ok());
    for (name, was) in [(SEEN, "seen.rooms"), (TICKS, "goals.json")] {
        if let Some(words) = text(was) {
            kept.fill(name, &words);
        }
    }
    let shown: Value = text("map.json").and_then(|words| serde_json::from_str(&words).ok()).unwrap_or_default();
    for name in [LAND, SECRETS] {
        if shown[name] == true {
            kept.fill(name, "on");
        }
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    last: Option<Views>,
    differs: bool,
    /// The number of the next frame, unless another moment is loaded.
    next: Option<u64>,
    art: Art,
    view: MapView,
    /// The room's land not seen yet, and what it was made from.
    unseen: Option<Arc<Unseen>>,
    cells: Option<Cells>,
    look: Option<Look>,
}

/// What a page is written from.
#[derive(Clone, Copy)]
pub struct Sight<'a> {
    pages: &'a Pages,
    room: Room<'a>,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, rom: &[u8], ratio: f32, run: u32) -> Pages {
        let ticks: Value = kept.get(TICKS).and_then(|words| serde_json::from_str(words).ok()).unwrap_or_default();
        let mut reader = Reader::default();
        reader.explored = Explored::read(kept.get(SEEN).unwrap_or(""));
        reader.ticks = Ticks::read(&ticks);
        reader.shown = Shown { land: kept.is_on(LAND, false), secrets: kept.is_on(SECRETS, false) };
        Pages {
            watched: Watched::new(reader),
            last: None,
            differs: true,
            next: None,
            art: Art::new(run),
            view: MapView::new(ratio),
            unseen: None,
            cells: None,
            look: look::from_rom(rom),
        }
    }

    fn looked(&mut self) {
        let Some(map) = self.watched.seen().and_then(|v| v.map.as_ref()) else { return };
        if self.unseen.is_none() || self.cells != map.seen {
            let (columns, rows) = (map.room.width as usize, map.room.height as usize);
            self.unseen = match &map.seen {
                Some(cells) => Unseen::new(columns, cells.seen.iter().copied()),
                None => Unseen::new(columns, std::iter::repeat(false).take(columns * rows)),
            }
            .map(Arc::new);
            self.cells.clone_from(&map.seen);
        }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: style::LETTERS, look: &[style::LOOK] };
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        let changing = self.watched.view.changing_rooms();
        if self.next.replace(c.frame + 1).is_some_and(|next| next != c.frame) {
            self.watched.view.jumped();
            self.art.reset();
            // A page can redraw before the next reading. Never keep directions or a price from the old save.
            if let Some(seen) = self.watched.seen_mut() {
                *seen = Views::default();
                self.last = None;
                self.differs = true;
            }
        }
        self.watched.view.watch(c.ram);
        self.watched.view.picture = PictureShown::told(kept);
        self.art.after_frame(c);
        let looked = self.watched.after_frame(c);
        self.differs |= changing != self.watched.view.changing_rooms();
        if !looked {
            return;
        }
        let reader = &mut self.watched.view;
        if std::mem::take(&mut reader.grown) {
            kept.set(SEEN, &reader.explored.write());
        }
        if self.last.as_ref() != self.watched.seen() {
            self.last = self.watched.seen().cloned();
            self.differs = true;
            self.looked();
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            "secrets" => chosen(self.watched.view.shown.secrets),
            "land" => chosen(self.watched.view.shown.land),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let mut all = vec![Entry::new("map", "Map"), Entry::new("inventory", "Inventory"), Entry::new("goals", "Goals")];
        if let Some(choice) = self.watched.seen().and_then(|v| v.compare.as_ref()) {
            let label = if choice.kind == Kind::Jar { "Hearts" } else { "Shop" };
            all.insert(0, Entry::new("compare", "Compare").label(Some(label.into())));
        }
        all
    }

    fn helper(&self) -> Option<Helper> {
        self.watched.seen()?.compare.as_ref()?.helper.clone()
    }

    /// At a trader's stands and at a heart machine the comparison comes forward.
    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.compare.as_ref().map(|_| Wanted { page: "compare", scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let s = Sight { pages: self, room };
        let waiting = |p: &mut P<'a>| p.el("div", &["mw4"], |p| p.say("div", &[], "Waiting for Asha"));
        let Some(v) = self.watched.seen() else { return waiting(p) };
        match (id, v) {
            ("compare", Views { compare: Some(choice), .. }) => cards::compare(p, s, choice),
            ("map", Views { map: Some(map), .. }) => map::map(p, s, map),
            ("inventory", Views { bag: Some(bag), .. }) => cards::bag(p, s, bag),
            ("goals", Views { goals: Some(story), chests, .. }) => cards::goals(p, story, chests.as_deref()),
            _ => waiting(p),
        }
    }

    /// What is shown follows with the next look at the game.
    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.differs = true;
        let reader = &mut self.watched.view;
        match ask {
            Ask::Map => {}
            Ask::Centre => self.view.centre(),
            Ask::Fit => self.view.zoom_to(true),
            Ask::Land => reader.shown.land = !reader.shown.land,
            Ask::Secrets => reader.shown.secrets = !reader.shown.secrets,
            Ask::Hint(id) => reader.ticks.hint(id, !reader.ticks.shows_hint(id)),
            Ask::Tick(id, done) => reader.ticks.mark(id, done),
        }
        kept.turn(LAND, reader.shown.land);
        kept.turn(SECRETS, reader.shown.secrets);
        kept.set(TICKS, &reader.ticks.record().to_string());
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
        self.differs = true;
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.differs)
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

/// The goal of this id, for a program that names one in words.
pub fn goal(id: &str) -> Option<&'static str> {
    GOALS.iter().map(|g| g.id).find(|goal| *goal == id)
}
