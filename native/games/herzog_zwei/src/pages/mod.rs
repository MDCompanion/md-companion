// SPDX-License-Identifier: GPL-3.0-only
//! Herzog Zwei's second screen: the whole battlefield, on which a tap flies the jet, what the order menu sells, compared
//! before the money goes, and the battle's figures. What a page asks of the game becomes a `Wish`, which `menuinput`
//! carries out with the pad.
//!
//! In the game's own look the pages are the order menu's cyan capitals on black, figures and costs in the yellow of its
//! prices, inside the radar's box. The two sides' colours and the warnings keep their own.

mod buy;
mod map;
mod status;

use crate::menuinput::{BUY, DROP, LIFT};
use crate::panels::{in_battle, map_cell, MECHS, MENU_OPEN, WORLD};
use crate::reader::{layout_key, HzViews, Reader};
pub use buy::Tab;
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::console::is_dark;
use mdpages::gamestyle::{self, StyleFacts, StyleWatch};
use mdpages::map::MapView;
use mdpages::ui::{Colour, Gesture, Look, Page, Tap};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted, Wish};
use shared::{Bytes, View};
use std::cell::Cell;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    WholeMap,
    Mode(Mode),
    /// What the other side can buy: shown or not.
    Purse,
    /// Whether a tap on an order explains it or buys it.
    Explain,
    Tab(Tab),
    /// A unit's page; none for the tables.
    Unit(Option<i32>),
    Order(i32),
    Buy { unit: i32, order: i32 },
}

/// What a tap on the map does; Lift and Drop go back to Fly once sent.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Mode {
    #[default]
    Fly,
    Lift,
    Drop,
    /// It only names a unit.
    Look,
}

/// Frames between two looks at the memory.
const EVERY: u64 = 4;
/// A line about the last errand is shown for so many frames.
const NOTE_FRAMES: u64 = 420;
/// The battlefield's key is worked out again after so many frames.
const KEY_EVERY: i32 = 60;
/// A finger that rests on the map for longer does not tap, in seconds.
const TAP: f64 = 0.6;

/// Names in `Kept`.
const PURSE: &str = "purse";
const EXPLAIN: &str = "explain";

/// The size of the letters, in layout units.
const BODY: f32 = 5.0;

type P<'a> = Page<'a, Act<Ask>>;

/// The page's words, and the short warnings: orange, as red and blue are the two sides'.
const BAD: Colour = [0xff, 0x9b, 0x3d, 255];

/// The order menu's look, measured in a one-player battle on the US/Europe cartridge. The font is loaded with the
/// battlefield and stays in video memory; the game's text printer (the routine at $C68) writes code c as tile $6A0 + c in
/// palette line 1. Capitals are at their ASCII codes in colour 8 with a lit right edge in colour 3; the digits in those
/// colours are not: "0" is $40, "1" to "8" are $18 to $1F and "9" is $3F. ASCII $30-$39 hold larger digits in colours 13
/// and 12 (the menu's prices). The menu's own box has rules above and below and no sides, so the frame is the radar box
/// under it. It shows only while the order menu is open: until then the look is the one from the cartridge, without a frame.
const LOOK: StyleFacts = StyleFacts {
    text: 8,
    back: 0,
    edges: &[3],
    frame: Some([0x25fc, 0x25fd, 0x2dfc, 0x2dfe, 0, 0x25fe, 0x35fc, 0x35fd, 0x3dfc]),
    accents: &[("figure", 1, 13), ("white", 1, 15)],
    // Line 0's colours 2 and 11 change all through a battle; the look's colours are all in line 1.
    still_lines: &[1],
    capitals: true,
    ..StyleFacts::new(0x6a0, 0x5f, |code| match code {
        0x41..=0x5a => Some(code as u8 as char),
        0x18..=0x1f => Some((code as u8 - 0x18 + b'1') as char),
        0x40 => Some('0'),
        0x3f => Some('9'),
        0x5f => Some('-'),
        _ => None,
    })
};

/// The same font in the cartridge, from code 0 on, and palette line 1 of a battle; in both editions.
const LETTERS_AT: usize = 0x1fde0;
const COLOURS_AT: usize = 0x20a00;

/// The battlefield: one plane, which does not change in a battle.
#[derive(Default)]
struct Field {
    key: String,
    age: i32,
}

impl Facts for Field {
    fn key(&mut self, c: &Console) -> String {
        self.age += 1;
        if self.age >= KEY_EVERY || self.key.is_empty() {
            self.age = 0;
            self.key = if in_battle(c.ram) { layout_key(c.ram) } else { String::new() };
        }
        self.key.clone()
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        in_battle(c.ram).then_some([WORLD as usize; 2])
    }

