// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the act's figures, its map or the field of a blue sphere stage, the heroes and shields beside each other,
//! and the emeralds. The game's letters are capitals, digits, colon and stop only: the words use no other marks.

mod figures;
mod map;
mod style;

use crate::land::Lands;
use crate::look;
use crate::status::{Reader, Views};
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style, Wanted};
use shared::pages::button_names;
use shared::serde_json;
use shared::watched::Watched;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The whole act, or what is round the hero.
    Whole(bool),
    /// Big rings, and the ways that break open.
    Secrets,
    /// When a guardian can be hit.
    Timing,
}

/// Names in `Kept`: what the player chose to see.
const SECRETS: &str = "secrets";
const TIMING: &str = "timing";

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let shown = record("shown").and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok()).unwrap_or_default();
    for name in [SECRETS, TIMING] {
        if let Some(on) = shown[name].as_bool() {
            kept.fill(name, if on { "on" } else { "off" });
        }
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    lands: Lands,
    /// Some(None) when the cartridge has no matching font.
    look: Option<Option<Look>>,
    view: MapView,
    /// The player's own choice for an act of this many chunks across and down.
    whole: Option<([i32; 2], bool)>,
    timing: bool,
    /// The buttons that jump, as the player presses them.
    jump: String,
}

/// The three buttons that jump, by the names of the controller or the keys in use.
fn jump_words(kept: &Kept) -> String {
    let [names @ .., _] = button_names(kept);
    if names == ["A", "B", "C"] {
        return "Mega Drive A or B or C".into();
    }
    let each: Vec<&str> = (0..3).filter(|n| !names[..*n].contains(&names[*n])).map(|n| names[n].as_str()).collect();
    each.join(" or ")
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
    }

    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader { secrets: kept.is_on(SECRETS, false) }),
            lands: Lands::new(run),
            look: None,
            view: MapView::new(ratio),
            whole: None,
            timing: kept.is_on(TIMING, false),
            jump: jump_words(kept),
        }
    }

    fn secrets(&self) -> bool {
        self.watched.view.secrets
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.2, 6.4], look: &[style::LOOK] };
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.read_look(c.rom);
        self.lands.after_frame(c);
        if self.watched.after_frame(c) {
            self.jump = jump_words(kept);
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()?.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            "secrets" => chosen(self.secrets()),
            "timing" => chosen(self.timing),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("status", "Status"), ("map", "Map"), ("moves", "Heroes"), ("emeralds", "Emeralds")].map(|(id, title)| Entry::new(id, title)).into()
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.wants.map(|page| Wanted { page, scene: "" })
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        self.lands.pictures(shelf);
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(views) = self.watched.seen() else { return };
        let sight = Sight { pages: self, views, room };
        match id {
            "status" => figures::status(p, views),
            "moves" => figures::moves(p, views.hero.as_ref(), &self.jump),
            "emeralds" => figures::emeralds(p, sight),
            _ => map::map(p, sight),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::Whole(on) => self.whole = self.lands.ground().map(|ground| (ground.whole, on)),
            Ask::Secrets => self.watched.view.secrets ^= true,
            Ask::Timing => self.timing = !self.timing,
        }
        kept.turn(SECRETS, self.secrets());
        kept.turn(TIMING, self.timing);
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.lands.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
