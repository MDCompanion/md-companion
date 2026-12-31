// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: Party, and Map with the pages of its book. In a shop the Shop page takes the place of the map, from
//! the keeper's first word to Leave.

mod art;
mod book;
mod map;
mod party;
mod style;

use crate::companion::{Choices, Reader, Views, PIN_LENGTH};
use crate::guide::Level;
use art::Art;
use mdpages::crawl::CrawlView;
use mdpages::gamestyle::StyleWatch;
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Look, Page, Tap};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Question, Room, Style, Wanted};
use shared::pages::Row;

/// A page of the book of maps.
#[derive(Clone, Debug, Default, PartialEq)]
pub enum Leaf {
    #[default]
    Sheet,
    Journal,
    Notes,
    /// The ground close by.
    Near,
    /// A pin for a square, by its own place on the floor or the land.
    Pin(String, [i32; 2]),
}

/// What can be pressed.
#[derive(Clone, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The map goes back to the party at its next step, or stays.
    Track,
    /// North up, or the way the party faces.
    Heading,
    Leaf(Leaf),
    /// Looks at another place; none for the party's own.
    Look(Option<String>),
    /// Sets a pin on a square of a place; empty takes it away.
    Pin(String, [i32; 2], &'static str),
    /// The same with the player's own words, beginning with these.
    Write(String, [i32; 2], String),
}

type P<'a> = Page<'a, Act<Ask>>;

pub const MAP: Row = Row {
    name: "map",
    label: "Map",
    choices: &[("explored", "Explored"), ("full", "Full")],
    normal: "explored",
    hint: "Explored tracks your steps. Full reveals the current castle or cellar where available, without marking it visited.",
};
pub const NOTES: Row = Row {
    name: "notes",
    label: "Guide notes",
    choices: &[("off", "Off"), ("seen", "Seen"), ("hints", "Hints"), ("full", "Full")],
    normal: "off",
    hint: "Seen covers places you visited. Choose Hints for clues or Full for locations and hidden paths (spoilers).",
};

/// Names in `Kept`: what the player chose on the pages.
const TRACK: &str = "snap-to-party";
const FACING: &str = "facing-up";

/// Frames between two readings of work RAM.
const EVERY: u64 = 4;
/// Seconds a finger rests at most for a tap on the map.
const TAP: f64 = 0.6;

pub struct Pages {
    pub reader: Reader,
    views: Option<Views>,
    look: StyleWatch,
    /// The look the page was laid out in last.
    worn: Option<Look>,
    changed: bool,
    art: Art,
    land: MapView,
    floor: CrawlView,
    leaf: Leaf,
    track: bool,
    facing: bool,
    question: Option<Question>,
    /// The square whose pin is being written.
    pin: Option<(String, [i32; 2])>,
}

impl Pages {
    /// `ratio` is that of the screen; `run` differs each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            reader: Reader::default(),
            views: None,
            look: StyleWatch::default(),
            worn: None,
            changed: true,
            art: Art::new(run),
            land: MapView::new(ratio),
            floor: CrawlView::default(),
            leaf: Leaf::Sheet,
            track: kept.is_on(TRACK, true),
            facing: kept.is_on(FACING, false),
            question: None,
            pin: None,
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        if let Some(look) = style::from_rom(rom) {
            self.look.start_with(look);
        }
        self
    }

    pub fn views(&self) -> Option<&Views> {
        self.views.as_ref()
    }

    /// The leaf on show: one whose reason is gone gives way to the sheet.
    fn leaf(&self, v: &Views) -> Leaf {
        let stays = match &self.leaf {
            Leaf::Sheet | Leaf::Journal => v.book.on,
            Leaf::Notes => v.book.on && v.book.note_level != "off",
            Leaf::Near => v.book.on && v.map.as_ref().is_some_and(|m| m.facing.is_none()),
            Leaf::Pin(place, _) => v.book.sheet.as_ref().is_some_and(|s| s.key == *place),
        };
        if stays { self.leaf.clone() } else { Leaf::Sheet }
    }
}

