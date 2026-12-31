// SPDX-License-Identifier: GPL-3.0-only
//! Before and after: the choice the player is looking at, read from the words on the screen, against how things stand,
//! worked out by the game's own rules. A route on its card (opened, changed or looked at), a plane in its maker's shop,
//! slots asked of a city.

use crate::panels::{flights_possible, forecast, miles, money, number, route_slots, signed, thousands, Company, Route};
use crate::rules::{most_flights, Flown, Outcome, Tables, CONCORDE};
use crate::screen::{self, Text};
use shared::comparetable::{CompareCell, CompareRow, CompareTable};

fn some(n: i32, one: &str) -> String {
    format!("{n} {one}{}", if n == 1 { "" } else { "s" })
}

const BY_THE_GAME: &str = "A quarter by the game's own sums, if nothing else changes.";

/// `up`: 1 when more is better, -1 when less is, 0 when neither.
fn row(label: &str, now: Option<i32>, after: i32, text: fn(i32) -> String, up: i32) -> CompareRow {
    let cell = CompareCell {
        now: now.map_or(String::new(), text),
        after: text(after),
        dir: now.map_or(0, |now| (after - now).signum() * up),
        plain: None,
    };
    CompareRow { label: label.to_string(), what: None, cells: vec![cell], on: None }
}

fn count(n: i32) -> String {
    number(n.into())
}

fn fare(n: i32) -> String {
    format!("${}", count(n))
}

/// The number at the start of `s`, and what follows it.
fn leading(s: &str) -> Option<(i32, &str)> {
    let end = s.find(|c: char| !c.is_ascii_digit()).unwrap_or(s.len());
    Some((s[..end].parse().ok()?, &s[end..]))
}

/// The number at the end of `s`.
fn trailing(s: &str) -> Option<i32> {
    let s = s.trim_end();
    s[s.trim_end_matches(|c: char| c.is_ascii_digit()).len()..].parse().ok()
}

/// A route's card on the screen: its cities, planes and fare, and what is being picked beside it.
struct Card {
    from: usize,
    to: usize,
    planes: i32,
    fare: Option<i32>,
    fresh: bool,
    flights: Option<i32>,
    model: Option<usize>,
    /// The left-hand column of the game's own before-and-after page: model, planes, flights and fare.
    before: Option<(usize, i32, i32, i32)>,
}

/// "     x2 TOKYO-SINGAPOR": the planes and the cities of a route's card.
fn title(line: &str) -> Option<(i32, &str)> {
    let rest = line.strip_prefix("     x")?;
    let (planes, rest) = leading(rest.strip_prefix(' ').unwrap_or(rest))?;
    let cities = rest.strip_prefix(' ')?.trim_start_matches(' ');
    let dash = cities.find('-').filter(|&at| at > 0)?;
    cities[dash + 1..].starts_with(|c: char| c != ' ').then_some((planes, cities))
}

