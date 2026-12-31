// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the act's figures with what its rings are for and Robotnik's hits, and its map.

mod art;
mod figures;
mod map;
mod style;

use crate::look;
use crate::status::{Ground, Reader, Views};
use art::Art;
use mdpages::map::MapView;
use mdpages::ui::{Colour, Gesture, Land, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style};
use shared::fnv;
use shared::watched::Watched;
use std::sync::Arc;

const NO_ACT: &str = "Start an act to see the level.";
/// So many seconds of air, or fewer, are a warning.
const LOW_AIR: i32 = 10;
/// In the plain picture of the floors: pixels of the level to one of the map, and pixels of the map along a chunk.
const STEP: f32 = 4.0;
const CHUNK: usize = 64;
const SKY: Colour = [0x10, 0x20, 0x39, 255];
const GROUND: Colour = [0x56, 0xd8, 0xb3, 255];

pub struct Pages {
    pub watched: Watched<Reader>,
    art: Art,
    /// Some(None) when the cartridge has no matching font.
    look: Option<Option<Look>>,
    /// Whether the cartridge's tables of placed things are known; none before it was read.
    tables: Option<bool>,
    view: MapView,
    /// The floors alone, by the act's name and what the picture was made from. Shown until the act's own art was read.
    floors: Option<(String, Arc<Land>)>,
}

type P<'a> = Page<'a, Act<()>>;

/// What a page is written from.
#[derive(Clone, Copy)]
struct Sight<'a> {
    pages: &'a Pages,
    views: &'a Views,
    room: Room<'a>,
}

impl Pages {
    /// Read once on opening, or on the first frame for callers without a cartridge at construction.
    pub(crate) fn read_look(&mut self, rom: &[u8]) {
        self.look.get_or_insert_with(|| look::read(rom));
        self.tables.get_or_insert_with(|| crate::act::has_tables(rom));
    }

    /// `ratio` is that of the screen.
    pub fn new(ratio: f32) -> Pages {
        Pages::opened(ratio, 0)
    }

    /// `run` is any number, another one each time the program runs.
    pub fn opened(ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader),
            art: Art::new(run),
            look: None,
            tables: None,
            view: MapView::new(ratio),
            floors: None,
        }
    }

    fn draw_floors(&mut self) {
        let act = self.watched.seen().and_then(|v| v.act.as_ref());
        let Some(act) = act.filter(|a| a.terrain.width != 0) else {
            self.floors = None;
            return;
        };
        let ground = &act.terrain;
        let chunks = ground.chunks.values().flatten().flat_map(|row| row.to_be_bytes());
        let key = format!("{} {:08x}", act.name, fnv(ground.layout.iter().copied().chain(chunks)));
        if self.floors.as_ref().is_none_or(|(of, _)| *of != key) {
            self.floors = floors(ground).map(|land| (key, Arc::new(land)));
        }
    }
}

/// The floors, four pixels to a block of 16.
fn floors(ground: &Ground) -> Option<Land> {
    Land::from_picture(ground.width * CHUNK, ground.height * CHUNK, |x, y| {
        let number = ground.layout[y / CHUNK * 64 + x / CHUNK];
        let rows = ground.chunks.get(&number);
        let is_ground = rows.is_some_and(|rows| rows[y % CHUNK / 4] >> (x % CHUNK / 4) & 1 != 0);
        if is_ground { GROUND } else { SKY }
    })
}

impl Game for Pages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.2, 6.4], look: &[style::LOOK] };
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.read_look(c.rom);
        self.art.after_frame(c);
        if !self.watched.after_frame(c) {
            return;
        }
        if let Some(Views { act: Some(act), map: Some(map), .. }) = self.watched.seen() {
            self.art.update(map, &act.terrain);
        }
        self.draw_floors();
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()?.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            // The pages draw these only from the tables.
            "special-ring" | "rings-left" | "extra-life" | "lamp-posts" if self.tables == Some(false) => Now::Absent,
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status"), Entry::new("map", "Map")]
    }

    fn pictures(&self, shelf: &mut Shelf<()>) {
        self.art.pictures(shelf);
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(views) = self.watched.seen() else {
            return p.el("div", &["s1"], |p| p.say("div", &[], NO_ACT));
        };
        if id == "status" { figures::status(p, views) } else { map::map(p, Sight { pages: self, views, room }) }
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn moved(&mut self, _ask: (), gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    /// Nothing from before a state was loaded stays on a page.
    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.art.reset();
        self.floors = None;
        if let Some(views) = self.watched.seen_mut() {
            *views = Views::default();
        }
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
