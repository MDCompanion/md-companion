// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Sword of Vermilion: Map, Party, Goals, Fight and Towns, and the comparison that comes forward at a
//! counter, in the menus, at a thing found and at a level gained. `views.rs` reads what they show.

mod compare;
mod fight;
mod goals;
mod map;
mod party;
mod style;

use crate::atlas::cave_name;
use crate::automap::{Guide, MapView as Seen, Squares};
use crate::kit::Tables;
use crate::look::{from_rom, FACTS};
use crate::offer::Kind;
use crate::views::{Reader, Views};
use crate::world::World;
use mdpages::beside::Helper;
use mdpages::gamestyle::StyleWatch;
use mdpages::map::MapView;
use mdpages::ui::{when, Colour, Gesture, Land, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::follow::Follow;
use shared::watched::Watched;
use std::cell::Cell;
use std::sync::Arc;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The whole map, or close by.
    Whole,
    /// Back to the hero.
    Centre,
    /// Whether the map goes back to the hero as he walks.
    Track,
    Guide(Guide),
    /// The table of a level gained is put away.
    LevelSeen,
}

pub type P<'a> = Page<'a, Act<Ask>>;

/// A name in `Kept`.
const TRACK: &str = "track";

/// A map's squares as a picture, made again when they change.
#[derive(Default)]
struct Laid {
    squares: Squares,
    land: Option<Arc<Land>>,
}

impl Laid {
    fn update(&mut self, squares: &Squares) {
        if self.squares != *squares {
            self.squares = squares.clone();
            self.land = map::land(squares).map(Arc::new);
        }
    }
}

pub struct Pages {
    watched: Watched<Reader>,
    /// Whether the cartridge has the tables that all the pages are read from.
    tables: bool,
    last: Option<Views>,
    differs: bool,
    style: StyleWatch,
    /// The look of the menus, on black instead of their blue.
    look: Option<Look>,
    here: Laid,
    world: Laid,
    view: MapView,
    /// The small map of the narrow page.
    inset: MapView,
    /// The map on show: another one opens anew.
    key: String,
    whole: bool,
    track: bool,
    /// The part of the map in the picture, in squares: left, top, right, bottom.
    window: Cell<[f32; 4]>,
}

/// What a page is drawn from.
#[derive(Clone, Copy)]
pub struct Sight<'a> {
    pages: &'a Pages,
    v: &'a Views,
    room: Room<'a>,
}

impl Sight<'_> {
    fn guide(&self) -> Guide {
        self.v.guide.unwrap_or_default()
    }

    /// The height of plain letters in pixels.
    fn letters(&self) -> f32 {
        mdpages::compare::Scales::of(self.room.unit, style::BODY, style::HEAD).body * 10.0
    }
}

impl Pages {
    /// `ratio` is that of the screen.
    pub fn new(kept: &Kept, ratio: f32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            tables: false,
            last: None,
            differs: true,
            style: StyleWatch::default(),
            look: None,
            here: Laid::default(),
            world: Laid::default(),
            view: MapView::new(ratio),
            inset: MapView::new(ratio),
            key: String::new(),
            whole: false,
            track: kept.is_on(TRACK, true),
            window: Cell::new([0.0; 4]),
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.tables = World::read(rom).is_some_and(|world| Tables::read(rom, &world).is_some());
        if let Some(look) = from_rom(rom) {
            self.look = Some(on_black(&look));
            self.style.start_with(look);
        }
        self
    }

    pub fn watched(&self) -> &Watched<Reader> {
        &self.watched
    }

    pub fn follow(&mut self) -> &mut dyn Follow {
        &mut self.watched.view
    }

    fn looked(&mut self) {
        let Some(v) = self.watched.seen() else { return };
        self.here.update(&v.map.rows);
        if let Some(land) = &v.land {
            self.world.update(&land.squares);
        }
        let key = map_name(&v.map).unwrap_or_default();
        if v.map.on && key != self.key {
            self.key = key;
            // The land is too large to be read as a whole.
            self.whole = !is_road(&v.map);
        }
    }
}

fn is_road(map: &Seen) -> bool {
    map.local.is_none() && map.place != "cave"
}

fn map_name(map: &Seen) -> Option<String> {
    let name = || match (map.local, map.room) {
        (Some(name), _) => name.into(),
        (None, Some(room)) => cave_name(room),
        _ => "Overworld".into(),
    };
    map.on.then(name)
}

