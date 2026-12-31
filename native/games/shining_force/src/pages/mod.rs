// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Shining Force: Roster, Shop, Map, Battle, Promotion and Goals.

mod battle;
mod goals;
mod map;
mod promotion;
mod roster;
mod shop;
mod style;
mod window;

use crate::reader::{Reader, Views, UNIT_DOTS};
use crate::tables::Tables;
use mdpages::explored::Cells;
use mdpages::gamestyle::StyleWatch;
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Look};
use mdpages::{Console, Entry, Game, Kept, Now, Room, Shelf, Style, Wanted};
use shared::serde_json;
use style::P;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map itself, dragged and pinched.
    Map,
    Centre,
    Fit,
    /// Shows or covers what is hidden.
    Secrets,
    Promote(i32),
    /// An item of the open shop's shelf.
    Shelf(i32),
    /// The list of all rings, or of all weapons.
    Rings(bool),
    /// An item of that list, and back to it.
    Item(i32),
    List,
}

/// Name in `Kept`: what is hidden is shown.
const SECRETS: &str = "secrets";
const WAITING: &str = "Start or continue a game.";

const PAGES: [(&str, &str); 6] =
    [("roster", "Roster"), ("shop", "Shop"), ("map", "Map"), ("battle", "Battle"), ("promotion", "Promotion"), ("goals", "Goals")];

pub struct Pages {
    pub reader: Reader,
    look: StyleWatch,
    worn: Option<Look>,
    changed: bool,
    view: MapView,
    secrets: bool,
    promoted: Option<i32>,
    /// The previewed item, the game's mark and the stock when tapped.
    tapped: Option<(i32, Option<i32>, Vec<i32>)>,
    rings: bool,
    item: Option<i32>,
}

/// What a page is laid out from.
#[derive(Clone, Copy)]
struct Sight<'a> {
    pages: &'a Pages,
    v: &'a Views,
    tables: &'a Tables,
    room: Room<'a>,
}

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let chosen = record("pages.json").and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok()).unwrap_or_default();
    if let Some(on) = chosen["secrets"].as_bool() {
        kept.fill(SECRETS, if on { "on" } else { "off" });
    }
}

impl Pages {
    pub(crate) fn with_rom(mut self, rom: &[u8]) -> Self {
        if let Some(first) = window::read(rom) {
            self.look.start_with(first);
        }
        self
    }

    /// `ratio` is that of the screen.
    pub fn new(kept: &Kept, ratio: f32) -> Pages {
        Pages {
            reader: Reader::default(),
            look: StyleWatch::default(),
            worn: None,
            changed: true,
            view: MapView::new(ratio),
            secrets: kept.is_on(SECRETS, false),
            promoted: None,
            tapped: None,
            rings: false,
            item: None,
        }
    }
}

/// The name in the shelf of a unit's picture.
fn figure_name(set: u32, slot: usize) -> String {
    format!("unit {set} {slot}")
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = style::STYLE;
    const HIDES_UNSEEN: bool = true;
    const STRIP: &'static str = "dashboard";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.look.after_frame(&style::FACTS, c);
        self.changed |= self.reader.after_frame(c);
        if let Some((_, mark, stock)) = &self.tapped {
            if self.shelf_state() != Some((*mark, stock.as_slice())) {
                self.tapped = None;
                self.changed = true;
            }
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            // Without the tables of the cartridge the pages show none of this.
            _ if self.reader.tables.is_none() => Now::Absent,
            "hidden" => Now::Chosen(if self.secrets { "On" } else { "Off" }.into()),
            "gear-list" => Now::Chosen(if self.rings { "Rings" } else { "Weapons" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        PAGES.iter().map(|&(id, title)| Entry::new(id, title)).collect()
    }

    fn wanted(&self) -> Option<Wanted> {
        let v = self.reader.views.as_ref()?;
        let page = if v.shop.as_ref().is_some_and(|s| !s.stock.is_empty()) {
            "shop"
        } else if v.priest {
            "promotion"
        } else {
            v.field.as_ref().map(|_| "battle")?
        };
        Some(Wanted { page, scene: "" })
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        for (slot, figure) in self.reader.figures.iter().enumerate() {
            if let Some(dots) = figure {
                shelf.add(&figure_name(self.reader.set, slot), UNIT_DOTS, UNIT_DOTS, |x, y| dots[y * UNIT_DOTS + x]);
            }
        }
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let (Some(v), Some(tables)) = (&self.reader.views, &self.reader.tables) else {
            let force = matches!(id, "roster" | "shop" | "map");
            return p.el("div", &["sf1"], |p| p.say("div", &[], if force { "Start or continue your campaign." } else { WAITING }));
        };
        let s = Sight { pages: self, v, tables, room };
        match id {
            "shop" => shop::shop(p, s),
            "map" => map::map(p, s),
            "battle" => battle::battle(p, s),
            "promotion" => promotion::promotion(p, s),
            "goals" => goals::goals(p, s),
            "dashboard" => roster::dashboard(p, s),
            _ => roster::roster(p, s),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::Centre => self.view.centre(),
            Ask::Fit => self.view.zoom_to(true),
            Ask::Secrets => {
                self.secrets = !self.secrets;
                kept.turn(SECRETS, self.secrets);
            }
            Ask::Promote(member) => self.promoted = Some(member),
            Ask::Shelf(item) => {
                self.tapped = self
                    .shelf_state()
                    .filter(|(_, stock)| stock.contains(&item))
                    .map(|(mark, stock)| (item, mark, stock.to_vec()));
            }
            Ask::Rings(on) => (self.rings, self.item) = (on, None),
            Ask::Item(item) => self.item = Some(item),
            Ask::List => self.item = None,
        }
        self.changed = true;
        None
    }

    fn changed(&mut self) -> bool {
        if self.worn.as_ref() != self.look.look() {
            self.worn = self.look.look().cloned();
            self.changed = true;
        }
        std::mem::take(&mut self.changed)
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
        self.changed = true;
    }

    fn seen(&self) -> Option<&Cells> {
        self.reader.seen()
    }

    fn state(&mut self) -> String {
        self.reader.fog.save()
    }

    fn set_state(&mut self, state: &str, frame: u64) {
        self.reader.fog.load(Some(state).filter(|s| !s.is_empty()), frame);
        self.reader.reset();
        self.tapped = None;
        self.changed = true;
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

impl Pages {
    /// A closed shop differs from an open shelf with no mark.
    fn shelf_state(&self) -> Option<(Option<i32>, &[i32])> {
        let shop = self.reader.views.as_ref()?.shop.as_ref()?;
        Some((shop.marked, &shop.stock))
    }
}