fn card(screen: &Text, t: &Tables) -> Option<Card> {
    // The card's title, with the fare four rows up and "-new-" three rows up.
    let (y, (planes, cities)) = screen.small.iter().enumerate().find_map(|(y, s)| Some((y, title(s)?)))?;
    if y < 4 {
        return None;
    }
    let (from, to) = t.short_names.iter().enumerate().rev().find_map(|(a, from)| {
        let rest = cities.strip_prefix(from.as_str())?.strip_prefix('-')?.trim();
        Some((a, t.short_names.iter().position(|n| n == rest)?))
    })?;
    let fare = screen.small[y - 4].strip_prefix("         $").and_then(|s| Some(leading(s)?.0));
    // Plain ASCII, so that columns are bytes.
    let tall: Vec<String> = screen.tall.iter().map(|s| format!("{s:<32}")).collect();
    let boxed = tall.iter().find_map(|s| s.match_indices("FT").find_map(|(at, _)| trailing_digits(&s[..at])));
    // The game's own before-and-after page has the card at its foot: how the route was on the left, the choices so far
    // on the right. The route's record already holds each choice once it is confirmed.
    let page = y > 20;
    let named = |name: &str| t.planes.iter().position(|p| p.name == name.trim());
    let left = |r: usize| trailing(&tall[r][2..12]).unwrap_or(0);
    let before = page.then(|| Some((named(&tall[3][2..12])?, left(5), left(7), left(9)))).flatten();
    let after = page.then(|| leading(tall[7][20..25].trim_start())).flatten().map(|n| n.0);
    let mut model = if page { named(&tall[3][20..]) } else { None };
    // The plane being picked shows its seats and, two rows on, its range.
    for r in 0..y.saturating_sub(2) {
        let seats = screen.small[r].trim_start_matches(' ');
        if screen.small[r].len() - seats.len() < 8 || seats.len() != 3 {
            continue;
        }
        let below = format!("{} ", screen.small[r + 2]);
        let range = below.trim_start_matches(' ');
        if !(7..=9).contains(&(below.len() - range.len())) {
            continue;
        }
        let (Ok(seats), Some((range, rest))) = (seats.parse::<i32>(), leading(range)) else { continue };
        if !(1000..10000).contains(&range) || !rest.starts_with(' ') {
            continue;
        }
        let found = t.planes.iter().position(|p| p.seats == seats && (f64::from(p.range) * 6.25 - f64::from(range)).abs() < 10.0);
        model = found.or(model);
    }
    Some(Card {
        from,
        to,
        planes,
        fare,
        fresh: screen.small[y - 3].contains("-new-"),
        flights: boxed.or(after),
        model,
        before: before.filter(|b| b.2 != 0 && b.3 != 0),
    })
}

fn trailing_digits(s: &str) -> Option<i32> {
    s.ends_with(|c: char| c.is_ascii_digit()).then(|| trailing(s)).flatten()
}

/// To the tenth of a million the table prints, so that a gain is the difference of the figures beside it.
fn shown(units: i32) -> i32 {
    (units + 5).div_euclid(10) * 10
}

fn profit(o: Outcome) -> i32 {
    o.sales - o.cost
}

/// The route record may already show the offer. Both airports must still account
/// for the old flights exactly once, in addition to the airline's other routes.
fn slots_agree(card: &Card, c: &Company) -> bool {
    let me = c.me as usize;
    if card.from == card.to || !c.mine().human || c.airlines.iter().filter(|a| a.human).count() != 1 {
        return false;
    }
    let original = match (card.fresh, card.before) {
        (true, None) => 0,
        (false, Some((_, planes, flights, _))) if planes > 0 => flights,
        _ => return false,
    };
    let mut matched = false;
    let mut used = [original; 2];
    for r in &c.mine().routes {
        let (a, b) = (r.from as usize, r.to as usize);
        if (a, b) == (card.from, card.to) || (b, a) == (card.from, card.to) {
            if matched || r.airline != c.me || (r.flights != original && Some(r.flights) != card.flights) {
                return false;
            }
            matched = true;
        } else if r.flights > 0 && r.fare > 0 {
            for (i, city) in [card.from, card.to].into_iter().enumerate() {
                if a == city || b == city {
                    used[i] += r.flights;
                }
            }
        }
    }
    matched && [card.from, card.to].into_iter().zip(used).all(|(i, flights)| {
        let city = &c.cities[i];
        flights == city.flown[me] && flights <= city.held[me] && city.held[me] <= city.taken && city.taken <= city.slots
    })
}