    /// In a battle with the screen lit and the order menu shut: the menu draws over the view.
    fn in_play(&mut self, c: &Console) -> bool {
        in_battle(c.ram) && c.ram.u8(MECHS[0]) & MENU_OPEN == 0 && !is_dark(c.vdp)
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        if layer == 0 { map_cell(c.ram, x, y) as u16 } else { 0 }
    }
}

/// What the Buy page shows: its own state, as the game's menu is untouched until something is bought.
#[derive(Default)]
struct Desk {
    tab: Tab,
    unit: Option<i32>,
    order: Option<i32>,
}

pub struct Pages {
    art: Builder<Field>,
    reader: Reader,
    views: Option<HzViews>,
    style: StyleWatch,
    frame: u64,
    view: MapView,
    mode: Mode,
    /// The unit named last by its slot and type, followed while it lives.
    named: Option<(i32, i32)>,
    /// Pixels of the battlefield that a finger covers, at the size the map was drawn last.
    finger: Cell<f32>,
    desk: Desk,
    /// The unit and order the game's own menu was on last.
    menu: Option<(i32, i32)>,
    purse: bool,
    explain: bool,
    wish: Option<Wish>,
    /// The game is carrying out what a page asked for, and since when there has been nothing new to say.
    waiting: bool,
    note: String,
    noted: u64,
    busy: bool,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            art: Builder::new(Field::default(), Pace::default(), run),
            reader: Reader::default(),
            views: None,
            style: StyleWatch::default(),
            frame: 0,
            view: MapView::new(ratio),
            mode: Mode::Fly,
            named: None,
            finger: Cell::new(0.0),
            desk: Desk::default(),
            menu: None,
            purse: kept.is_on(PURSE, false),
            explain: kept.is_on(EXPLAIN, false),
            wish: None,
            waiting: false,
            note: String::new(),
            noted: 0,
            busy: false,
        }
    }

    /// The game's letters and colours from the cartridge, worn from the first words on. The frame comes with the game's own
    /// menu, and from then on it is kept.
    pub(crate) fn with_letters(mut self, rom: &[u8], kept: &Kept) -> Pages {
        let facts = StyleFacts { frame_line: Some(1), ..LOOK };
        if let Some(mut look) = gamestyle::from_rom(&facts, rom, LETTERS_AT, COLOURS_AT) {
            gamestyle::recall_frame(&mut look, kept);
            self.style.start_with(look);
        }
        self
    }

    pub fn views(&self) -> Option<&HzViews> {
        self.views.as_ref()
    }

    fn wants(&mut self, wish: Wish) {
        (self.wish, self.waiting) = (Some(wish), true);
        self.note.clear();
    }

    /// Puts what the player chose, and how the last errand went, beside what was read.
    fn tell(&mut self) {
        if let Some(views) = &mut self.views {
            (views.purse, views.explain, views.busy) = (self.purse, self.explain, self.busy);
            views.note.clone_from(&self.note);
        }
    }

    /// The battlefield's picture, once it is made.
    fn picture(&self) -> Option<&mdpages::artmap::Picture> {
        let here = &self.art.facts.key;
        self.art.picture().filter(|p| !here.is_empty() && p.key.starts_with(here.as_str()))
    }

    /// The game's own menu, moved by the player, opens the same unit and order here; shut, the tables come back.
    fn follow_menu(&mut self, menu: Option<(i32, i32)>) {
        if menu != self.menu && !self.busy {
            self.menu = menu;
            (self.desk.unit, self.desk.order) = menu.map_or((None, None), |(unit, order)| (Some(unit), Some(order)));
        }
    }

    fn buy(&mut self, unit: i32, order: i32) {
        self.wants(Wish::Press { what: BUY, numbers: [unit, order] });
        let Some(views) = self.views.as_ref().filter(|_| !self.explain && self.desk.unit.is_some()) else { return };
        // Bought from the list of orders: back to the tables, so the next one is two taps again. One the HQ cannot take now
        // stays, with its words and why.
        let layout = buy::Layout::new(views, &self.desk);
        let cost = layout.orders.iter().find(|o| o.order == order).map_or(0, |o| o.cost);
        let refused = !layout.busy.is_empty() || cost > layout.money;
        (self.desk.unit, self.desk.order) = if refused { (self.desk.unit, Some(order)) } else { (None, None) };
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[map::STYLE, buy::STYLE, status::STYLE], letters: [BODY, 6.2], look: &[map::LOOK, status::LOOK] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if c.frame != self.frame + 1 {
            // The frame number jumped: a saved state was loaded, or the game was rewound.
            self.art.reset();
            // A refusal from the discarded battle must not contradict the restored balance.
            // Buyer reports it as text. Clear the cached copy too, even between reads.
            if c.frame < self.frame && self.note.starts_with("Not enough money for ") {
                self.note.clear();
                self.tell();
            }
            self.noted = c.frame;
        }
        self.frame = c.frame;
        self.art.after_frame(c);
        self.style.after_frame(&LOOK, c);
        if c.frame % EVERY != EVERY - 1 {
            return;
        }
        if self.busy {
            self.noted = c.frame;
        } else if c.frame - self.noted > NOTE_FRAMES {
            self.note.clear();
        }
        let views = self.reader.read(c.rom, c.ram, c.frame);
        self.follow_menu(views.battle.menu.map(|m| (m.r#type, m.order)));
        let alive = |&(slot, kind): &(i32, i32)| views.battle.units.iter().any(|u| (u.slot, u.r#type) == (slot, kind) && u.armour > 0);
        self.named = self.named.filter(alive);
        self.views = Some(views);
        self.tell();
    }

    fn look(&self) -> Option<&Look> {
        self.style.look()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        let named = |name: &str| Now::Chosen(name.into());
        match key {
            "tap-mode" => named(match self.mode {
                Mode::Fly => "Fly",
                Mode::Lift => "Lift",
                Mode::Drop => "Drop",
                Mode::Look => "Look",
            }),
            "tables" => named(match self.desk.tab {
                Tab::Fight => "Fight",
                Tab::Drive => "Drive",
                Tab::Beats => "Beats",
            }),
            "explain" => chosen(self.explain),
            "purse" => chosen(self.purse),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("map", "Map"), ("buy", "Buy"), ("status", "Status")].map(|(id, title)| Entry::new(id, title)).into()
    }

    /// The order menu open: what the unit and the order under its cursor are.
    fn wanted(&self) -> Option<Wanted> {
        if self.busy {
            // An order given on the page is under way.
            return Some(Wanted::STAY);
        }
        let menu = self.views.as_ref().is_some_and(|v| v.battle.menu.is_some());
        menu.then_some(Wanted { page: "buy", scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(views) = &self.views else { return };
        match id {
            "buy" => buy::buy(p, buy::Layout::new(views, &self.desk), self.desk.tab, views.edge.harm, room),
            "status" => status::status(p, views),
            _ => map::map(p, self, views, room),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::WholeMap => self.view.zoom_to(true),
            Ask::Mode(mode) => self.mode = if self.mode == mode { Mode::Fly } else { mode },
            Ask::Purse => {
                self.purse = !self.purse;
                kept.turn(PURSE, self.purse);
            }
            Ask::Explain => {
                self.explain = !self.explain;
                kept.turn(EXPLAIN, self.explain);
            }
            Ask::Tab(tab) => self.desk.tab = tab,
            Ask::Unit(unit) => (self.desk.unit, self.desk.order) = (unit, None),
            Ask::Order(order) => self.desk.order = Some(order),
            Ask::Buy { unit, order } => self.buy(unit, order),
        }
        self.tell();
        None
    }

    /// A tap on the map names the unit there and sends the errand.
    fn tapped(&mut self, ask: Ask, tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        if ask != Ask::Map {
            return self.ask(ask, kept);
        }
        let place = self.view.place(tap.at).filter(|_| tap.held <= TAP)?;
        let [x, y] = place.map(|v| v.round() as i32);
        let unit = self.views.as_ref().and_then(|v| map::unit_at(&v.battle.units, x, y, self.finger.get()));
        self.named = unit.map(|u| (u.slot, u.r#type));
        let numbers = [x, y];
        let mode = self.mode;
        if mode != Mode::Look {
            self.mode = Mode::Fly;
        }
        match mode {
            Mode::Fly => self.wants(Wish::Map { x, y }),
            Mode::Lift => self.wants(Wish::Press { what: LIFT, numbers }),
            Mode::Drop => self.wants(Wish::Press { what: DROP, numbers }),
            Mode::Look => {}
        }
        None
    }

    fn wish(&mut self) -> Option<Wish> {
        self.wish.take()
    }

    fn came(&mut self, said: &[String], busy: bool) {
        self.busy = busy && self.waiting;
        if let Some(line) = said.last().filter(|_| self.waiting) {
            self.note.clone_from(line);
            self.noted = self.frame;
        }
        self.waiting &= busy || self.wish.is_some();
        self.tell();
    }

    fn moved(&mut self, ask: Ask, gesture: Gesture, now: f64) {
        if ask == Ask::Map {
            self.view.moved(gesture, now);
        }
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.art.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