/// The windows' look on the black round them: their blue is left to the hint and to the comparison.
fn on_black(look: &Look) -> Look {
    let black: Colour = [0, 0, 0, 255];
    let mut look = Look { back: black, ..look.clone() };
    look.palette[usize::from(FACTS.back)] = black;
    look
}

/// A button that asks to be told more or less.
fn guide_button(p: &mut P, on: bool, asked: Guide, [show, hide]: [&str; 2]) {
    p.button(&[when(on, "on")], Act::Do(Ask::Guide(asked)), |p| p.text(if on { hide } else { show }));
}

/// The button that shows how to go on, on two pages.
fn how_button(p: &mut P, guide: Guide, words: [&str; 2]) {
    guide_button(p, guide.how, Guide { how: !guide.how, ..guide }, words);
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [style::BODY, style::HEAD], look: &[style::LOOK] };
    const STRIP: &'static str = "journey";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.style.after_frame(&FACTS, c);
        let look = self.style.look().map(on_black);
        if look != self.look {
            (self.look, self.differs) = (look, true);
        }
        if self.watched.after_frame(c) && self.last.as_ref() != self.watched.seen() {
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
        let guide = self.watched.view.guide;
        match key {
            _ if !self.tables => Now::Absent,
            "how" => chosen(guide.how),
            "signs" => chosen(guide.signs),
            "towns" => chosen(guide.towns),
            "track" => chosen(self.track),
            "whole" => Now::Chosen(if self.whole { "Whole map" } else { "Close by" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let v = self.watched.seen();
        let name = v.and_then(|v| map_name(&v.map));
        let mut all = vec![
            Entry::new("map", "Map").label(name),
            Entry::new("party", "Party"),
            Entry::new("goals", "Goals"),
            Entry::new("fight", "Fight"),
            Entry::new("towns", "Towns"),
        ];
        if let Some(offer) = v.and_then(|v| v.compare.as_ref()) {
            let label = match offer.kind {
                Kind::Buy | Kind::Idle => "Shop",
                Kind::Sell => "Sell",
                Kind::Equip => "Equip",
                Kind::Use => "Item",
                Kind::Cast | Kind::Ready => "Magic",
                Kind::Drop => "Drop",
                Kind::Found => "Found",
                Kind::Level => "Level",
                Kind::Rest => "Inn",
                Kind::Church => "Church",
            };
            all.push(Entry::new("compare", "Compare").label(Some(label.into())));
        }
        all
    }

    fn wanted(&self) -> Option<Wanted> {
        let v = self.watched.seen()?;
        let page = match () {
            _ if v.compare.is_some() => "compare",
            _ if v.fight.as_ref().is_some_and(|fight| fight.now) => "fight",
            _ if v.map.on && !v.travel.place.is_empty() => "map",
            // On the way from one to the next.
            _ => return Some(Wanted::STAY),
        };
        Some(Wanted { page, scene: "" })
    }

    fn helper(&self) -> Option<Helper> {
        self.watched.seen()?.compare.as_ref()?.helper()
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        let s = Sight { pages: self, v, room };
        match (id, &v.compare, &v.story, &v.fight, &v.land) {
            ("compare", Some(offer), ..) => compare::compare(p, s, offer),
            ("journey", ..) => party::journey(p, s),
            ("map", ..) if v.map.on => map::map(p, s),
            ("party", ..) if v.party.on => party::party(p, s),
            ("goals", _, Some(story), ..) => goals::goals(p, s, story),
            ("fight", _, _, Some(fight), _) => fight::fight(p, s, fight),
            ("towns", .., Some(land)) => map::towns(p, s, land),
            _ => p.el("div", &["sov"], |p| p.say("div", &[], "Start a game.")),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.differs = true;
        match ask {
            Ask::Map => {}
            Ask::Whole => {
                self.whole = !self.whole;
                self.view.centre();
            }
            Ask::Centre => self.view.centre(),
            Ask::Track => {
                self.track = !self.track;
                kept.turn(TRACK, self.track);
            }
            Ask::Guide(guide) => self.watched.view.set_guide(guide),
            Ask::LevelSeen => self.watched.view.gains.level_seen(),
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.differs)
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