fn route(card: &Card, c: &Company, t: &Tables, settled: bool) -> Option<CompareTable> {
    let mine = c.mine();
    let (from, to, fresh) = (card.from, card.to, card.fresh);
    let ends = |r: &&Route| {
        let (a, b) = (r.from as usize, r.to as usize);
        (a, b) == (from, to) || (a, b) == (to, from)
    };
    // While a route is being opened its record already holds what has been picked so far.
    let held = mine.routes.iter().find(ends);
    let now = held.filter(|r| !fresh && r.flights != 0 && r.fare != 0);
    let model = card.model.or(held.map(|r| r.model as usize))?;
    let distance = t.distance[from][to];
    if distance > t.planes[model].range {
        return None;
    }
    let plane = &t.planes[model];
    let planes = card.planes.max(1);
    let usual = t.fare[from][to] * if model == CONCORDE { 2 } else { 1 };
    let airline = c.me as usize;
    let mut plan = Flown { airline, from, to, model, flights: 1, fare: card.fare.unwrap_or(usual) };
    // The record can already contain the proposed flight count. Reuse only the original allocation.
    let start = card.before.or(now.map(|r| (r.model as usize, r.planes, r.flights, r.fare)));
    let own = if fresh { 0 } else { start.map_or(0, |s| s.2) };
    let [a, b] = route_slots(c, &plan, own);
    let limit = a.min(b);
    let capacity = (settled && slots_agree(card, c)).then(|| format!("Slot limit: {} a week.", some(limit, "flight")));
    let opening = if fresh { (c.cities[from].fee + c.cities[to].fee) * t.opening } else { 0 };
    let short = opening > mine.cash;
    let header = CompareTable {
        title: format!("{} - {}", t.cities[from], t.cities[to]),
        price: if fresh { format!("Opens for {}", money(opening)) } else { String::new() },
        purse: if fresh { format!("Cash {}", money(mine.cash)) } else { String::new() },
        short,
        layout: "one",
        ..CompareTable::default()
    };
    let selected = card.flights.or(held.map(|r| r.flights).filter(|&n| n > 0));
    let needed = selected.unwrap_or(1).max(1);
    if needed > limit {
        let target = if selected.is_some_and(|n| n > 0) { "Needed" } else { "Minimum" };
        let verdict = if needed > a.max(b) {
            "Short of slots at both airports.".into()
        } else {
            let airport = &t.cities[if a < b { from } else { to }];
            format!("{} short at {airport}.", some(needed - limit, "slot"))
        };
        return Some(CompareTable {
            sub: capacity.unwrap_or_else(|| "Weekly slots for this route".into()),
            heads: vec!["Available".into(), target.into()],
            rows: vec![
                row(&t.cities[from], Some(a), needed, count, 0),
                row(&t.cities[to], Some(b), needed, count, 0),
            ],
            verdict,
            tone: -1,
            notes: vec!["Each weekly flight needs one slot at each end.".into()],
            ..header
        });
    }
    let possible = most_flights(model, distance, planes).min(limit);
    plan.flights = selected.unwrap_or(possible).max(1);
    if now.is_some() {
        plan.flights = plan.flights.min(possible);
    }
    let old = start
        .filter(|&s| s != (model, card.planes, plan.flights, plan.fare))
        .map(|(model, _, flights, fare)| Flown { airline, from, to, model, flights, fare });
    let after = forecast(c, t, plan, held);
    let was = old.map(|old| forecast(c, t, old, held));
    let need = (plan.flights as u32).div_ceil(most_flights(model, distance, 1).max(1) as u32) as i32;
    let earns = profit(after);
    let gain = was.map_or(earns, |was| shown(earns) - shown(profit(was)));
    let pays = (opening + earns.max(1) - 1) / earns.max(1);
    let verdict = if short {
        "Not enough cash to open it.".to_string()
    } else if was.is_some() {
        if gain != 0 { format!("{} a quarter.", signed(gain)) } else { "No change to your profit.".to_string() }
    } else if earns <= 0 {
        format!("Loses {} a quarter.", money(-earns))
    } else if fresh {
        format!("Earns its price back in {}.", some(pays, "quarter"))
    } else {
        format!("Earns {} a quarter.", money(earns))
    };
    // Fewer people is no loss while every seat still has a taker.
    let wanted = after.wish < after.seats || was.is_some_and(|w| w.wish < w.seats);
    let rows = [
        row("Flights a week", old.map(|o| o.flights), plan.flights, count, 0),
        row("Fare", old.map(|o| o.fare), plan.fare, fare, 0),
        row("Want each flight", was.map(|w| w.wish), after.wish, count, wanted.into()),
        row("Seats each flight", was.map(|w| w.seats), after.seats, count, 1),
        row("Sales", was.map(|w| w.sales), after.sales, money, 1),
        row("Flight costs", was.map(|w| w.cost), after.cost, money, -1),
        row("Profit", was.map(profit), earns, money, 1),
    ];
    // Before and after, what stays the same leaves its room to the answer.
    let changes = |r: &CompareRow| {
        r.cells[0].now != r.cells[0].after || ["each", "Sales", "Profit"].iter().any(|w| r.label.contains(w))
    };
    let slots = capacity.unwrap_or_else(|| "Slots for this route:".into());
    Some(CompareTable {
        sub: format!("{planes} {}, {} miles. {slots} {a} in {}, {b} in {}.", plane.name, miles(distance), t.cities[from], t.cities[to]),
        heads: if old.is_some() { vec!["Now".into(), "After".into()] } else { Vec::new() },
        rows: rows.into_iter().filter(|r| old.is_none() || changes(r)).collect(),
        verdict,
        tone: if short { -1 } else { gain.signum() },
        notes: vec![
            format!("{BY_THE_GAME} People and seats: there and back."),
            format!("{} a week: {} will do.", some(plan.flights, "flight"), some(need, "plane")),
        ],
        ..header
    })
}

