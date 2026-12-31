// SPDX-License-Identifier: GPL-3.0-only
//! What the pages read: the game at its last look, the playthrough's log, and in plain words what follows from both.

use crate::art::{self, Art, Globe};
use crate::choosing::Choice;
use crate::colony::Colony;
use crate::event::{Body, LeadState, Planet};
use crate::goal::{Goal, KnownOre};
use crate::leads::Lead;
use crate::log::{Log, Message};
use crate::numbers::{mu, round};
use crate::objectives::ObjectiveView;
use crate::pages::desk::Desk;
use crate::perils::Perils;
use crate::pilot;
use crate::planner::{self, FuelRule, Reach, Route, Verdict};
use crate::point::Point;
use crate::session::Open;
use crate::stars::Star;
use crate::state::{Class, Object, State, FUEL};
use crate::surface::Surface;
use crate::tracker::Tracked;
use crate::trade::NAMES;
use crate::travel::{number, Been, KnownPlanet, System, MATCH};
use mdpages::ui::{Colour, Land};
use mdpages::Room;
use shared::sentence::{sentence_case, title_case};
use std::rc::Rc;
use std::sync::Arc;

/// The colours that mean something, the same on every page.
pub mod ink {
    use mdpages::ui::Colour;

    pub const PLACE: Colour = [0x7f, 0xdc, 0xff, 255];
    pub const LEAD: Colour = [0xff, 0xc8, 0x57, 255];
    pub const OK: Colour = [0x6f, 0xe0, 0x8a, 255];
    pub const BAD: Colour = [0xff, 0x8b, 0x82, 255];
    pub const DIM: Colour = [0x9a, 0xa6, 0xbd, 255];
    pub const WHITE: Colour = [255; 4];
    pub const ORBITED: Colour = [0xd9, 0xc2, 0xff, 255];
    /// The four elements of a planet, by their place in its record: on its map and beside their names.
    pub const ORE: [Colour; 4] = [[0x2d, 0xd4, 0xbf, 255], [0xf4, 0x72, 0xb6, 255], [0xfb, 0x92, 0x3c, 255], [0xcb, 0xd5, 0xe1, 255]];
}

/// Proper nouns that the game's capitals keep in sentence case, beside the ship's, the captain's and the crew's names.
const NAMES_KNOWN: [&str; 21] = [
    "Interstel", "Starport", "Arth", "Earth", "Mars", "Spemin", "Thrynn", "Elowan", "Velox", "Veloxi", "Mechan", "Mechans", "Gazurtoid",
    "Gazurtoids", "Uhlek", "Mysterion", "Ancients", "Nomad", "Endurium", "Human", "Android",
];

/// The log of the playthrough on show.
#[derive(Debug)]
pub struct Logged {
    pub key: String,
    pub serial: u32,
    pub captain: String,
    pub leads: Vec<Lead>,
    pub route: Route,
    pub travel: Vec<System>,
    pub objectives: Vec<ObjectiveView>,
    /// Oldest first.
    pub messages: Vec<Rc<Message>>,
    /// Which of them name a place.
    pub with_places: Vec<usize>,
    /// The systems entered, in the order of the first time.
    pub visits: Vec<Point>,
    pub last_place: Option<Point>,
    pub last_fuel: Option<f64>,
}

/// Every event raises the number, so there is no need to go through a long log to compare two.
impl PartialEq for Logged {
    fn eq(&self, other: &Logged) -> bool {
        self.serial == other.serial && self.key == other.key
    }
}

/// Which message has this line.
fn holding(messages: &[Rc<Message>], seq: i32) -> Option<usize> {
    let at = messages.partition_point(|m| m.last < seq);
    messages.get(at).filter(|m| m.first <= seq).map(|_| at)
}

