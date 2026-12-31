// SPDX-License-Identifier: GPL-3.0-only
//! Dune's second screen: the battlefield's map, on which a tap takes the view there, what the player's buildings offer,
//! the status of both sides, the mission's goal, and the rules the game does not tell. `artmap` reads what they show,
//! `draw` writes them. A tap that is to do something in the game becomes a `Wish`, which `menuinput` carries out.

pub mod draw;
mod land;
pub mod tables;

use crate::artmap::{DuneViews, Reader};
use crate::build::{BuildMenuView, Factory, CAMPAIGN, ITEM_EXIT, ITEM_FIX, ITEM_STOP};
use crate::menuinput::{CHOOSE, OPEN};
use crate::panels::SQUARE_PIXELS;
use land::{Battlefield, PACE, SIMPLE};
use mdengine::vdp::Vdp;
use mdpages::artmap::Builder;
use mdpages::gamestyle::{self, StyleFacts};
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Land, Look, Page, Tap};
use mdpages::{Act, Bytes, Console, Entry, Game, Kept, Now, Room, Style, Wanted, Wish};
use shared::View;
use std::sync::Arc;
use widescreen::Machine;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The place of a warning, in the battlefield's pixels.
    Show { x: i32, y: i32 },
    WholeMap,
    /// The simple map's own menu, and what is in it.
    Options,
    Zoom,
    Ground,
    /// An item of the open menu, by its building, place and byte there.
    Choose { building: i32, from: i32, place: i32, code: i32 },
    /// A building's item with its menu closed; a type below 0 only opens the menu.
    Open { building: i32, r#type: i32 },
    /// A name on the Build page: shows its details.
    Look(i32),
    Enemy,
    Rule(&'static str),
}

/// The page whose request to the game is under way.
#[derive(Clone, Copy, PartialEq)]
enum Waiting {
    Map,
    Build,
}

/// Frames between two looks at the memory.
const EVERY: u64 = 4;
/// Seconds of the mission's clock: the Goal page opens by itself until the first, then the Map page until the second.
const GOAL_SECONDS: u32 = 25;
const MAP_SECONDS: u32 = 30;
/// A finger that rests on the map for longer does not tap, in seconds.
const TAP: f64 = 0.6;

/// Names in `Kept`.
const NEEDS_RADAR: &str = "map-needs-radar";
const MAP_LOOK: &str = "map-look";
const ALL_GROUND: &str = "map-all";
const ENEMY: &str = "enemy";
const RULE: &str = "rule";

/// The cartridge's letters: 32 bytes a tile, code 0 first. The game copies only the letters a screen needs to video
/// memory, one tile each in order of use; here they are kept whole and uncompressed.
const FONT_AT: usize = 0x50c34;
/// The colours the menus and the password page load as line 0.
const LINE_AT: usize = 0x88214;
const FONT_TILE: usize = 0x600;
const LAST_CODE: usize = 0x5a;

/// White capitals with a drop shadow. The menus draw them straight on a sandy backdrop: the ground here is its deep brown,
/// and there is no frame, only see-through tiles.
const FACTS: StyleFacts = StyleFacts {
    text: 8,
    back: 5,
    shadows: &[0, 15],
    frame: Some([0x100; 9]),
    frame_line: Some(0),
    accents: &[("sand", 0, 1), ("sky", 0, 13), ("yellow", 0, 11)],
    ..StyleFacts::new(FONT_TILE, LAST_CODE, |code| {
        // These codes hold small coloured pictures.
        let picture = matches!(code, 0x23..=0x26 | 0x2a | 0x3c..=0x40);
        (code > 0x20 && !picture).then_some(code as u8 as char)
    })
};

/// The look of the menus; none on a cartridge that does not have it there.
fn read_look(rom: &[u8]) -> Option<Look> {
    let font = rom.get(FONT_AT..FONT_AT + (LAST_CODE + 1) * 32)?;
    let mut vdp = Box::new(Vdp::new(false));
    vdp.vram[FONT_TILE * 32..][..font.len()].copy_from_slice(font);
    for i in 0..16 {
        vdp.cram[i] = rom.u16(LINE_AT + i * 2) as u16;
    }
    if (vdp.cram[8], vdp.cram[5]) != (0xeee, 0x024) {
        return None;
    }
    let mut look = gamestyle::read(&FACTS, &vdp)?;
    // The game has capitals only, and writes everything in them.
    let capitals = look.letters.iter().filter(|(letter, _)| letter.is_ascii_uppercase());
    let small: Vec<_> = capitals.map(|(letter, rows)| (letter.to_ascii_lowercase(), *rows)).collect();
    look.letters.extend(small);
    Some(look)
}

/// The battlefield's picture with the units on it, and what it was made of.
struct Painted {
    ground: String,
    units: String,
    land: Arc<Land>,
}

/// The simple map, and the squares it was made of.
struct Simple {
    of: (String, String, bool),
    land: Arc<Land>,
}

pub struct Pages {
    art: Builder<Battlefield>,
    reader: Reader,
    views: Option<DuneViews>,
    /// Outer None: not read yet. Inner None: the cartridge does not have it.
    look: Option<Option<Look>>,
    frame: u64,
    painted: Option<Painted>,
    simple: Option<Simple>,
    view: MapView,
    /// The map waits for the game's own radar.
    needs_radar: bool,
    simple_look: bool,
    all_ground: bool,
    /// The simple map shows only what is round the view.
    near: bool,
    options: bool,
    /// The item of the Build page looked at by a tap, -1 for none, and the one the game's highlight was on last.
    item: i32,
    lit: i32,
    menu_factory: Option<Factory>,
    menu_has_order: bool,
    enemy: bool,
    rule: &'static str,
    wish: Option<Wish>,
    waiting: Option<Waiting>,
    /// How the last request of each page ended.
    map_note: String,
    build_note: String,
    busy: bool,
    /// The factory key of the Build page's last request, and the mission's number at the last read; -1 before either.
    asked: i32,
    campaign: i32,
}

/// Whether a note of the Build page says the request was carried out.
fn went_well(note: &str) -> bool {
    note.starts_with("Chose ") || note.ends_with("menu is open.")
}

impl Pages {
    /// What was tapped and how it ended belong to the moment that was left.
    fn forget(&mut self) {
        (self.item, self.waiting, self.busy) = (-1, None, false);
        self.map_note.clear();
        self.build_note.clear();
    }

    /// Read once on opening, or at the first frame for callers without a cartridge at construction.
    pub(crate) fn prepare_look(&mut self, rom: &[u8]) {
        self.look.get_or_insert_with(|| read_look(rom));
    }

    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let mut pages = Pages {
            art: Builder::new(Battlefield::default(), PACE, run),
            reader: Reader::default(),
            views: None,
            look: None,
            frame: 0,
            painted: None,
            simple: None,
            view: MapView::new(ratio),
            needs_radar: true,
            simple_look: false,
            all_ground: false,
            near: false,
            options: false,
            item: -1,
            lit: -1,
            menu_factory: None,
            menu_has_order: false,
            enemy: false,
            rule: "",
            wish: None,
            waiting: None,
            map_note: String::new(),
            build_note: String::new(),
            busy: false,
            asked: -1,
            campaign: -1,
        };
        pages.settings(kept);
        pages
    }

    fn settings(&mut self, kept: &Kept) {
        let on = |name| kept.get(name) == Some("1");
        self.needs_radar = kept.is_on(NEEDS_RADAR, true);
        self.simple_look = kept.get(MAP_LOOK) == Some("flat");
        self.all_ground = on(ALL_GROUND);
        self.enemy = on(ENEMY);
        let rule = tables::RULES.iter().find(|r| Some(r.id) == kept.get(RULE));
        self.rule = rule.unwrap_or(&tables::RULES[0]).id;
    }

    pub fn views(&self) -> Option<&DuneViews> {
        self.views.as_ref()
    }

    fn waits_for_radar(&self, views: &DuneViews) -> bool {
        self.needs_radar && !views.radar
    }

    /// The map to show in the game's own pictures.
    fn art(&self) -> Option<&Arc<Land>> {
        self.painted.as_ref().filter(|_| !self.simple_look).map(|p| &p.land)
    }

    /// Makes the map's pictures anew when what they show has changed.
    fn lay_out(&mut self) {
        let Some(views) = self.views.as_ref().filter(|v| v.map.on) else {
            self.painted = None;
            return;
        };
        let map = &views.map;
        let here = |p: &&mdpages::artmap::Picture| {
            let size = [map.width, map.height].map(|side| (side * SQUARE_PIXELS) as usize);
            p.key.starts_with(&views.place) && [p.land.width(), p.land.height()] == size
        };
        if let Some(picture) = self.art.picture().filter(here) {
            let units = views.units.as_ref().map_or("", |u| &u.key);
            if self.painted.as_ref().is_none_or(|p| p.ground != picture.key || p.units != units) {
                let with = views.units.as_ref().and_then(|u| land::with_units(&picture.land, &u.picture));
                let land = with.map_or_else(|| picture.land.clone(), Arc::new);
                self.painted = Some(Painted { ground: picture.key.clone(), units: units.into(), land });
            }
        } else {
            self.painted = None;
        }
        if self.art().is_none() {
            let same = |s: &Simple| s.of.0 == map.squares && s.of.1 == map.seen && s.of.2 == self.all_ground;
            if !self.simple.as_ref().is_some_and(same) {
                let of = (map.squares.clone(), map.seen.clone(), self.all_ground);
                self.simple = land::simple(map, self.all_ground).map(|land| Simple { of, land });
            }
        }
    }

    fn wants(&mut self, page: Waiting, wish: Wish) {
        (self.wish, self.waiting) = (Some(wish), Some(page));
        match page {
            Waiting::Map => self.map_note.clear(),
            Waiting::Build => self.build_note.clear(),
        }
    }

    fn go_to(&mut self, x: i32, y: i32) {
        self.wants(Waiting::Map, Wish::Map { x, y });
    }
}