fn choices(kept: &Kept) -> Choices {
    let notes = match kept.get(NOTES.name) {
        Some("seen") => Level::Seen,
        Some("hints") => Level::Hints,
        Some("full") => Level::Full,
        _ => Level::Off,
    };
    Choices { full: kept.get(MAP.name) == Some("full"), notes }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = style::STYLE;
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.look.after_frame(&style::FACTS, c);
        self.changed |= self.art.after_frame(c);
        if c.frame % EVERY != EVERY - 1 {
            return;
        }
        let Some(companion) = &mut self.reader.0 else { return };
        companion.choices = choices(kept);
        let views = companion.views(c.ram);
        self.leaf = self.leaf(&views);
        self.art.cover(views.book.sheet.as_ref());
        self.changed |= self.views.as_ref() != Some(&views);
        self.views = Some(views);
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            "track" => Now::Chosen(if self.track { "On" } else { "Off" }.into()),
            "heading" => Now::Chosen(if self.facing { "The way you face" } else { "North up" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let second = match self.views.as_ref().and_then(|v| v.compare.as_ref()) {
            Some(shop) => Entry::new("shop", "Shop").label(Some(if shop.kind == "sell" { "Sell" } else { "Shop" }.into())),
            None => Entry::new("map", "Map"),
        };
        vec![Entry::new("party", "Party"), second]
    }

    /// The Map while walking, the Shop in its place, the Party in a fight.
    fn wanted(&self) -> Option<Wanted> {
        let v = self.views.as_ref()?;
        let page = if v.fight {
            "party"
        } else if v.compare.is_some() {
            "shop"
        } else {
            "map"
        };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = &self.views else {
            // The words of the first moments of the game, already before its first frame.
            let words = if id == "party" { party::NOBODY } else { map::NOWHERE };
            return p.el("div", &["wotes"], |p| p.say("div", &[], words));
        };
        match (id, &v.compare, &self.leaf) {
            ("party", ..) => party::party(p, v, room),
            ("shop", Some(shop), _) => party::shop(p, shop, room),
            (.., Leaf::Sheet) => map::map(p, self, v, room),
            (.., Leaf::Journal) => book::journal(p, self, &v.book),
            (.., Leaf::Notes) => book::notes(p, &v.book),
            (.., Leaf::Near) => map::near(p, v),
            (.., Leaf::Pin(place, at)) => book::pin(p, &v.book, place, *at),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::Track => {
                self.track = !self.track;
                if self.track {
                    self.land.centre();
                }
            }
            Ask::Heading => self.facing = !self.facing,
            Ask::Leaf(leaf) => self.leaf = leaf,
            Ask::Look(place) => {
                if let Some(companion) = &mut self.reader.0 {
                    companion.look_at(place.as_deref());
                }
            }
            Ask::Write(place, at, text) => {
                let title = format!("Pin at {}, {}", at[0], at[1]);
                self.question = Some(Question { title, text, longest: PIN_LENGTH, ..Question::default() });
                self.pin = Some((place, at));
            }
            Ask::Pin(place, at, text) => {
                if let Some(companion) = &mut self.reader.0 {
                    companion.pin(&place, at, text);
                }
                self.leaf = Leaf::Sheet;
            }
        }
        kept.turn(TRACK, self.track);
        kept.turn(FACING, self.facing);
        self.changed = true;
        None
    }

    /// A tap on a square of the map is for a pin there.
    fn tapped(&mut self, ask: Ask, tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        if ask != Ask::Map {
            return self.ask(ask, kept);
        }
        let square = self.views.as_ref().filter(|_| tap.held <= TAP).and_then(|v| map::tapped(self, &v.book, tap));
        if let Some((place, at)) = square {
            self.leaf = Leaf::Pin(place, at);
            self.changed = true;
        }
        None
    }

    fn question(&mut self) -> Option<Question> {
        self.question.take()
    }

    fn answered(&mut self, text: &str, _kept: &mut Kept) {
        if let (Some((place, at)), Some(companion)) = (self.pin.take(), &mut self.reader.0) {
            companion.pin(&place, at, text);
        }
        self.leaf = Leaf::Sheet;
        self.changed = true;
    }

    fn changed(&mut self) -> bool {
        if self.worn.as_ref() != self.look.look() {
            self.worn = self.look.look().cloned();
            self.changed = true;
        }
        std::mem::take(&mut self.changed)
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        let land = self.views.as_ref().and_then(|v| v.book.sheet.as_ref()).is_some_and(|s| s.land.is_some());
        if land {
            self.land.moved(gesture, now);
        } else {
            self.floor.moved(gesture);
        }
        self.changed = true;
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.art.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.land.moving(now)
    }
}
