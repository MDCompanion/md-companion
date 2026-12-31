// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the act's figures, its map, what the rings are for with the special stage, and a guardian's hits.

mod art;
mod figures;
mod map;
mod style;

use crate::act::{has_tables, solid_tiles};
use crate::look;
use crate::status::{act_key, Reader, Views};
use art::Art;
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style, Wanted};
use shared::serde_json;
use shared::watched::Watched;

const NO_ACT: &str = "Play in one-player mode";
/// So many seconds of air, or fewer, are a warning.
const LOW_AIR: i32 = 10;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The whole act, or what is round the player.
    Whole,
    /// What is easily missed, on the map.
    Secrets,
    /// How a guardian is beaten.
    How,
}

/// Names in `Kept`: what the player chose to see.
const SECRETS: &str = "secrets";
const HOW: &str = "how";

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let shown = record("shown").and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok()).unwrap_or_default();
    for name in [SECRETS, HOW] {
        if let Some(on) = shown[name].as_bool() {
            kept.fill(name, if on { "on" } else { "off" });
        }
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    art: Art,
    /// Some(None) when the cartridge has no matching font.
    look: Option<Option<Look>>,
    /// Whether the cartridge has the tables that the marks on the map are read from; None until it was seen.
    tables: Option<bool>,
    view: MapView,
    whole: bool,
    secrets: bool,
    how: bool,
}

type P<'a> = Page<'a, Act<Ask>>;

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
        self.tables.get_or_insert_with(|| has_tables(rom));
    }

    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            art: Art::new(run),
            look: None,
            tables: None,
            view: MapView::new(ratio),
            whole: false,
            secrets: kept.is_on(SECRETS, false),
            how: kept.is_on(HOW, false),
        }
    }

    /// The act on the map.
    fn drawn(&self) -> &str {
        self.watched.view.drawn.as_ref().map_or("", |(key, _)| key)
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.2, 6.4], look: &[style::LOOK] };
    const STRIP: &'static str = "status";
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.read_look(c.rom);
        if self.art.after_frame(c) {
            self.watched.view.drawn = Some((act_key(c.ram), solid_tiles(&c.vdp.vram[..])));
        }
        if self.watched.after_frame(c) {
            if let Some(map) = self.watched.seen().and_then(|v| v.map.as_ref()) {
                self.art.update(map);
            }
        } else if let Some(views) = self.watched.seen_mut() {
            // Opening the overlay can pause on the very frame a fight ends.
            views.refresh_guardian(c.ram);
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()?.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            "secrets" | "posts" | "stage-entry" | "ring-totals" | "map-signs" if self.tables != Some(true) => Now::Absent,
            "secrets" => chosen(self.secrets),
            "whole-map" => chosen(self.whole),
            "how" => chosen(self.how),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("status", "Status"), ("map", "Map"), ("rings", "Rings"), ("guardian", "Guardian")].map(|(id, title)| Entry::new(id, title)).into()
    }

    fn wanted(&self) -> Option<Wanted> {
        let v = self.watched.seen()?;
        let page = if v.stage.is_some() { "rings" } else { v.guardian.as_ref().map(|_| "guardian")? };
        Some(Wanted { page, scene: "" })
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        self.art.pictures(shelf);
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(views) = self.watched.seen() else { return };
        match id {
            "status" => figures::status(p, views),
            "rings" => figures::rings(p, views),
            "guardian" => figures::guardian(p, views, self.how),
            _ => map::map(p, Sight { pages: self, views, room }),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::Whole => self.whole = !self.whole,
            Ask::Secrets => self.secrets = !self.secrets,
            Ask::How => self.how = !self.how,
        }
        kept.turn(SECRETS, self.secrets);
        kept.turn(HOW, self.how);
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.art.reset();
        if let Some(views) = self.watched.seen_mut() {
            views.guardian = None;
        }
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