impl Logged {
    pub fn of(log: &mut Log, stars: &[Star]) -> Logged {
        let leads = log.leads().to_vec();
        let named = leads.iter().filter(|l| l.system.is_some()).filter_map(|l| holding(&log.messages, l.seq));
        let mut with_places: Vec<usize> = named.collect();
        with_places.sort_unstable();
        with_places.dedup();
        let mut visits = Vec::new();
        for e in &log.events {
            if let Body::EnteredSystem { system } = &e.body {
                visits.extend(system.0.filter(|p| !visits.contains(p)));
            }
        }
        Logged {
            key: log.meta.key.clone(),
            serial: log.serial,
            captain: log.meta.label.clone(),
            leads,
            route: log.route().clone(),
            travel: log.travel(stars).to_vec(),
            objectives: log.objectives(),
            messages: log.messages.clone(),
            with_places,
            visits,
            last_place: log.events.iter().rev().find_map(|e| e.at.galaxy),
            last_fuel: log.events.iter().rev().find_map(|e| e.at.fuel),
        }
    }

    /// The message with this line.
    pub fn message(&self, seq: i32) -> Option<&Message> {
        Some(&self.messages[holding(&self.messages, seq)?])
    }

    pub fn lead(&self, id: &str) -> Option<&Lead> {
        self.leads.iter().find(|l| l.id == id)
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Seen {
    pub state: Option<Tracked>,
    pub choice: Option<Choice>,
    pub colony: Option<Colony>,
    pub goal: Option<Goal>,
    pub pilot: pilot::View,
    pub surface: Option<Surface>,
    pub jumps: i32,
    pub log: Option<Rc<Logged>>,
}

impl Seen {
    /// `before` is what was seen last: a log that has not changed since is taken from there.
    pub fn of(o: &mut Open, before: &Seen, ram: Option<&[u8]>) -> Seen {
        let now = o.log().map(|log| (log.meta.key.clone(), log.serial));
        let same = |l: &&Rc<Logged>| now.as_ref().is_some_and(|(key, serial)| l.key == *key && l.serial == *serial);
        let log = before.log.as_ref().filter(same).cloned().or_else(|| {
            let stars = o.cartridge.stars.clone();
            Some(Rc::new(Logged::of(o.log()?, &stars)))
        });
        let view = ram.map_or_else(|| before.pilot.clone(), |ram| o.pilot.view(ram, o.cartridge.a));
        Seen {
            goal: o.goal(),
            state: o.state.clone(),
            choice: o.choice.clone(),
            colony: o.colony.clone(),
            pilot: pilot::View { state: o.pilot.state, text: o.pilot.text.clone(), ..view },
            surface: o.ground.surface.clone(),
            jumps: o.jumps,
            log,
        }
    }
}

/// What does not change while the program runs.
#[derive(Default)]
pub struct Known {
    pub stars: Vec<Star>,
    pub perils: Option<Perils>,
    pub art: Option<Art>,
}

/// What the player chose for all pages.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Options {
    /// The game's lines in sentence case.
    pub easy: bool,
    pub ore_map: bool,
    pub size: Size,
    pub warns: bool,
    pub walks_fast: bool,
    pub hints: bool,
    pub recap: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, PartialOrd)]
pub enum Size {
    Compact,
    Medium,
    Large,
}

/// The kind of moment the game is in.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Moment {
    None,
    Starport,
    Flight,
    Orbit,
    Space,
    Meeting,
    Surface,
}

/// Everything a page is laid out from.
#[derive(Clone, Copy)]
pub struct Sight<'a> {
    pub known: &'a Known,
    pub seen: &'a Seen,
    pub desk: &'a Desk,
    pub options: Options,
    /// The ground of the planet the player is on.
    pub land: Option<&'a Arc<Land>>,
    pub room: Room<'a>,
}

/// A planet of a system the player has been in.
#[derive(Clone, Debug)]
pub struct PlanetFacts<'a> {
    /// Its record in the game's table, when known.
    pub index: Option<i32>,
    pub number: Option<i32>,
    pub name: String,
    pub globe: Option<Globe>,
    pub is_station: bool,
    pub been: Been,
    pub log: Option<&'a KnownPlanet>,
    pub x: i32,
    pub y: i32,
}

/// An element, and what the Trade Depot pays for a cubic metre.
#[derive(Clone, Copy, Debug)]
pub struct Element {
    pub index: usize,
    pub name: &'static str,
    pub price: Option<i32>,
}