/// A plane in its maker's shop: what your routes would earn with it in place of the planes they have.
fn plane(model: usize, c: &Company, t: &Tables) -> CompareTable {
    let mine = c.mine();
    let plane = &t.planes[model];
    let own = mine.fleet.iter().find(|f| f.model as usize == model);
    let (owned, spare) = own.map_or((0, 0), |f| (f.owned, f.spare));
    let flyable = |r: &&Route| {
        r.flights > 0 && r.fare > 0 && r.model as usize != model && t.distance[r.from as usize][r.to as usize] <= plane.range
    };
    let mut routes: Vec<(String, i32, i32, i32)> = mine
        .routes
        .iter()
        .filter(flyable)
        .map(|r| {
            let mut swap = Flown { model, ..r.flown() };
            // Concorde's usual fare is twice the others', and its planes make more flights.
            if model == CONCORDE {
                swap.fare = r.fare * 2;
            } else if r.model as usize == CONCORDE {
                swap.fare = r.fare / 2;
            }
            swap.flights = r.flights.min(flights_possible(c, t, &swap, r.planes, r.flights)).max(1);
            let before = profit(forecast(c, t, r.flown(), Some(r)));
            let after = profit(forecast(c, t, swap, Some(r)));
            let name = format!("{} - {}", t.cities[swap.from], t.cities[swap.to]);
            (name, before, after, shown(after) - shown(before))
        })
        .collect();
    routes.sort_by_key(|r| std::cmp::Reverse(r.3));
    routes.truncate(5);
    let best = routes.first();
    let good = best.is_some_and(|b| b.3 > 0);
    let verdict = match best {
        Some(b) if good => format!("Best on {}: {} a quarter.", b.0, signed(b.3)),
        Some(_) => "It would earn you no more on these routes.".to_string(),
        None if spare > 0 => format!("You have {spare} with no route yet."),
        None => "None of yours is waiting for a route.".to_string(),
    };
    let heads = if best.is_some() { ["Earns now", "With it"] } else { ["Now", "After one"] };
    let rows = if best.is_some() {
        routes.iter().map(|r| row(&r.0, Some(r.1), r.2, money, 1)).collect()
    } else {
        vec![
            row("Cash", Some(mine.cash), mine.cash - plane.price, money, 0),
            row("You own", Some(owned), owned + 1, count, 0),
            row("On no route", Some(spare), spare + 1, count, 0),
        ]
    };
    let mut notes = Vec::new();
    if best.is_some() {
        notes.push(format!("{BY_THE_GAME} As many planes as each route has now."));
    }
    notes.push(format!("You own {owned}; on no route: {spare}."));
    CompareTable {
        title: plane.name.clone(),
        sub: format!("{} seats, {} miles", plane.seats, miles(plane.range)),
        price: format!("{} each", money(plane.price)),
        purse: format!("Cash {}", money(mine.cash)),
        short: plane.price > mine.cash,
        layout: "one",
        heads: heads.map(String::from).to_vec(),
        rows,
        verdict,
        tone: if best.is_some() { if good { 1 } else { -1 } } else { 0 },
        notes,
    }
}