/// The menu bytes can survive Exit. The battlefield taking over the screen ends the offer.
fn visible_menu(views: &DuneViews) -> Option<&BuildMenuView> {
    (views.build.menu.open && !views.playing && views.screen.is_some()).then_some(&views.build.menu)
}

/// The type of the menu's lit item, if that is something to build.
fn lit_item(menu: &BuildMenuView) -> Option<i32> {
    menu.items.iter().find(|i| i.place == menu.highlight && i.kind == "build").map(|i| i.r#type)
}

/// An item's byte in the open menu.
fn code_of(kind: &str, r#type: i32) -> i32 {
    match kind {
        "exit" => ITEM_EXIT,
        "fix" => ITEM_FIX,
        "stop" => ITEM_STOP,
        _ => r#type,
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style {
        sheets: &[draw::look::STYLE, draw::map::STYLE, draw::build::STYLE, draw::status::STYLE, draw::goal::STYLE, draw::rules::STYLE],
        letters: [draw::look::BODY, draw::look::HEAD],
        look: &[draw::look::LOOK, draw::map::LOOK],
    };

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        if c.frame != self.frame + 1 {
            // The frame number jumped: a saved state was loaded, or the game was rewound.
            self.art.reset();
        }
        if c.frame < self.frame {
            self.forget();
        }
        self.frame = c.frame;
        self.prepare_look(c.rom);
        self.art.after_frame(c);
        self.reader.after_frame(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp });
        if c.frame % EVERY != EVERY - 1 {
            return;
        }
        self.settings(kept);
        let views = self.reader.read(c.rom, c.ram, c.frame);
        let menu = visible_menu(&views);
        self.menu_factory = menu.and_then(|_| Factory::menu(c.ram));
        self.menu_has_order = self.menu_factory.is_some_and(|f| f.pending(c.ram));
        // A name holds until the highlight moves or the menu changes. Units and structures share type numbers.
        let lit = menu.and_then(lit_item).unwrap_or(-1);
        let previous = self.views.as_ref().and_then(visible_menu);
        if previous.map(|m| m.building) != menu.map(|m| m.building) || (lit != self.lit && lit >= 0) {
            self.item = -1;
        }
        if menu.is_none() && self.build_note.ends_with("menu is open.") {
            self.build_note.clear();
        }
        // An order's line goes with its factory: another one's menu, or a success whose factory is no longer the player's.
        let other = self.menu_factory.is_some_and(|f| f.key() != self.asked);
        if other || (went_well(&self.build_note) && Factory::from_key(self.asked, c.ram).is_none()) {
            self.build_note.clear();
        }
        let campaign = c.ram.u16(CAMPAIGN as usize);
        if self.campaign >= 0 && campaign != self.campaign {
            self.forget();
        }
        self.campaign = campaign;
        self.lit = lit;
        self.views = Some(views);
        self.lay_out();
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()?.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        // The US catalogue and picture tables are checked even outside a mission.
        if !self.views.as_ref().is_some_and(|v| v.build.known) {
            return Now::Absent;
        }
        let value = match key {
            "zoom" => if self.near { "Near the view" } else { "Whole map" },
            "ground" => if self.all_ground { "Shown" } else { "As the game" },
            "enemy" => if self.enemy { "On" } else { "Off" },
            "rule" => {
                let Some(rule) = tables::RULES.iter().find(|r| r.id == self.rule) else { return Now::Unknown };
                rule.name
            }
            _ => return Now::Unknown,
        };
        Now::Chosen(value.into())
    }

    fn entries(&self) -> Vec<Entry> {
        [("map", "Map"), ("build", "Build"), ("status", "Status"), ("goal", "Goal"), ("rules", "Rules")].map(|(id, title)| Entry::new(id, title)).into()
    }

    fn wanted(&self) -> Option<Wanted> {
        let views = self.views.as_ref()?;
        let page = if visible_menu(views).is_some() {
            "build"
        } else if !views.goal.on || !views.playing {
            return None;
        } else if views.goal.seconds < GOAL_SECONDS {
            "goal"
        } else if views.goal.seconds < MAP_SECONDS {
            if self.waits_for_radar(views) {
                // There is no map to see yet: the goal stays.
                return Some(Wanted::STAY);
            }
            "map"
        } else {
            return None;
        };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let Some(views) = &self.views else { return };
        let s = draw::look::Sight { pages: self, views, room };
        match id {
            "build" => draw::build::build(p, &s),
            "status" => draw::status::status(p, &s),
            "goal" => draw::goal::goal(p, &s),
            "rules" => draw::rules::rules(p, &s),
            _ => draw::map::map(p, s),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        let turned = |on: bool| if on { "0" } else { "1" };
        match ask {
            Ask::Map => {}
            Ask::Show { x, y } => self.go_to(x, y),
            Ask::WholeMap => self.view.zoom_to(true),
            Ask::Options => self.options = !self.options,
            Ask::Zoom => self.near = !self.near,
            Ask::Ground => kept.set(ALL_GROUND, turned(self.all_ground)),
            Ask::Choose { building, from, place, code } => {
                self.asked = building;
                let item = from << 16 | place << 8 | code;
                self.wants(Waiting::Build, Wish::Press { what: CHOOSE, numbers: [building, item] });
            }
            Ask::Open { building, r#type } => {
                self.asked = building;
                self.wants(Waiting::Build, Wish::Press { what: OPEN, numbers: [building, r#type] });
            }
            Ask::Look(item) => self.item = item,
            Ask::Enemy => kept.set(ENEMY, turned(self.enemy)),
            Ask::Rule(id) => kept.set(RULE, id),
        }
        self.settings(kept);
        self.lay_out();
        None
    }

    /// A tap on the map takes the view of the game there.
    fn tapped(&mut self, ask: Ask, tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        if ask != Ask::Map {
            return self.ask(ask, kept);
        }
        if let Some(at) = self.view.place(tap.at).filter(|_| tap.held <= TAP) {
            let dot = if self.art().is_some() { 1 } else { SIMPLE };
            let [x, y] = at.map(|v| (v * dot as f32).round() as i32);
            self.go_to(x, y);
        }
        None
    }

    fn wish(&mut self) -> Option<Wish> {
        self.wish.take()
    }

    fn came(&mut self, said: &[String], busy: bool) {
        self.busy = busy && self.waiting == Some(Waiting::Build);
        if let Some(line) = said.last() {
            match self.waiting {
                Some(Waiting::Map) => self.map_note.clone_from(line),
                Some(Waiting::Build) => self.build_note.clone_from(line),
                None => {}
            }
        }
        if !busy && self.wish.is_none() {
            self.waiting = None;
        }
    }

    fn moved(&mut self, ask: Ask, gesture: Gesture, now: f64) {
        if ask == Ask::Map {
            self.view.moved(gesture, now);
        }
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.art.reset();
        self.forget();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
