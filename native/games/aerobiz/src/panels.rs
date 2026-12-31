// SPDX-License-Identifier: GPL-3.0-only
//! The game's work RAM, read for the pages. Addresses are offsets into work RAM ($FF0000 + offset), each checked
//! against the game's own screens or its code.

use crate::rules::{self, most_flights, Flown, Level, Outcome, PlaneModel, Tables, World, CITY_COUNT, PLANE_COUNT};
use shared::comparetable::CompareTable;
use shared::{Bytes, View};
use std::sync::Arc;

/// Words: the quarter (1 = April 1963, four a year), the scenario's last one, the year, the level.
const TURN: i32 = 0x1000;
const LAST_TURN: i32 = 0x1002;
const YEAR: i32 = 0x1004;
const LEVEL: i32 = 0x1006;
/// 22 cities of 12 bytes: event, a slot's fee in $10K a quarter, ..., the travellers it draws.
const CITIES: i32 = 0x1054;
/// Four records of 12 bytes: this year's sales, profit (both $10K) and passengers (thousands), a long each.
const YEAR_TOTALS: i32 = 0x115c;
/// Last quarter's fees of each airline, 6 bytes: its slots, its branch offices.
const FEES: i32 = 0x1282;
/// 22 cities of 20 bytes: +2 slots in all, +3 taken, then a pair of bytes an airline: slots held, slots flown.
const SLOTS: i32 = 0xbe64;
/// Each airline's hotels, 10 of 8 bytes: 0 when open, the city, its size, ..., sales and costs last quarter.
const HOTELS: i32 = 0xbc78;
/// For each city, six bytes: the first word is how many set out from it.
const SET_OUT: i32 = 0xc3e4;
/// Each airline's fleet, 20 models of two words: planes owned, planes on no route.
const FLEET: i32 = 0xc5c8;
/// Each airline's orders, 5 of 4 words: model ($FF for none), how many, the quarters ordered and delivered.
const ORDERS: i32 = 0xc708;
/// Four airlines of $42 bytes.
pub const AIRLINES: i32 = 0xc7a8;
pub const AIRLINE_SIZE: i32 = 0x42;
/// Each airline's 30 routes of 24 bytes; a slot whose first byte is $FF is empty.
const ROUTES: i32 = 0xc8b0;
const ROUTE_SLOTS: i32 = 30;
/// The cities a winner links, and how many quarters under zero end an airline.
pub const CITIES_TO_WIN: i32 = 22;
pub const QUARTERS_IN_RED: i32 = 4;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Route {
    pub airline: i32,
    pub from: i32,
    pub to: i32,
    pub model: i32,
    pub flights: i32,
    pub fare: i32,
    pub planes: i32,
    /// Last quarter, in $10K.
    pub sales: i32,
    pub cost: i32,
    /// People carried on a flight last quarter, there and back (0 before its first quarter), and its seats.
    pub carried: i32,
    pub seats: i32,
}
say::fields!(Route { airline, from, to, model, flights, fare, planes, sales, cost, carried, seats });

impl Route {
    pub fn flown(&self) -> Flown {
        let [airline, from, to, model] = [self.airline, self.from, self.to, self.model].map(|v| v as usize);
        Flown { airline, from, to, model, flights: self.flights, fare: self.fare }
    }

