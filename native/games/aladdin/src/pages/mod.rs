// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Aladdin: the level's map, the status display's figures, what the foes near take from sword and
//! apple, the guardian's hits, the pedlar's prices and the Genie's bonus.

mod art;
mod figures;
mod map;
mod style;

use crate::level::{known_code, PagesView, Reader};
use art::{Art, Figure};
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{gamestyle, Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style, Wanted};
use shared::serde_json;
use shared::watched::Watched;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The whole level, or what is round Aladdin.
    Whole,
    /// What is easily missed, on the map.
    Secrets,
    /// How a guardian is beaten.
    How,
}

/// Names in `Kept`: what the player chose to see.
const SECRETS: &str = "secrets";
const HOW: &str = "how";

pub struct Pages {
    pub watched: Watched<Reader>,
    last_frame: Option<u64>,
    /// Whether the cartridge has the code the level's facts were read from; None until it was seen.
    known: Option<bool>,
    art: Art,
    /// Some(None) when the cartridge has no matching font.
    look: Option<Option<Look>>,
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
    view: &'a PagesView,
    room: Room<'a>,
}

impl Sight<'_> {
    /// The picture of a find or a foe, as large as fits `high` by `wide` units.
    fn picture(&self, p: &mut P, name: &str, high: f32, wide: f32) -> bool {
        let Some((Figure { width, height, .. }, key)) = self.pages.art.figure(name) else { return false };
        let Some(id) = self.room.picture(&key) else { return false };
        let (w, h) = (*width as f32, *height as f32);
        let k = (high / h).min(wide / w) * self.room.unit;
        p.picture(&[], id, (w * k).round().max(1.0), (h * k).round().max(1.0));
        true
    }
}

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let shown = record("shown").and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok()).unwrap_or_default();
    for name in [SECRETS, HOW] {
        if let Some(on) = shown[name].as_bool() {
            kept.fill(name, if on { "on" } else { "off" });
        }
    }
}

impl Pages {
    /// Read once on opening, or on the first frame for callers without a cartridge at construction.
    pub(crate) fn read_look(&mut self, rom: &[u8]) {
        self.known.get_or_insert_with(|| known_code(rom));
        self.look.get_or_insert_with(|| gamestyle::from_rom(&style::FACTS, rom, style::FONT_AT, style::LINE_AT));
    }

    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            last_frame: None,
            known: None,
            art: Art::new(run),
            look: None,
            view: MapView::new(ratio),
            whole: false,
            secrets: kept.is_on(SECRETS, false),
            how: kept.is_on(HOW, false),
        }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.2, 6.4], look: &[style::LOOK] };
    const STRIP: &'static str = "status";
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.read_look(c.rom);
        self.art.after_frame(c);
        let rewound = self.last_frame.replace(c.frame).is_some_and(|last| c.frame <= last);
        if self.watched.after_frame(c) {
            let drawn = self.art.level().map(|p| p.key.clone());
            // Without its picture there is no map to show.
            let map = self.watched.seen_mut().map(|v| &mut v.map);
            if let Some(map) = map.filter(|m| m.as_ref().is_some_and(|m| !drawn.is_some_and(|d| art::is_of(&d, &m.key)))) {
                *map = None;
            }
        } else if let Some(view) = self.watched.seen_mut() {
            if rewound {
                // Rewind skips set_state. Even away from the stall the bonus and balances can be from later play.
                view.trade = None;
            } else {
                view.expire_offer(c.ram);
            }
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()?.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            // Status needs no code of the cartridge; all else does.
            "panel-status" => Now::Unknown,
            _ if self.known != Some(true) => Now::Absent,
            "secrets" => chosen(self.secrets),
            "whole-map" => chosen(self.whole),
            "how" => chosen(self.how),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let all = [("status", "Status"), ("map", "Map"), ("foes", "Foes"), ("guardian", "Guardian"), ("pedlar", "Pedlar")];
        all.map(|(id, title)| Entry::new(id, title)).into()
    }

    /// Pedlar during the Genie's bonus, Guardian while a guardian is awake.
    fn wanted(&self) -> Option<Wanted> {
        let view = self.watched.seen()?;
        let bonus = view.trade.as_ref().is_some_and(|t| t.bonus);
        let page = if bonus { "pedlar" } else { view.guardian.as_ref().map(|_| "guardian")? };
        Some(Wanted { page, scene: "" })
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        let Some(view) = self.watched.seen() else { return };
        self.art.pictures(view, shelf);
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(view) = self.watched.seen() else { return };
        let s = Sight { pages: self, view, room };
        match id {
            "status" => figures::status(p, view, room.units() < 55.0),
            "foes" => figures::foes(p, &s),
            "guardian" => figures::guardian(p, view.guardian.as_ref(), self.how),
            "pedlar" => figures::pedlar(p, view.trade.as_ref()),
            _ => map::map(p, s),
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
        if let Some(view) = self.watched.seen_mut() {
            view.trade = None;
        }
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
