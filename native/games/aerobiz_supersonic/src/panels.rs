// SPDX-License-Identifier: GPL-3.0-only
//! The airlines, their routes, the scenario's aircraft and the goal, read from work RAM; the names of the cities and of
//! the aircraft from the ROM. Money is in the game's units of $10,000.

use shared::{Bytes, View};

/// Quarters since January 1955.
const TURN: i32 = 0x0006;
/// The skill level, 0 for Glider: the goal is the first place in level + 4 regions, at most 7.
const LEVEL: i32 = 0x0004;
/// Four airline records of $24 bytes: +0 is 1 for a player, +1 the home city, then cash, sales, costs and passengers.
const AIRLINES: i32 = 0x0018;
const AIRLINE: i32 = 0x24;
/// Four names of 16 bytes, ending in a zero.
const NAMES: i32 = 0x00a8;
/// Each airline's 40 route slots of $14 bytes; a slot whose first city is $FF is empty.
const ROUTES: i32 = 0x9a20;
const ROUTE: i32 = 0x14;
const SLOTS_EACH: i32 = 40;
/// The turn the scenario ends on.
const TURN_LIMIT: i32 = 0xa6b2;
/// Each airline's place in each of the seven regions, a word each, 16 bytes an airline.
const RANKS: i32 = 0xbe00;
/// The scenario's 16 aircraft, 12 bytes each: maker and seats / 10, range in miles, price, first and last year built
/// (1900 +; 200 for no end), the fuel and maintenance ratings and a word.
const AIRCRAFT: i32 = 0xa6b8;
const AIRCRAFT_SIZE: i32 = 12;
/// The 53 aircraft models in the ROM: their names' pointers, and their figures in the same order and layout.
const NAME_POINTERS: i32 = 0x5ecfc;
const MODELS: i32 = 0x5edd0;
const MODEL_COUNT: i32 = 53;
/// 89 pointers to the cities' short names.
const CITY_NAMES: i32 = 0x5e7e4;
pub const CITIES: i32 = 89;
/// Landing slots, 8 bytes a city: for each airline those held and those its flights use.
const CITY_SLOTS: i32 = 0xba80;
/// Each city's spot on its region's map, x and y in pixels: the top left of its marker.
const CITY_POINTS: i32 = 0x5e9fa;
pub const REGIONS: [&str; 7] =
    ["Europe", "Africa", "Middle East", "Southeast Asia", "Oceania", "North America", "South America"];
/// Each region's cities, the large ones and the others.
const REGION_CITIES: [[(i32, i32); 2]; 7] = [
    [(0, 6), (32, 48)],
    [(7, 8), (49, 53)],
    [(9, 11), (54, 58)],
    [(12, 18), (59, 68)],
    [(19, 21), (69, 74)],
    [(22, 28), (75, 83)],
    [(29, 31), (84, 88)],
];
const MONTHS: [&str; 4] = ["JAN", "APR", "JUL", "OCT"];
/// How many quarters of cash change the Goal page keeps.
const STEPS_KEPT: usize = 8;

pub fn cities_of(region: usize) -> impl Iterator<Item = i32> {
    REGION_CITIES[region].into_iter().flat_map(|(first, last)| first..=last)
}

pub fn region_of(city: i32) -> usize {
    (0..REGIONS.len()).find(|&r| cities_of(r).any(|c| c == city)).unwrap_or(0)
}

#[derive(Clone, PartialEq)]
pub struct Route {
    pub from: i32,
    pub to: i32,
    pub planes: i32,
    pub model: Option<String>,
    pub(crate) seats_per_flight: i32,
    pub flights: i32,
    pub fare: i32,
    /// The last quarter's.
    pub sales: i32,
    /// The last quarter's seats filled, in percent.
    pub load: Option<i32>,
}
say::fields!(Route { from, to, planes, model, flights, fare, sales, load });

#[derive(Clone, PartialEq)]
pub struct Slots {
    pub city: i32,
    pub held: i32,
    pub used: i32,
}
say::fields!(Slots { city, held, used });

#[derive(Clone, PartialEq)]
pub struct Airline {
    pub name: String,
    pub human: bool,
    pub home: i32,
    pub cash: i32,
    pub sales: i32,
    pub costs: i32,
    pub passengers: i32,
    pub routes: Vec<Route>,
    /// Each city where it holds slots.
    pub slots: Vec<Slots>,
    /// The home city and every city a route reaches.
    pub cities: i32,
    pub planes: i32,
    /// The place in each region; 1 is first.
    pub ranks: Vec<i32>,
}
say::fields!(Airline { name, human, home, cash, sales, costs, passengers, routes, slots, cities, planes, ranks });