pub struct OrePlanet<'a> {
    pub system: &'a System,
    pub planet: PlanetFacts<'a>,
    /// The dearest first.
    pub elements: Vec<Element>,
    pub minerals: Option<i32>,
    pub away: Option<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Way {
    Return,
    OneWay,
    Out,
}

pub struct TripFacts {
    pub distance: f64,
    pub way: Way,
    pub fuel: f64,
    /// Fuel left once home again; below 0 it is short by that much.
    pub left: f64,
}

impl TripFacts {
    pub fn text(&self) -> &'static str {
        match self.way {
            Way::Return => "Enough to get home",
            Way::OneWay => "Not enough to get home",
            Way::Out => "Too far for the fuel",
        }
    }
}

pub struct NearStar {
    pub star: Star,
    pub trip: TripFacts,
    pub has_lead: bool,
}

/// The way back to the ship on a planet.
pub struct WayBack {
    /// Squares of the map to the ship, and its direction in degrees, 90 east.
    pub squares: f64,
    pub bearing: f64,
    /// Per cent of a tank it takes.
    pub needs: f64,
    pub left: f64,
    pub is: Hurry,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Hurry {
    No,
    Soon,
    Now,
}

/// Per cent of a tank to cross one square of the game's map, on average over mixed ground.
pub const VEHICLE_BURN: f64 = 5.2;
/// Degrees of the game's own readout to a square of its surface map.
pub const SQUARE_DEGREES: f64 = 360.0 / 128.0;

pub fn many(n: usize, one: &str) -> String {
    format!("{n} {one}{}", if n == 1 { "" } else { "s" })
}

/// Where a lead points, as the game writes places.
pub fn lead_name(l: &Lead) -> String {
    let parts = [l.system.map(Point::key), l.planet.map(|n| format!("planet {n}")), l.site.as_ref().map(|s| s.text.clone())];
    let all: Vec<String> = parts.into_iter().flatten().filter(|p| !p.is_empty()).collect();
    if all.is_empty() { l.text.clone() } else { all.join(" ") }
}

pub fn star_colour(class: i32) -> Colour {
    match class {
        10 => [0xff, 0x6b, 0x5a, 255],
        11 => [0xff, 0x9f, 0x4a, 255],
        12 => [0xff, 0xd8, 0x66, 255],
        13 => [0xf4, 0xf4, 0xe8, 255],
        14 => [0x9f, 0xd0, 0xff, 255],
        15 => [0x6a, 0xa5, 0xff, 255],
        _ => [0xcc, 0xcc, 0xcc, 255],
    }
}

/// How a planet is named by what the player did there, and its style.
pub fn been_word(been: Been) -> (&'static str, &'static str) {
    match been {
        Been::Landed => ("Landed", "ok"),
        Been::Scanned => ("Scanned", "place"),
        Been::Orbited => ("Orbited", "orbited"),
        Been::Unvisited => ("Not visited", "dim"),
    }
}

pub fn been_colour(been: Been) -> Colour {
    match been {
        Been::Landed => ink::OK,
        Been::Scanned => ink::PLACE,
        Been::Orbited => ink::ORBITED,
        Been::Unvisited => ink::DIM,
    }
}

/// The planet the ship is at. In orbit there is none until it is known which: the last one is never shown for the next.
pub fn planet_now(t: &Tracked) -> Option<&Planet> {
    let unknown = t.now.location.in_orbit && t.now.location.class != Class::Surface;
    t.planet.as_ref().or(t.last_planet.as_ref().filter(|_| !unknown))
}

/// The readouts of a planet with this name.
pub fn readout<'a>(p: &'a KnownPlanet, name: &str) -> Option<&'a Vec<String>> {
    p.readouts.iter().find(|r| r.0 == name).map(|r| &r.1)
}