    /// Seats filled last quarter, in percent.
    pub fn full(&self) -> i32 {
        let seats = self.seats.max(1);
        (200 * self.carried + seats) / (2 * seats)
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Fleet {
    pub model: i32,
    pub owned: i32,
    pub spare: i32,
}
say::fields!(Fleet { model, owned, spare });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Order {
    pub model: i32,
    pub count: i32,
    pub turn: i32,
}
say::fields!(Order { model, count, turn });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Airline {
    pub name: String,
    pub human: bool,
    pub home: i32,
    pub cash: i32,
    pub cities: i32,
    /// Quarters in a row with less than nothing.
    pub red: i32,
    pub routes: Vec<Route>,
    pub fleet: Vec<Fleet>,
    pub orders: Vec<Order>,
    /// Last quarter's money, in $10K, line by line as the game adds it up.
    pub sales: i32,
    pub hotel_sales: i32,
    pub flight_costs: i32,
    pub repairs: i32,
    pub adverts: i32,
    pub service: i32,
    pub slot_fees: i32,
    pub office_fees: i32,
    pub hotel_costs: i32,
    pub spent: i32,
    pub profit: i32,
    pub passengers: i32,
}
say::fields!(Airline {
    name, human, home, cash, cities, red, routes, fleet, orders, sales, hotel_sales, flight_costs, repairs, adverts, service,
    slot_fees, office_fees, hotel_costs, spent, profit, passengers,
});

#[derive(Clone, Debug, Default, PartialEq)]
pub struct City {
    /// A slot's fee, in $10K a quarter.
    pub fee: i32,
    pub slots: i32,
    pub taken: i32,
    /// Slots each airline holds, and flies.
    pub held: Vec<i32>,
    pub flown: Vec<i32>,
}
say::fields!(City { fee, slots, taken, held, flown });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Goal {
    pub linked: i32,
    /// This year so far: passengers in thousands, profit in $10K; both 0 in the year's first quarter.
    pub passengers: i32,
    pub wanted: i32,
    pub profit: i32,
    /// Last quarter's passengers, in thousands.
    pub last_passengers: i32,
}
say::fields!(Goal { linked, passengers, wanted, profit, last_passengers });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Company {
    pub turn: i32,
    pub year: i32,
    pub date: String,
    /// Quarters still to play after this one, and the last quarter's name.
    pub left: i32,
    pub last: String,
    /// The player's airline.
    pub me: i32,
    pub airlines: Vec<Airline>,
    pub cities: Vec<City>,
    pub goal: Goal,
    pub world: World,
}
say::fields!(Company { turn, year, date, left, last, me, airlines, cities, goal, world });

impl Company {
    pub fn mine(&self) -> &Airline {
        &self.airlines[self.me as usize]
    }
}

/// A quarter's name: 1 is APR 1963.
pub fn date_of(turn: i32) -> String {
    format!("{} {}", ["JAN", "APR", "JUL", "OCT"][(turn & 3) as usize], 1963 + turn / 4)
}

/// The game is under way: a quarter within a scenario, its year, and four airlines with a player among them.
fn in_game(ram: &[u8]) -> bool {
    let (turn, last) = (ram.u16(TURN), ram.u16(LAST_TURN));
    if (last != 128 && last != 208) || turn < 1 || turn > last || ram.u16(YEAR) != 1963 + turn / 4 || ram.u16(LEVEL) > 5 {
        return false;
    }
    let mut people = 0;
    for n in 0..4 {
        let a = AIRLINES + n * AIRLINE_SIZE;
        if ram.u16(a) > 1 || ram.u16(a + 2) >= CITY_COUNT as i32 || ram.u16(a + 0x3e) != 0xff {
            return false;
        }
        people += ram.u16(a);
    }
    people > 0
}

/// The whole company, or None outside a game. `whose`: the airline whose turn it is, when several people play.
pub fn company(ram: &[u8], t: &Tables, whose: Option<usize>) -> Option<Company> {
    if !in_game(ram) {
        return None;
    }
    let w = |a: i32| ram.u16(a);
    let s = |a: i32| ram.s16(a);
    let l = |a: i32| ram.u32(a) as i32;
    let hotels_of = |n: i32| (0..10).map(move |i| HOTELS + (n * 10 + i) * 8).filter(|&h| ram.u8(h) == 0);
    let airlines: Vec<Airline> = (0..4)
        .map(|n| {
            let a = AIRLINES + n * AIRLINE_SIZE;
            let name = (w(a + 0x40)..).map(|p| ram.u8(p)).take_while(|&b| b != 0).take(8).map(|b| char::from(b as u8)).collect();
            let routes = (0..ROUTE_SLOTS)
                .filter_map(|i| {
                    let r = ROUTES + (n * ROUTE_SLOTS + i) * 24;
                    let [from, to, model, planes, flights] = [0, 1, 2, 3, 5].map(|at| ram.u8(r + at));
                    if from >= CITY_COUNT as i32 || to >= CITY_COUNT as i32 || model >= PLANE_COUNT as i32 {
                        return None;
                    }
                    let seats = t.planes[model as usize].seats * 2;
                    let seats = if flights > 7 { seats * flights / 7 } else { seats };
                    let [fare, sales, carried, cost] = [6, 0x0c, 0x0e, 0x10].map(|at| w(r + at));
                    Some(Route { airline: n, from, to, model, flights, fare, planes, sales, cost, carried, seats })
                })
                .collect();
            let [flight_costs, repairs, adverts, service] =
                [l(a + 0x1e), w(a + 0x32) * 10, w(a + 0x34) * 10, w(a + 0x36) * 10];
            let [slot_fees, office_fees] = [w(FEES + n * 6), w(FEES + n * 6 + 2)];
            let hotel_sales = hotels_of(n).map(|h| w(h + 4)).sum();
            let hotel_costs = hotels_of(n).map(|h| w(h + 6)).sum();
            let spent = flight_costs + repairs + adverts + service + slot_fees + office_fees + hotel_costs;
            let sales = l(a + 0x1a);
            Airline {
                name,
                human: w(a) == 1,
                home: w(a + 2),
                cash: l(a + 8),
                cities: w(a + 4),
                red: (-s(a + 0x38)).max(0),
                routes,
                fleet: (0..PLANE_COUNT as i32)
                    .map(|m| Fleet { model: m, owned: w(FLEET + n * 80 + m * 4), spare: w(FLEET + n * 80 + m * 4 + 2) })
                    .filter(|f| f.owned > 0)
                    .collect(),
                orders: (0..5)
                    .map(|i| ORDERS + n * 40 + i * 8)
                    .filter(|&o| w(o) < PLANE_COUNT as i32 && w(o + 2) > 0)
                    .map(|o| Order { model: w(o), count: w(o + 2), turn: w(o + 6) })
                    .collect(),
                sales,
                hotel_sales,
                flight_costs,
                repairs,
                adverts,
                service,
                slot_fees,
                office_fees,
                hotel_costs,
                spent,
                profit: sales + hotel_sales - spent,
                passengers: l(a + 0x22),
            }
        })
        .collect();
    let turn = w(TURN);
    let me = whose.filter(|&n| airlines[n].human).or_else(|| airlines.iter().position(|a| a.human))?;
    // The totals are last year's until the new year's first quarter has been added up.
    let counted = (turn + 3) % 4 != 0;
    let year = YEAR_TOTALS + me as i32 * 12;
    let each_city = |f: fn(&[u8], i32) -> i32| (0..CITY_COUNT as i32).map(|c| f(ram, c)).collect();
    let goal = Goal {
        linked: airlines[me].cities,
        passengers: if counted { l(year + 8) } else { 0 },
        wanted: 2000 + 500 * w(LEVEL),
        profit: if counted { l(year + 4) } else { 0 },
        last_passengers: airlines[me].passengers / 1000,
    };
    let cities = (0..CITY_COUNT as i32)
        .map(|c| {
            let a = SLOTS + c * 20;
            City {
                fee: w(CITIES + c * 12 + 2),
                slots: ram.u8(a + 2),
                taken: ram.u8(a + 3),
                held: (0..4).map(|n| ram.u8(a + 4 + n * 2)).collect(),
                flown: (0..4).map(|n| ram.u8(a + 5 + n * 2)).collect(),
            }
        })
        .collect();
    let world = World {
        fares: s(0x1194),
        service: s(0x1196),
        adverts: s(0x1198),
        trade: w(0x119a),
        appeal: s(0x119c),
        fuel: w(0x119e),
        levels: (0..4)
            .map(|n| AIRLINES + n * AIRLINE_SIZE)
            .map(|a| Level { adverts: s(a + 0x14), service: s(a + 0x16) })
            .collect(),
        draw: each_city(|ram, c| ram.u16(CITIES + c * 12 + 10)),
        set_out: each_city(|ram, c| ram.u16(SET_OUT + c * 6)),
        event: each_city(|ram, c| ram.u16(CITIES + c * 12)),
        hotels: (0..4).map(|n| hotels_of(n).map(|h| ram.u8(h + 1)).collect()).collect(),
        campaign: (0..4).map(|n| (ram.u8(0x12b1 + n * 4) != 0xff).then(|| ram.u8(0x12b0 + n * 4))).collect(),
        campaign_cities: l(0x12d4),
        campaign_pairs: (0..4)
            .map(|n| {
                let a = 0x12c4 + n * 4;
                [a, a + 2].into_iter().filter(|&at| ram.u8(at) != 0xff).map(|at| vec![ram.u8(at), ram.u8(at + 1)]).collect()
            })
            .collect(),
    };
    Some(Company {
        turn,
        year: w(YEAR),
        date: date_of(turn),
        left: w(LAST_TURN) - turn,
        last: date_of(w(LAST_TURN)),
        me: me as i32,
        airlines,
        cities,
        goal,
        world,
    })
}

/// What `wanted` would bring in a quarter with everything else as it stands; `instead` is the route it takes the place of.
pub fn forecast(c: &Company, t: &Tables, wanted: Flown, instead: Option<&Route>) -> Outcome {
    let mut routes: Vec<Flown> = c
        .airlines
        .iter()
        .flat_map(|a| &a.routes)
        .filter(|r| !instead.is_some_and(|i| std::ptr::eq(*r, i)) && r.flights > 0 && r.fare > 0)
        .map(Route::flown)
        .collect();
    routes.push(wanted);
    rules::quarter(t, &c.world, &routes)
}

/// Unused slots at each end plus the ones already assigned to this route.
pub fn route_slots(c: &Company, route: &Flown, own: i32) -> [i32; 2] {
    let me = c.me as usize;
    [route.from, route.to].map(|at| {
        let city = &c.cities[at];
        (city.held[me] - (city.flown[me] - own).max(0)).max(0)
    })
}

/// The most flights a week the planes and the slots at both ends allow.
pub fn flights_possible(c: &Company, t: &Tables, route: &Flown, planes: i32, own: i32) -> i32 {
    let [a, b] = route_slots(c, route, own);
    most_flights(route.model, t.distance[route.from][route.to], planes).min(a).min(b)
}

/// A whole number with a comma before each three figures.
pub fn number(n: i64) -> String {
    let figures = n.unsigned_abs().to_string();
    let mut out = String::from(if n < 0 { "-" } else { "" });
    for (i, c) in figures.chars().enumerate() {
        if i > 0 && (figures.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}

fn sign(units: i32) -> &'static str {
    if units < 0 {
        "-"
    } else {
        ""
    }
}

/// Money in the game's units of $10K, in millions: "$29.1M", "$1,844M".
pub fn money(units: i32) -> String {
    let n = i64::from(units).abs();
    let millions = if n >= 9995 {
        number((n + 50) / 100)
    } else {
        // A tie the binary figure holds exactly goes up.
        let nudge = if n % 100 == 25 { 0.001 } else { 0.0 };
        format!("{:.1}", n as f64 / 100.0 + nudge)
    };
    format!("{}${millions}M", sign(units))
}

/// A small sum, as the game writes it: "$80K".
pub fn thousands(units: i32) -> String {
    format!("{}${}K", sign(units), number(i64::from(units).abs() * 10))
}

pub fn signed(units: i32) -> String {
    format!("{}{}", if units > 0 { "+" } else { "" }, money(units))
}

/// A distance or range as the game shows it: whole tens of miles of 6.25 a unit.
pub fn miles(units: i32) -> String {
    number(i64::from(units) * 625 / 1000 * 10)
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Names {
    pub cities: Vec<String>,
    pub planes: Vec<PlaneModel>,
}
say::fields!(Names { cities, planes });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Views {
    pub names: Option<Names>,
    pub company: Option<Company>,
    /// The before-and-after table of the choice on the screen.
    pub compare: Option<CompareTable>,
    /// What kind of choice it is: "route", "plane" or "slots".
    pub kind: Option<&'static str>,
    /// The page that suits the screen the game shows.
    pub page: Option<&'static str>,
}
say::fields!(Views { names, company, compare, kind, page });

/// Reads the cartridge's tables once.
#[derive(Default)]
pub struct Reader {
    tables: Option<Option<(Arc<Tables>, Names)>>,
}

impl Reader {
    pub fn tables(&mut self, rom: &[u8]) -> Option<(Arc<Tables>, Names)> {
        let read = || {
            let t = rules::tables(rom)?;
            let names = Names { cities: t.cities.clone(), planes: t.planes.clone() };
            Some((Arc::new(t), names))
        };
        self.tables.get_or_insert_with(read).clone()
    }
}

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Views {
        let tables = self.tables(rom);
        let company = tables.as_ref().and_then(|(t, _)| company(ram, t, None));
        Views { names: tables.map(|t| t.1), company, ..Views::default() }
    }
}