#[derive(Clone, PartialEq)]
pub struct Aircraft {
    pub name: String,
    pub seats: i32,
    /// Miles.
    pub range: i32,
    pub price: i32,
    pub first: i32,
    /// None for no end.
    pub last: Option<i32>,
}
say::fields!(Aircraft { name, seats, range, price, first, last });

#[derive(Clone, PartialEq)]
pub struct Goal {
    /// Regions where the player is first, and how many the goal needs.
    pub firsts: i32,
    pub needed: i32,
    pub ranks: Vec<i32>,
    pub quarters_left: i32,
    pub date: String,
    pub end_year: i32,
}
say::fields!(Goal { firsts, needed, ranks, quarters_left, date, end_year });

/// All empty while no scenario is being played.
#[derive(Clone, Default, PartialEq)]
pub struct Views {
    pub on: bool,
    pub airlines: Vec<Airline>,
    pub aircraft: Vec<Aircraft>,
    pub cities: Vec<String>,
    pub goal: Option<Goal>,
    /// The change of the player's cash over each turn seen since the program started, the newest last.
    pub cash_steps: Vec<i32>,
    /// Each city's spot on its region's map.
    pub points: Vec<Vec<i32>>,
}
say::fields!(Views { on, airlines, aircraft, cities, goal, cash_steps, points });

impl Views {
    pub fn city(&self, n: i32) -> String {
        self.cities.get(n as usize).cloned().unwrap_or_else(|| format!("City {n}"))
    }

    pub fn player(&self) -> Option<&Airline> {
        self.airlines.iter().find(|a| a.human)
    }
}

/// The text ending in a zero at the address the pointer at `at` names, no longer than `most`.
fn pointed(rom: &[u8], at: i32, most: usize) -> String {
    let start = rom.u32(at) as usize;
    rom.get(start..).unwrap_or_default().iter().take_while(|&&c| c != 0).take(most).map(|&c| c as char).collect()
}

fn city_names(rom: &[u8]) -> Vec<String> {
    let names: Vec<String> = (0..CITIES).map(|i| pointed(rom, CITY_NAMES + i * 4, 16)).collect();
    let good = |n: &String| n.len() >= 3 && n.chars().all(|c| c.is_ascii_alphabetic() || c == '.' || c == ' ');
    if names.iter().all(good) { names } else { Vec::new() }
}

/// What an aircraft of the scenario and its model in the ROM have in common: maker and seats, price and years.
fn figures(bytes: &[u8], at: i32) -> [i32; 6] {
    [0, 1, 4, 5, 6, 7].map(|i| bytes.u8(at + i))
}

fn model_names(rom: &[u8]) -> Vec<([i32; 6], String)> {
    let names: Vec<_> =
        (0..MODEL_COUNT).map(|i| (figures(rom, MODELS + i * AIRCRAFT_SIZE), pointed(rom, NAME_POINTERS + i * 4, 12))).collect();
    let good = |n: &str| {
        n.len() >= 2 && n.starts_with(|c: char| c.is_ascii_uppercase()) && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    };
    if names.iter().all(|n| good(&n.1)) { names } else { Vec::new() }
}

fn city_points(rom: &[u8]) -> Vec<Vec<i32>> {
    let points: Vec<Vec<i32>> = (0..CITIES).map(|c| [0, 1].map(|i| rom.u8(CITY_POINTS + c * 2 + i)).to_vec()).collect();
    if points.iter().all(|p| p[1] < 144) && points.iter().any(|p| p[1] > 0) { points } else { Vec::new() }
}

fn in_game(ram: &[u8]) -> bool {
    let (turn, limit) = (ram.u16(TURN), ram.u16(TURN_LIMIT));
    (80..=260).contains(&limit) && (1..=limit).contains(&turn) && (0..4).any(|n| ram.u8(AIRLINES + n * AIRLINE) == 1)
}

fn routes(ram: &[u8], n: i32, aircraft: &[Aircraft]) -> Vec<Route> {
    (0..SLOTS_EACH)
        .map(|i| ROUTES + (n * SLOTS_EACH + i) * ROUTE)
        .filter(|&at| ram.u8(at) != 0xff)
        .map(|at| {
            let plane = aircraft.get((ram.u8(at + 2) >> 4) as usize);
            // Passengers a flight against the model's seats.
            let load = plane.filter(|p| p.seats > 0).map(|p| (200 * ram.u16(at + 0x10) + p.seats) / (2 * p.seats));
            Route {
                from: ram.u8(at),
                to: ram.u8(at + 1),
                planes: ram.u8(at + 2) & 0x0f,
                model: plane.map(|p| p.name.clone()),
                seats_per_flight: plane.map_or(0, |p| p.seats),
                flights: ram.u8(at + 3),
                fare: ram.u16(at + 4),
                sales: ram.u16(at + 0x0e),
                load,
            }
        })
        .collect()
}

