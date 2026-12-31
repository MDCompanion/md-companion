// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Crusader of Centy: the map of where the hero is, where the story goes on, and the animals.

mod art;
mod cards;
mod map;
mod style;

use crate::view::{Reader, Views};
use art::Art;
use mdpages::explored::{Cells, Explored};
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Look, Page, Unseen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::pages::PictureShown;
use shared::serde_json::{self, Value};
use shared::watched::Watched;
use std::sync::Arc;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Hidden things on the map.
    Things,
    /// Where the story goes on.
    Way,
    /// The pairs not tried yet.
    Pairs,
}

pub type P<'a> = Page<'a, Act<Ask>>;

/// Names in `Kept`.
const SEEN: &str = "seen";
const PAIRS: &str = "pairs";
const THINGS: &str = "things";
const WAY: &str = "way";

/// Adds what earlier versions kept.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let mut text = |name: &str| record(name).and_then(|bytes| String::from_utf8(bytes).ok());
    if let Some(words) = text("seen.json") {
        kept.fill(SEEN, &words);
    }
    let asked: Value = text("choices.json").and_then(|words| serde_json::from_str(&words).ok()).unwrap_or_default();
    for name in [PAIRS, THINGS, WAY] {
        if asked[name] == true {
            kept.fill(name, "on");
        }
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    last: Option<Views>,
    differs: bool,
    room_info: bool,
    auto_partners: bool,
    /// The number of the next frame, unless another moment is loaded.
    next: Option<u64>,
    art: Art,
    view: MapView,
    /// The room's land not seen yet, and what it was made from.
    unseen: Option<Arc<Unseen>>,
    cells: Option<(i32, i32, Cells)>,
    /// The game's own look, read from the cartridge at the first frame.
    look: Option<Option<Look>>,
    /// Whether this cartridge has the tables of the places, and the one of the pairs, where the pages look for them.
    tables: Option<(bool, bool)>,
}

/// What a page is written from.
#[derive(Clone, Copy)]
pub struct Sight<'a> {
    pages: &'a Pages,
    room: Room<'a>,
}

impl Pages {
    /// Read once on opening, or at the first frame for callers without a cartridge at construction.
    pub(crate) fn prepare_look(&mut self, rom: &[u8]) {
        self.look.get_or_insert_with(|| style::look(rom));
        self.tables.get_or_insert_with(|| (crate::places::tables(rom).is_some(), crate::animals::combos(rom).is_some()));
    }

    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let mut reader = Reader::default();
        let heroes: Vec<(String, String)> = kept.get(SEEN).and_then(|words| serde_json::from_str(words).ok()).unwrap_or_default();
        reader.heroes = heroes.into_iter().map(|(name, seen)| (name, Explored::read(&seen))).collect();
        [reader.pairs, reader.things, reader.way] = [PAIRS, THINGS, WAY].map(|name| kept.is_on(name, false));
        Pages {
            watched: Watched::new(reader),
            last: None,
            differs: true,
            room_info: kept.is_on(crate::ROOM_INFO.name, false),
            auto_partners: kept.is_on(crate::AUTO_PARTNERS.name, true),
            next: None,
            art: Art::new(run),
            view: MapView::new(ratio),
            unseen: None,
            cells: None,
            look: None,
            tables: None,
        }
    }

    /// What of the room has not been seen, in its blocks of 16 pixels.
    fn looked(&mut self) {
        let Some(map) = self.watched.seen().and_then(|v| v.map.as_ref()) else { return };
        let Some(cells) = &map.seen else { return };
        let room = map.room;
        let now = Some((room.x, room.y, cells.clone()));
        if self.cells == now {
            return;
        }
        let (left, top, columns, rows) = (room.x >> 4, room.y >> 4, room.width >> 4, room.height >> 4);
        let seen = (0..columns * rows).map(|n| cells.has(left + n % columns, top + n / columns));
        self.unseen = Unseen::new(columns as usize, seen).map(Arc::new);
        self.cells = now;
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = style::STYLE;

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.prepare_look(c.rom);
        self.auto_partners = kept.is_on(crate::AUTO_PARTNERS.name, true);
        let room_info = kept.is_on(crate::ROOM_INFO.name, false);
        if self.room_info != room_info {
            self.room_info = room_info;
            self.differs = true;
        }
        if self.next.replace(c.frame + 1).is_some_and(|next| next != c.frame) {
            self.watched.view.jumped();
            self.art.reset();
            // The next reading can be a few frames away. Retire the old goal
            // and its marker together as soon as a different moment loads.
            if let Some(seen) = self.watched.seen_mut() {
                seen.next = None;
                seen.map = None;
                self.last = None;
                self.differs = true;
            }
        }
        self.watched.view.watch(c.ram, c.vdp);
        self.watched.view.picture = PictureShown::of(kept);
        self.art.after_frame(c);
        if !self.watched.after_frame(c) {
            return;
        }
        let reader = &mut self.watched.view;
        if std::mem::take(&mut reader.grown) {
            let heroes: Vec<(&str, String)> = reader.heroes.iter().map(|(name, seen)| (name.as_str(), seen.write())).collect();
            kept.set(SEEN, &serde_json::to_string(&heroes).unwrap_or_default());
        }
        if self.last.as_ref() != self.watched.seen() {
            self.last = self.watched.seen().cloned();
            self.differs = true;
            self.looked();
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()?.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        let (places, pairs) = self.tables.unwrap_or((true, true));
        let reader = &self.watched.view;
        match key {
            "secrets" | "way-mark" | "exits" if !places => Now::Absent,
            "panel-partners" | "pairs" | "swap" | "forward" | "tried" if !pairs => Now::Absent,
            "secrets" => chosen(reader.things),
            "way" => chosen(reader.way),
            "pairs" => chosen(reader.pairs),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map"), Entry::new("next", "Next"), Entry::new("partners", "Partners")]
    }

    /// The animal menu is where pairs are chosen.
    fn wanted(&self) -> Option<Wanted> {
        let partners = &self.watched.seen()?.partners;
        (self.auto_partners && partners.menu && !partners.animals.is_empty())
            .then_some(Wanted { page: "partners", scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let s = Sight { pages: self, room };
        let waiting = |p: &mut P<'a>, words: &str| p.el("div", &["cc"], |p| p.say("div", &[], words));
        let Some(v) = self.watched.seen() else { return waiting(p, "Waiting for the game") };
        match (id, v) {
            ("partners", _) => cards::partners(p, &v.partners, v.all_pairs),
            ("map", Views { map: Some(here), next, .. }) => map::map(p, s, here, next.as_ref()),
            ("next", Views { next: Some(next), .. }) => cards::next(p, next),
            ("map", _) => waiting(p, "Start a game to see the map."),
            _ => waiting(p, "Start a game to follow the story."),
        }
    }

    /// What is shown follows with the next look at the game.
    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.differs = true;
        let reader = &mut self.watched.view;
        match ask {
            Ask::Map => {}
            Ask::Things => reader.things = !reader.things,
            Ask::Way => reader.way = !reader.way,
            Ask::Pairs => reader.pairs = !reader.pairs,
        }
        kept.turn(THINGS, reader.things);
        kept.turn(WAY, reader.way);
        kept.turn(PAIRS, reader.pairs);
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