/// The elements that the Scan has named, as numbers in the hold's order. The game keeps one more to itself.
pub fn named_ore(p: Option<&KnownPlanet>) -> Vec<i32> {
    let mut out: Vec<i32> = Vec::new();
    let Some((p, (_, elements))) = p.and_then(|p| Some((p, p.minerals.as_ref()?))) else { return out };
    let named = readout(p, "LITHOSPHERE").map_or(&[][..], |v| v);
    for &e in elements {
        let name = NAMES.get(e as usize).copied().unwrap_or("").to_uppercase();
        if !out.contains(&e) && named.contains(&name) {
            out.push(e);
        }
    }
    out
}

impl<'a> Sight<'a> {
    pub fn tracked(&self) -> Option<&'a Tracked> {
        self.seen.state.as_ref()
    }

    pub fn state(&self) -> Option<&'a State> {
        self.tracked().map(|t| &t.now)
    }

    pub fn log(&self) -> Option<&'a Logged> {
        self.seen.log.as_deref()
    }

    pub fn leads(&self) -> &'a [Lead] {
        self.log().map_or(&[], |l| &l.leads)
    }

    pub fn open_leads(&self) -> impl Iterator<Item = &'a Lead> {
        self.leads().iter().filter(|l| l.state == LeadState::New)
    }

    pub fn travel(&self) -> &'a [System] {
        self.log().map_or(&[], |l| &l.travel)
    }

    pub fn route(&self) -> Option<&'a Route> {
        self.log().map(|l| &l.route)
    }

    pub fn moment(&self) -> Moment {
        self.state().map_or(Moment::None, moment)
    }

    /// Where the galaxy map shows the ship, else where it was last.
    pub fn ship_now(&self) -> Option<Point> {
        self.tracked().and_then(|t| t.now.location.galaxy.or(t.last_galaxy))
    }

    pub fn ship(&self) -> Option<Point> {
        self.ship_now().or(self.log()?.last_place)
    }

    pub fn fuel(&self) -> Option<f64> {
        self.state().and_then(|s| s.ship.as_ref()).map(|s| s.fuel).or(self.log()?.last_fuel)
    }

    pub fn rule(&self) -> FuelRule {
        let class = self.state().and_then(|s| s.ship.as_ref()).map(|s| s.engine_class);
        FuelRule::new(class, self.route().and_then(|r| r.learned))
    }

    /// The ship's place, its fuel, home, and what a map unit takes.
    pub fn planned(&self) -> Option<(Point, f64, Point, FuelRule)> {
        Some((self.ship()?, self.fuel()?, self.route()?.home, self.rule()))
    }

    pub fn reach(&self) -> Option<(Point, f64, Option<Reach>, Point)> {
        let (ship, fuel, home, rule) = self.planned()?;
        Some((ship, planner::reach_one_way(fuel, &rule), planner::reach_with_return(ship, fuel, home, &rule), home))
    }

    pub fn trip(&self, to: Point) -> Option<TripFacts> {
        let (ship, fuel, home, rule) = self.planned()?;
        let trip = planner::trip(ship, fuel, to, home, &rule);
        let left = fuel - trip.fuel_there - trip.fuel_back;
        let way = match trip.verdict {
            Verdict::Return { .. } => Way::Return,
            Verdict::OneWay { .. } => Way::OneWay,
            Verdict::Out { .. } => Way::Out,
        };
        Some(TripFacts { distance: trip.distance, way, fuel: trip.fuel_there, left })
    }

    /// Whether the fuel no longer covers the way home, in hyperspace.
    pub fn is_stranded(&self) -> bool {
        let Some((ship, _, home, rule)) = self.planned().filter(|_| self.options.warns) else { return false };
        let Some(s) = self.state().filter(|s| s.location.class == Class::Hyperspace) else { return false };
        s.ship.as_ref().is_some_and(|x| planner::home_out_of_reach(ship, x.fuel, home, &rule))
    }

    /// Whether winning this fight takes the fuel that would still fly the ship home.
    pub fn strands(&self, takes: i32) -> bool {
        self.planned().is_some_and(|(ship, fuel, home, rule)| {
            let needed = rule.fuel_for(ship.far(home));
            takes > 0 && needed > 0.0 && fuel >= needed && fuel - takes as f64 / 10.0 < needed
        })
    }

    /// The game's words as the player wants them.
    pub fn say(&self, text: &str) -> String {
        if !self.options.easy {
            return text.to_string();
        }
        let mut names: Vec<&str> = NAMES_KNOWN.to_vec();
        if let Some(s) = self.state() {
            names.extend(s.ship.iter().flat_map(|x| [&x.name[..], &x.captain[..]]));
            names.extend(s.crew.iter().map(|c| &c.name[..]));
        }
        names.extend(self.log().map(|l| &l.captain[..]));
        names.retain(|n| !n.is_empty());
        sentence_case(text, &names)
    }

    /// A name the game showed.
    pub fn name(&self, name: &str) -> String {
        let is_plain = self.options.easy && !name.chars().any(|c| c.is_ascii_lowercase());
        if is_plain { title_case(name) } else { name.to_string() }
    }

    pub fn globe(&self, system: Point, index: Option<i32>) -> Option<Globe> {
        let planets = self.known.art.as_ref()?.systems.get(&system)?;
        planets.get(usize::try_from(index? - 1).ok()?).copied()
    }

    pub fn star(&self, at: Point) -> Option<&'a Star> {
        self.known.stars.iter().find(|s| s.place() == at)
    }

    pub fn system(&self, at: Point) -> Option<&'a System> {
        self.travel().iter().find(|s| s.place() == at)
    }

    /// The planets of a system the player has been in, outward from the star: from the game now, else from the log.
    pub fn planets(&self, system: Point) -> Vec<PlanetFacts<'a>> {
        let known = self.system(system).map_or(&[][..], |s| &s.planets);
        let facts = |index: Option<i32>, number: Option<i32>, x: i32, y: i32, log: Option<&'a KnownPlanet>| {
            let globe = self.globe(system, index);
            let is_station = globe.is_some_and(|g| g.0 == art::STARPORT);
            let name = match number {
                _ if is_station => "Starport".into(),
                Some(n) => format!("Planet {n}"),
                None => "Planet".into(),
            };
            PlanetFacts { index, number, name, globe, is_station, been: log.map_or(Been::Unvisited, |p| p.state), log, x, y }
        };
        let here = self.state().map(|s| &s.location).filter(|l| l.galaxy == Some(system));
        let objects: &[Object] = here.map_or(&[], |l| &l.system_objects);
        if objects.is_empty() {
            return known.iter().map(|p| facts(p.index, p.number, p.x, p.y, Some(p))).collect();
        }
        let is_it = |p: &KnownPlanet, o: &Object| p.index.map_or_else(|| ((p.x - o.x) as f64).hypot((p.y - o.y) as f64) < MATCH, |i| i == o.index);
        number(objects).into_iter().map(|(n, o)| facts(Some(o.index), Some(n), o.x, o.y, known.iter().find(|p| is_it(p, &o)))).collect()
    }

    /// The planet the ship is at, or was last.
    pub fn planet_here(&self) -> Option<PlanetFacts<'a>> {
        let t = self.tracked()?;
        let at = planet_now(t)?;
        let is_it = |p: &PlanetFacts| match at.index.filter(|&i| i != 0) {
            Some(index) => p.index == Some(index),
            None => ((p.x - at.x) as f64).hypot((p.y - at.y) as f64) < MATCH,
        };
        self.planets(t.now.location.galaxy?).into_iter().find(is_it)
    }

    pub fn place_text(&self) -> String {
        let m = self.moment();
        let Some(t) = self.tracked().filter(|_| m != Moment::None) else {
            let last = self.log().and_then(|l| l.last_place);
            return last.map_or("Starflight".into(), |p| format!("Last seen at {}", p.key()));
        };
        let at = t.now.location.galaxy.or(t.last_galaxy);
        let with = |word: &str, alone: &str| at.map_or(alone.to_string(), |p| format!("{word} {}", p.key()));
        let planet = || {
            planet_now(t).filter(|_| at.is_some())?;
            Some(self.planet_here().map_or("Planet".to_string(), |p| p.name))
        };
        match m {
            Moment::Starport => match t.now.location.screen.unwrap_or("") {
                "starport.operations" => "Operations",
                "starport.personnel" => "Personnel",
                "starport.shipConstruction" => "Ship configuration",
                "starport.tradeDepot" => "Trade depot",
                "starport.dockingBay" => "Docking bay",
                _ => "Starport",
            }
            .into(),
            Moment::Meeting => "Encounter".into(),
            Moment::Space => with("Hyperspace", "Hyperspace"),
            Moment::Orbit => planet().map_or_else(|| with("System", "In flight"), |name| format!("In orbit: {name}")),
            Moment::Surface => planet().map_or("On a planet".into(), |name| format!("On {}", name.to_lowercase())),
            _ => with("System", "In flight"),
        }
    }

    /// How rich a scanned planet is now in life and in minerals, by the game's own numbers of 0 to 127.
    pub fn richness(&self, p: Option<&KnownPlanet>) -> [Option<i32>; 2] {
        let Some((place, _)) = p.and_then(|p| p.minerals.as_ref()) else { return [None; 2] };
        let Some((s, m)) = self.state().and_then(|s| Some((s, s.minerals.as_ref()?))) else { return [None; 2] };
        [m.bio.get(*place as usize).copied(), m.now(*place, s.location.class == Class::Surface)]
    }

    pub fn element(&self, e: i32) -> Element {
        let index = e as usize;
        let trade = self.state().and_then(|s| s.trade.as_ref());
        Element { index, name: NAMES.get(index).copied().unwrap_or("?"), price: trade.and_then(|t| t.prices.get(index).copied().flatten()) }
    }

    /// Whether landing there crushes the ship: none until the game's Analysis has told its gravity.
    pub fn crushes(&self, p: Option<&KnownPlanet>) -> Option<bool> {
        let p = p?;
        let (place, _) = p.minerals.as_ref()?;
        readout(p, "GRAVITY")?;
        Some(self.known.perils.as_ref()?.crush.contains(place))
    }

    /// Whether it is known to be no danger to the ship, on the ground or in orbit.
    pub fn can_land(&self, p: Option<&KnownPlanet>) -> bool {
        let place = p.and_then(|p| p.minerals.as_ref()).map(|m| m.0);
        self.crushes(p) == Some(false) && self.known.perils.as_ref().is_some_and(|x| Some(x.melts) != place)
    }

    /// How many planets with ore the list leaves out: not analysed yet, and deadly.
    pub fn ore_left_out(&self) -> [usize; 2] {
        let all: Vec<PlanetFacts> =
            self.travel().iter().flat_map(|s| self.planets(s.place())).filter(|p| !named_ore(p.log).is_empty()).collect();
        let unread = all.iter().filter(|p| self.crushes(p.log).is_none()).count();
        let landable = all.iter().filter(|p| self.can_land(p.log)).count();
        [unread, all.len() - unread - landable]
    }

    /// Every planet with named ore where the ship can land, by what its best element sells for, then by how much is left.
    pub fn ore_planets(&self) -> Vec<OrePlanet<'a>> {
        let ship = self.ship();
        let mut out = Vec::new();
        for system in self.travel() {
            for planet in self.planets(system.place()) {
                let named = named_ore(planet.log);
                if named.is_empty() || !self.can_land(planet.log) {
                    continue;
                }
                let mut elements: Vec<Element> = named.iter().map(|&e| self.element(e)).collect();
                elements.sort_by_key(|e| std::cmp::Reverse(e.price.unwrap_or(0)));
                let [_, minerals] = self.richness(planet.log);
                out.push(OrePlanet { system, planet, elements, minerals, away: ship.map(|s| s.far(system.place())) });
            }
        }
        out.sort_by_key(|o| std::cmp::Reverse((o.elements[0].price.unwrap_or(0), o.minerals.unwrap_or(0))));
        out
    }

    /// What the part saved for still takes, or "". Never the ship's fuel.
    pub fn goal_line(&self) -> String {
        let Some(goal) = self.seen.goal.as_ref().filter(|g| !g.done) else { return String::new() };
        let trade = self.state().and_then(|s| s.trade.as_ref());
        let worth = |e: usize, tenths: i32| self.element(e as i32).price.unwrap_or(0) * tenths / 10;
        let aboard = trade.map_or(0, |t| t.hold.iter().enumerate().filter(|h| h.0 != FUEL).map(|(e, &tenths)| worth(e, tenths)).sum());
        let mut known = Vec::new();
        for o in self.ore_planets().iter().filter(|o| o.minerals != Some(0)) {
            let place = format!("{} {}", o.system.place().key(), o.planet.name.to_lowercase());
            let sold = o.elements.iter().filter(|e| e.index != FUEL).filter_map(|e| Some((e.name, e.price.filter(|&p| p != 0)?)));
            known.extend(sold.map(|(name, price)| KnownOre { name, price, place: place.clone(), away: o.away }));
        }
        crate::goal::say(goal, aboard, &known)
    }

    /// Stars not visited yet that the fuel goes to in this way: those with a lead first, then the nearest.
    pub fn near_stars(&self, count: usize, way: Way) -> Vec<NearStar> {
        let Some(log) = self.log() else { return Vec::new() };
        let is_new = |s: &&Star| !log.visits.contains(&s.place()) && s.place() != log.route.home;
        let near = self.known.stars.iter().filter(is_new).filter_map(|star| {
            let trip = self.trip(star.place()).filter(|t| t.way == way)?;
            Some(NearStar { star: *star, trip, has_lead: self.open_leads().any(|l| l.system == Some(star.place())) })
        });
        let mut out: Vec<NearStar> = near.collect();
        out.sort_by(|a, b| b.has_lead.cmp(&a.has_lead).then(a.trip.distance.total_cmp(&b.trip.distance)));
        out.truncate(count);
        out
    }

    pub fn way_back(&self) -> Option<WayBack> {
        let ground = self.seen.surface.as_ref()?;
        let left = self.state()?.vehicle.as_ref()?.fuel;
        let (vehicle, _) = ground.vehicle;
        let (dx, dy) = ground.apart(vehicle, ground.ship);
        let squares = dx.hypot(dy) / 32.0;
        let needs = squares * ground.burn.unwrap_or(VEHICLE_BURN);
        let is = match () {
            _ if squares < 1.0 || left > needs * 1.6 + 5.0 => Hurry::No,
            _ if left > needs * 1.15 => Hurry::Soon,
            _ => Hurry::Now,
        };
        Some(WayBack { squares, bearing: bearing(dx, dy), needs, left, is })
    }
}