fn slots(city: usize, wanted: i32, c: &Company, t: &Tables) -> CompareTable {
    let me = c.me as usize;
    let here = &c.cities[city];
    let mine = here.held[me];
    let free = mine - here.flown[me];
    let all = c.cities.iter().map(|x| x.held[me] * x.fee).sum();
    CompareTable {
        title: t.cities[city].clone(),
        sub: format!("{} of {} slots unassigned", (here.slots - here.taken).max(0), here.slots),
        price: format!("{} a slot", thousands(here.fee)),
        purse: "every quarter".to_string(),
        short: false,
        layout: "one",
        heads: vec!["Now".into(), format!("If granted {wanted}")],
        rows: vec![
            row("Your slots here", Some(mine), mine + wanted, count, 1),
            row("Not flown yet", Some(free), free + wanted, count, 0),
            row("Fees here", Some(mine * here.fee), (mine + wanted) * here.fee, thousands, -1),
            row("All your slot fees", Some(all), all + wanted * here.fee, thousands, -1),
        ],
        verdict: "You pay for a slot every quarter, flown or not.".to_string(),
        tone: 0,
        notes: vec!["A flight a week takes one slot at each end.".to_string()],
    }
}

/// What the player is choosing: its kind and its table. `asked`: the city last talked to about slots.
pub fn of(screen: &Text, c: &Company, t: &Tables, asked: Option<usize>, settled: bool) -> Option<(&'static str, CompareTable)> {
    if let Some(card) = card(screen, t) {
        return route(&card, c, t, settled).map(|table| ("route", table));
    }
    let tall = screen.tall.join("\n");
    // A word, spaces, then a figure, with the mark before it.
    let figure = |word: &str, mark: &str| {
        tall.split(word).skip(1).any(|rest| {
            let after = rest.trim_start_matches(' ');
            after.len() < rest.len() && after.strip_prefix(mark).is_some_and(|n| n.starts_with(|c: char| c.is_ascii_digit()))
        })
    };
    if figure("SEATS", "") && figure("PRICE", "$") {
        let named = |s: &String| s.get(..16).unwrap_or(s).trim().to_string();
        let model = t.planes.iter().position(|p| screen.tall.iter().any(|s| named(s) == p.name));
        if let Some(model) = model {
            return Some(("plane", plane(model, c, t)));
        }
    }
    let asked = asked?;
    if !tall.contains("1 SLOT PRICE") {
        return None;
    }
    // The number asked for stands in tall figures before the small word "slot".
    let row = screen.small.iter().position(|s| s.strip_suffix("slot").is_some_and(|s| s.ends_with(char::is_whitespace)));
    let wanted = row.filter(|&y| y > 0).and_then(|y| {
        let s = &screen.tall[y - 1];
        trailing_digits(s.get(..30).unwrap_or(s).trim_end())
    });
    Some(("slots", slots(asked, wanted.unwrap_or(1), c, t)))
}

/// The city the game asks about: "Shall we negotiate in Hong Kong?".
pub fn city_asked(text: &Text, t: &Tables) -> Option<usize> {
    let small = screen::words(text);
    let (_, rest) = small.split_once("negotiate in ")?;
    let name = &rest[..rest.find('?')?];
    t.cities.iter().position(|c| c == name.trim())
}
