// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Starflight: the Map, which follows the game from the galaxy to a planet's surface; a page that changes
//! with the place, the Bridge in flight, the starport's doors, Mission in Operations, the ship in its other rooms and on a
//! planet, a fight; and to look things up Mission, Planets, Log and Ship.
//!
//! `sight` says in plain words what the pages show, `desk` keeps what the player has opened, and `draw` lays them out.

pub mod desk;
pub mod draw;
pub mod look;
pub mod sight;

use crate::art::Art;
use crate::cartridge::Cartridge;
use crate::choosing::ChoiceReader;
use crate::orders;
use crate::pilot::Progress;
use crate::point::Point;
use crate::recap::AFTER;
use crate::session::{Companion, Open};
use crate::state::Class;
use crate::surface::Ground;
use desk::{charts, Camera, Chart, Desk, MissionPage, ShipPage};
use mdpages::gamestyle::StyleWatch;
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Look, Page, Tap};
use mdpages::{Act, Console, Entry, Game, Kept, Kind, Now, Room, Shelf, Style, Wanted};
use serde_json::{json, Value};
use shared::follow::Follow;
use shared::pages::{Pages as Second, Row, Squares, THEME};
use sight::{Known, Options, Seen, Sight, Size};
use std::cell::Cell;

/// What can be pressed.
#[derive(Clone, Debug, PartialEq)]
pub enum Ask {
    /// It cannot be used now, for this reason.
    Why(&'static str),
    /// For the companion, in its own words.
    Do(Value),
    Stop,
    /// The galaxy map, the system's and the surface's, under a finger.
    Galaxy,
    System,
    Surface,
    Chart(Chart),
    ToShip,
    Star(Point),
    Unpick,
    Fly,
    AddStop,
    SetHome,
    Planet(i32),
    Lead(String),
    LeadMap(String),
    LeadRoute(String),
    LeadMark(String, &'static str),
    LeadBack,
    DoneLeads,
    Ore(i32),
    Whole,
    Orders,
    Walks,
    Ship(ShipPage),
    Look(String, usize),
    Mission(MissionPage),
    Goal(String),
    Said(String),
    AskHint(String),
    NoHint,
    Hint(String, i32),
    Done(String),
    Warns,
    LastTime,
    CloseRecap,
    Recaps,
    PlanetsPage(bool),
    OpenSystem(String),
    CloseSystem,
    Place(Point),
    WithPlaces(bool),
    /// The Log's messages from this one on, the newest being 0.
    Messages(usize),
}

/// Names under which `Kept` has what the player chose.
const TEXT_SIZE: &str = "panelText";
const ORE_MAP: &str = "oreMap";
const MESSAGES: &str = "logText";
const WALKS: &str = "rooms";
const WARNS: &str = "homeWarn";
const HINTS: &str = "hintButtons";
const RECAPS: &str = "recapAuto";
const RECAP_SEEN: &str = "recapSeen";

pub static PAGES: Second = Second {
    rows: &[
        THEME,
        Row {
            name: TEXT_SIZE,
            label: "Panel text size",
            choices: &[("compact", "Compact"), ("medium", "Medium"), ("large", "Large")],
            normal: "medium",
            hint: "Compact fits the most text.",
        },
        Row {
            name: ORE_MAP,
            label: "Ore on surface map",
            choices: &[("on", "On"), ("off", "Off")],
            normal: "on",
            hint: "Scanned ore is coloured by element. Try brighter spots for better odds.",
        },
        Row {
            name: MESSAGES,
            label: "Messages",
            choices: &[("easy", "Easy to read"), ("game", "As in the game")],
            normal: "easy",
            hint: "Choose sentence case or capitals. The Game theme always uses capitals.",
        },
    ],
    // On a planet's surface the widescreen picture has the game's gauge along most of the right edge.
    squares: Squares { left: true, top: false },
    open: |with| {
        let game = Pages::new(with.screen.ratio, with.rom);
        with.show(game)
    },
    earlier: None,
};

fn options(kept: &Kept) -> Options {
    Options {
        easy: kept.get(MESSAGES) != Some("game"),
        ore_map: kept.get(ORE_MAP) != Some("off"),
        size: match kept.get(TEXT_SIZE) {
            Some("compact") => Size::Compact,
            Some("large") => Size::Large,
            _ => Size::Medium,
        },
        warns: kept.is_on(WARNS, true),
        walks_fast: kept.get(WALKS) != Some("normal"),
        hints: kept.is_on(HINTS, true),
        recap: kept.is_on(RECAPS, true),
    }
}

/// The names of the pages. The second one changes with the place; `slot` says which it is.
const MAP: &str = "map";
const SLOT: &str = "bridge";
const REFERENCES: [(&str, &str); 4] = [("goals", "Mission"), ("systems", "Planets"), ("journal", "Log"), ("ship", "Ship")];

/// What this copy's tables and code allow the pages to show.
#[derive(Clone, Copy)]
struct Has {
    orders: bool,
    guns: bool,
    shops: bool,
    perils: bool,
    colony: bool,
    prices: bool,
    ground: bool,
    sites: bool,
    ore: bool,
}

pub struct Pages {
    companion: Companion,
    known: Known,
    seen: Seen,
    /// The companion's looks when `seen` was made.
    looks: u32,
    options: Options,
    desk: Desk,
    /// The playthrough on show.
    key: Option<String>,
    style: StyleWatch,
    /// The look as it was read, and as the pages wear it.
    read: Option<Look>,
    worn: Option<Look>,
    ground: MapView,
    /// The page laid out last.
    shown: Cell<&'static str>,
    changed: bool,
    has: Has,
}

impl Pages {
    /// `ratio` is that of the screen (`Screen::ratio`).
    pub fn new(ratio: f32, rom: &[u8]) -> Pages {
        let Cartridge { a, stars, perils, port, prices, colony, .. } = Cartridge::read(rom);
        let ground = Ground::new(rom, a);
        let has = Has {
            orders: orders::is_known(rom, a),
            guns: port.is_some(),
            shops: port.is_some() && ChoiceReader::new(rom, a).known,
            perils: perils.is_some(),
            colony: colony.is_some(),
            prices: prices.is_some(),
            ground: ground.reads(),
            sites: ground.lists_sites(),
            // The addresses of the ore are known for revision 01 only.
            ore: ground.reads() && !a.first,
        };
        // The game's look from its cartridge, so that already the first words wear it.
        let read = look::from_rom(rom);
        let mut style = StyleWatch::default();
        if let Some(look) = &read {
            style.start_with(look.clone());
        }
        Pages {
            companion: Companion::default(),
            known: Known { art: Art::read(rom, &stars), stars, perils },
            seen: Seen::default(),
            looks: 0,
            options: options(&Kept::default()),
            desk: Desk::default(),
            key: None,
            style,
            worn: read.as_ref().map(look::worn),
            read,
            ground: MapView::new(ratio),
            shown: Cell::new(""),
            changed: true,
            has,
        }
    }

    pub fn companion(&mut self) -> &mut Companion {
        &mut self.companion
    }

    fn act(&mut self, asked: Value) {
        let now = self.companion.now().map_or(0, |o| o.now);
        self.companion.act(&asked, now);
        self.see(None);
    }

    fn see(&mut self, ram: Option<&[u8]>) {
        let Some(o) = self.companion.now() else { return };
        let seen = Seen::of(o, &self.seen, ram);
        self.changed |= seen != self.seen;
        self.seen = seen;
    }

    /// What changes at a new playthrough, or at a new place in the game.
    fn follow_scene(&mut self, kept: &Kept) {
        let key = self.seen.log.as_ref().map(|l| l.key.clone());
        if key != self.key {
            self.desk.forget();
            // The card comes up by itself once after a break, unless it was closed already.
            let recap = self.companion.now().filter(|_| key.is_some()).and_then(Open::recap);
            let seen = recap.as_ref().map(|r| recap_name(key.as_deref().unwrap_or(""), r.end));
            if self.options.recap && recap.as_ref().is_some_and(|r| r.away_ms >= AFTER) && kept.get(RECAP_SEEN) != seen.as_deref() {
                self.desk.open_recap(recap);
            }
            (self.key, self.changed) = (key, true);
        }
        let l = self.seen.state.as_ref().map(|t| &t.now);
        let scene = format!(
            "{:?}|{:?}|{}|{}|{}|{}",
            l.map(|s| s.location.class),
            l.map(|s| s.location.in_orbit),
            l.and_then(|s| s.location.screen).filter(|s| s.starts_with("starport")).unwrap_or(""),
            l.is_some_and(|s| s.combat.is_some()),
            self.seen.choice.as_ref().map_or("", |c| &c.id),
            self.seen.jumps,
        );
        let pilot = &self.seen.pilot;
        let ended = if matches!(pilot.state, Progress::Done | Progress::Stopped) { pilot.text.clone() } else { String::new() };
        self.desk.note_scene(scene, &ended);
    }

    fn sight<'a>(&'a self, room: Room<'a>) -> Sight<'a> {
        Sight { known: &self.known, seen: &self.seen, desk: &self.desk, options: self.options, land: self.companion.land(), room }
    }

    fn lead_place(&self, id: &str) -> Option<Point> {
        self.seen.log.as_ref()?.lead(id)?.system
    }

    /// Opens a page, where it may be the one that suits the place already.
    fn go(&self, page: &'static str) -> Option<&'static str> {
        Some(if self.slot() == page { SLOT } else { page })
    }

    /// Which page suits the place: the starport's doors, Mission, the ship, a fight or the Bridge.
    fn slot(&self) -> &'static str {
        let Some(t) = &self.seen.state else { return "bridge" };
        let l = &t.now.location;
        match l.class {
            _ if t.now.combat.is_some() => "fight",
            Class::Starport if self.seen.pilot.in_corridor || l.screen == Some("starport.corridor") => "doors",
            Class::Starport if l.screen == Some("starport.operations") => "goals",
            Class::Starport | Class::Surface => "ship",
            Class::System if l.in_orbit => "orbit",
            Class::System => "flight",
            _ => "bridge",
        }
    }
}

fn recap_name(key: &str, end: f64) -> String {
    format!("{key}@{end}")
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = draw::style::STYLE;

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        let number = self.companion.frame();
        self.companion.look_at_planes(&c.vdp.vram[..], number);
        let font = self.seen.state.as_ref().map_or(0, |t| t.now.font_base & 0x7ff);
        if font > 0 && font < 0x600 {
            self.style.after_frame(&look::facts(font), c);
        }
        if self.style.look() != self.read.as_ref() {
            self.read = self.style.look().cloned();
            self.worn = self.read.as_ref().map(look::worn);
            self.changed = true;
        }
        let options = options(kept);
        self.changed |= std::mem::replace(&mut self.options, options) != options;
        let looks = self.companion.now().map_or(0, |o| o.looks);
        let is_told = self.companion.now().is_some_and(|o| o.pilot.text != self.seen.pilot.text || o.pilot.state != self.seen.pilot.state);
        if self.desk.recap_left.replace(false) {
            self.close_recap(kept);
        }
        if looks != self.looks || is_told {
            self.looks = looks;
            self.see(Some(c.ram));
            self.follow_scene(kept);
        }
    }

    fn look(&self) -> Option<&Look> {
        self.worn.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let has = self.has;
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            "walk" | "fly" if !has.orders => Now::Absent,
            "gun" | "fight-fuel" if !has.guns => Now::Absent,
            "compare" | "save-goal" if !has.shops => Now::Absent,
            "crush" | "where-ore" if !has.perils => Now::Absent,
            "colony" if !has.colony => Now::Absent,
            "digging" if !has.prices => Now::Absent,
            "way-back" | "whole-planet" if !has.ground => Now::Absent,
            "visits" if !has.sites => Now::Absent,
            "ore-shown" if !has.ore => Now::Absent,
            "fuel-warning" => chosen(self.options.warns),
            "walk" => Now::Chosen(if self.options.walks_fast { "Fast" } else { "Normal" }.into()),
            "save-goal" => Now::Chosen(self.seen.goal.as_ref().map_or("None".into(), |g| g.name.clone())),
            "home" => self.seen.log.as_ref().map_or(Now::Unknown, |l| Now::Chosen(l.route.home.key())),
            "where-ore" => chosen(self.desk.ore),
            "ore-shown" => Now::Chosen(match self.desk.ore_off.len() {
                0 => "All".into(),
                n => format!("{n} hidden"),
            }),
            "whole-planet" => chosen(self.desk.whole),
            "done-leads" => chosen(self.desk.done_leads),
            "with-places" => chosen(self.desk.with_places),
            "recap" => chosen(self.options.recap),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let label = self.seen.state.as_ref().map(|_| match self.chart() {
            Chart::Galaxy => "Galaxy map",
            Chart::System => "Star system",
            Chart::Planet => "Planet",
            Chart::Surface => "Surface map",
        });
        let slot = match self.slot() {
            "doors" => "Doors",
            "goals" => "Mission",
            "ship" => "Ship",
            "fight" => "Fight",
            _ => "Bridge",
        };
        let all = [Entry::new(MAP, "Map").label(label.map(String::from)), Entry::new(SLOT, slot)];
        let rest = REFERENCES.iter().map(|&(id, title)| Entry::new(id, title).kind(Kind::Reference));
        all.into_iter().chain(rest).collect()
    }

    fn wanted(&self) -> Option<Wanted> {
        let class = self.seen.state.as_ref().map(|t| t.now.location.class);
        let is_flying = matches!(class, None | Some(Class::Title | Class::Unknown | Class::System | Class::Hyperspace | Class::Surface));
        let scene = self.slot();
        Some(Wanted { page: if is_flying && scene != "fight" { MAP } else { SLOT }, scene })
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        draw::pictures::make(self, shelf);
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let id = if id == SLOT { self.slot() } else { id };
        let known = [MAP, "goals", "systems", "journal", "ship", "fight"].into_iter().find(|page| *page == id).unwrap_or("bridge");
        self.shown.set(known);
        draw::page(p, self.sight(room), known, &self.ground, self.desk.recap_over(known));
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.desk.answer("");
        self.changed = true;
        let picked = self.desk.picked.clone();
        let to = |p: Point, kind: &str| json!({ "kind": kind, "x": p.x, "y": p.y });
        let desk = &mut self.desk;
        match ask {
            Ask::Why(why) => desk.answer(format!("Not now: {why}.")),
            Ask::Do(asked) => self.act(asked),
            Ask::Stop => self.act(json!({ "kind": "stop" })),
            Ask::Galaxy | Ask::System | Ask::Surface => {}
            Ask::Chart(chart) => desk.chart = Some(chart),
            Ask::ToShip | Ask::Unpick => {
                desk.camera.set(Camera { follows: true, ..desk.camera.get() });
                desk.picked = None;
            }
            Ask::Star(at) => {
                let lead = self.seen.log.as_ref().and_then(|l| l.leads.iter().find(|l| l.is_open() && l.system == Some(at))).map(|l| l.id.clone());
                self.desk.pick(at, lead);
            }
            Ask::Fly => {
                if let Some(p) = picked {
                    let star = self.known.stars.iter().any(|s| s.place() == p.at);
                    self.act(json!({ "kind": "fly", "x": p.at.x, "y": p.at.y, "star": star }));
                }
            }
            Ask::AddStop => {
                if let Some(p) = picked {
                    self.act(to(p.at, "routeAdd"));
                    self.desk.answer("Added to the route in Mission.");
                }
            }
            Ask::SetHome => {
                if let Some(p) = picked {
                    self.act(to(p.at, "home"));
                    self.desk.answer(format!("Home is now {}.", p.at.key()));
                }
            }
            Ask::Planet(index) => desk.planet = if desk.planet == Some(index) { None } else { Some(index) },
            Ask::Lead(id) => {
                (desk.mission, desk.lead) = (MissionPage::Leads, Some(id));
                return self.go("goals");
            }
            Ask::LeadMap(id) => match self.lead_place(&id) {
                Some(at) => {
                    self.close_recap(kept);
                    self.desk.pick(at, Some(id));
                    return Some(MAP);
                }
                None => self.desk.answer("That lead names no star."),
            },
            Ask::LeadRoute(id) => {
                if let Some(at) = self.lead_place(&id) {
                    self.act(to(at, "routeAdd"));
                    self.desk.answer(format!("{} added to the route.", at.key()));
                }
            }
            Ask::LeadMark(id, state) => {
                if state != "new" {
                    desk.lead = None;
                }
                self.act(json!({ "kind": "leadMark", "lead": id, "state": state }));
            }
            Ask::LeadBack => desk.lead = None,
            Ask::DoneLeads => desk.done_leads = !desk.done_leads,
            Ask::Ore(element) => {
                if !desk.ore_off.remove(&element) {
                    desk.ore_off.insert(element);
                }
            }
            Ask::Whole => {
                desk.whole = !desk.whole;
                self.ground.zoom_to(self.desk.whole);
            }
            Ask::Orders => desk.orders = !desk.orders,
            Ask::Walks => kept.set(WALKS, if self.options.walks_fast { "normal" } else { "fast" }),
            Ask::Ship(page) => desk.ship = Some(page),
            Ask::Look(key, at) => desk.look = Some((key, at)),
            Ask::Mission(page) => (desk.mission, desk.lead, desk.hint) = (page, None, None),
            Ask::Goal(id) => {
                (desk.mission, desk.goal, desk.hint) = (MissionPage::Next, Some(id), None);
                if self.close_recap(kept) {
                    return self.go("goals");
                }
            }
            Ask::Said(id) => desk.said = if desk.said.as_ref() == Some(&id) { None } else { Some(id) },
            Ask::AskHint(id) => desk.hint = Some(id),
            Ask::NoHint => desk.hint = None,
            Ask::Hint(id, n) => {
                desk.hint = None;
                self.act(json!({ "kind": "goalHint", "id": id, "n": n }));
            }
            Ask::Done(id) => {
                desk.goal = None;
                self.act(json!({ "kind": "goalMark", "id": id, "done": true }));
                self.desk.answer("Marked done.");
            }
            Ask::Warns => kept.turn(WARNS, !self.options.warns),
            Ask::LastTime => {
                let recap = self.companion.now().and_then(Open::recap);
                self.desk.open_recap(recap);
            }
            Ask::CloseRecap => drop(self.close_recap(kept)),
            Ask::Recaps => kept.turn(RECAPS, !self.options.recap),
            Ask::PlanetsPage(ore) => (desk.ore, desk.system) = (ore, None),
            Ask::OpenSystem(key) => desk.system = Some(key),
            Ask::CloseSystem => desk.system = None,
            Ask::Place(at) => {
                desk.pick(at, None);
                return Some(MAP);
            }
            Ask::WithPlaces(on) => (desk.with_places, desk.older) = (on, 0),
            Ask::Messages(from) => desk.older = from,
        }
        self.options = options(kept);
        None
    }

    fn tapped(&mut self, ask: Ask, tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Galaxy => {
                self.desk.answer("");
                match draw::galaxy::tapped(&self.known, &self.seen, &self.desk, tap.at) {
                    Some((at, lead)) => {
                        self.desk.pick(at, lead);
                        self.desk.show.set(false);
                        self.desk.camera.set(Camera { follows: false, ..self.desk.camera.get() });
                    }
                    None => self.desk.picked = None,
                }
                self.changed = true;
                None
            }
            Ask::System => {
                self.desk.planet = draw::system::tapped(&self.seen, self.desk.drawn.get(), tap.at);
                self.changed = true;
                None
            }
            _ => self.ask(ask, kept),
        }
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn moved(&mut self, ask: Ask, gesture: Gesture, now: f64) {
        match ask {
            Ask::Galaxy => draw::galaxy::moved(&self.desk, gesture),
            Ask::Surface => self.ground.moved(gesture, now),
            _ => return,
        }
        self.changed = true;
    }

    fn moving(&self, now: f64) -> bool {
        let is_surface = self.shown.get() == MAP && self.chart() == Chart::Surface;
        is_surface && self.ground.moving(now) || self.desk.ends(now)
    }
}

impl Pages {
    /// The player has seen the card: it does not come up by itself for that session again. True when it was open.
    fn close_recap(&mut self, kept: &mut Kept) -> bool {
        let Some(recap) = self.desk.recap.take() else { return false };
        if let Some((key, recap)) = self.key.as_ref().zip(recap) {
            kept.set(RECAP_SEEN, &recap_name(key, recap.end));
        }
        true
    }

    fn chart(&self) -> Chart {
        let all = charts(&self.seen);
        self.desk.chart.filter(|c| all.contains(c)).unwrap_or(all[0])
    }
}

impl shared::pages::Follows for Pages {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(&mut self.companion)
    }
}