/// The direction of a way in degrees, 0 north and 90 east; `south` is down.
pub fn bearing(east: f64, south: f64) -> f64 {
    ((round(east.atan2(-south).to_degrees()) + 360) % 360) as f64
}

pub fn compass(degrees: f64) -> &'static str {
    const NAMES: [&str; 8] = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
    NAMES[round(degrees / 45.0) as usize & 7]
}

pub fn moment(s: &State) -> Moment {
    match s.location.class {
        Class::Surface => Moment::Surface,
        Class::Starport | Class::Hyperspace | Class::System if s.combat.is_some() => Moment::Meeting,
        Class::Starport => Moment::Starport,
        Class::Hyperspace => Moment::Space,
        Class::System if s.location.in_orbit => Moment::Orbit,
        Class::System => Moment::Flight,
        _ => Moment::None,
    }
}

/// A landing's cell of the planet's map, 128 by 64, in degrees.
pub fn cell_place(cell: Point) -> String {
    let east = round((cell.x as f64 + 0.5) / 128.0 * 360.0 - 180.0);
    let north = round(90.0 - (cell.y as f64 + 0.5) / 64.0 * 180.0);
    format!("{}{} {}{}", north.abs(), if north >= 0 { "N" } else { "S" }, east.abs(), if east < 0 { "W" } else { "E" })
}

/// A price in MU, or "?" while it is not known.
pub fn price(p: Option<i32>) -> String {
    p.map_or("?".into(), mu)
}