fn airline(ram: &[u8], n: i32, aircraft: &[Aircraft]) -> Airline {
    let at = AIRLINES + n * AIRLINE;
    let name = (0..16).map(|i| ram.u8(NAMES + n * 16 + i)).take_while(|&c| c != 0).map(|c| c as u8 as char).collect();
    let routes = routes(ram, n, aircraft);
    let mut cities: Vec<i32> = std::iter::once(ram.u8(at + 1)).chain(routes.iter().flat_map(|r| [r.from, r.to])).collect();
    cities.sort_unstable();
    cities.dedup();
    let slots = (0..CITIES)
        .map(|c| Slots { city: c, held: ram.u8(CITY_SLOTS + c * 8 + n * 2), used: ram.u8(CITY_SLOTS + c * 8 + n * 2 + 1) })
        .filter(|s| s.held > 0);
    Airline {
        name,
        human: ram.u8(at) == 1,
        home: ram.u8(at + 1),
        cash: ram.u32(at + 6) as i32,
        sales: ram.u32(at + 0x0a) as i32,
        costs: ram.u32(at + 0x0e) as i32,
        passengers: ram.u32(at + 0x12) as i32,
        slots: slots.collect(),
        cities: cities.len() as i32,
        planes: routes.iter().map(|r| r.planes).sum(),
        ranks: (0..REGIONS.len() as i32).map(|r| ram.u16(RANKS + n * 16 + r * 2)).collect(),
        routes,
    }
}

fn goal(ram: &[u8], player: &Airline) -> Goal {
    let (turn, limit) = (ram.u16(TURN), ram.u16(TURN_LIMIT));
    Goal {
        firsts: player.ranks.iter().filter(|&&r| r == 1).count() as i32,
        needed: (ram.u16(LEVEL) + 4).min(7),
        ranks: player.ranks.clone(),
        quarters_left: (limit - turn).max(0),
        date: format!("{} {}", MONTHS[(turn % 4) as usize], 1955 + turn / 4),
        end_year: 1955 + limit / 4,
    }
}

/// What the ROM says once, and the player's cash at each new turn.
#[derive(Default)]
pub struct Reader {
    cities: Vec<String>,
    models: Vec<([i32; 6], String)>,
    points: Vec<Vec<i32>>,
    loaded: bool,
    turn: Option<i32>,
    cash: i32,
    steps: Vec<i32>,
}

impl Reader {
    /// Whether the ROM has the city names where the US release has them; false before the first read.
    pub fn us_tables(&self) -> bool {
        !self.cities.is_empty()
    }
}

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Views {
        if !self.loaded {
            self.loaded = true;
            self.cities = city_names(rom);
            self.models = model_names(rom);
            self.points = city_points(rom);
        }
        let points = self.points.clone();
        if !in_game(ram) {
            return Views { points, ..Views::default() };
        }
        let aircraft: Vec<Aircraft> = (0..16)
            .map(|i| {
                let at = AIRCRAFT + i * AIRCRAFT_SIZE;
                let model = self.models.iter().rfind(|m| m.0 == figures(ram, at));
                Aircraft {
                    name: model.map_or_else(|| format!("Model {}", i + 1), |m| m.1.clone()),
                    seats: ram.u8(at + 1) * 10,
                    range: ram.u16(at + 2),
                    price: ram.u16(at + 4),
                    first: 1900 + ram.u8(at + 6),
                    last: Some(ram.u8(at + 7)).filter(|&y| y < 200).map(|y| 1900 + y),
                }
            })
            .collect();
        let airlines: Vec<Airline> = (0..4).map(|n| airline(ram, n, &aircraft)).collect();
        let player = airlines.iter().find(|a| a.human).unwrap_or(&airlines[0]);
        let turn = ram.u16(TURN);
        if self.turn != Some(turn) {
            match self.turn {
                Some(last) if turn == last + 1 => {
                    self.steps.push(player.cash - self.cash);
                    if self.steps.len() > STEPS_KEPT {
                        self.steps.remove(0);
                    }
                }
                // A loaded game: start again.
                _ => self.steps.clear(),
            }
            (self.turn, self.cash) = (Some(turn), player.cash);
        }
        let goal = Some(goal(ram, player));
        Views { on: true, airlines, aircraft, cities: self.cities.clone(), goal, cash_steps: self.steps.clone(), points }
    }
}
